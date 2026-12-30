-- MFA opcional na instituição, obrigatório para o Master (decisão de 30/12/2026).
--
-- O banco exigia o segundo fator (aal2) em cerca de 30 funções e regras de acesso institucionais. Sem ele,
-- a pessoa entrava e não via nada, e o convite não virava acesso. Em vez de reescrever cada função à mão,
-- elas passam a ler vertice_private.aal_efetivo() no lugar do nível do token:
--   'aal2' quando a sessão tem segundo fator, ou quando a pessoa não é Master e nenhuma instituição dela
--   exige MFA; senão, o nível real do token.
-- O Master continua exigindo MFA (is_master e as funções exclusivas do Master não mudam), assim como
-- Aquisições (dd_private), cadastro de IES (vertice_onboarding) e conexões de API.
-- Cada instituição pode voltar a exigir MFA da equipe (vertice_institution_security.mfa_required).
-- As definições anteriores ficam guardadas em vertice_private.mfa_opcional_backup para reversão.

create table public.vertice_institution_security(
  institution_id uuid primary key references public.vertice_institutions(id) on delete cascade,
  mfa_required boolean not null default false,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.vertice_institution_security enable row level security;
revoke all on public.vertice_institution_security from public, anon, authenticated;

create function vertice_private.aal_efetivo() returns text language sql stable security definer set search_path = '' as $$
  select case
    when coalesce(auth.jwt()->>'aal','') = 'aal2' then 'aal2'
    when auth.uid() is null then coalesce(auth.jwt()->>'aal','')
    when exists (select 1 from public.vertice_admins a where a.user_id = auth.uid()) then coalesce(auth.jwt()->>'aal','')
    when exists (select 1 from public.vertice_memberships m join public.vertice_institution_security s on s.institution_id = m.institution_id
                 where m.user_id = auth.uid() and s.mfa_required) then coalesce(auth.jwt()->>'aal','')
    else 'aal2' end
$$;
revoke all on function vertice_private.aal_efetivo() from public, anon;
grant execute on function vertice_private.aal_efetivo() to authenticated, service_role;

create table vertice_private.mfa_opcional_backup(fn regprocedure primary key, definicao text not null, at timestamptz not null default now());

-- Funções institucionais: troca a leitura do nível do token pelo nível efetivo. Lista fechada; falta
-- de função, ausência do padrão ou sobra de leitura direta interrompem a migração inteira.
do $$
declare f text; o oid; d text; n text;
  alvos text[] := array[
    'vertice_private.member_role(uuid)',
    'public.vertice_accept_invites()',
    'public.alumni_find_or_create_profile(text,text,text,text,text)',
    'public.vertice_ai_crosschecks(uuid)',
    'public.vertice_cnpj_academic_context(uuid)',
    'public.vertice_connection_authorize(uuid)',
    'public.vertice_cpa_unitop_ac_list()',
    'public.vertice_enade360_audit_history(uuid)',
    'public.vertice_evidence_can_manage(uuid)',
    'public.vertice_form_vocabulary(uuid)',
    'public.vertice_portal_email_history(uuid,text,uuid)',
    'public.vertice_portal_email_native(text,uuid,text)',
    'public.vertice_sapiens_can_read(uuid)',
    'public.vertice_source_drive_authorize(uuid)',
    'vertice_conecta.allowed(uuid,uuid)',
    'vertice_conecta.alumni_indicators(uuid,text)',
    'vertice_discursiva.authorize(uuid,uuid)',
    'vertice_market.allowed(uuid,uuid,text)',
    'vertice_market.request(uuid,text,jsonb)',
    'vertice_private.ai_current_scope(uuid,uuid)',
    'vertice_private.alumni_scope(uuid,uuid)',
    'vertice_private.can_manage_captacao(uuid)',
    'vertice_private.instrumento_can_record(uuid)',
    'vertice_private.instrumento_can_remove(uuid)',
    'vertice_private.network_role(uuid)',
    'vertice_private.pdi_access(uuid,boolean)',
    'vertice_private.preanalysis_allowed(uuid)',
    'vertice_private.save_document_branding(uuid,timestamp with time zone,jsonb)',
    'vertice_private.teaching_access(uuid,uuid,text)'];
begin
  foreach f in array alvos loop
    o := to_regprocedure(f);
    if o is null then raise exception 'função ausente: %', f; end if;
    d := pg_get_functiondef(o);
    n := regexp_replace(d, '(auth\.jwt\(\)|claims)\s*->>\s*''aal''', 'vertice_private.aal_efetivo()', 'g');
    if n = d then raise exception 'padrão de MFA não encontrado em %', f; end if;
    if n ~ '->>\s*''aal''' then raise exception 'leitura direta de aal restante em %', f; end if;
    insert into vertice_private.mfa_opcional_backup(fn, definicao) values (o, d);
    execute n;
  end loop;
end $$;

-- Regras de acesso (RLS) institucionais com a mesma troca.
alter policy vertice_membership_read on public.vertice_memberships using (
  (user_id = (select auth.uid())) or (((select vertice_private.aal_efetivo()) = 'aal2') and vertice_private.has_role(institution_id, array['gestor'])));
alter policy learning_staff_read on public.vertice_learning_staff_scope using (
  ((((select auth.uid()) = user_id) and ((select vertice_private.aal_efetivo()) = 'aal2'))
   or (vertice_private.can_read_institution(institution_id) and vertice_private.has_role(institution_id, array['gestor','reitor','diretor_geral','diretor_pedagogico','procurador']))));
alter policy learning_metrics_read on public.vertice_learning_course_metrics using (
  ((vertice_private.can_read_institution(institution_id) and vertice_private.has_role(institution_id, array['gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa']))
   or (((select vertice_private.aal_efetivo()) = 'aal2') and exists (select 1 from public.vertice_learning_staff_scope sc
        where sc.user_id = (select auth.uid()) and sc.institution_id = vertice_learning_course_metrics.institution_id
          and sc.course_id = vertice_learning_course_metrics.course_id and sc.subject_code = vertice_learning_course_metrics.subject_code and sc.active = true))));

-- Situação de segurança da própria sessão (para a tela decidir entre aviso e exigência).
create function public.vertice_session_security() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'hasMfa', coalesce(auth.jwt()->>'aal','') = 'aal2',
    'mfaEnrolled', exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'),
    'mfaRequired', vertice_private.aal_efetivo() <> 'aal2',
    'isAdmin', exists (select 1 from public.vertice_admins a where a.user_id = auth.uid()))
  where auth.uid() is not null
$$;

-- Exigir ou dispensar MFA da equipe da instituição (gestor ou Master, com o próprio segundo fator).
create function public.vertice_institution_set_mfa(p_institution uuid, p_required boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt()->>'aal','') <> 'aal2' or not vertice_private.has_role(p_institution, array['gestor']) then
    raise exception 'só gestor ou Master com segundo fator ativo altera esta regra' using errcode = '42501';
  end if;
  insert into public.vertice_institution_security(institution_id, mfa_required, updated_by, updated_at)
  values (p_institution, p_required, auth.uid(), now())
  on conflict (institution_id) do update set mfa_required = excluded.mfa_required, updated_by = excluded.updated_by, updated_at = now();
  insert into public.vertice_access_audit(institution_id, actor, entity, action, role_before, role_after)
  values (p_institution, auth.uid(), 'seguranca', 'alterado', null, case when p_required then 'mfa_obrigatorio' else 'mfa_opcional' end);
end $$;
alter table public.vertice_access_audit drop constraint vertice_access_audit_entity_check;
alter table public.vertice_access_audit add constraint vertice_access_audit_entity_check check (entity in ('vinculo','convite','funcao_curso','seguranca'));

create function public.vertice_institution_security_get(p_institution uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when vertice_private.has_role(p_institution, array['gestor']) then jsonb_build_object(
    'mfaRequired', coalesce((select s.mfa_required from public.vertice_institution_security s where s.institution_id = p_institution), false),
    'updatedAt', (select s.updated_at from public.vertice_institution_security s where s.institution_id = p_institution)) end
$$;

revoke all on function public.vertice_session_security(), public.vertice_institution_set_mfa(uuid, boolean), public.vertice_institution_security_get(uuid) from public, anon;
grant execute on function public.vertice_session_security(), public.vertice_institution_set_mfa(uuid, boolean), public.vertice_institution_security_get(uuid) to authenticated;
