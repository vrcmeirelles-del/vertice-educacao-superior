-- Observatório Científico Vértice 2030 — versão 1, catálogo e homologação por curso.
-- Candidato à homologação; ainda não aplicado em produção.
begin;
create table public.vertice_avalia_scientific_evidence (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id) on delete restrict,
 course_id uuid not null references public.vertice_courses(id) on delete restrict,
 title text not null check(length(btrim(title)) between 5 and 500),
 source_url text not null check(length(source_url)<=2000 and source_url ~ '^https://[^[:space:]]+$'),
 doi text check(length(doi)<=250),
 publication_date date,
 checked_at date not null check(checked_at<=current_date),
 topic text not null check(topic in ('rubricas','concordancia','competencias','psicometria','incerteza','escalas','outros')),
 access_level text not null check(access_level in ('resumo','parcial','integral')),
 methodology text not null check(length(btrim(methodology)) between 3 and 4000),
 findings text not null check(length(btrim(findings)) between 3 and 4000),
 limitations text not null check(length(btrim(limitations)) between 3 and 4000),
 application text not null check(length(btrim(application)) between 3 and 4000),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id) on delete restrict,
 reviewed_at timestamptz,
 review_note text check(length(review_note)<=4000),
 check((status='pending' and reviewed_by is null and reviewed_at is null and review_note is null)
   or (status<>'pending' and reviewed_by is not null and reviewed_by<>created_by and reviewed_at is not null and length(btrim(review_note))>=3))
);
create unique index avalia_scientific_source_once on public.vertice_avalia_scientific_evidence(institution_id,course_id,source_url);
create unique index avalia_scientific_doi_once on public.vertice_avalia_scientific_evidence(institution_id,course_id,lower(doi)) where doi is not null;
create index avalia_scientific_scope on public.vertice_avalia_scientific_evidence(institution_id,course_id,status,created_at desc);
alter table public.vertice_avalia_scientific_evidence enable row level security;
revoke all on public.vertice_avalia_scientific_evidence from public,anon,authenticated;
create trigger avalia_scientific_audit after insert or update on public.vertice_avalia_scientific_evidence
 for each row execute function vertice_private.audit_change();

create function public.vertice_avalia_scientific_observatory(p_institution uuid,p_course uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); can_validate boolean; can_record boolean; evidence_id uuid; result jsonb;
begin
 if uid is null or (auth.jwt()->>'aal') is distinct from 'aal2' then
  raise exception 'Sessão institucional com MFA obrigatória.' using errcode='42501';
 end if;
 -- Sapiens: apenas evidências homologadas, somente cursos acessíveis ao usuário.
 if p_action='approved' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.reviewed_at desc),'[]'::jsonb) into result from (
   select e.id,e.title,e.source_url,e.doi,e.publication_date,e.checked_at,e.topic,e.access_level,
    e.methodology,e.findings,e.limitations,e.application,e.status,e.reviewed_at,e.review_note,c.name as course_name
   from public.vertice_avalia_scientific_evidence e join public.vertice_courses c on c.id=e.course_id and c.institution_id=e.institution_id
   where e.institution_id=p_institution and e.status='approved'
    and (p_course is null or e.course_id=p_course)
    and (vertice_private.avalia_access(e.institution_id,e.course_id,'record') or vertice_private.avalia_access(e.institution_id,e.course_id,'validate'))
   order by e.reviewed_at desc,e.id limit 200
  ) x;
  return jsonb_build_object('items',result);
 end if;
 can_validate:=coalesce(vertice_private.avalia_access(p_institution,p_course,'validate'),false);
 can_record:=coalesce(vertice_private.avalia_access(p_institution,p_course,'record'),false) or can_validate;
 if not can_record or not exists(select 1 from public.vertice_courses c where c.id=p_course and c.institution_id=p_institution) then
  raise exception 'Observatório restrito à equipe autorizada deste curso.' using errcode='42501';
 end if;
 if p_action='list' then
  select coalesce(jsonb_agg((to_jsonb(x)-'created_by'-'reviewed_by'-'institution_id'-'course_id')||jsonb_build_object('canReview',can_validate and x.created_by<>uid and x.status='pending') order by x.created_at desc),'[]'::jsonb)
   into result from (select * from public.vertice_avalia_scientific_evidence where institution_id=p_institution and course_id=p_course order by created_at desc,id limit 200) x;
  return jsonb_build_object('items',result,'canSubmit',can_record,'canValidate',can_validate);
 end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;
 if p_action='submit' then
  insert into public.vertice_avalia_scientific_evidence(institution_id,course_id,title,source_url,doi,publication_date,checked_at,topic,access_level,methodology,findings,limitations,application,created_by)
  values(p_institution,p_course,btrim(p_payload->>'title'),btrim(p_payload->>'source_url'),nullif(lower(btrim(p_payload->>'doi')),''),nullif(p_payload->>'publication_date','')::date,
   (p_payload->>'checked_at')::date,p_payload->>'topic',p_payload->>'access_level',btrim(p_payload->>'methodology'),btrim(p_payload->>'findings'),btrim(p_payload->>'limitations'),btrim(p_payload->>'application'),uid)
  returning id into evidence_id;
  return jsonb_build_object('id',evidence_id,'status','pending');
 elsif p_action='review' then
  if not can_validate then raise exception 'Homologação reservada à coordenação/gestão.' using errcode='42501'; end if;
  if coalesce(p_payload->>'decision','') not in ('approved','rejected') or length(btrim(coalesce(p_payload->>'note',''))) not between 3 and 4000 then
   raise exception 'Decisão e justificativa são obrigatórias.' using errcode='22023';
  end if;
  update public.vertice_avalia_scientific_evidence set status=p_payload->>'decision',reviewed_by=uid,reviewed_at=now(),review_note=btrim(p_payload->>'note')
   where id=(p_payload->>'id')::uuid and institution_id=p_institution and course_id=p_course and status='pending' and created_by<>uid returning id into evidence_id;
  if evidence_id is null then raise exception 'Evidência não localizada, já decidida ou de autoria própria.' using errcode='42501'; end if;
  return jsonb_build_object('id',evidence_id,'status',p_payload->>'decision');
 end if;
 raise exception 'Operação inválida.' using errcode='22023';
end $$;
revoke all on function public.vertice_avalia_scientific_observatory(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.vertice_avalia_scientific_observatory(uuid,uuid,text,jsonb) to authenticated;
commit;
