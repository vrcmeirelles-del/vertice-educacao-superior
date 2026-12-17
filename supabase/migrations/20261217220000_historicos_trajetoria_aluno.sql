-- Matrizes e Integralização 360° — históricos em PDF e trajetória do aluno.
-- Tabelas em vertice_private, acesso só pela RPC vertice_student_transcripts
-- (security definer, MFA/papel/escopo de curso via member_role). Dados do aluno
-- ficam no escopo da instituição; nada de nome/matrícula em logs da função.
-- Regra de Virgilio: casamento lógico automático com auditoria e reversível;
-- divergente vira pendência de validação humana com evidência. Propostas de
-- enriquecimento da matriz (código/CH vindos de históricos) nascem pendentes.
-- Aplicação manual na Supabase após o merge, registrando a versão (MIGRACOES.md).
-- Idempotente.
begin;
do $$ begin
 if to_regnamespace('vertice_private') is null then raise exception 'Pré-requisito ausente: vertice_private.'; end if;
 if to_regclass('vertice_private.vertice_curricular_matrices') is null then
  raise exception 'Pré-requisito ausente: matrizes (20261217190000).'; end if;
 if to_regprocedure('vertice_private.member_role(uuid)') is null then
  raise exception 'Pré-requisito ausente: member_role(uuid).'; end if;
end $$;

create table if not exists vertice_private.vertice_student_transcripts (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 course_id uuid not null references public.vertice_courses(id),
 matrix_id uuid not null references vertice_private.vertice_curricular_matrices(id),
 matrix_version integer not null,
 student_name text not null check (length(btrim(student_name)) between 1 and 200),
 enrollment text not null check (length(btrim(enrollment)) between 1 and 60),
 entry_semester text check (entry_semester is null or entry_semester ~ '^\d{4}/[12]$'),
 entry_mode text,
 declared_completed_hours integer check (declared_completed_hours is null or declared_completed_hours >= 0),
 source_filename text, source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
 created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique (institution_id, enrollment, matrix_id)
);
create table if not exists vertice_private.vertice_student_transcript_entries (
 id uuid primary key default gen_random_uuid(),
 transcript_id uuid not null references vertice_private.vertice_student_transcripts(id) on delete cascade,
 period smallint not null check (period between 1 and 12),
 semester text not null check (semester ~ '^\d{4}/[12]$'),
 code text not null, name text not null, name_norm text not null,
 hours integer not null check (hours >= 0),
 grade numeric(4,2) check (grade is null or (grade >= 0 and grade <= 10)),
 situation text not null check (situation in ('AD','AF','RF','RN','AC','EQ','TR','DP','CU','OU')),
 raw_line text not null,
 match_status text not null default 'pendencia' check (match_status in ('automatico','pendencia','validado','rejeitado','revertido')),
 component_id uuid references vertice_private.vertice_curricular_components(id) on delete set null,
 match_rule text not null default 'divergente',
 evidence text not null default '',
 decided_by uuid, decided_at timestamptz, justification text,
 created_at timestamptz not null default now()
);
create table if not exists vertice_private.vertice_matrix_enrichment_proposals (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null, matrix_id uuid not null references vertice_private.vertice_curricular_matrices(id),
 component_id uuid references vertice_private.vertice_curricular_components(id) on delete set null,
 field text not null check (field in ('code','hours')),
 current_value text, proposed_value text not null, evidence text not null,
 status text not null default 'pendente' check (status in ('pendente','aceita','rejeitada')),
 created_at timestamptz not null default now(),
 unique (matrix_id, component_id, field, proposed_value)
);
create table if not exists vertice_private.vertice_student_transcript_audit (
 id uuid primary key default gen_random_uuid(),
 transcript_id uuid not null references vertice_private.vertice_student_transcripts(id) on delete cascade,
 entry_id uuid, action text not null, actor_id uuid,
 details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index if not exists vertice_student_transcripts_inst on vertice_private.vertice_student_transcripts(institution_id, course_id);
create index if not exists vertice_student_entries_transcript on vertice_private.vertice_student_transcript_entries(transcript_id, match_status);
alter table vertice_private.vertice_student_transcripts enable row level security;
alter table vertice_private.vertice_student_transcript_entries enable row level security;
alter table vertice_private.vertice_matrix_enrichment_proposals enable row level security;
alter table vertice_private.vertice_student_transcript_audit enable row level security;
revoke all on vertice_private.vertice_student_transcripts, vertice_private.vertice_student_transcript_entries,
 vertice_private.vertice_matrix_enrichment_proposals, vertice_private.vertice_student_transcript_audit
 from public, anon, authenticated;

create or replace function public.vertice_student_transcripts(p_institution uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); v_role text;
 v_write constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','coordenador','nde'];
 v_read constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa','coordenador','nde'];
 m vertice_private.vertice_curricular_matrices;
 t vertice_private.vertice_student_transcripts;
 e jsonb; v_entry uuid; v_comp uuid; v_auto int:=0; v_pend int:=0; v_prop int:=0; v_matches int; v_target uuid;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if p_action not in ('list','get','import_confirm','decide_pendency','revert_match') then
  raise exception 'Operação inválida.' using errcode='22023'; end if;
 if p_action in ('list','get') and not (v_role = any(v_read)) then
  raise exception 'Seu perfil não acessa históricos de alunos.' using errcode='42501'; end if;
 if p_action not in ('list','get') and not (v_role = any(v_write)) then
  raise exception 'Históricos são importados pela gestão, coordenação ou NDE.' using errcode='42501'; end if;

 if p_action='list' then
  return jsonb_build_object('canWrite', v_role=any(v_write), 'transcripts', coalesce((
   select jsonb_agg(jsonb_build_object('id',x.id,'matrixId',x.matrix_id,'courseId',x.course_id,
     'courseName',c.name,'matrixLabel',mm.label,'matrixVersion',x.matrix_version,
     'studentName',x.student_name,'enrollment',x.enrollment,'entrySemester',x.entry_semester,
     'entryMode',x.entry_mode,'declaredCompletedHours',x.declared_completed_hours,
     'entryCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=x.id),
     'pendingCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=x.id and en.match_status='pendencia'),
     'createdAt',x.created_at) order by x.created_at desc)
   from vertice_private.vertice_student_transcripts x
   join public.vertice_courses c on c.id=x.course_id
   join vertice_private.vertice_curricular_matrices mm on mm.id=x.matrix_id
   where x.institution_id=p_institution
     and (v_role not in ('coordenador','nde') or exists(select 1 from public.vertice_learning_staff_scope s
       where s.user_id=uid and s.institution_id=p_institution and s.course_id=x.course_id and s.active))
  ),'[]'::jsonb));
 end if;

 if p_action='import_confirm' then
  select * into m from vertice_private.vertice_curricular_matrices
   where id=(p_payload->>'matrixId')::uuid and institution_id=p_institution;
  if not found then raise exception 'Matriz não encontrada nesta instituição.' using errcode='42501'; end if;
  if m.status<>'published' then raise exception 'Vincule o aluno a uma matriz publicada.' using errcode='22023'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=m.course_id and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;
  if jsonb_typeof(p_payload->'entries')<>'array' or jsonb_array_length(p_payload->'entries')=0 then
   raise exception 'Histórico sem disciplinas para confirmar.' using errcode='22023'; end if;
  insert into vertice_private.vertice_student_transcripts(institution_id,course_id,matrix_id,matrix_version,
    student_name,enrollment,entry_semester,entry_mode,declared_completed_hours,source_filename,source_sha256,created_by)
  values(p_institution,m.course_id,m.id,m.version,btrim(p_payload->>'studentName'),btrim(p_payload->>'enrollment'),
    nullif(p_payload->>'entrySemester',''),nullif(p_payload->>'entryMode',''),
    nullif(p_payload->>'declaredCompletedHours','')::int,nullif(p_payload->>'sourceFilename',''),
    nullif(p_payload->>'sourceSha256',''),uid)
  on conflict (institution_id,enrollment,matrix_id) do update set student_name=excluded.student_name,
    entry_semester=excluded.entry_semester, entry_mode=excluded.entry_mode,
    declared_completed_hours=excluded.declared_completed_hours, source_filename=excluded.source_filename,
    source_sha256=excluded.source_sha256, updated_at=now()
  returning * into t;
  delete from vertice_private.vertice_student_transcript_entries where transcript_id=t.id;
  for e in select * from jsonb_array_elements(p_payload->'entries') loop
   -- casamento lógico: código exato único, senão nome normalizado + mesma CH único
   select count(*), (array_agg(k.id))[1] into v_matches, v_target
     from vertice_private.vertice_curricular_components k
     where k.matrix_id=m.id and upper(btrim(k.code))=upper(btrim(e->>'code'));
   if v_matches=1 then
    insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,name_norm,hours,grade,situation,raw_line,match_status,component_id,match_rule,evidence)
    values(t.id,(e->>'period')::int,e->>'semester',upper(btrim(e->>'code')),e->>'name',
      lower(regexp_replace(e->>'name','[^a-zA-Z0-9]+',' ','g')),(e->>'hours')::int,
      nullif(e->>'grade','')::numeric,e->>'situation',e->>'rawLine','automatico',v_target,'codigo_exato',
      'Código exato na matriz publicada.') returning id into v_entry;
    v_auto:=v_auto+1;
    -- enriquecimento: CH do histórico diverge da matriz casada por código
    insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
    select p_institution,m.id,k.id,'hours',k.hours_total::text,(e->>'hours'), 'Histórico informa CH divergente para o mesmo código.'
      from vertice_private.vertice_curricular_components k where k.id=v_target and k.hours_total<>(e->>'hours')::int
    on conflict do nothing;
    if found then v_prop:=v_prop+1; end if;
   else
    select count(*), (array_agg(k.id))[1] into v_matches, v_target
      from vertice_private.vertice_curricular_components k
      where k.matrix_id=m.id and k.hours_total=(e->>'hours')::int
        and k.name_norm = lower(regexp_replace(
          translate(e->>'name','áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ','aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),
          '[^a-zA-Z0-9]+',' ','g'));
    if v_matches=1 then
     insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,name_norm,hours,grade,situation,raw_line,match_status,component_id,match_rule,evidence)
     values(t.id,(e->>'period')::int,e->>'semester',upper(btrim(e->>'code')),e->>'name',
       lower(regexp_replace(e->>'name','[^a-zA-Z0-9]+',' ','g')),(e->>'hours')::int,
       nullif(e->>'grade','')::numeric,e->>'situation',e->>'rawLine','automatico',v_target,'nome_ch',
       'Nome exato e mesma CH, candidato único.') returning id into v_entry;
     v_auto:=v_auto+1;
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,m.id,k.id,'code',k.code,upper(btrim(e->>'code')),'Histórico informa código oficial divergente do código da grade.'
       from vertice_private.vertice_curricular_components k where k.id=v_target and upper(k.code)<>upper(btrim(e->>'code'))
     on conflict do nothing;
     if found then v_prop:=v_prop+1; end if;
    else
     insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,name_norm,hours,grade,situation,raw_line,match_status,match_rule,evidence)
     values(t.id,(e->>'period')::int,e->>'semester',upper(btrim(e->>'code')),e->>'name',
       lower(regexp_replace(e->>'name','[^a-zA-Z0-9]+',' ','g')),(e->>'hours')::int,
       nullif(e->>'grade','')::numeric,e->>'situation',e->>'rawLine','pendencia','divergente',
       'Sem candidato único por código nem por nome+CH: validação humana necessária.') returning id into v_entry;
     v_pend:=v_pend+1;
    end if;
   end if;
   insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
   values(t.id,v_entry,'match',uid,jsonb_build_object('automatic',v_matches=1));
  end loop;
  insert into vertice_private.vertice_student_transcript_audit(transcript_id,action,actor_id,details)
  values(t.id,'import_confirm',uid,jsonb_build_object('automatic',v_auto,'pending',v_pend,'proposals',v_prop));
  return jsonb_build_object('transcriptId',t.id,'automatic',v_auto,'pending',v_pend,'proposals',v_prop);
 end if;

 -- get / decide / revert precisam do histórico no escopo
 select x.* into t from vertice_private.vertice_student_transcripts x
  where x.institution_id=p_institution and (
    x.id=nullif(p_payload->>'transcriptId','')::uuid
    or x.id=(select en.transcript_id from vertice_private.vertice_student_transcript_entries en
             where en.id=nullif(p_payload->>'entryId','')::uuid));
 if not found then raise exception 'Histórico não encontrado nesta instituição.' using errcode='42501'; end if;
 if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
     where s.user_id=uid and s.institution_id=p_institution and s.course_id=t.course_id and s.active) then
  raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;

 if p_action='decide_pendency' then
  if length(btrim(coalesce(p_payload->>'justification','')))<10 then
   raise exception 'Fundamento da decisão é obrigatório (mín. 10 caracteres).' using errcode='22023'; end if;
  v_comp := nullif(p_payload->>'componentId','')::uuid;
  if v_comp is not null and not exists(select 1 from vertice_private.vertice_curricular_components k
      where k.id=v_comp and k.matrix_id=t.matrix_id) then
   raise exception 'Componente não pertence à matriz do histórico.' using errcode='22023'; end if;
  update vertice_private.vertice_student_transcript_entries
   set match_status=case when v_comp is null then 'rejeitado' else 'validado' end,
       component_id=v_comp, decided_by=uid, decided_at=now(), justification=p_payload->>'justification'
   where id=(p_payload->>'entryId')::uuid and transcript_id=t.id and match_status='pendencia';
  if not found then raise exception 'Pendência não encontrada ou já decidida.' using errcode='22023'; end if;
  insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
  values(t.id,(p_payload->>'entryId')::uuid,'decide_pendency',uid,jsonb_build_object('linked',v_comp is not null));
  return jsonb_build_object('ok',true);
 end if;
 if p_action='revert_match' then
  if length(btrim(coalesce(p_payload->>'justification','')))<10 then
   raise exception 'Fundamento da reversão é obrigatório (mín. 10 caracteres).' using errcode='22023'; end if;
  update vertice_private.vertice_student_transcript_entries
   set match_status='pendencia', component_id=null, decided_by=uid, decided_at=now(),
       justification=p_payload->>'justification', evidence='Casamento revertido: aguarda validação humana.'
   where id=(p_payload->>'entryId')::uuid and transcript_id=t.id and match_status in ('automatico','validado');
  if not found then raise exception 'Casamento não encontrado para reverter.' using errcode='22023'; end if;
  insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
  values(t.id,(p_payload->>'entryId')::uuid,'revert_match',uid,'{}'::jsonb);
  return jsonb_build_object('ok',true);
 end if;

 -- get: histórico + linhas + componentes da versão vinculada + propostas + auditoria
 return jsonb_build_object('canWrite', v_role=any(v_write),
  'transcript', jsonb_build_object('id',t.id,'matrixId',t.matrix_id,'courseId',t.course_id,
    'courseName',(select c.name from public.vertice_courses c where c.id=t.course_id),
    'matrixLabel',(select mm.label from vertice_private.vertice_curricular_matrices mm where mm.id=t.matrix_id),
    'matrixVersion',t.matrix_version,'studentName',t.student_name,'enrollment',t.enrollment,
    'entrySemester',t.entry_semester,'entryMode',t.entry_mode,'declaredCompletedHours',t.declared_completed_hours,
    'entryCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=t.id),
    'pendingCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=t.id and en.match_status='pendencia'),
    'createdAt',t.created_at),
  'entries', coalesce((select jsonb_agg(jsonb_build_object('id',en.id,'period',en.period,'semester',en.semester,
      'code',en.code,'name',en.name,'hours',en.hours,'grade',en.grade,'situation',en.situation,'rawLine',en.raw_line,
      'matchStatus',en.match_status,'componentId',en.component_id,
      'componentCode',(select k.code from vertice_private.vertice_curricular_components k where k.id=en.component_id),
      'matchRule',en.match_rule,'evidence',en.evidence,'decidedBy',en.decided_by) order by en.semester,en.period,en.code)
    from vertice_private.vertice_student_transcript_entries en where en.transcript_id=t.id),'[]'::jsonb),
  'components', coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'code',k.code,'name',k.name,'period',k.period,
      'kind',k.kind,'hoursTotal',k.hours_total,'repeatable',k.repeatable,
      'prerequisites',coalesce((select jsonb_agg(jsonb_build_object('rawText',pr.raw_text,
        'prerequisiteCode',(select t2.code from vertice_private.vertice_curricular_components t2 where t2.id=pr.prerequisite_component_id)))
        from vertice_private.vertice_curricular_prerequisites pr where pr.component_id=k.id),'[]'::jsonb))
      order by k.period,k.sort_order)
    from vertice_private.vertice_curricular_components k where k.matrix_id=t.matrix_id),'[]'::jsonb),
  'enrichmentProposals', coalesce((select jsonb_agg(jsonb_build_object('id',pr.id,
      'componentCode',(select k.code from vertice_private.vertice_curricular_components k where k.id=pr.component_id),
      'field',pr.field,'currentValue',pr.current_value,'proposedValue',pr.proposed_value,
      'evidence',pr.evidence,'status',pr.status) order by pr.created_at)
    from vertice_private.vertice_matrix_enrichment_proposals pr where pr.matrix_id=t.matrix_id),'[]'::jsonb),
  'auditEvents', coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'action',a.action,'details',a.details,
      'createdAt',a.created_at) order by a.created_at desc)
    from (select * from vertice_private.vertice_student_transcript_audit where transcript_id=t.id order by created_at desc limit 100) a),'[]'::jsonb));
end $$;
revoke all on function public.vertice_student_transcripts(uuid,text,jsonb) from public, anon;
grant execute on function public.vertice_student_transcripts(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
