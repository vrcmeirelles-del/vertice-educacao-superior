-- Trilhas da Extensão 360: jornada do projeto em 5 etapas, avaliação por rubrica e nota 0-10.
-- Uma trilha por projeto; respostas e avaliação em jsonb para permitir evoluir os campos sem migração.
create table if not exists public.vertice_extension_trails (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  project_id uuid not null references public.vertice_extension_projects(id) on delete cascade,
  class_label text,
  answers jsonb not null default '{}'::jsonb,
  status text not null default 'em_andamento'
    check (status in ('em_andamento','enviado','em_avaliacao','devolvido','avaliado')),
  submitted_at timestamptz,
  evaluation jsonb not null default '{}'::jsonb,
  grade numeric(4,2) check (grade is null or (grade >= 0 and grade <= 10)),
  general_comment text,
  evaluator_id uuid,
  evaluator_email text,
  evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id)
);
create index if not exists vertice_extension_trails_inst_idx on public.vertice_extension_trails(institution_id);

-- A trilha herda a instituição do projeto: impede gravar trilha de um projeto de outra IES.
create or replace function vertice_private.extension_trail_scope()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_inst uuid;
begin
  select institution_id into v_inst from public.vertice_extension_projects where id = new.project_id;
  if v_inst is null or v_inst <> new.institution_id then
    raise exception 'trail_project_scope' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function vertice_private.extension_trail_scope() from public;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'vertice_extension_trails_scope') then
    create trigger vertice_extension_trails_scope before insert or update on public.vertice_extension_trails
      for each row execute function vertice_private.extension_trail_scope();
  end if;
end $$;

alter table public.vertice_extension_trails enable row level security;
revoke all on public.vertice_extension_trails from anon;
grant select, insert, update, delete on public.vertice_extension_trails to authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'vertice_extension_trails' and policyname = 'ext_trails_access') then
    create policy ext_trails_access on public.vertice_extension_trails for all to authenticated
      using (vertice_private.can_read_institution(institution_id))
      with check (vertice_private.can_read_institution(institution_id));
  end if;
end $$;
