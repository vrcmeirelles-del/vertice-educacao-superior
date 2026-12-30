-- Acessos da gestão: cargo institucional, trilha de auditoria de acessos, painel da equipe e convite que
-- não fica mais parado sem aviso.
--
-- Modelo (decisão de 30/12/2026): o nível de permissão continua gestor, equipe ou leitor; o cargo
-- institucional (Reitor, Diretor, PI, CPA…) identifica a pessoa; as funções de curso (coordenador, NDE)
-- seguem em vertice_course_staff_functions. O cargo não concede permissão por si.
-- Regras de quem altera quem são as de produção (20261102205230): Master altera tudo; gestor altera
-- equipe e leitor, nunca outro gestor nem a si mesmo.

-- 1. Cargo no vínculo e no convite.
create function vertice_private.cargo_valido(c text) returns boolean language sql immutable set search_path = '' as $$
  select c is null or c = any (array['reitor','vice_reitor','pro_reitor','diretor_geral','diretor_academico','diretor_pedagogico',
    'procurador_institucional','coordenador_cpa','membro_cpa','secretaria_academica','coordenador_curso','docente','tecnico_administrativo','outro'])
$$;
alter table public.vertice_memberships add column cargo text check (vertice_private.cargo_valido(cargo));
alter table public.vertice_invites add column cargo text check (vertice_private.cargo_valido(cargo));

-- 2. Trilha de acessos por instituição: quem concedeu, alterou ou retirou, e o antes e depois.
create table public.vertice_access_audit(
  id bigint generated always as identity primary key,
  institution_id uuid not null,
  actor uuid,
  target_user uuid,
  target_email text,
  entity text not null check (entity in ('vinculo','convite','funcao_curso')),
  action text not null check (action in ('concedido','alterado','retirado','convidado','convite_alterado','convite_cancelado','convite_aceito')),
  role_before text, role_after text, cargo_before text, cargo_after text,
  course_id uuid,
  at timestamptz not null default now()
);
create index vertice_access_audit_scope on public.vertice_access_audit(institution_id, at desc);
alter table public.vertice_access_audit enable row level security;
revoke all on public.vertice_access_audit from public, anon, authenticated;
create function vertice_private.access_audit_immutable() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'trilha de acessos é imutável' using errcode = '42501'; end $$;
create trigger vertice_access_audit_immutable before update or delete on public.vertice_access_audit
  for each row execute function vertice_private.access_audit_immutable();

create function vertice_private.access_audit_membership() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record := coalesce(new, old);
begin
  if tg_op = 'UPDATE' and new.role is not distinct from old.role and new.cargo is not distinct from old.cargo then return new; end if;
  insert into public.vertice_access_audit(institution_id, actor, target_user, target_email, entity, action, role_before, role_after, cargo_before, cargo_after)
  values (r.institution_id, auth.uid(), r.user_id, (select lower(u.email) from auth.users u where u.id = r.user_id), 'vinculo',
    case tg_op when 'INSERT' then 'concedido' when 'UPDATE' then 'alterado' else 'retirado' end,
    case when tg_op <> 'INSERT' then old.role end, case when tg_op <> 'DELETE' then new.role end,
    case when tg_op <> 'INSERT' then old.cargo end, case when tg_op <> 'DELETE' then new.cargo end);
  return r;
end $$;
create trigger vertice_access_audit_membership after insert or update or delete on public.vertice_memberships
  for each row execute function vertice_private.access_audit_membership();

create function vertice_private.access_audit_invite() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record := coalesce(new, old);
begin
  if tg_op = 'UPDATE' and new.role is not distinct from old.role and new.cargo is not distinct from old.cargo
     and new.accepted_at is not distinct from old.accepted_at then return new; end if;
  insert into public.vertice_access_audit(institution_id, actor, target_email, entity, action, role_before, role_after, cargo_before, cargo_after)
  values (r.institution_id, auth.uid(), r.email, 'convite',
    case when tg_op = 'INSERT' then 'convidado' when tg_op = 'DELETE' then 'convite_cancelado'
         when old.accepted_at is null and new.accepted_at is not null then 'convite_aceito' else 'convite_alterado' end,
    case when tg_op <> 'INSERT' then old.role end, case when tg_op <> 'DELETE' then new.role end,
    case when tg_op <> 'INSERT' then old.cargo end, case when tg_op <> 'DELETE' then new.cargo end);
  return r;
end $$;
create trigger vertice_access_audit_invite after insert or update or delete on public.vertice_invites
  for each row execute function vertice_private.access_audit_invite();

create function vertice_private.access_audit_course_function() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.active is not distinct from old.active and new.course_role is not distinct from old.course_role then return new; end if;
  insert into public.vertice_access_audit(institution_id, actor, target_user, target_email, entity, action, role_before, role_after, course_id)
  values (new.institution_id, auth.uid(), new.user_id, (select lower(u.email) from auth.users u where u.id = new.user_id), 'funcao_curso',
    case when tg_op = 'INSERT' and new.active then 'concedido' when new.active then 'alterado' else 'retirado' end,
    case when tg_op = 'UPDATE' and old.active then old.course_role end, case when new.active then new.course_role end, new.course_id);
  return new;
end $$;
create trigger vertice_access_audit_course_function after insert or update on public.vertice_course_staff_functions
  for each row execute function vertice_private.access_audit_course_function();

-- 3. O convite leva o cargo para o vínculo.
create or replace function public.vertice_accept_invites()
 returns integer language plpgsql security definer set search_path to '' as $function$
declare uid uuid := auth.uid(); mail text; n integer := 0;
begin
 if uid is null or coalesce(auth.jwt()->>'aal','') <> 'aal2' then return 0; end if;
 select lower(u.email) into mail from auth.users u where u.id = uid and u.email_confirmed_at is not null;
 if mail is null then return 0; end if;
 insert into public.vertice_memberships(user_id, institution_id, role, cargo)
  select uid, i.institution_id, i.role, i.cargo from public.vertice_invites i
  where i.email = mail and i.accepted_at is null
 on conflict (user_id, institution_id) do nothing;
 update public.vertice_invites set accepted_at = now() where email = mail and accepted_at is null;
 get diagnostics n = row_count;
 return n;
end; $function$;

-- 4. O convidado vê o próprio convite antes do segundo fator, para saber que precisa ativá-lo.
-- Só os convites do próprio e-mail confirmado; nada de outras pessoas.
create function public.vertice_my_pending_invites() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('institution', inst.name, 'role', i.role, 'cargo', i.cargo, 'createdAt', i.created_at) order by i.created_at), '[]'::jsonb)
  from auth.users u
  join public.vertice_invites i on i.email = lower(u.email) and i.accepted_at is null
  join public.vertice_institutions inst on inst.id = i.institution_id
  where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

-- 5. Quem pode alterar quem (mesma regra das políticas de produção).
create function vertice_private.access_can_manage(p_institution uuid, p_target_role text, p_new_role text, p_target_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(vertice_private.is_master()
    or (vertice_private.member_role(p_institution) = 'gestor'
        and coalesce(p_target_role, 'equipe') in ('equipe','leitor') and coalesce(p_new_role, 'equipe') in ('equipe','leitor')
        and p_target_user is distinct from auth.uid()), false)
$$;

-- 6. Painel de acessos da instituição (gestor ou Master, com MFA).
create function public.vertice_access_panel(p_institution uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not vertice_private.has_role(p_institution, array['gestor']) then raise exception 'acesso negado ou MFA pendente' using errcode = '42501'; end if;
  return jsonb_build_object(
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
        'userId', m.user_id, 'email', lower(u.email), 'role', m.role, 'cargo', m.cargo, 'since', m.created_at, 'lastSignIn', u.last_sign_in_at,
        'mfa', exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified'),
        'functions', (select coalesce(jsonb_agg(jsonb_build_object('courseId', s.course_id, 'course', c.name, 'role', s.course_role) order by c.name), '[]'::jsonb)
                      from public.vertice_course_staff_functions s join public.vertice_courses c on c.id = s.course_id
                      where s.institution_id = p_institution and s.user_id = m.user_id and s.active),
        'manageable', vertice_private.access_can_manage(p_institution, m.role, m.role, m.user_id)) order by m.role, lower(u.email)), '[]'::jsonb)
      from public.vertice_memberships m join auth.users u on u.id = m.user_id where m.institution_id = p_institution),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'email', i.email, 'role', i.role, 'cargo', i.cargo, 'createdAt', i.created_at,
        'state', case when u.id is null then 'sem_conta' when u.email_confirmed_at is null then 'email_nao_confirmado'
                      when not exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified') then 'sem_mfa'
                      else 'pronto' end,
        'lastSignIn', u.last_sign_in_at,
        'manageable', vertice_private.access_can_manage(p_institution, i.role, i.role, null)) order by i.created_at), '[]'::jsonb)
      from public.vertice_invites i left join auth.users u on lower(u.email) = i.email
      where i.institution_id = p_institution and i.accepted_at is null),
    'audit', (select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'actor', lower(ua.email), 'target', a.target_email, 'entity', a.entity, 'action', a.action,
        'roleBefore', a.role_before, 'roleAfter', a.role_after, 'cargoBefore', a.cargo_before, 'cargoAfter', a.cargo_after, 'course', c.name) order by a.at desc, a.id desc), '[]'::jsonb)
      from (select * from public.vertice_access_audit x where x.institution_id = p_institution order by x.at desc, x.id desc limit 200) a
      left join auth.users ua on ua.id = a.actor left join public.vertice_courses c on c.id = a.course_id),
    'canInviteGestor', vertice_private.is_master());
end $$;

-- 7. Alterar nível e cargo, retirar acesso e ajustar convite, com a mesma regra e trilha.
create function public.vertice_member_update(p_institution uuid, p_user uuid, p_role text, p_cargo text)
returns void language plpgsql security definer set search_path = '' as $$
declare cur public.vertice_memberships;
begin
  select * into cur from public.vertice_memberships where institution_id = p_institution and user_id = p_user for update;
  if cur.user_id is null then raise exception 'vínculo inexistente' using errcode = '22023'; end if;
  if p_role not in ('gestor','equipe','leitor') or not vertice_private.cargo_valido(p_cargo) then raise exception 'perfil ou cargo inválido' using errcode = '22023'; end if;
  if not vertice_private.access_can_manage(p_institution, cur.role, p_role, p_user) then raise exception 'sem permissão' using errcode = '42501'; end if;
  update public.vertice_memberships set role = p_role, cargo = p_cargo where institution_id = p_institution and user_id = p_user;
end $$;

create function public.vertice_member_remove(p_institution uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare cur public.vertice_memberships;
begin
  select * into cur from public.vertice_memberships where institution_id = p_institution and user_id = p_user for update;
  if cur.user_id is null then raise exception 'vínculo inexistente' using errcode = '22023'; end if;
  if not vertice_private.access_can_manage(p_institution, cur.role, cur.role, p_user) then raise exception 'sem permissão' using errcode = '42501'; end if;
  -- Funções de curso saem junto, com registro de quem retirou.
  update public.vertice_course_staff_functions set active = false, revoked_by = auth.uid(), revoked_at = now()
   where institution_id = p_institution and user_id = p_user and active;
  delete from public.vertice_memberships where institution_id = p_institution and user_id = p_user;
end $$;

create function public.vertice_invite_update(p_invite uuid, p_role text, p_cargo text)
returns void language plpgsql security definer set search_path = '' as $$
declare cur public.vertice_invites;
begin
  select * into cur from public.vertice_invites where id = p_invite and accepted_at is null for update;
  if cur.id is null then raise exception 'convite inexistente ou já aceito' using errcode = '22023'; end if;
  if p_role not in ('gestor','equipe','leitor') or not vertice_private.cargo_valido(p_cargo) then raise exception 'perfil ou cargo inválido' using errcode = '22023'; end if;
  if not vertice_private.access_can_manage(cur.institution_id, cur.role, p_role, null) then raise exception 'sem permissão' using errcode = '42501'; end if;
  update public.vertice_invites set role = p_role, cargo = p_cargo where id = p_invite;
end $$;

revoke all on function vertice_private.cargo_valido(text), vertice_private.access_audit_immutable(), vertice_private.access_audit_membership(),
  vertice_private.access_audit_invite(), vertice_private.access_audit_course_function(),
  vertice_private.access_can_manage(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function vertice_private.cargo_valido(text) to authenticated, service_role;
revoke all on function public.vertice_my_pending_invites(), public.vertice_access_panel(uuid), public.vertice_member_update(uuid, uuid, text, text),
  public.vertice_member_remove(uuid, uuid), public.vertice_invite_update(uuid, text, text) from public, anon;
grant execute on function public.vertice_my_pending_invites(), public.vertice_access_panel(uuid), public.vertice_member_update(uuid, uuid, text, text),
  public.vertice_member_remove(uuid, uuid), public.vertice_invite_update(uuid, text, text) to authenticated;

-- 8. Painel de controle da gestão: pendências e indicadores, contados das tabelas de origem. Cada número diz
-- de onde vem; parte cuja fonte não existe volta nula (nunca zero inventado).
create function public.vertice_management_overview(p_institution uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_alerts bigint; v_certs bigint; v_cov jsonb;
begin
  if not vertice_private.has_role(p_institution, array['gestor']) then raise exception 'acesso negado ou MFA pendente' using errcode = '42501'; end if;
  if to_regclass('vertice_automation.alert') is not null then
    execute 'select count(*) from vertice_automation.alert where institution_id = $1 and status in (''pending_review'',''approved'',''in_progress'',''completed'')' into v_alerts using p_institution;
  end if;
  if to_regprocedure('vertice_private.certificate_eligible(text,uuid)') is not null then
    execute $q$
      select count(*) from (
        select 'ensino' k, a.id s from public.vertice_teaching_activities a where a.institution_id = $1 and a.status = 'validada'
        union all select 'extensao', p.id from public.vertice_extension_projects p where p.institution_id = $1 and p.deleted_at is null) o,
      lateral vertice_private.certificate_eligible(o.k, o.s) e
      where not exists (select 1 from public.vertice_certificates c where c.kind = o.k and c.source_id = o.s and c.holder_ref = e.holder_ref and c.status = 'emitido')$q$
    into v_certs using p_institution;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('section', x.sec, 'applicable', x.aplicaveis, 'validated', x.validadas) order by x.sec), '[]'::jsonb) into v_cov
  from (select r.repository_section sec, count(*) aplicaveis,
               count(*) filter (where exists (select 1 from public.vertice_repository_files f where f.request_id = r.id and f.status = 'validado')) validadas
        from public.vertice_repository_requests r
        where r.institution_id = p_institution and r.active and not coalesce(r.not_applicable, false)
          and r.repository_section in ('instrumento','recredenciamento_2017','novo_instrumento_2026_curso','novo_instrumento_2026_institucional')
        group by 1) x;
  return jsonb_build_object(
    'pending', jsonb_build_object(
      'documentsToValidate', (select count(*) from public.vertice_repository_requests r where r.institution_id = p_institution and r.active
          and exists (select 1 from public.vertice_repository_files f where f.request_id = r.id and f.status = 'enviado')
          and not exists (select 1 from public.vertice_repository_files f where f.request_id = r.id and f.status = 'validado')),
      'overdueRequests', (select count(*) from public.vertice_repository_requests r where r.institution_id = p_institution and r.active
          and not coalesce(r.not_applicable, false) and r.due_date < current_date
          and not exists (select 1 from public.vertice_repository_files f where f.request_id = r.id and f.status in ('enviado','validado'))),
      'overdueActions', (select count(*) from public.vertice_actions a where a.institution_id = p_institution
          and a.status in ('nao_iniciada','em_andamento','bloqueada') and coalesce(a.due_date, a.when_deadline) < current_date),
      'overdueGoals', (select count(*) from public.vertice_goals g where g.institution_id = p_institution and g.status in ('ativa','planejada') and g.due_date < current_date),
      'cpaWithoutEvidence', (select count(*) from public.vertice_cpa_actions c where c.institution_id = p_institution and c.status = 'executada'
          and nullif(btrim(coalesce(c.evidence_description, '')), '') is null and nullif(btrim(coalesce(c.evidence_url, '')), '') is null),
      'automationAlerts', v_alerts,
      'certificatesToIssue', v_certs),
    'indicators', jsonb_build_object(
      'courses', (select jsonb_build_object('active', count(*) filter (where status = 'ativo'), 'phasingOut', count(*) filter (where status = 'em_extincao'))
                  from public.vertice_courses where institution_id = p_institution),
      'goals', (select jsonb_build_object('active', count(*) filter (where status = 'ativa'), 'planned', count(*) filter (where status = 'planejada'),
                  'done', count(*) filter (where status in ('concluida','atingida'))) from public.vertice_goals where institution_id = p_institution),
      'actions', (select jsonb_build_object('total', count(*), 'done', count(*) filter (where status = 'concluida'), 'running', count(*) filter (where status = 'em_andamento'))
                  from public.vertice_actions where institution_id = p_institution),
      'documentCoverage', v_cov),
    'generatedAt', now());
end $$;
revoke all on function public.vertice_management_overview(uuid) from public, anon;
grant execute on function public.vertice_management_overview(uuid) to authenticated;
