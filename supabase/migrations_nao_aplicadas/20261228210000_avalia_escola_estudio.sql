-- Avalia 360° Escolar — Etapa 1 (estúdio): estende as RPCs da fundação com o
-- que o estúdio precisa e o contrato da Etapa 0 não cobria: duplicar e excluir
-- rascunhos, lista de cadernos com filtros (todas as etapas/disciplinas da
-- escola), curadoria simples do banco (status) e o fluxo de mídia privada
-- (prepare/leitura) no padrão do superior, adaptado ao bucket escolar.
-- O superior não é tocado: nenhuma função vertice_avalia_* é alterada.
begin;

-- RPC de rascunhos: create | update | get | list | duplicate | delete --------
create or replace function public.vertice_avalia_escola_draft(p_institution uuid,p_segment uuid,p_discipline text,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 disc text := vertice_private.avalia_discipline(p_discipline);
 meta jsonb := coalesce(p_payload->'meta','{}'::jsonb);
 qs jsonb := p_payload->'questions';
 d public.vertice_avalia_escola_drafts; snap jsonb; expected integer;
 v_year integer; v_period text; new_title text;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Avalia 360° Escolar restrito à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if not exists(select 1 from public.vertice_school_segments s where s.id=p_segment and s.institution_id=p_institution) then
  raise exception 'Etapa não pertence a esta escola.' using errcode='22023';
 end if;
 if disc is null or length(disc)>200 then raise exception 'Informe a disciplina.' using errcode='22023'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;

 if p_action='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'revision',x.revision,'status',x.status,'title',x.title,
     'schoolYear',x.school_year,'termPeriod',x.term_period,'questionCount',x.question_count,'updatedAt',x.updated_at) order by x.updated_at desc)
   from (select * from public.vertice_avalia_escola_drafts r
         where r.institution_id=p_institution and r.segment_id=p_segment and lower(r.discipline)=lower(disc)
           and (r.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate'))
         order by r.updated_at desc limit 50) x),'[]'::jsonb);
 end if;

 if p_action='get' then
  select * into d from public.vertice_avalia_escola_drafts r
   where r.id::text=p_payload->>'id' and r.institution_id=p_institution and r.segment_id=p_segment
     and lower(r.discipline)=lower(disc)
     and (r.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate'));
  if not found then raise exception 'Rascunho não localizado nesta etapa e disciplina.' using errcode='P0002'; end if;
  return jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status,'snapshot',d.snapshot);
 end if;

 if p_action='duplicate' then
  select * into d from public.vertice_avalia_escola_drafts r
   where r.id::text=p_payload->>'id' and r.institution_id=p_institution and r.segment_id=p_segment
     and lower(r.discipline)=lower(disc)
     and (r.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate'));
  if not found then raise exception 'Rascunho não localizado nesta etapa e disciplina.' using errcode='P0002'; end if;
  new_title := left(btrim(d.title)||' (cópia)',250);
  snap := jsonb_set(d.snapshot,'{meta,title}',to_jsonb(new_title));
  insert into public.vertice_avalia_escola_drafts(institution_id,segment_id,discipline,title,school_year,term_period,purpose,status,question_count,snapshot,created_by,updated_by)
  values(p_institution,p_segment,disc,new_title,d.school_year,d.term_period,d.purpose,'draft',d.question_count,snap,uid,uid)
  returning * into d;
  insert into public.vertice_avalia_escola_draft_revisions(draft_id,revision,snapshot,saved_by) values(d.id,1,snap,uid);
  return jsonb_build_object('id',d.id,'revision',1,'status','draft');
 end if;

 if p_action='delete' then
  select * into d from public.vertice_avalia_escola_drafts r
   where r.id::text=p_payload->>'id' and r.institution_id=p_institution and r.segment_id=p_segment
     and lower(r.discipline)=lower(disc)
     and (r.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate'))
   for update;
  if not found then raise exception 'Rascunho não localizado nesta etapa e disciplina.' using errcode='P0002'; end if;
  if d.status<>'draft' then
   raise exception 'Somente avaliações em rascunho podem ser excluídas.' using errcode='23514';
  end if;
  delete from public.vertice_avalia_escola_draft_revisions where draft_id=d.id;
  delete from public.vertice_avalia_escola_drafts where id=d.id;
  return jsonb_build_object('id',d.id,'deleted',true);
 end if;

 if p_action not in ('create','update') then raise exception 'Ação inválida.' using errcode='22023'; end if;
 if octet_length(p_payload::text) > 1500000 then raise exception 'Caderno excede o limite de 1,5 MB de texto.' using errcode='54000'; end if;
 if jsonb_typeof(qs) is distinct from 'array' or jsonb_array_length(qs) not between 1 and 200 then
  raise exception 'Envie entre 1 e 200 questões.' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(qs) e where jsonb_typeof(e.value)<>'object'
   or coalesce(e.value->>'id','')='' or length(e.value->>'id')>80
   or lower(vertice_private.avalia_discipline(e.value->>'disciplineId')) is distinct from lower(disc)
   or coalesce(e.value->>'kind','') not in ('objetiva','discursiva')
   or length(btrim(coalesce(e.value->>'statement','')))<10) then
  raise exception 'Questões incompletas ou de outra disciplina.' using errcode='22023';
 end if;
 if (select count(distinct e.value->>'id') from jsonb_array_elements(qs) e) <> jsonb_array_length(qs) then
  raise exception 'Identificadores de questão repetidos.' using errcode='22023';
 end if;
 begin v_year := nullif(meta->>'schoolYear','')::integer; exception when others then v_year := null; end;
 v_period := meta->>'termPeriod';
 if coalesce(length(btrim(meta->>'title')),0) < 3
   or v_year is null or v_year not between 2000 and 2100
   or coalesce(v_period,'') not in ('bimestre_1','bimestre_2','bimestre_3','bimestre_4','trimestre_1','trimestre_2','trimestre_3','semestre_1','semestre_2','anual')
   or coalesce(meta->>'purpose','') not in ('diagnostica','formativa','somativa') then
  raise exception 'Informe título, ano letivo, período (bimestre/trimestre) e finalidade da avaliação.' using errcode='22023';
 end if;
 perform vertice_private.avalia_escola_check_images(p_institution,p_segment,disc,qs);

 snap := jsonb_build_object('questions',qs,'meta',meta);

 if p_action='create' then
  if (select count(*) from public.vertice_avalia_escola_drafts r where r.created_by=uid and r.created_at>now()-interval '1 day') >= 200 then
   raise exception 'Limite diário de novos cadernos atingido.' using errcode='54000';
  end if;
  insert into public.vertice_avalia_escola_drafts(institution_id,segment_id,discipline,title,school_year,term_period,purpose,question_count,snapshot,created_by,updated_by)
  values(p_institution,p_segment,disc,left(btrim(meta->>'title'),250),v_year,v_period,meta->>'purpose',
         jsonb_array_length(qs),snap,uid,uid)
  returning * into d;
 else
  expected := nullif(p_payload->>'expectedRevision','')::integer;
  select * into d from public.vertice_avalia_escola_drafts r
   where r.id::text=p_payload->>'id' and r.institution_id=p_institution and r.segment_id=p_segment
     and lower(r.discipline)=lower(disc) and r.created_by=uid
   for update;
  if not found then raise exception 'Rascunho não localizado ou de outra autoria.' using errcode='P0002'; end if;
  if d.status<>'draft' then raise exception 'Somente rascunhos podem ser alterados.' using errcode='23514'; end if;
  if expected is null or expected<>d.revision then
   raise exception 'Este caderno foi alterado em outra sessão (versão atual %). Reabra antes de salvar.', d.revision using errcode='40001';
  end if;
  update public.vertice_avalia_escola_drafts set title=left(btrim(meta->>'title'),250),school_year=v_year,
   term_period=v_period,purpose=meta->>'purpose',question_count=jsonb_array_length(qs),snapshot=snap,
   revision=d.revision+1,updated_by=uid,updated_at=now()
  where id=d.id returning * into d;
 end if;
 insert into public.vertice_avalia_escola_draft_revisions(draft_id,revision,snapshot,saved_by) values(d.id,d.revision,snap,uid);
 return jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status);
end $$;

-- Auditoria da exclusão (mesmo padrão do superior, migração 20261130122800).
create trigger avalia_escola_drafts_delete_audit
after delete on public.vertice_avalia_escola_drafts
for each row execute function vertice_private.audit_change();

-- Lista de cadernos da escola com filtros (tela "Minhas avaliações") ---------
create function public.vertice_avalia_escola_drafts_list(p_institution uuid,p_payload jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 f_segment uuid; f_disc text; f_status text; f_year integer; f_period text; f_mine boolean := false;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Avalia 360° Escolar restrito à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;
 if coalesce(p_payload->>'segmentId','')<>'' then
  begin f_segment := (p_payload->>'segmentId')::uuid;
  exception when others then raise exception 'Etapa inválida.' using errcode='22023'; end;
 end if;
 f_disc := vertice_private.avalia_discipline(p_payload->>'discipline');
 f_status := p_payload->>'status';
 if f_status is not null and f_status not in ('draft','submitted','validated','archived') then
  raise exception 'Situação inválida.' using errcode='22023';
 end if;
 if p_payload ? 'schoolYear' and coalesce(p_payload->>'schoolYear','')<>'' then
  begin f_year := (p_payload->>'schoolYear')::integer;
  exception when others then raise exception 'Ano letivo inválido.' using errcode='22023'; end;
  if f_year not between 2000 and 2100 then raise exception 'Ano letivo inválido.' using errcode='22023'; end if;
 end if;
 f_period := p_payload->>'termPeriod';
 if f_period is not null and f_period not in ('bimestre_1','bimestre_2','bimestre_3','bimestre_4','trimestre_1','trimestre_2','trimestre_3','semestre_1','semestre_2','anual') then
  raise exception 'Período inválido.' using errcode='22023';
 end if;
 if p_payload ? 'mineOnly' then
  if jsonb_typeof(p_payload->'mineOnly')='boolean' then f_mine := (p_payload->>'mineOnly')::boolean;
  else raise exception 'Filtro de autoria inválido.' using errcode='22023'; end if;
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'revision',x.revision,'status',x.status,'title',x.title,
     'segmentId',x.segment_id,'discipline',x.discipline,'schoolYear',x.school_year,'termPeriod',x.term_period,
     'purpose',x.purpose,'questionCount',x.question_count,'createdBy',x.created_by,'mine',x.created_by=uid,
     'updatedAt',x.updated_at) order by x.updated_at desc)
  from (select * from public.vertice_avalia_escola_drafts r
        where r.institution_id=p_institution
          and (f_segment is null or r.segment_id=f_segment)
          and (f_disc is null or lower(r.discipline)=lower(f_disc))
          and (f_status is null or r.status=f_status)
          and (f_year is null or r.school_year=f_year)
          and (f_period is null or r.term_period=f_period)
          and (case when f_mine then r.created_by=uid
                    else r.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate') end)
        order by r.updated_at desc limit 200) x),'[]'::jsonb);
end $$;
revoke all on function public.vertice_avalia_escola_drafts_list(uuid,jsonb) from public,anon;
grant execute on function public.vertice_avalia_escola_drafts_list(uuid,jsonb) to authenticated;

-- RPC do Banco de Questões: save | list | set_status ------------------------
create or replace function public.vertice_avalia_escola_bank(p_institution uuid,p_segment uuid,p_discipline text,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); disc text := vertice_private.avalia_discipline(p_discipline);
 rec jsonb := p_payload->'record'; q jsonb := rec->'question'; bid uuid; saved public.vertice_avalia_escola_bank;
 skill jsonb := rec->'skill'; v_code text; v_title text; v_key text; v_status text;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Banco de Questões Escolar restrito à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if not exists(select 1 from public.vertice_school_segments s where s.id=p_segment and s.institution_id=p_institution) then
  raise exception 'Etapa não pertence a esta escola.' using errcode='22023';
 end if;
 if disc is null or length(disc)>200 then raise exception 'Informe a disciplina.' using errcode='22023'; end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(x.rec order by x.created_at desc) from (
   select b.record || jsonb_build_object('bankId',b.id,'revision',b.revision,'status',b.status,
     'institutionId',b.institution_id,'segmentId',b.segment_id,'discipline',b.discipline,'createdAt',b.created_at) as rec, b.created_at
   from public.vertice_avalia_escola_bank b
   where b.institution_id=p_institution and b.segment_id=p_segment and lower(b.discipline)=lower(disc)
   order by b.created_at desc limit 500) x),'[]'::jsonb);
 end if;
 if p_action='set_status' then
  if not vertice_private.avalia_escola_access(p_institution,'validate') then
   raise exception 'Curadoria do Banco de Questões restrita à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
  end if;
  v_status := p_payload->>'status';
  if coalesce(v_status,'') not in ('rascunho','em_curadoria','validada') then
   raise exception 'Situação de curadoria inválida.' using errcode='22023';
  end if;
  begin bid := (p_payload->>'bankId')::uuid; exception when others then raise exception 'Identificador do banco inválido.' using errcode='22023'; end;
  update public.vertice_avalia_escola_bank b set status=v_status
   where b.id=bid and b.institution_id=p_institution and b.segment_id=p_segment and lower(b.discipline)=lower(disc)
  returning * into saved;
  if not found then raise exception 'Questão não localizada no banco desta etapa e disciplina.' using errcode='P0002'; end if;
  return saved.record || jsonb_build_object('bankId',saved.id,'revision',saved.revision,'status',saved.status,
   'institutionId',saved.institution_id,'segmentId',saved.segment_id,'discipline',saved.discipline,'createdAt',saved.created_at);
 end if;
 if p_action<>'save' then raise exception 'Ação inválida.' using errcode='22023'; end if;
 if jsonb_typeof(rec) is distinct from 'object' or jsonb_typeof(q) is distinct from 'object'
   or octet_length(rec::text) > 200000 then
  raise exception 'Registro do banco inválido.' using errcode='22023';
 end if;
 begin bid := (rec->>'bankId')::uuid; exception when others then raise exception 'Identificador do banco inválido.' using errcode='22023'; end;
 if coalesce(q->>'kind','') not in ('objetiva','discursiva') or length(btrim(coalesce(q->>'statement','')))<10
   or jsonb_typeof(q->'images') is distinct from 'array' or jsonb_array_length(q->'images')<>0 then
  raise exception 'Questão incompleta ou com imagem (imagens não são arquivadas no banco).' using errcode='22023';
 end if;
 if skill is not null then
  if jsonb_typeof(skill) is distinct from 'object' then raise exception 'Habilidade inválida.' using errcode='22023'; end if;
  v_code := vertice_private.avalia_discipline(skill->>'code');
  v_title := vertice_private.avalia_discipline(skill->>'title');
  if v_code is null or length(v_code)>40 or v_title is null or length(v_title)>200 then
   raise exception 'Informe código e título da habilidade (BNCC).' using errcode='22023';
  end if;
  v_key := 'hab:'||v_code||'|'||v_title;
 end if;
 if (select count(*) from public.vertice_avalia_escola_bank b where b.created_by=uid and b.created_at>now()-interval '1 day') >= 500 then
  raise exception 'Limite diário do Banco de Questões atingido.' using errcode='54000';
 end if;
 insert into public.vertice_avalia_escola_bank(id,institution_id,segment_id,discipline,record,created_by)
 values(bid,p_institution,p_segment,disc,
  jsonb_build_object('question',q,'indexLabels',coalesce(rec->'indexLabels','[]'::jsonb)) ||
  case when skill is not null then jsonb_build_object('skill',jsonb_build_object('code',v_code,'title',v_title),'skillKey',v_key) else '{}'::jsonb end ||
  case when rec ? 'sourceAssessmentId' then jsonb_build_object('sourceAssessmentId',rec->'sourceAssessmentId') else '{}'::jsonb end,
  uid)
 on conflict (id) do nothing returning * into saved;
 if saved.id is null then raise exception 'Identificador já utilizado no Banco de Questões.' using errcode='23505'; end if;
 return saved.record || jsonb_build_object('bankId',saved.id,'revision',saved.revision,'status',saved.status,
  'institutionId',saved.institution_id,'segmentId',saved.segment_id,'discipline',saved.discipline,'createdAt',saved.created_at);
end $$;

-- Preparação do upload de imagem (chamada pelo serviço com o JWT do usuário) -
create function public.vertice_avalia_escola_media_prepare(p_institution uuid,p_segment uuid,p_discipline text,p_question text,
 p_sha256 text,p_mime text,p_size integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid(); disc text := vertice_private.avalia_discipline(p_discipline); mid uuid := gen_random_uuid(); p text;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Envio de imagem restrito à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if not exists(select 1 from public.vertice_school_segments s where s.id=p_segment and s.institution_id=p_institution) then
  raise exception 'Etapa não pertence a esta escola.' using errcode='22023';
 end if;
 if disc is null or coalesce(p_question,'')='' then raise exception 'Escopo da imagem incompleto.' using errcode='22023'; end if;
 if p_mime not in ('image/png','image/jpeg','image/webp') or p_size is null or p_size<1 or p_size>10485760
   or coalesce(p_sha256,'') !~ '^[0-9a-f]{64}$' then
  raise exception 'Imagem inválida.' using errcode='22023';
 end if;
 if (select count(*) from public.vertice_avalia_escola_media m where m.created_by=uid and m.created_at>now()-interval '1 day') >= 300 then
  raise exception 'Limite diário de imagens atingido.' using errcode='54000';
 end if;
 p := p_institution::text||'/'||p_segment::text||'/'||mid::text||case p_mime when 'image/png' then '.png' when 'image/jpeg' then '.jpg' else '.webp' end;
 insert into public.vertice_avalia_escola_media(id,institution_id,segment_id,discipline,question_id,path,sha256,mime,size_bytes,created_by)
 values(mid,p_institution,p_segment,disc,left(p_question,80),p,lower(p_sha256),p_mime,p_size,uid);
 return jsonb_build_object('imageId',mid,'path',p);
end $$;
revoke all on function public.vertice_avalia_escola_media_prepare(uuid,uuid,text,text,text,text,integer) from public,anon;
grant execute on function public.vertice_avalia_escola_media_prepare(uuid,uuid,text,text,text,text,integer) to authenticated;

-- Leitura das imagens de um caderno salvo, para reabrir em edição ------------
create function public.vertice_avalia_escola_draft_media(p_institution uuid,p_segment uuid,p_discipline text,p_draft uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid := auth.uid(); d public.vertice_avalia_escola_drafts;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Imagens restritas à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 select * into d from public.vertice_avalia_escola_drafts r
  where r.id=p_draft and r.institution_id=p_institution and r.segment_id=p_segment
    and lower(r.discipline)=lower(vertice_private.avalia_discipline(p_discipline))
    and (r.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate'));
 if not found then raise exception 'Rascunho não localizado nesta etapa e disciplina.' using errcode='P0002'; end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object('questionId',q.value->>'id','imageId',m.id,'path',m.path,
    'sha256',m.sha256,'mime',m.mime,'sizeBytes',m.size_bytes) order by q.ordinality, i.ordinality)
  from jsonb_array_elements(d.snapshot->'questions') with ordinality q
  cross join lateral jsonb_array_elements(coalesce(q.value->'images','[]'::jsonb)) with ordinality i
  join public.vertice_avalia_escola_media m on m.id::text=i.value->>'imageId' and m.path=i.value->>'path'
   and m.status='confirmed' and m.institution_id=d.institution_id and m.segment_id=d.segment_id
   and m.question_id=q.value->>'id'),'[]'::jsonb);
end $$;
revoke all on function public.vertice_avalia_escola_draft_media(uuid,uuid,text,uuid) from public,anon;
grant execute on function public.vertice_avalia_escola_draft_media(uuid,uuid,text,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
