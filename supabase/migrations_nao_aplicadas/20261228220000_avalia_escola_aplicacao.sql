-- Avalia 360° Escolar — Etapa 2 (validação e aplicação): pareceres da
-- coordenação pedagógica, aplicações por turma escolar, folhas corrigidas no
-- servidor e cadernos emitidos com QR registrado.
-- Decisões aprovadas (proposta vertice-escolas-avalia360, 2026-12-28):
-- tabelas/RPCs próprias do escolar sem tocar no superior; validação pela
-- coordenação pedagógica (quem elaborou não valida o próprio caderno);
-- roster da v1 por planilha (nome + matrícula opcional), com a turma escolar
-- (vertice_school_classes) como âncora da aplicação; um só motor de
-- cadernos com QR na escola — o deste módulo.
-- Acesso exclusivamente por RPC; nenhuma tabela é legível diretamente.
-- A leitura automática das marcações (OMR) usa as regras puras do cliente;
-- a calibração com cartões reais é etapa própria, fora desta migração.
begin;

-- Pareceres da coordenação pedagógica --------------------------------------
create table public.vertice_avalia_escola_reviews (
 id uuid primary key default gen_random_uuid(),
 draft_id uuid not null references public.vertice_avalia_escola_drafts(id) on delete restrict,
 institution_id uuid not null references public.vertice_institutions(id) on delete restrict,
 segment_id uuid not null references public.vertice_school_segments(id) on delete restrict,
 revision integer not null,
 action text not null check (action in ('submitted','validated','returned')),
 actor uuid not null references auth.users(id) on delete restrict,
 justification text check (justification is null or length(justification) <= 4000),
 reasons text[] not null default '{}' check (reasons <@ array['enunciado','alternativas','gabarito','rubrica',
   'alinhamento_curricular','nivel_dificuldade','acessibilidade','direitos_imagem','outro']::text[]),
 checklist jsonb,
 created_at timestamptz not null default now(),
 constraint avalia_escola_review_justified check (action='submitted' or length(btrim(coalesce(justification,''))) >= 10),
 constraint avalia_escola_review_reasons check (action<>'returned' or cardinality(reasons) >= 1)
);
create index vertice_avalia_escola_reviews_draft on public.vertice_avalia_escola_reviews(draft_id, created_at);
create index vertice_avalia_escola_reviews_school on public.vertice_avalia_escola_reviews(institution_id, segment_id, created_at desc);
alter table public.vertice_avalia_escola_reviews enable row level security;
revoke all on public.vertice_avalia_escola_reviews from public, anon, authenticated;
create trigger avalia_escola_reviews_audit after insert on public.vertice_avalia_escola_reviews for each row execute function vertice_private.audit_change();
comment on table public.vertice_avalia_escola_reviews is 'Pareceres da coordenação pedagógica sobre cadernos do Avalia 360° Escolar. Registro imutável, com versão avaliada.';

-- Bloqueios estruturais do checklist escolar (espelham as regras de
-- gravidade "bloqueio" do checklist do cliente, com o vocabulário da escola:
-- discursiva aceita rubrica em texto OU em critérios; somativa exige
-- habilidade BNCC vinculada, como no checklist escolar do cliente).
create function vertice_private.avalia_escola_blocking_issues(p_snapshot jsonb, p_purpose text) returns text[]
language sql immutable set search_path='' as $$
 select coalesce(array_agg(distinct issue order by issue),'{}') from (
  select 'Q'||q.ord||':'||x.issue as issue
  from jsonb_array_elements(coalesce(p_snapshot->'questions','[]'::jsonb)) with ordinality q(v,ord)
  cross join lateral (values
   (case when length(btrim(coalesce(q.v->>'statement','')))<10 then 'ENUNCIADO_CURTO' end),
   (case when coalesce((q.v->>'points')::numeric,0)<=0 then 'PONTUACAO_INVALIDA' end),
   (case when q.v->>'kind'='objetiva' and (jsonb_array_length(coalesce(q.v->'options','[]'::jsonb))<2
      or exists(select 1 from jsonb_array_elements(q.v->'options') o where btrim(coalesce(o->>'text',''))=''))
     then 'ALTERNATIVA_VAZIA' end),
   (case when q.v->>'kind'='objetiva' and not exists(select 1 from jsonb_array_elements(coalesce(q.v->'options','[]'::jsonb)) o
      where o->>'id'=q.v->>'correctOptionId') then 'SEM_GABARITO' end),
   (case when q.v->>'kind'='objetiva' and btrim(coalesce(q.v->>'answerJustification',''))='' then 'SEM_JUSTIFICATIVA' end),
   (case when q.v->>'kind'='objetiva' and (select count(*)<>count(distinct lower(regexp_replace(btrim(o->>'text'),'\s+',' ','g')))
      from jsonb_array_elements(coalesce(q.v->'options','[]'::jsonb)) o where btrim(coalesce(o->>'text',''))<>'') then 'ALTERNATIVA_DUPLICADA' end),
   (case when q.v->>'kind'='discursiva' and btrim(coalesce(q.v->>'rubric',''))=''
      and jsonb_array_length(coalesce(q.v->'rubricCriteria','[]'::jsonb))=0 then 'SEM_RUBRICA' end),
   (case when q.v->>'kind'='discursiva' and exists(select 1 from jsonb_array_elements(coalesce(q.v->'rubricCriteria','[]'::jsonb)) c
      where btrim(coalesce(c->>'label',''))='' or coalesce((c->>'points')::numeric,0)<=0) then 'RUBRICA_CRITERIO' end),
   (case when q.v->>'kind'='discursiva' and jsonb_array_length(coalesce(q.v->'rubricCriteria','[]'::jsonb))>0
      and abs((select coalesce(sum((c->>'points')::numeric),0) from jsonb_array_elements(q.v->'rubricCriteria') c)
              - coalesce((q.v->>'points')::numeric,0))>0.001 then 'RUBRICA_SOMA' end),
   (case when q.v->>'kind'='discursiva' and btrim(coalesce(q.v->>'expectedAnswer',''))='' then 'SEM_PADRAO_RESPOSTA' end),
   (case when p_purpose='somativa' and coalesce(q.v->>'skillKey','')='' then 'SOMATIVA_SEM_HABILIDADE' end),
   (case when exists(select 1 from jsonb_array_elements(coalesce(q.v->'images','[]'::jsonb)) im
      where btrim(coalesce(im->>'altText',''))='') then 'IMAGEM_SEM_DESCRICAO' end),
   (case when exists(select 1 from jsonb_array_elements(coalesce(q.v->'images','[]'::jsonb)) im
      where coalesce(im->>'rightsStatus','') not in ('autoral','licenciado','uso_autorizado')) then 'IMAGEM_SEM_DIREITO' end)
  ) as x(issue)
  where x.issue is not null
 ) s
$$;
revoke all on function vertice_private.avalia_escola_blocking_issues(jsonb,text) from public,anon,authenticated;

-- RPC de validação: queue | indicators | history | submit | validate | return
create function public.vertice_avalia_escola_review(p_institution uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 d public.vertice_avalia_escola_drafts;
 validator boolean;
 blocking text[];
 expected integer;
 v_reasons text[];
 just text := nullif(btrim(coalesce(p_payload->>'justification','')),'');
 f_segment uuid; f_disc text;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Validação restrita à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;
 validator := vertice_private.avalia_escola_access(p_institution,'validate');

 if p_payload->>'action'='queue' then
  if not validator then raise exception 'Fila de validação restrita à direção e à coordenação pedagógica.' using errcode='42501'; end if;
  if coalesce(p_payload->>'segmentId','')<>'' then
   begin f_segment := (p_payload->>'segmentId')::uuid;
   exception when others then raise exception 'Etapa inválida.' using errcode='22023'; end;
  end if;
  f_disc := vertice_private.avalia_discipline(p_payload->>'discipline');
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'revision',r.revision,'title',r.title,
    'segmentId',r.segment_id,'discipline',r.discipline,'schoolYear',r.school_year,'termPeriod',r.term_period,
    'purpose',r.purpose,'questionCount',r.question_count,'mine',r.created_by=uid,
    'submittedAt',(select max(v.created_at) from public.vertice_avalia_escola_reviews v where v.draft_id=r.id and v.action='submitted'))
    order by r.updated_at)
   from public.vertice_avalia_escola_drafts r
   where r.institution_id=p_institution and r.status='submitted'
     and (f_segment is null or r.segment_id=f_segment)
     and (f_disc is null or lower(r.discipline)=lower(f_disc))),'[]'::jsonb);
 end if;

 if p_payload->>'action'='indicators' then
  if not validator then raise exception 'Indicadores restritos à direção e à coordenação pedagógica.' using errcode='42501'; end if;
  return (with ev as (
    select * from public.vertice_avalia_escola_reviews v where v.institution_id=p_institution
   ), decided as (
    select e.*, (select max(s.created_at) from ev s where s.draft_id=e.draft_id and s.action='submitted' and s.created_at<=e.created_at) submitted_at
    from ev e where e.action in ('validated','returned')
   )
   select jsonb_build_object(
    'drafts',(select count(*) from public.vertice_avalia_escola_drafts r where r.institution_id=p_institution),
    'inDraft',(select count(*) from public.vertice_avalia_escola_drafts r where r.institution_id=p_institution and r.status='draft'),
    'awaiting',(select count(*) from public.vertice_avalia_escola_drafts r where r.institution_id=p_institution and r.status='submitted'),
    'validated',(select count(*) from public.vertice_avalia_escola_drafts r where r.institution_id=p_institution and r.status='validated'),
    'validatedQuestions',(select coalesce(sum(r.question_count),0) from public.vertice_avalia_escola_drafts r where r.institution_id=p_institution and r.status='validated'),
    'decisions',(select count(*) from decided),
    'returns',(select count(*) from decided where action='returned'),
    'avgReviewHours',(select round((avg(extract(epoch from created_at-submitted_at))/3600)::numeric,1) from decided where submitted_at is not null),
    'returnReasons',coalesce((select jsonb_object_agg(reason,n) from (select unnest(decided.reasons) reason,count(*) n from decided where action='returned' group by 1) x),'{}'::jsonb)
   ));
 end if;

 select * into d from public.vertice_avalia_escola_drafts r
  where r.id::text=p_payload->>'id' and r.institution_id=p_institution
  for update;
 if not found or not (d.created_by=uid or validator) then
  raise exception 'Avaliação não localizada nesta escola.' using errcode='P0002';
 end if;

 if p_payload->>'action'='history' then
  return coalesce((select jsonb_agg(jsonb_build_object('action',v.action,'revision',v.revision,'justification',v.justification,
    'reasons',to_jsonb(v.reasons),'byAuthor',v.actor=d.created_by,'createdAt',v.created_at) order by v.created_at)
   from public.vertice_avalia_escola_reviews v where v.draft_id=d.id),'[]'::jsonb);
 end if;

 expected := nullif(p_payload->>'expectedRevision','')::integer;
 if expected is null or expected<>d.revision then
  raise exception 'A avaliação mudou (versão atual %). Reabra antes de prosseguir.', d.revision using errcode='40001';
 end if;

 if p_payload->>'action'='submit' then
  if d.created_by<>uid then raise exception 'Somente quem elaborou envia a avaliação para validação.' using errcode='42501'; end if;
  if d.status<>'draft' then raise exception 'A avaliação não está em rascunho.' using errcode='23514'; end if;
  blocking := vertice_private.avalia_escola_blocking_issues(d.snapshot, d.purpose);
  if cardinality(blocking)>0 then
   raise exception 'Corrija os bloqueios do checklist antes de enviar: %', array_to_string(blocking,', ') using errcode='23514';
  end if;
  if p_payload ? 'checklist' and (jsonb_typeof(p_payload->'checklist')<>'object' or octet_length((p_payload->'checklist')::text)>60000) then
   raise exception 'Resumo do checklist inválido.' using errcode='22023';
  end if;
  insert into public.vertice_avalia_escola_reviews(draft_id,institution_id,segment_id,revision,action,actor,checklist)
  values(d.id,d.institution_id,d.segment_id,d.revision,'submitted',uid,p_payload->'checklist');
  update public.vertice_avalia_escola_drafts set status='submitted',updated_at=now(),updated_by=uid where id=d.id returning * into d;
  return jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status);
 end if;

 if p_payload->>'action' in ('validate','return') then
  if not validator then raise exception 'Decisão restrita à direção e à coordenação pedagógica.' using errcode='42501'; end if;
  if d.created_by=uid then raise exception 'Quem elaborou a avaliação não pode validá-la.' using errcode='42501'; end if;
  if d.status<>'submitted' then raise exception 'A avaliação não está aguardando validação.' using errcode='23514'; end if;
  if just is null or length(just)<10 then raise exception 'Justifique a decisão (mínimo de 10 caracteres).' using errcode='22023'; end if;
  begin
   v_reasons := coalesce(array(select jsonb_array_elements_text(coalesce(p_payload->'reasons','[]'::jsonb))),'{}');
  exception when others then raise exception 'Motivos inválidos.' using errcode='22023'; end;
  if p_payload->>'action'='return' and cardinality(v_reasons)=0 then raise exception 'Indique ao menos um motivo da devolução.' using errcode='22023'; end if;
  if p_payload->>'action'='validate' then
   blocking := vertice_private.avalia_escola_blocking_issues(d.snapshot, d.purpose);
   if cardinality(blocking)>0 then raise exception 'Avaliação com bloqueios não pode ser validada.' using errcode='23514'; end if;
  end if;
  insert into public.vertice_avalia_escola_reviews(draft_id,institution_id,segment_id,revision,action,actor,justification,reasons)
  values(d.id,d.institution_id,d.segment_id,d.revision,case when p_payload->>'action'='validate' then 'validated' else 'returned' end,uid,left(just,4000),v_reasons);
  update public.vertice_avalia_escola_drafts set status=case when p_payload->>'action'='validate' then 'validated' else 'draft' end,
   updated_at=now(),updated_by=uid where id=d.id returning * into d;
  return jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status);
 end if;

 raise exception 'Ação inválida.' using errcode='22023';
end $$;
revoke all on function public.vertice_avalia_escola_review(uuid,jsonb) from public,anon;
grant execute on function public.vertice_avalia_escola_review(uuid,jsonb) to authenticated;

-- Aplicações por turma escolar ----------------------------------------------
create table public.vertice_avalia_escola_applications (
 id uuid primary key default gen_random_uuid(),
 draft_id uuid not null references public.vertice_avalia_escola_drafts(id) on delete restrict,
 revision integer not null,
 institution_id uuid not null references public.vertice_institutions(id) on delete restrict,
 segment_id uuid not null references public.vertice_school_segments(id) on delete restrict,
 class_id uuid not null references public.vertice_school_classes(id) on delete restrict,
 discipline text not null,
 class_label text not null check (length(btrim(class_label)) between 1 and 160),
 applied_on date not null,
 variant_map jsonb not null,
 variant_count smallint not null check (variant_count between 1 and 12),
 status text not null default 'open' check (status in ('open','closed')),
 created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 closed_at timestamptz,
 constraint avalia_escola_application_closed check ((status='closed')=(closed_at is not null))
);
create index vertice_avalia_escola_applications_draft on public.vertice_avalia_escola_applications(draft_id, applied_on desc);
create index vertice_avalia_escola_applications_school on public.vertice_avalia_escola_applications(institution_id, segment_id, applied_on desc);
create index vertice_avalia_escola_applications_class on public.vertice_avalia_escola_applications(class_id, applied_on desc);
comment on table public.vertice_avalia_escola_applications is 'Aplicações do Avalia 360° Escolar: congelam a versão VALIDADA do caderno e o mapa de versões impressas, ancoradas na turma escolar.';

create table public.vertice_avalia_escola_sheets (
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.vertice_avalia_escola_applications(id) on delete restrict,
 student_label text not null check (length(btrim(student_label)) between 1 and 120),
 registration text check (registration is null or registration ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'),
 student_key text not null,
 variant text not null check (variant ~ '^[A-L]$'),
 total_score numeric(8,2) not null,
 max_score numeric(8,2) not null,
 entered_by uuid not null references auth.users(id) on delete restrict,
 updated_at timestamptz not null default now(),
 unique (application_id, student_key)
);
comment on column public.vertice_avalia_escola_sheets.student_label is 'Nome do estudante conforme a lista da turma (roster da v1, importado por planilha).';
comment on column public.vertice_avalia_escola_sheets.registration is 'Matrícula informada na lista da turma, quando houver; identifica a folha junto do nome.';

create table public.vertice_avalia_escola_item_scores (
 sheet_id uuid not null references public.vertice_avalia_escola_sheets(id) on delete cascade,
 application_id uuid not null references public.vertice_avalia_escola_applications(id) on delete restrict,
 question_id text not null,
 kind text not null check (kind in ('objetiva','discursiva')),
 display_number smallint not null,
 chosen_label text check (chosen_label is null or chosen_label ~ '^[A-Z]$'),
 chosen_option text,
 outcome text not null check (outcome in ('correct','wrong','blank','multiple','scored','pending')),
 score numeric(8,2),
 max_score numeric(8,2) not null,
 primary key (sheet_id, question_id)
);
create index vertice_avalia_escola_item_scores_app on public.vertice_avalia_escola_item_scores(application_id, question_id);

create table public.vertice_avalia_escola_issued_papers (
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.vertice_avalia_escola_applications(id) on delete restrict,
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 short_code text not null check (short_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
 variant text not null check (variant ~ '^[A-L]$'),
 student_label text not null check (length(btrim(student_label)) between 1 and 120),
 registration text check (registration is null or registration ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'),
 student_key text not null,
 status text not null default 'issued' check (status in ('issued','voided')),
 sheet_id uuid references public.vertice_avalia_escola_sheets(id) on delete set null,
 issued_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
 issued_at timestamptz not null default now(),
 voided_at timestamptz,
 constraint avalia_escola_paper_voided check ((status='voided')=(voided_at is not null)),
 unique (application_id, short_code)
);
create unique index vertice_avalia_escola_papers_active on public.vertice_avalia_escola_issued_papers(application_id, student_key) where status='issued';
create index vertice_avalia_escola_papers_app on public.vertice_avalia_escola_issued_papers(application_id, issued_at desc);
comment on table public.vertice_avalia_escola_issued_papers is 'Cadernos emitidos do Avalia 360° Escolar. O banco guarda só o hash SHA-256 do token do QR; o token é devolvido uma única vez, na emissão.';

do $$ declare t text; begin
 foreach t in array array['vertice_avalia_escola_applications','vertice_avalia_escola_sheets','vertice_avalia_escola_item_scores','vertice_avalia_escola_issued_papers'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('revoke all on public.%I from public, anon, authenticated', t);
 end loop;
end $$;
create trigger avalia_escola_applications_audit after insert or update on public.vertice_avalia_escola_applications for each row execute function vertice_private.audit_change();
create trigger avalia_escola_sheets_audit after insert or update on public.vertice_avalia_escola_sheets for each row execute function vertice_private.audit_change();
create trigger avalia_escola_issued_papers_audit after insert or update on public.vertice_avalia_escola_issued_papers for each row execute function vertice_private.audit_change();

-- O mapa é válido se cada versão contém exatamente as questões do caderno e,
-- nas objetivas, uma permutação exata das alternativas (mesma regra do superior).
create function vertice_private.avalia_escola_valid_variant_map(p_snapshot jsonb,p_map jsonb,p_count integer)
returns boolean language plpgsql immutable set search_path='' as $$
declare code text; items jsonb; qs jsonb := p_snapshot->'questions';
begin
 if jsonb_typeof(p_map) is distinct from 'object' or p_count not between 1 and 12 then return false; end if;
 if (select count(*) from jsonb_object_keys(p_map)) <> p_count then return false; end if;
 for i in 0..p_count-1 loop
  code := chr(65+i);
  items := p_map->code;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) <> jsonb_array_length(qs) then return false; end if;
  if (select count(distinct it->>'q') from jsonb_array_elements(items) it) <> jsonb_array_length(qs)
    or exists(select 1 from jsonb_array_elements(items) it
              where not exists(select 1 from jsonb_array_elements(qs) q where q->>'id'=it->>'q')) then return false; end if;
  if exists(
   select 1 from jsonb_array_elements(items) it join jsonb_array_elements(qs) q on q->>'id'=it->>'q'
   where jsonb_typeof(it->'o') is distinct from 'array'
      or (q->>'kind'='discursiva' and jsonb_array_length(it->'o')<>0)
      or (q->>'kind'='objetiva' and (
           jsonb_array_length(it->'o') <> jsonb_array_length(q->'options')
        or (select count(distinct x) from jsonb_array_elements_text(it->'o') x) <> jsonb_array_length(q->'options')
        or exists(select 1 from jsonb_array_elements_text(it->'o') x
                  where not exists(select 1 from jsonb_array_elements(q->'options') o where o->>'id'=x))))
  ) then return false; end if;
 end loop;
 return true;
end $$;
revoke all on function vertice_private.avalia_escola_valid_variant_map(jsonb,jsonb,integer) from public,anon,authenticated;

create function vertice_private.avalia_escola_application_access(p_application uuid, p_write boolean)
returns public.vertice_avalia_escola_applications language plpgsql stable security definer set search_path='' as $$
declare a public.vertice_avalia_escola_applications; d public.vertice_avalia_escola_drafts;
begin
 select * into a from public.vertice_avalia_escola_applications where id=p_application;
 if not found or not vertice_private.avalia_escola_access(a.institution_id,'record') then
  raise exception 'Aplicação não localizada.' using errcode='P0002';
 end if;
 select * into d from public.vertice_avalia_escola_drafts where id=a.draft_id;
 if not (d.created_by=auth.uid() or a.created_by=auth.uid() or vertice_private.avalia_escola_access(a.institution_id,'validate')) then
  raise exception 'Aplicação não localizada.' using errcode='P0002';
 end if;
 if p_write and a.status<>'open' then raise exception 'Aplicação encerrada: lançamentos bloqueados.' using errcode='23514'; end if;
 return a;
end $$;
revoke all on function vertice_private.avalia_escola_application_access(uuid,boolean) from public,anon,authenticated;

-- Corrige uma folha: mapeia a letra marcada (posição impressa) para a
-- alternativa original. O navegador nunca informa acerto, erro ou nota.
create function vertice_private.avalia_escola_score_sheet(p_sheet uuid, p_app public.vertice_avalia_escola_applications,
 p_snapshot jsonb, p_variant text, p_objective jsonb, p_discursive jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare it record; q jsonb; mark text; pts numeric; chosen text; given numeric;
begin
 delete from public.vertice_avalia_escola_item_scores where sheet_id=p_sheet;
 for it in select value v, ordinality::int n from jsonb_array_elements(p_app.variant_map->p_variant) with ordinality loop
  select x into q from jsonb_array_elements(p_snapshot->'questions') x where x->>'id'=it.v->>'q';
  pts := coalesce((q->>'points')::numeric,0);
  if q->>'kind'='objetiva' then
   mark := upper(btrim(coalesce(p_objective->>(it.n::text),'')));
   if mark in ('','-','.','_') then
    insert into public.vertice_avalia_escola_item_scores values(p_sheet,p_app.id,q->>'id','objetiva',it.n,null,null,'blank',0,pts);
   elsif mark in ('*','X','#') or length(mark)>1 then
    insert into public.vertice_avalia_escola_item_scores values(p_sheet,p_app.id,q->>'id','objetiva',it.n,null,null,'multiple',0,pts);
   elsif ascii(mark)-65 between 0 and jsonb_array_length(it.v->'o')-1 then
    chosen := it.v->'o'->>(ascii(mark)-65);
    insert into public.vertice_avalia_escola_item_scores values(p_sheet,p_app.id,q->>'id','objetiva',it.n,mark,chosen,
     case when chosen=q->>'correctOptionId' then 'correct' else 'wrong' end,
     case when chosen=q->>'correctOptionId' then pts else 0 end,pts);
   else
    raise exception 'Questão %: alternativa "%" não existe nesta versão.', it.n, mark using errcode='22023';
   end if;
  else
   if p_discursive ? (q->>'id') and jsonb_typeof(p_discursive->(q->>'id'))='number' then
    given := (p_discursive->>(q->>'id'))::numeric;
    if given<0 or given>pts then raise exception 'Questão %: nota % fora do intervalo 0–%.', it.n, given, pts using errcode='22023'; end if;
    insert into public.vertice_avalia_escola_item_scores values(p_sheet,p_app.id,q->>'id','discursiva',it.n,null,null,'scored',round(given,2),pts);
   else
    insert into public.vertice_avalia_escola_item_scores values(p_sheet,p_app.id,q->>'id','discursiva',it.n,null,null,'pending',null,pts);
   end if;
  end if;
 end loop;
 update public.vertice_avalia_escola_sheets s set
  total_score=(select coalesce(sum(score),0) from public.vertice_avalia_escola_item_scores where sheet_id=p_sheet),
  max_score=(select coalesce(sum(max_score),0) from public.vertice_avalia_escola_item_scores where sheet_id=p_sheet)
 where s.id=p_sheet;
end $$;
revoke all on function vertice_private.avalia_escola_score_sheet(uuid,public.vertice_avalia_escola_applications,jsonb,text,jsonb,jsonb) from public,anon,authenticated;

-- RPC de aplicações: create | list | get | save_sheets | delete_sheet | close
create function public.vertice_avalia_escola_application(p_institution uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 a public.vertice_avalia_escola_applications; d public.vertice_avalia_escola_drafts;
 cls public.vertice_school_classes;
 row_in jsonb; sid_label text; skey text; reg text; variant text; sheet uuid; saved integer := 0;
 cnt integer; applied date;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Aplicações restritas à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;

 if p_action='create' then
  select * into d from public.vertice_avalia_escola_drafts r
   where r.id::text=p_payload->>'draftId' and r.institution_id=p_institution;
  if not found or not (d.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate')) then
   raise exception 'Avaliação não localizada nesta escola.' using errcode='P0002';
  end if;
  if d.status<>'validated' then raise exception 'Somente avaliação validada pela coordenação pedagógica pode ser aplicada.' using errcode='23514'; end if;
  if nullif(p_payload->>'expectedRevision','')::integer is distinct from d.revision then
   raise exception 'Versão da avaliação divergente (atual %).', d.revision using errcode='40001';
  end if;
  select * into cls from public.vertice_school_classes c
   where c.id::text=p_payload->>'classId' and c.institution_id=p_institution;
  if not found then raise exception 'Turma não pertence a esta escola.' using errcode='22023'; end if;
  if cls.segment_id is not null and cls.segment_id<>d.segment_id then
   raise exception 'A turma escolhida é de outra etapa.' using errcode='22023';
  end if;
  if cls.year<>d.school_year then
   raise exception 'A turma escolhida é do ano letivo %, e a avaliação é de %.', cls.year, d.school_year using errcode='22023';
  end if;
  cnt := nullif(p_payload->>'variantCount','')::integer;
  if not vertice_private.avalia_escola_valid_variant_map(d.snapshot,p_payload->'variantMap',coalesce(cnt,0)) then
   raise exception 'Mapa de versões inválido: cada versão deve conter todas as questões e alternativas da avaliação validada.' using errcode='22023';
  end if;
  begin applied := (p_payload->>'appliedOn')::date; exception when others then applied := null; end;
  if applied is null or applied > current_date + 1 or applied < current_date - 730 then
   raise exception 'Informe a data de aplicação.' using errcode='22023';
  end if;
  insert into public.vertice_avalia_escola_applications(draft_id,revision,institution_id,segment_id,class_id,discipline,class_label,applied_on,variant_map,variant_count,created_by)
  values(d.id,d.revision,d.institution_id,d.segment_id,cls.id,d.discipline,
   left(btrim(cls.name)||' · '||btrim(cls.grade)||case when coalesce(btrim(cls.shift),'')<>'' then ' · '||btrim(cls.shift) else '' end,160),
   applied,p_payload->'variantMap',cnt,uid)
  returning * into a;
  return jsonb_build_object('id',a.id,'status',a.status);
 end if;

 if p_action='list' then
  return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'draftId',x.draft_id,'revision',x.revision,'title',r.title,
    'segmentId',x.segment_id,'discipline',x.discipline,'classId',x.class_id,'classLabel',x.class_label,'appliedOn',x.applied_on,
    'variantCount',x.variant_count,'status',x.status,
    'sheets',(select count(*) from public.vertice_avalia_escola_sheets s where s.application_id=x.id)) order by x.applied_on desc, x.created_at desc)
   from public.vertice_avalia_escola_applications x join public.vertice_avalia_escola_drafts r on r.id=x.draft_id
   where x.institution_id=p_institution
     and (nullif(p_payload->>'draftId','') is null or x.draft_id::text=p_payload->>'draftId')
     and (nullif(p_payload->>'classId','') is null or x.class_id::text=p_payload->>'classId')
     and (r.created_by=uid or x.created_by=uid or vertice_private.avalia_escola_access(p_institution,'validate'))),'[]'::jsonb);
 end if;

 a := vertice_private.avalia_escola_application_access(nullif(p_payload->>'id','')::uuid, p_action in ('save_sheets','delete_sheet','close'));
 if a.institution_id<>p_institution then raise exception 'Aplicação não localizada.' using errcode='P0002'; end if;
 select * into d from public.vertice_avalia_escola_drafts where id=a.draft_id;
 -- Corrige pela versão aplicada (histórico imutável), não pela vigente.
 d.snapshot := (select v.snapshot from public.vertice_avalia_escola_draft_revisions v where v.draft_id=a.draft_id and v.revision=a.revision);

 if p_action='get' then
  return jsonb_build_object(
   'id',a.id,'draftId',a.draft_id,'revision',a.revision,'title',d.title,'segmentId',a.segment_id,'discipline',a.discipline,
   'classId',a.class_id,'classLabel',a.class_label,
   'appliedOn',a.applied_on,'variantCount',a.variant_count,'variantMap',a.variant_map,'status',a.status,
   'questions',(select jsonb_agg(jsonb_build_object('id',q->>'id','kind',q->>'kind','points',(q->>'points')::numeric,
      'statement',left(q->>'statement',160)) order by n) from jsonb_array_elements(d.snapshot->'questions') with ordinality t(q,n)),
   'sheets',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,
      'label',s.student_label,'registration',s.registration,'variant',s.variant,
      'total',s.total_score,'max',s.max_score,'updatedAt',s.updated_at,
      'items',(select jsonb_agg(jsonb_build_object('q',i.question_id,'n',i.display_number,'kind',i.kind,'mark',i.chosen_label,
         'outcome',i.outcome,'score',i.score,'max',i.max_score) order by i.display_number)
       from public.vertice_avalia_escola_item_scores i where i.sheet_id=s.id)) order by lower(s.student_label))
     from public.vertice_avalia_escola_sheets s
     where s.application_id=a.id),'[]'::jsonb));
 end if;

 if p_action='save_sheets' then
  if jsonb_typeof(p_payload->'sheets') is distinct from 'array' or jsonb_array_length(p_payload->'sheets') not between 1 and 400 then
   raise exception 'Envie entre 1 e 400 folhas por vez.' using errcode='22023';
  end if;
  for row_in in select value from jsonb_array_elements(p_payload->'sheets') loop
   variant := upper(btrim(coalesce(row_in->>'variant','A')));
   if not (a.variant_map ? variant) then raise exception 'Versão "%" não existe nesta aplicação.', variant using errcode='22023'; end if;
   sid_label := nullif(left(btrim(coalesce(row_in->>'label','')),120),'');
   if sid_label is null then raise exception 'Identifique cada folha com o nome do estudante (lista da turma).' using errcode='22023'; end if;
   reg := nullif(btrim(coalesce(row_in->>'registration','')),'');
   if reg is not null and reg !~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$' then
    raise exception 'Matrícula "%" inválida na lista da turma.', reg using errcode='22023';
   end if;
   skey := case when reg is not null then 'matricula:'||lower(reg) else 'label:'||lower(sid_label) end;
   if (jsonb_typeof(coalesce(row_in->'objective','{}'::jsonb))<>'object') or (jsonb_typeof(coalesce(row_in->'discursive','{}'::jsonb))<>'object') then
    raise exception 'Respostas em formato inválido.' using errcode='22023';
   end if;
   insert into public.vertice_avalia_escola_sheets(application_id,student_label,registration,student_key,variant,total_score,max_score,entered_by)
   values(a.id,sid_label,reg,skey,variant,0,0,uid)
   on conflict (application_id,student_key) do update set student_label=excluded.student_label,registration=excluded.registration,
    variant=excluded.variant,entered_by=uid,updated_at=now()
   returning id into sheet;
   perform vertice_private.avalia_escola_score_sheet(sheet,a,d.snapshot,variant,coalesce(row_in->'objective','{}'::jsonb),coalesce(row_in->'discursive','{}'::jsonb));
   saved := saved+1;
  end loop;
  return jsonb_build_object('saved',saved);
 end if;

 if p_action='delete_sheet' then
  delete from public.vertice_avalia_escola_sheets s where s.id::text=p_payload->>'sheetId' and s.application_id=a.id;
  if not found then raise exception 'Folha não localizada.' using errcode='P0002'; end if;
  return jsonb_build_object('deleted',1);
 end if;

 if p_action='close' then
  update public.vertice_avalia_escola_applications set status='closed',closed_at=now() where id=a.id;
  return jsonb_build_object('id',a.id,'status','closed');
 end if;

 raise exception 'Ação inválida.' using errcode='22023';
end $$;
revoke all on function public.vertice_avalia_escola_application(uuid,text,jsonb) from public,anon;
grant execute on function public.vertice_avalia_escola_application(uuid,text,jsonb) to authenticated;

-- Cadernos emitidos com QR ---------------------------------------------------
create function vertice_private.avalia_escola_token_hash(p_token text) returns text
language sql immutable set search_path='' as $$ select encode(pg_catalog.sha256(convert_to(p_token,'UTF8')),'hex') $$;
revoke all on function vertice_private.avalia_escola_token_hash(text) from public,anon,authenticated;

-- Código curto sem caracteres ambíguos (sem I, O, 0, 1).
create function vertice_private.avalia_escola_short_code() returns text
language sql volatile set search_path='' as $$
 select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1+(get_byte(b,i) % 32), 1), '' order by i)
 from (select decode(replace(gen_random_uuid()::text,'-',''),'hex') b) x, generate_series(0,7) i
$$;
revoke all on function vertice_private.avalia_escola_short_code() from public,anon,authenticated;

create function vertice_private.avalia_escola_paper_json(p public.vertice_avalia_escola_issued_papers) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('paperId',p.id,'applicationId',p.application_id,'shortCode',p.short_code,'variant',p.variant,
  'label',p.student_label,'registration',p.registration,
  'status',p.status,'issuedAt',p.issued_at,'sheetId',p.sheet_id,
  'sheet',(select jsonb_build_object('total',s.total_score,'max',s.max_score,'updatedAt',s.updated_at,
     'items',(select jsonb_agg(jsonb_build_object('q',i.question_id,'n',i.display_number,'kind',i.kind,'mark',i.chosen_label,
        'outcome',i.outcome,'score',i.score,'max',i.max_score) order by i.display_number)
      from public.vertice_avalia_escola_item_scores i where i.sheet_id=s.id))
   from public.vertice_avalia_escola_sheets s where s.id=p.sheet_id))
$$;
revoke all on function vertice_private.avalia_escola_paper_json(public.vertice_avalia_escola_issued_papers) from public,anon,authenticated;

create function public.vertice_avalia_escola_papers(p_institution uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 a public.vertice_avalia_escola_applications; d public.vertice_avalia_escola_drafts; p public.vertice_avalia_escola_issued_papers;
 row_in jsonb; skey text; label text; reg text; variant text; token text; code text; out jsonb := '[]'::jsonb;
 sheet uuid; tries integer;
begin
 if uid is null or not vertice_private.avalia_escola_access(p_institution,'record') then
  raise exception 'Cadernos restritos à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;
 if p_action not in ('issue','list','scan','save','void') then raise exception 'Ação inválida.' using errcode='22023'; end if;

 -- Leitura do QR: o token identifica o caderno; o acesso é conferido pela aplicação.
 if p_action='scan' then
  code := upper(regexp_replace(coalesce(p_payload->>'code',''),'\s',''));
  if code ~ '^VA360:2:[0-9A-F]{64}$' then code := substr(code,9); end if;
  if code ~ '^[0-9A-F]{64}$' then
   select * into p from public.vertice_avalia_escola_issued_papers x where x.token_hash=vertice_private.avalia_escola_token_hash(lower(code));
  elsif code ~ '^[A-HJ-NP-Z2-9]{8}$' and nullif(p_payload->>'applicationId','') is not null then
   select * into p from public.vertice_avalia_escola_issued_papers x where x.short_code=code and x.application_id::text=p_payload->>'applicationId';
  elsif code like 'VA360-DEMO:%' then
   raise exception 'Este QR é de demonstração e não está registrado. Gere os cadernos pela aplicação.' using errcode='22023';
  else
   raise exception 'Código não reconhecido. Leia o QR do caderno ou digite o código de 8 caracteres.' using errcode='22023';
  end if;
  if p.id is null then raise exception 'Caderno não localizado.' using errcode='P0002'; end if;
  a := vertice_private.avalia_escola_application_access(p.application_id,false);
  if a.institution_id<>p_institution then raise exception 'Caderno não localizado.' using errcode='P0002'; end if;
  if p.status='voided' then raise exception 'Caderno substituído por reimpressão. Use o caderno mais recente deste estudante.' using errcode='23514'; end if;
  return vertice_private.avalia_escola_paper_json(p)||jsonb_build_object('applicationStatus',a.status);
 end if;

 if p_action in ('save','void') then
  select * into p from public.vertice_avalia_escola_issued_papers x where x.id::text=p_payload->>'paperId';
  if p.id is null then raise exception 'Caderno não localizado.' using errcode='P0002'; end if;
  a := vertice_private.avalia_escola_application_access(p.application_id,true);
 else
  a := vertice_private.avalia_escola_application_access(nullif(p_payload->>'applicationId','')::uuid, p_action='issue');
 end if;
 if a.institution_id<>p_institution then raise exception 'Aplicação não localizada.' using errcode='P0002'; end if;

 if p_action='list' then
  return coalesce((select jsonb_agg(vertice_private.avalia_escola_paper_json(x) order by lower(x.student_label), x.issued_at)
   from public.vertice_avalia_escola_issued_papers x
   where x.application_id=a.id and (x.status='issued' or coalesce((p_payload->>'includeVoided')::boolean,false))),'[]'::jsonb);
 end if;

 if p_action='void' then
  if p.status='voided' then raise exception 'Caderno já anulado.' using errcode='23514'; end if;
  update public.vertice_avalia_escola_issued_papers set status='voided',voided_at=now() where id=p.id returning * into p;
  return vertice_private.avalia_escola_paper_json(p);
 end if;

 if p_action='issue' then
  if jsonb_typeof(p_payload->'papers') is distinct from 'array' or jsonb_array_length(p_payload->'papers') not between 1 and 400 then
   raise exception 'Emita entre 1 e 400 cadernos por vez.' using errcode='22023';
  end if;
  for row_in in select value from jsonb_array_elements(p_payload->'papers') loop
   variant := upper(btrim(coalesce(row_in->>'variant','')));
   if not (a.variant_map ? variant) then raise exception 'Versão "%" não existe nesta aplicação.', variant using errcode='22023'; end if;
   label := nullif(left(btrim(coalesce(row_in->>'label','')),120),'');
   if label is null then raise exception 'Identifique cada caderno com o nome do estudante (lista da turma).' using errcode='22023'; end if;
   reg := nullif(btrim(coalesce(row_in->>'registration','')),'');
   if reg is not null and reg !~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$' then
    raise exception 'Matrícula "%" inválida na lista da turma.', reg using errcode='22023';
   end if;
   skey := case when reg is not null then 'matricula:'||lower(reg) else 'label:'||lower(label) end;
   -- Reimpressão: o caderno anterior do mesmo estudante deixa de valer.
   update public.vertice_avalia_escola_issued_papers set status='voided',voided_at=now()
    where application_id=a.id and student_key=skey and status='issued';
   token := replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
   tries := 0;
   loop
    code := vertice_private.avalia_escola_short_code();
    exit when not exists(select 1 from public.vertice_avalia_escola_issued_papers x where x.application_id=a.id and x.short_code=code);
    tries := tries+1; if tries>20 then raise exception 'Não foi possível gerar código único.' using errcode='P0001'; end if;
   end loop;
   insert into public.vertice_avalia_escola_issued_papers(application_id,token_hash,short_code,variant,student_label,registration,student_key,issued_by,sheet_id)
   values(a.id,vertice_private.avalia_escola_token_hash(token),code,variant,label,reg,skey,uid,
    (select s.id from public.vertice_avalia_escola_sheets s where s.application_id=a.id and s.student_key=skey))
   returning * into p;
   -- O token só é devolvido aqui, uma vez, para ir no QR impresso.
   out := out || jsonb_build_array(vertice_private.avalia_escola_paper_json(p)||jsonb_build_object('token',token,'qr','VA360:2:'||upper(token)));
  end loop;
  return out;
 end if;

 -- save: estudante e versão vêm do caderno registrado.
 if p.status='voided' then raise exception 'Caderno substituído por reimpressão.' using errcode='23514'; end if;
 if (jsonb_typeof(coalesce(p_payload->'objective','{}'::jsonb))<>'object') or (jsonb_typeof(coalesce(p_payload->'discursive','{}'::jsonb))<>'object') then
  raise exception 'Respostas em formato inválido.' using errcode='22023';
 end if;
 select * into d from public.vertice_avalia_escola_drafts where id=a.draft_id;
 d.snapshot := (select v.snapshot from public.vertice_avalia_escola_draft_revisions v where v.draft_id=a.draft_id and v.revision=a.revision);
 insert into public.vertice_avalia_escola_sheets(application_id,student_label,registration,student_key,variant,total_score,max_score,entered_by)
 values(a.id,p.student_label,p.registration,p.student_key,p.variant,0,0,uid)
 on conflict (application_id,student_key) do update set variant=excluded.variant,entered_by=uid,updated_at=now()
 returning id into sheet;
 perform vertice_private.avalia_escola_score_sheet(sheet,a,d.snapshot,p.variant,coalesce(p_payload->'objective','{}'::jsonb),coalesce(p_payload->'discursive','{}'::jsonb));
 update public.vertice_avalia_escola_issued_papers set sheet_id=sheet where id=p.id returning * into p;
 return vertice_private.avalia_escola_paper_json(p);
end $$;
revoke all on function public.vertice_avalia_escola_papers(uuid,text,jsonb) from public,anon;
grant execute on function public.vertice_avalia_escola_papers(uuid,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
