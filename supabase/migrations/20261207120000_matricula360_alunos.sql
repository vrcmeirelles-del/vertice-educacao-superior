-- Matrícula 360° → Vértice: acolhida automática dos alunos efetivados.
--   * O Master vincula a instituição com uma chave de integração de escopo exclusivo "vertice_alunos" (cofre/vault,
--     nunca em tabela legível nem no navegador). É uma chave diferente da de indicadores.
--   * A função de borda vertice-m360-alunos lê os eventos (efetivada, atualizada, cancelada, removida), cria ou atualiza
--     o aluno no cadastro (vertice_student_registry) no curso cujo código bate com codigo_vertice, envia as boas-vindas
--     (opcional, desligado por padrão), convida ao Fato & Ordem (opcional, desligado por padrão) e devolve o resultado
--     ao Matrícula 360°.
--   * O CPF não entra no banco da Vértice em claro: a função manda só o hash SHA-256 (mesmo padrão do cadastro atual).
--   * vertice_private.m360_students guarda só a correspondência e a situação, sem dado pessoal.
--   * Se a instituição editar nome, e-mail ou matrícula na Vértice, o Matrícula 360° deixa de sobrescrever esses campos.
-- Idempotente. Aplicar no SQL Editor do projeto da Vértice e registrar em supabase_migrations.schema_migrations
-- (ver UPDATE_MATRICULA360_ALUNOS_20261207.md).
begin;

-- Pré-requisitos: sem eles, a migração para aqui com uma mensagem clara e nada é gravado.
do $pre$
begin
  if to_regclass('public.vertice_student_registry') is null then
    raise exception 'Pré-requisito ausente: tabela public.vertice_student_registry (cadastro de alunos). Confira se está no projeto da Vértice.';
  end if;
  if to_regprocedure('public.vertice_m360_access(uuid)') is null then
    raise exception 'Pré-requisito ausente: aplique antes a migração 20261203120000_matricula360_indicadores (função vertice_m360_access).';
  end if;
  if to_regclass('vault.secrets') is null or not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                                       where n.nspname = 'vault' and p.proname = 'create_secret') then
    raise exception 'Pré-requisito ausente: cofre do Supabase (extensão supabase_vault).';
  end if;
end $pre$;

create table if not exists vertice_private.m360_alunos_links (
  institution_id uuid primary key references public.vertice_institutions(id) on delete cascade,
  endpoint text not null check (endpoint ~ '^https://[a-z0-9]{20}\.supabase\.co$'),
  publishable_key text not null check (publishable_key ~ '^sb_publishable_[A-Za-z0-9_-]{20,80}$'),
  secret_id uuid not null,
  key_prefix text not null check (key_prefix ~ '^m360_[0-9a-f]{7}$'),
  enabled boolean not null default true,
  welcome_email boolean not null default false,
  fato_ordem_invite boolean not null default false,
  read_cursor bigint not null default 0 check (read_cursor >= 0),
  running_since timestamptz,
  last_run_at timestamptz,
  last_run_status text check (last_run_status in ('ok', 'parcial', 'erro')),
  last_run_message text check (length(last_run_message) <= 300),
  last_run_counts jsonb,
  configured_by uuid not null,
  configured_at timestamptz not null default now()
);
alter table vertice_private.m360_alunos_links enable row level security;
revoke all on vertice_private.m360_alunos_links from public, anon, authenticated;

create table if not exists vertice_private.m360_students (
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  m360_id bigint not null check (m360_id > 0),
  registry_id uuid references public.vertice_student_registry(id) on delete set null,
  course_id uuid references public.vertice_courses(id) on delete set null,
  status text not null check (status in ('ativo', 'pendente', 'cancelado', 'removido')),
  pending_reason text check (pending_reason in ('curso_sem_codigo', 'curso_nao_encontrado', 'curso_repetido', 'dados_incompletos',
                                                'matricula_em_uso', 'nao_efetivada', 'exclusao_bloqueada')),
  written_digest text,
  last_event_id bigint not null check (last_event_id > 0),
  welcome_status text check (welcome_status in ('enviado', 'falhou', 'sem_consentimento')),
  welcome_at timestamptz,
  fo_invite text check (fo_invite in ('enviado', 'confirmado', 'recusado', 'falhou')),
  fo_invite_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (institution_id, m360_id)
);
create index if not exists m360_students_registry on vertice_private.m360_students(registry_id);
create index if not exists m360_students_pending on vertice_private.m360_students(institution_id, last_event_id) where status = 'pendente';
alter table vertice_private.m360_students enable row level security;
revoke all on vertice_private.m360_students from public, anon, authenticated;

-- Situação do vínculo, sem a chave e sem dado pessoal (Gestor da instituição ou Master, com segundo fator).
create or replace function public.vertice_m360_alunos_status(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l vertice_private.m360_alunos_links;
begin
  if not public.vertice_m360_access(target) then raise exception 'not_authorized' using errcode = '42501'; end if;
  select * into l from vertice_private.m360_alunos_links where institution_id = target;
  return jsonb_build_object(
    'configured', found,
    'project', case when found then substring(l.endpoint from '^https://([a-z0-9]{20})\.') end,
    'key_prefix', l.key_prefix, 'configured_at', l.configured_at,
    'enabled', coalesce(l.enabled, false), 'welcome_email', coalesce(l.welcome_email, false), 'fato_ordem_invite', coalesce(l.fato_ordem_invite, false),
    'read_cursor', l.read_cursor, 'running', l.running_since is not null and l.running_since > now() - interval '10 minutes',
    'last_run_at', l.last_run_at, 'last_run_status', l.last_run_status, 'last_run_message', l.last_run_message, 'last_run_counts', l.last_run_counts,
    'can_configure', vertice_private.is_master(),
    'totals', (select jsonb_build_object(
        'ativos', count(*) filter (where s.status = 'ativo'), 'pendentes', count(*) filter (where s.status = 'pendente'),
        'cancelados', count(*) filter (where s.status = 'cancelado'), 'removidos', count(*) filter (where s.status = 'removido'),
        'boas_vindas', count(*) filter (where s.welcome_status = 'enviado'), 'convites_fo', count(*) filter (where s.fo_invite is not null and s.fo_invite <> 'falhou'))
      from vertice_private.m360_students s where s.institution_id = target),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('m360_id', s.m360_id, 'reason', s.pending_reason, 'updated_at', s.updated_at) order by s.updated_at desc)
      from (select * from vertice_private.m360_students x where x.institution_id = target and x.status = 'pendente' order by x.updated_at desc limit 50) s), '[]'::jsonb));
end $$;
revoke all on function public.vertice_m360_alunos_status(uuid) from public, anon;
grant execute on function public.vertice_m360_alunos_status(uuid) to authenticated;

-- Vincular ou trocar a chave (só Master). A chave vai para o cofre; a leitura recomeça do ponto em que parou.
create or replace function public.vertice_m360_alunos_configure(target uuid, p_endpoint text, p_publishable text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l vertice_private.m360_alunos_links; v_secret uuid; v_name text := 'm360_alunos_' || target::text;
  v_desc text := 'Chave de integração do Matrícula 360° (escopo vertice_alunos)';
begin
  if not vertice_private.is_master() then raise exception 'not_authorized' using errcode = '42501'; end if;
  if not exists (select 1 from public.vertice_institutions i where i.id = target) then raise exception 'institution_not_found' using errcode = '22023'; end if;
  p_endpoint := rtrim(btrim(coalesce(p_endpoint, '')), '/'); p_publishable := btrim(coalesce(p_publishable, '')); p_key := btrim(coalesce(p_key, ''));
  if p_endpoint !~ '^https://[a-z0-9]{20}\.supabase\.co$' then raise exception 'invalid_endpoint' using errcode = '22023'; end if;
  if p_publishable !~ '^sb_publishable_[A-Za-z0-9_-]{20,80}$' then raise exception 'invalid_publishable_key' using errcode = '22023'; end if;
  if p_key !~ '^m360_[0-9a-f]{64}$' then raise exception 'invalid_integration_key' using errcode = '22023'; end if;
  select * into l from vertice_private.m360_alunos_links where institution_id = target;
  if found and exists (select 1 from vault.secrets s where s.id = l.secret_id) then
    perform vault.update_secret(l.secret_id, p_key, v_name, v_desc);
    v_secret := l.secret_id;
  else
    delete from vault.secrets where name = v_name;
    v_secret := vault.create_secret(p_key, v_name, v_desc);
  end if;
  insert into vertice_private.m360_alunos_links(institution_id, endpoint, publishable_key, secret_id, key_prefix, configured_by)
  values (target, p_endpoint, p_publishable, v_secret, left(p_key, 12), auth.uid())
  on conflict (institution_id) do update set endpoint = excluded.endpoint, publishable_key = excluded.publishable_key,
    secret_id = excluded.secret_id, key_prefix = excluded.key_prefix, configured_by = excluded.configured_by, configured_at = now();
  insert into public.vertice_audit(actor, table_name, action, record_id) values (auth.uid(), 'vertice_m360_alunos_links', 'configure', target::text);
  return public.vertice_m360_alunos_status(target);
end $$;
revoke all on function public.vertice_m360_alunos_configure(uuid, text, text, text) from public, anon;
grant execute on function public.vertice_m360_alunos_configure(uuid, text, text, text) to authenticated;

-- Ligar/desligar a leitura, as boas-vindas por e-mail e o convite ao Fato & Ordem (Gestor ou Master). Nulo mantém.
create or replace function public.vertice_m360_alunos_options(target uuid, p_enabled boolean, p_welcome_email boolean, p_fato_ordem_invite boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.vertice_m360_access(target) then raise exception 'not_authorized' using errcode = '42501'; end if;
  update vertice_private.m360_alunos_links set enabled = coalesce(p_enabled, enabled), welcome_email = coalesce(p_welcome_email, welcome_email),
    fato_ordem_invite = coalesce(p_fato_ordem_invite, fato_ordem_invite) where institution_id = target;
  if not found then raise exception 'not_configured' using errcode = '22023'; end if;
  insert into public.vertice_audit(actor, table_name, action, record_id) values (auth.uid(), 'vertice_m360_alunos_links',
    'options:' || concat_ws(',', 'leitura=' || p_enabled, 'boas_vindas=' || p_welcome_email, 'fato_ordem=' || p_fato_ordem_invite), target::text);
  return public.vertice_m360_alunos_status(target);
end $$;
revoke all on function public.vertice_m360_alunos_options(uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.vertice_m360_alunos_options(uuid, boolean, boolean, boolean) to authenticated;

-- Reprocessar pendências (depois de cadastrar o código do curso): a próxima leitura recomeça antes da pendência mais antiga.
create or replace function public.vertice_m360_alunos_reprocess(target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_min bigint;
begin
  if not public.vertice_m360_access(target) then raise exception 'not_authorized' using errcode = '42501'; end if;
  select min(last_event_id) into v_min from vertice_private.m360_students where institution_id = target and status = 'pendente';
  if v_min is not null then
    update vertice_private.m360_alunos_links set read_cursor = least(read_cursor, v_min - 1) where institution_id = target;
  end if;
  insert into public.vertice_audit(actor, table_name, action, record_id) values (auth.uid(), 'vertice_m360_alunos_links', 'reprocess', target::text);
  return public.vertice_m360_alunos_status(target);
end $$;
revoke all on function public.vertice_m360_alunos_reprocess(uuid) from public, anon;
grant execute on function public.vertice_m360_alunos_reprocess(uuid) to authenticated;

-- Desvincular (só Master): apaga a chave do cofre. Alunos já acolhidos permanecem no cadastro da Vértice.
create or replace function public.vertice_m360_alunos_disconnect(target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l vertice_private.m360_alunos_links;
begin
  if not vertice_private.is_master() then raise exception 'not_authorized' using errcode = '42501'; end if;
  delete from vertice_private.m360_alunos_links where institution_id = target returning * into l;
  if found then delete from vault.secrets where id = l.secret_id; end if;
  insert into public.vertice_audit(actor, table_name, action, record_id) values (auth.uid(), 'vertice_m360_alunos_links', 'disconnect', target::text);
  return jsonb_build_object('configured', false);
end $$;
revoke all on function public.vertice_m360_alunos_disconnect(uuid) from public, anon;
grant execute on function public.vertice_m360_alunos_disconnect(uuid) to authenticated;

-- ---------------------------------------------------------------- só a função de borda (service_role)
-- Instituições com leitura ligada (rotina agendada).
create or replace function public.vertice_m360_alunos_due() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(l.institution_id order by l.last_run_at nulls first), '{}')
    from vertice_private.m360_alunos_links l join public.vertice_institutions i on i.id = l.institution_id
   where l.enabled and i.status = 'ativa';
$$;

-- Reserva a execução (uma por instituição a cada 10 minutos) e entrega credencial, cursor e opções.
create or replace function public.vertice_m360_alunos_claim(target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l vertice_private.m360_alunos_links;
begin
  update vertice_private.m360_alunos_links set running_since = now()
   where institution_id = target and enabled and (running_since is null or running_since < now() - interval '10 minutes')
  returning * into l;
  if not found then
    return jsonb_build_object('claimed', false, 'reason', case
      when not exists (select 1 from vertice_private.m360_alunos_links where institution_id = target) then 'not_configured'
      when exists (select 1 from vertice_private.m360_alunos_links where institution_id = target and not enabled) then 'disabled'
      else 'running' end);
  end if;
  return jsonb_build_object('claimed', true, 'endpoint', l.endpoint, 'publishable_key', l.publishable_key,
    'key', (select d.decrypted_secret from vault.decrypted_secrets d where d.id = l.secret_id),
    'cursor', l.read_cursor, 'welcome_email', l.welcome_email, 'fato_ordem_invite', l.fato_ordem_invite);
end $$;

-- Aplica uma página de eventos já higienizados pela função de borda (sem CPF em claro).
-- Evento: {evento_id, tipo, m360_id, situacao?, nome?, email?, cpf_hash?, numero_matricula?, codigo_vertice?, aceita_email?}
-- Devolve, por evento: {evento_id, m360_id, resultado, detalhe, vertice_ref?, course_id?, welcome?, fato_ordem?}
create or replace function public.vertice_m360_alunos_apply(target uuid, p_events jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l vertice_private.m360_alunos_links; e jsonb; s vertice_private.m360_students; r public.vertice_student_registry;
  out jsonb := '[]'::jsonb; v_tipo text; v_id bigint; v_ev bigint; v_code text; v_course uuid; v_n int;
  v_nome text; v_email text; v_hash text; v_mat text; v_digest text; v_reg uuid; v_owned boolean; v_res text; v_det text; v_new boolean;
  v_missing text[];
begin
  select * into l from vertice_private.m360_alunos_links where institution_id = target;
  if not found then raise exception 'not_configured' using errcode = '22023'; end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 200 then raise exception 'events_invalid' using errcode = '22023'; end if;
  for e in select * from jsonb_array_elements(p_events) loop
    v_tipo := e->>'tipo'; v_ev := (e->>'evento_id')::bigint; v_id := (e->>'m360_id')::bigint;
    if v_tipo not in ('efetivada', 'atualizada', 'cancelada', 'removida') or v_ev is null or v_ev <= 0 or v_id is null or v_id <= 0 then
      raise exception 'event_invalid' using errcode = '22023';
    end if;
    select * into s from vertice_private.m360_students where institution_id = target and m360_id = v_id for update;
    v_res := null; v_det := null; v_reg := null; v_course := null; v_new := false;

    if v_tipo = 'cancelada' then
      if s.m360_id is null then
        v_res := 'ignorado'; v_det := 'Aluno não estava na Vértice.';
      else
        if s.registry_id is not null then
          update public.vertice_student_registry set academic_status = 'cancelled', updated_at = now() where id = s.registry_id;
        end if;
        update vertice_private.m360_students set status = 'cancelado', pending_reason = null, last_event_id = greatest(last_event_id, v_ev), updated_at = now()
         where institution_id = target and m360_id = v_id;
        v_res := 'ignorado'; v_det := 'Acesso desativado na Vértice.'; v_reg := s.registry_id;
      end if;

    elsif v_tipo = 'removida' then
      if s.m360_id is null then
        v_res := 'ignorado'; v_det := 'Aluno não estava na Vértice.';
      else
        v_reg := s.registry_id;
        if s.registry_id is not null then
          begin
            delete from public.vertice_student_registry where id = s.registry_id;
            v_reg := null;
          exception when foreign_key_violation then
            update public.vertice_student_registry set academic_status = 'cancelled', updated_at = now() where id = s.registry_id;
          end;
        end if;
        update vertice_private.m360_students set status = case when v_reg is null then 'removido' else 'pendente' end,
          pending_reason = case when v_reg is null then null else 'exclusao_bloqueada' end,
          registry_id = v_reg, written_digest = case when v_reg is null then null else written_digest end,
          last_event_id = greatest(last_event_id, v_ev), updated_at = now()
         where institution_id = target and m360_id = v_id;
        if v_reg is null then v_res := 'ignorado'; v_det := 'Dados do aluno removidos da Vértice.';
        else v_res := 'erro'; v_det := 'O aluno tem registros acadêmicos na Vértice: acesso desativado; a exclusão exige análise da instituição.'; end if;
      end if;

    else -- efetivada | atualizada
      v_code := nullif(btrim(e->>'codigo_vertice'), '');
      v_nome := nullif(btrim(e->>'nome'), ''); v_email := lower(nullif(btrim(e->>'email'), ''));
      v_hash := nullif(e->>'cpf_hash', ''); v_mat := nullif(btrim(e->>'numero_matricula'), '');
      if coalesce(e->>'situacao', 'efetivada') <> 'efetivada' then
        v_res := 'ignorado'; v_det := 'Matrícula não efetivada no momento da leitura.';
        if s.m360_id is null then
          insert into vertice_private.m360_students(institution_id, m360_id, status, pending_reason, last_event_id)
          values (target, v_id, 'pendente', 'nao_efetivada', v_ev);
        end if;
      else
        if v_code is not null then
          select count(*), min(c.id::text)::uuid into v_n, v_course from public.vertice_courses c
           where c.institution_id = target and lower(btrim(c.code)) = lower(v_code);
        end if;
        v_missing := array_remove(array[case when v_nome is null then 'nome' end, case when v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'e-mail' end,
          case when v_hash is null or v_hash !~ '^[0-9a-f]{64}$' then 'CPF' end, case when v_mat is null then 'número de matrícula' end], null);
        if v_code is null then
          v_res := 'pendente_curso'; v_det := 'O curso não tem código da Vértice no Matrícula 360°.'; s.pending_reason := 'curso_sem_codigo';
        elsif v_n = 0 then
          v_res := 'pendente_curso'; v_det := left('Código de curso ' || v_code || ' não encontrado na Vértice.', 300); s.pending_reason := 'curso_nao_encontrado';
        elsif v_n > 1 then
          v_res := 'pendente_curso'; v_det := left('Código de curso ' || v_code || ' repetido na Vértice.', 300); s.pending_reason := 'curso_repetido';
        elsif cardinality(v_missing) > 0 then
          v_res := 'erro'; v_det := 'Dados incompletos no Matrícula 360°: ' || array_to_string(v_missing, ', ') || '.'; s.pending_reason := 'dados_incompletos';
        end if;
        if v_res is not null then
          insert into vertice_private.m360_students(institution_id, m360_id, status, pending_reason, last_event_id)
          values (target, v_id, 'pendente', s.pending_reason, v_ev)
          on conflict (institution_id, m360_id) do update set status = case when vertice_private.m360_students.status = 'ativo' then 'ativo' else 'pendente' end,
            pending_reason = case when vertice_private.m360_students.status = 'ativo' then null else excluded.pending_reason end,
            last_event_id = greatest(vertice_private.m360_students.last_event_id, excluded.last_event_id), updated_at = now();
          v_course := null;
        else
          v_digest := md5(v_nome || chr(10) || v_email || chr(10) || v_mat);
          r := null;
          if s.registry_id is not null then select * into r from public.vertice_student_registry where id = s.registry_id for update; end if;
          if r.id is null then
            -- Mesmo aluno já cadastrado pela instituição (mesma matrícula e mesmo CPF): adota o cadastro.
            select * into r from public.vertice_student_registry where institution_id = target and enrollment_code = v_mat for update;
            if r.id is not null and r.cpf_hash is distinct from v_hash then
              v_res := 'erro'; v_det := 'O número de matrícula já pertence a outro aluno na Vértice.';
            elsif r.id is null then
              select * into r from public.vertice_student_registry where institution_id = target and cpf_hash = v_hash and course_id = v_course
               order by imported_at desc limit 1 for update;
            end if;
          end if;
          if v_res is null then
            v_owned := r.id is null or s.written_digest is not distinct from md5(r.full_name || chr(10) || r.email || chr(10) || r.enrollment_code);
            begin
              if r.id is null then
                insert into public.vertice_student_registry(institution_id, course_id, enrollment_code, cpf_hash, full_name, email, academic_status, verified)
                values (target, v_course, v_mat, v_hash, v_nome, v_email, 'active', false) returning id into v_reg;
              elsif v_owned and s.written_digest is not null then
                update public.vertice_student_registry set course_id = v_course, enrollment_code = v_mat, cpf_hash = v_hash, full_name = v_nome, email = v_email,
                  academic_status = 'active', updated_at = now() where id = r.id;
                v_reg := r.id;
              else
                -- Cadastro da instituição (adotado ou editado na Vértice): mantém nome, e-mail e matrícula; atualiza curso e situação.
                update public.vertice_student_registry set course_id = v_course, academic_status = 'active', updated_at = now() where id = r.id;
                v_reg := r.id; v_owned := false;
              end if;
            exception when unique_violation then
              v_res := 'erro'; v_det := 'O número de matrícula já pertence a outro aluno na Vértice.';
            end;
          end if;
          if v_res is not null then
            insert into vertice_private.m360_students(institution_id, m360_id, status, pending_reason, last_event_id)
            values (target, v_id, 'pendente', 'matricula_em_uso', v_ev)
            on conflict (institution_id, m360_id) do update set status = 'pendente', pending_reason = 'matricula_em_uso',
              last_event_id = greatest(vertice_private.m360_students.last_event_id, excluded.last_event_id), updated_at = now();
            v_course := null;
          else
            insert into vertice_private.m360_students(institution_id, m360_id, registry_id, course_id, status, written_digest, last_event_id)
            values (target, v_id, v_reg, v_course, 'ativo', case when v_owned then v_digest end, v_ev)
            on conflict (institution_id, m360_id) do update set registry_id = excluded.registry_id, course_id = excluded.course_id, status = 'ativo',
              pending_reason = null, written_digest = case when v_owned then v_digest else vertice_private.m360_students.written_digest end,
              last_event_id = greatest(vertice_private.m360_students.last_event_id, excluded.last_event_id), updated_at = now();
            select * into s from vertice_private.m360_students where institution_id = target and m360_id = v_id;
            v_res := 'acolhido';
            v_det := case when not v_owned and r.id is not null then 'Cadastro já existente na Vértice: nome, e-mail e matrícula mantidos.' end;
            v_new := true;
          end if;
        end if;
      end if;
    end if;

    out := out || jsonb_strip_nulls(jsonb_build_object('evento_id', v_ev, 'm360_id', v_id, 'resultado', v_res, 'detalhe', v_det,
      'vertice_ref', v_reg::text, 'course_id', v_course::text,
      -- Boas-vindas: uma vez por aluno, só com a opção ligada; sem consentimento de e-mail, registra e não envia.
      'welcome', case when v_new and l.welcome_email and s.welcome_status is null then
                   case when coalesce((e->>'aceita_email')::boolean, false) then 'enviar' else 'sem_consentimento' end end,
      'fato_ordem', case when v_new and l.fato_ordem_invite and (s.fo_invite is null or s.fo_invite = 'falhou') then 'convidar' end));
  end loop;
  return out;
end $$;

-- Registra o que a função de borda fez fora do banco (e-mail e convite). Item: {m360_id, welcome?, fato_ordem?}
create or replace function public.vertice_m360_alunos_mark(target uuid, p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare x jsonb; n int := 0; v_w text; v_f text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then raise exception 'items_invalid' using errcode = '22023'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    v_w := x->>'welcome'; v_f := x->>'fato_ordem';
    if (v_w is not null and v_w not in ('enviado', 'falhou', 'sem_consentimento')) or (v_f is not null and v_f not in ('enviado', 'confirmado', 'recusado', 'falhou')) then
      raise exception 'item_invalid' using errcode = '22023';
    end if;
    update vertice_private.m360_students set
      welcome_status = case when v_w is not null and welcome_status is distinct from 'enviado' then v_w else welcome_status end,
      welcome_at = case when v_w is not null and welcome_status is distinct from 'enviado' then now() else welcome_at end,
      fo_invite = coalesce(v_f, fo_invite), fo_invite_at = case when v_f is not null then now() else fo_invite_at end, updated_at = now()
     where institution_id = target and m360_id = (x->>'m360_id')::bigint;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- Grava o cursor depois que o resultado foi devolvido ao Matrícula 360°.
create or replace function public.vertice_m360_alunos_commit(target uuid, p_cursor bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_cursor is null or p_cursor < 0 then raise exception 'cursor_invalid' using errcode = '22023'; end if;
  update vertice_private.m360_alunos_links set read_cursor = p_cursor where institution_id = target;
end $$;

-- Libera a execução e registra o resumo (só contagens e códigos, sem dado pessoal).
create or replace function public.vertice_m360_alunos_finish(target uuid, p_status text, p_message text, p_counts jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('ok', 'parcial', 'erro') then raise exception 'status_invalid' using errcode = '22023'; end if;
  update vertice_private.m360_alunos_links set running_since = null, last_run_at = now(), last_run_status = p_status,
    last_run_message = left(p_message, 300), last_run_counts = case when jsonb_typeof(p_counts) = 'object' then p_counts end
   where institution_id = target;
  insert into public.vertice_audit(actor, table_name, action, record_id) values (null, 'vertice_m360_alunos_links', 'run:' || p_status, target::text);
end $$;

-- Credencial e operações internas: só service_role.
revoke all on function public.vertice_m360_alunos_due() from public, anon, authenticated;
revoke all on function public.vertice_m360_alunos_claim(uuid) from public, anon, authenticated;
revoke all on function public.vertice_m360_alunos_apply(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.vertice_m360_alunos_mark(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.vertice_m360_alunos_commit(uuid, bigint) from public, anon, authenticated;
revoke all on function public.vertice_m360_alunos_finish(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.vertice_m360_alunos_due(), public.vertice_m360_alunos_claim(uuid), public.vertice_m360_alunos_apply(uuid, jsonb),
  public.vertice_m360_alunos_mark(uuid, jsonb), public.vertice_m360_alunos_commit(uuid, bigint),
  public.vertice_m360_alunos_finish(uuid, text, text, jsonb) to service_role;
commit;
