-- Sessões e códigos de acesso do estudante: acesso só pelo servidor.
--
-- As duas tabelas só são lidas e gravadas pela função vertice-student-portal (service_role) e pelas
-- funções SECURITY DEFINER vertice_student_access_code_issue/_redeem (dono postgres). O portal não as usa.
-- Até aqui, authenticated tinha todas as permissões e as políticas FOR ALL exigiam apenas vínculo com a
-- instituição, sem papel e sem MFA. Esta migração retira o acesso direto de anon e authenticated e as duas
-- políticas; a RLS segue ligada, então só service_role e o dono continuam com acesso.
--
-- Reversão (estado anterior, conferido em 02/01/2027):
--   grant select, insert, update, delete, truncate, references, trigger
--     on public.vertice_student_sessions, public.vertice_student_access_tokens to authenticated;
--   create policy student_sessions_service on public.vertice_student_sessions
--     for all using (vertice_private.can_read_institution(institution_id));
--   create policy student_tokens_service on public.vertice_student_access_tokens
--     for all using (vertice_private.can_read_institution(institution_id));

begin;

do $$
begin
  if to_regclass('public.vertice_student_sessions') is null or to_regclass('public.vertice_student_access_tokens') is null then
    raise exception 'tabelas de sessão ou de código do estudante ausentes';
  end if;
end $$;

revoke all on public.vertice_student_sessions, public.vertice_student_access_tokens from anon, authenticated;

drop policy if exists student_sessions_service on public.vertice_student_sessions;
drop policy if exists student_tokens_service on public.vertice_student_access_tokens;

alter table public.vertice_student_sessions enable row level security;
alter table public.vertice_student_access_tokens enable row level security;

comment on table public.vertice_student_sessions is
  'Sessões do portal do estudante. Acesso só pelo servidor (service_role e funções SECURITY DEFINER); sem política para anon ou authenticated.';
comment on table public.vertice_student_access_tokens is
  'Códigos de acesso do estudante (só o hash). Acesso só pelo servidor (service_role e funções SECURITY DEFINER); sem política para anon ou authenticated.';

do $$
declare r text;
begin
  foreach r in array array['anon','authenticated'] loop
    if has_table_privilege(r, 'public.vertice_student_sessions', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
       or has_table_privilege(r, 'public.vertice_student_access_tokens', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then
      raise exception 'papel % ainda tem acesso às tabelas do estudante', r;
    end if;
  end loop;
  if exists (select 1 from pg_policies where schemaname = 'public'
             and tablename in ('vertice_student_sessions','vertice_student_access_tokens')) then
    raise exception 'ainda há política nas tabelas do estudante';
  end if;
end $$;

commit;
