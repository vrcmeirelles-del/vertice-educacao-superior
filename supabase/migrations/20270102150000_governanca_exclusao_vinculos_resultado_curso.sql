-- Governança e Resultado por Curso. Aplicada em produção em 02/01/2027, com autorização do responsável.
--
-- 1. Exclusão nos registros da Governança: hoje qualquer pessoa vinculada à instituição pode apagar órgãos, membros,
--    reuniões, atas e deliberações. Passa a exigir gestor da instituição ou Master. Leitura, inclusão e edição não mudam.
-- 2. Vínculos da Governança: a chave estrangeira aponta para vertice_governance_deliberations, mas a tela registra em
--    governance_deliberations; por isso nenhum vínculo pode ser gravado. A tabela de vínculos está vazia (conferido em 02/01/2027).
-- 3. Resultado por Curso: cria a tabela que guarda as abas e os cenários, um registro por instituição, restrita a gestor e Master.
--
-- Reversão:
--   recriar cada política *_delete com
--     using (institution_id in (select institution_id from public.vertice_memberships where user_id = auth.uid()));
--   alter table public.vertice_governance_links drop constraint vertice_governance_links_deliberation_id_fkey,
--     add constraint vertice_governance_links_deliberation_id_fkey foreign key (deliberation_id)
--     references public.vertice_governance_deliberations(id) on delete cascade;
--   drop table public.vertice_course_results;  -- apaga os dados salvos pela tela
--   drop function vertice_private.can_manage_institution(uuid);

begin;

do $$
begin
  if exists (select 1 from public.vertice_governance_links) then
    raise exception 'há vínculos gravados: confira a origem antes de trocar a chave estrangeira';
  end if;
end $$;

create or replace function vertice_private.can_manage_institution(target uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select vertice_private.is_master() or exists (
    select 1 from public.vertice_memberships
    where user_id = (select auth.uid()) and institution_id = target and role::text = 'gestor'
  );
$$;
revoke all on function vertice_private.can_manage_institution(uuid) from public;
grant execute on function vertice_private.can_manage_institution(uuid) to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['governance_bodies','governance_members','governance_meetings','governance_minutes','governance_deliberations'] loop
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (vertice_private.can_manage_institution(institution_id))', t || '_delete', t);
  end loop;
end $$;

alter table public.vertice_governance_links
  drop constraint vertice_governance_links_deliberation_id_fkey,
  add constraint vertice_governance_links_deliberation_id_fkey
    foreign key (deliberation_id) references public.governance_deliberations(id) on delete cascade;

create table public.vertice_course_results (
  institution_id uuid primary key references public.vertice_institutions(id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  scenarios jsonb not null default '[]'::jsonb check (jsonb_typeof(scenarios) = 'array'),
  revision integer not null default 1 check (revision > 0),
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.vertice_course_results is 'Resultado por Curso: abas e cenários do simulador, um registro por instituição.';

create function vertice_private.course_results_stamp() returns trigger language plpgsql set search_path to '' as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
create trigger course_results_stamp before insert or update on public.vertice_course_results
  for each row execute function vertice_private.course_results_stamp();

alter table public.vertice_course_results enable row level security;
revoke all on public.vertice_course_results from anon, authenticated;
grant select, insert, update on public.vertice_course_results to authenticated;
grant all on public.vertice_course_results to service_role;
create policy course_results_select on public.vertice_course_results for select to authenticated
  using (vertice_private.can_manage_institution(institution_id));
create policy course_results_insert on public.vertice_course_results for insert to authenticated
  with check (vertice_private.can_manage_institution(institution_id));
create policy course_results_update on public.vertice_course_results for update to authenticated
  using (vertice_private.can_manage_institution(institution_id))
  with check (vertice_private.can_manage_institution(institution_id));

commit;
