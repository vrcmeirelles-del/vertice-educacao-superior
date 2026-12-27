-- Vértice 2030: projetos de PD&I com trilha de maturidade, sem alterações automáticas nas regras.
begin;
alter table public.vertice_avalia_scientific_evidence drop constraint vertice_avalia_scientific_evidence_topic_check;
alter table public.vertice_avalia_scientific_evidence add constraint vertice_avalia_scientific_evidence_topic_check check(topic in ('rubricas','concordancia','competencias','psicometria','incerteza','escalas','aprendizagem','permanencia','curriculo','egressos','qualidade','enade','gestao','ia','outros'));
create table public.vertice_scientific_projects (
 id uuid primary key default gen_random_uuid(),
 evidence_id uuid not null references public.vertice_avalia_scientific_evidence(id) on delete restrict,
 institution_id uuid not null references public.vertice_institutions(id) on delete restrict,
 course_id uuid not null references public.vertice_courses(id) on delete restrict,
 title text not null check(length(btrim(title)) between 5 and 250),
 target_module text not null check(target_module in ('avalia','sapiens','bi','curriculo','conecta','cpa','enade','planejamento','transversal')),
 problem text not null check(length(btrim(problem)) between 5 and 4000),
 hypothesis text not null check(length(btrim(hypothesis)) between 5 and 4000),
 protocol text not null check(length(btrim(protocol)) between 5 and 4000),
 success_criteria text not null check(length(btrim(success_criteria)) between 5 and 4000),
 ethics_plan text not null check(length(btrim(ethics_plan)) between 5 and 4000),
 due_date date,
 stage smallint not null default 3 check(stage between 3 and 7),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index scientific_projects_scope on public.vertice_scientific_projects(institution_id,course_id,updated_at desc);
create index scientific_projects_evidence on public.vertice_scientific_projects(evidence_id);
create table public.vertice_scientific_project_events (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.vertice_scientific_projects(id) on delete restrict,
 stage smallint not null check(stage between 3 and 7),
 detail text not null check(length(btrim(detail)) between 10 and 4000),
 artifact_url text check(length(artifact_url)<=2000 and artifact_url ~ '^https://[^[:space:]]+$'),
 actor uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 unique(project_id,stage)
);
alter table public.vertice_scientific_projects enable row level security;
alter table public.vertice_scientific_project_events enable row level security;
revoke all on public.vertice_scientific_projects,public.vertice_scientific_project_events from public,anon,authenticated;
create trigger scientific_projects_audit after insert or update on public.vertice_scientific_projects for each row execute function vertice_private.audit_change();
create trigger scientific_project_events_audit after insert on public.vertice_scientific_project_events for each row execute function vertice_private.audit_change();

create function public.vertice_scientific_pdi(p_institution uuid,p_course uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); manager boolean; p public.vertice_scientific_projects; next_stage smallint; note text; link text; result jsonb;
begin
 if uid is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
  raise exception 'Sessão com MFA obrigatória.' using errcode='42501';
 end if;
 if p_action='published' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc),'[]'::jsonb) into result from (
   select pr.id,pr.title,pr.target_module,pr.stage,pr.updated_at,c.name as course_name,e.title as evidence_title,e.source_url,
    (select ev.detail from public.vertice_scientific_project_events ev where ev.project_id=pr.id and ev.stage=6) as validation_summary
   from public.vertice_scientific_projects pr join public.vertice_avalia_scientific_evidence e on e.id=pr.evidence_id
   join public.vertice_courses c on c.id=pr.course_id and c.institution_id=pr.institution_id
   where pr.institution_id=p_institution and (p_course is null or pr.course_id=p_course) and pr.stage>=6
    and (vertice_private.avalia_access(pr.institution_id,pr.course_id,'record') or vertice_private.avalia_access(pr.institution_id,pr.course_id,'validate'))
   order by pr.updated_at desc,pr.id limit 200
  ) x;
  return jsonb_build_object('items',result);
 end if;
 manager:=coalesce(vertice_private.avalia_access(p_institution,p_course,'validate'),false);
 if not (manager or coalesce(vertice_private.avalia_access(p_institution,p_course,'record'),false))
  or not exists(select 1 from public.vertice_courses c where c.id=p_course and c.institution_id=p_institution) then
  raise exception 'Acesso restrito ao curso autorizado.' using errcode='42501';
 end if;
 if p_action='list' then
  select coalesce(jsonb_agg((to_jsonb(x)-'created_by'-'institution_id'-'course_id')||jsonb_build_object(
   'canAdvance',x.stage<7 and (case when x.stage<5 then x.created_by=uid or manager
      when x.stage=5 then manager and x.created_by<>uid and not exists(select 1 from public.vertice_scientific_project_events ev where ev.project_id=x.id and ev.stage in (4,5) and ev.actor=uid)
      else manager end),
   'events',(select coalesce(jsonb_agg(to_jsonb(ev)-'actor'-'project_id' order by ev.stage),'[]'::jsonb) from public.vertice_scientific_project_events ev where ev.project_id=x.id))
   order by x.updated_at desc),'[]'::jsonb) into result
   from (select pr.*,e.title as evidence_title,e.source_url from public.vertice_scientific_projects pr join public.vertice_avalia_scientific_evidence e on e.id=pr.evidence_id where pr.institution_id=p_institution and pr.course_id=p_course order by pr.updated_at desc,pr.id limit 200) x;
  return jsonb_build_object('items',result);
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;
 if p_action='create' then
  if not exists(select 1 from public.vertice_avalia_scientific_evidence e where e.id=(p_payload->>'evidence_id')::uuid and e.institution_id=p_institution and e.course_id=p_course and e.status='approved') then
   raise exception 'Exige evidência homologada deste curso.' using errcode='42501';
  end if;
  insert into public.vertice_scientific_projects(evidence_id,institution_id,course_id,title,target_module,problem,hypothesis,protocol,success_criteria,ethics_plan,due_date,created_by)
  values((p_payload->>'evidence_id')::uuid,p_institution,p_course,btrim(p_payload->>'title'),p_payload->>'target_module',btrim(p_payload->>'problem'),btrim(p_payload->>'hypothesis'),btrim(p_payload->>'protocol'),btrim(p_payload->>'success_criteria'),btrim(p_payload->>'ethics_plan'),nullif(p_payload->>'due_date','')::date,uid)
  returning * into p;
  insert into public.vertice_scientific_project_events(project_id,stage,detail,actor) values(p.id,3,'Proposta de aplicação registrada com protocolo e critérios de sucesso.',uid);
  return jsonb_build_object('id',p.id,'stage',p.stage);
 elsif p_action='advance' then
  select * into p from public.vertice_scientific_projects where id=(p_payload->>'id')::uuid and institution_id=p_institution and course_id=p_course for update;
  if not found then raise exception 'Projeto fora deste escopo.' using errcode='42501'; end if;
  next_stage:=(p_payload->>'stage')::smallint;
  if next_stage is null or next_stage<>p.stage+1 or next_stage>7 then raise exception 'Transição fora da sequência.' using errcode='22023'; end if;
  if next_stage<=5 and p.created_by<>uid and not manager then raise exception 'Somente responsável ou gestão.' using errcode='42501'; end if;
  if next_stage>=6 and not manager then raise exception 'Decisão reservada à coordenação/gestão.' using errcode='42501'; end if;
  if next_stage=6 and (p.created_by=uid or exists(select 1 from public.vertice_scientific_project_events where project_id=p.id and stage in (4,5) and actor=uid)) then
   raise exception 'Validação requer revisor independente.' using errcode='42501';
  end if;
  note:=btrim(coalesce(p_payload->>'detail','')); link:=nullif(btrim(p_payload->>'artifact_url'),'');
  if length(note) not between 10 and 4000 then raise exception 'Documente o resultado/decisão.' using errcode='22023'; end if;
  if next_stage in (4,7) and (link is null or link !~ '^https://github[.]com/vrcmeirelles-del/vertice-educacao-superior/(issues|pull)/[0-9]+$') then
   raise exception 'Vincule issue ou PR do repositório canônico.' using errcode='22023';
  end if;
  if next_stage=7 and link !~ '/pull/[0-9]+$' then raise exception 'Incorporação requer PR.' using errcode='22023'; end if;
  if next_stage=5 and link is null then raise exception 'Anexe referência ao registro do teste.' using errcode='22023'; end if;
  insert into public.vertice_scientific_project_events(project_id,stage,detail,artifact_url,actor) values(p.id,next_stage,note,link,uid);
  update public.vertice_scientific_projects set stage=next_stage,updated_at=now() where id=p.id;
  return jsonb_build_object('id',p.id,'stage',next_stage);
 end if;
 raise exception 'Operação inválida.' using errcode='22023';
end $$;
revoke all on function public.vertice_scientific_pdi(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.vertice_scientific_pdi(uuid,uuid,text,jsonb) to authenticated;
commit;
