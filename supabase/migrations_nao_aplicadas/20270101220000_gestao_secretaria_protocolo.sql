-- Vértice Gestão · Secretaria acadêmica, bloco 1: protocolo de requerimentos com lançamento nativo.
-- O aluno abre o requerimento na Área do Estudante (ou a secretaria registra no balcão); a secretaria analisa,
-- pede complemento, defere, indefere ou atende, sempre com registro de quem fez e quando. Prazo em dias úteis
-- (sábado e domingo não contam; feriados não são conhecidos pelo sistema e não são descontados).
-- A decisão é sempre humana: o sistema só controla estados, prazos e a trilha. Indeferimento e cancelamento
-- exigem justificativa; pedido de complemento exige a orientação que o aluno vai ler.
-- Catálogo de tipos fixo e versionado (sec-protocolo-v1); a IES ajusta prazo, se o aluno pode abrir e se o tipo
-- está ativo. Os prazos padrão são sugestão de operação, não prazo legal, e podem ser alterados pela gestão.
-- Regime especial (exercícios domiciliares) continua no Acompanhamento Especial; não é duplicado aqui.
-- A situação acadêmica no cadastro não é alterada automaticamente por deferimento (o sistema oficial pode ser
-- outro, conforme o modo de operação da IES): a providência fica registrada no protocolo.
-- Acesso: Master e Gestor (gestão completa); pessoas autorizadas pela gestão como "operador" (registra, analisa,
-- decide) ou "consulta" (leitura). Cargo é só identificação. MFA segue a regra da instituição (aal_efetivo).
-- Aluno: só por service_role (Edge Function vertice-student-portal, após validar a sessão acadêmica).
-- Reversão: drop schema vertice_secretaria cascade; drop das funções public.vertice_gestao_sec_* e
--           public.vertice_student_portal_request*; delete do catálogo GEST_SECRETARIA_ACADEMICA.
begin;

create schema if not exists vertice_secretaria;

create table if not exists vertice_secretaria.staff (
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  user_id uuid not null,
  function text not null check (function in ('operador', 'consulta')),
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  primary key (institution_id, user_id)
);

create table if not exists vertice_secretaria.type_settings (
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  code text not null,
  sla_days smallint not null check (sla_days between 1 and 60),
  student_can_open boolean not null,
  active boolean not null,
  updated_by uuid not null,
  updated_at timestamptz not null default now(),
  primary key (institution_id, code)
);

create table if not exists vertice_secretaria.counters (
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  year int not null,
  last_number int not null default 0,
  primary key (institution_id, year)
);

create table if not exists vertice_secretaria.requests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  number text not null,
  student_id uuid not null references public.vertice_student_registry(id) on delete restrict,
  course_id uuid,
  type_code text not null,
  description text not null check (length(btrim(description)) between 3 and 2000),
  channel text not null check (channel in ('balcao', 'area_estudante')),
  status text not null default 'aberto'
    check (status in ('aberto', 'em_analise', 'pendente_aluno', 'deferido', 'indeferido', 'atendido', 'cancelado')),
  sla_days smallint not null,
  opened_at timestamptz not null default now(),
  due_date date not null,
  assigned_to uuid,
  closed_at timestamptz,
  closed_by uuid,
  created_by uuid,
  unique (institution_id, number),
  check ((status in ('deferido', 'indeferido', 'atendido', 'cancelado')) = (closed_at is not null))
);
create index if not exists requests_inst_status on vertice_secretaria.requests(institution_id, status, due_date);
create index if not exists requests_student on vertice_secretaria.requests(student_id, opened_at desc);

create table if not exists vertice_secretaria.request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references vertice_secretaria.requests(id) on delete cascade,
  institution_id uuid not null,
  kind text not null check (kind in ('aberto', 'status', 'comentario', 'atribuido', 'resposta_aluno')),
  from_status text,
  to_status text,
  note_internal text check (note_internal is null or length(note_internal) <= 1000),
  note_student text check (note_student is null or length(note_student) <= 1000),
  actor_kind text not null check (actor_kind in ('equipe', 'aluno')),
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists request_events_req on vertice_secretaria.request_events(request_id, created_at);

create table if not exists vertice_secretaria.audit (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  entity text not null,
  entity_id uuid,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['staff', 'type_settings', 'counters', 'requests', 'request_events', 'audit'] loop
    execute format('alter table vertice_secretaria.%I enable row level security', t);
    execute format('revoke all on vertice_secretaria.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- Catálogo de tipos (sec-protocolo-v1). kind: 'atendimento' termina em atendido ou indeferido;
-- 'decisao' termina em deferido ou indeferido. sla_days em dias úteis.
create or replace function vertice_private.sec_type_catalog()
returns table(code text, label text, kind text, sla_days smallint, student_can_open boolean, sort int)
language sql immutable set search_path = '' as $$
  values
    ('declaracao_matricula', 'Declaração de matrícula', 'atendimento', 2::smallint, true, 10),
    ('declaracao_frequencia', 'Declaração de frequência ou vínculo', 'atendimento', 2::smallint, true, 20),
    ('historico_parcial', 'Histórico escolar parcial', 'atendimento', 5::smallint, true, 30),
    ('conteudo_programatico', 'Conteúdo programático ou plano de ensino', 'atendimento', 10::smallint, true, 40),
    ('revisao_nota', 'Revisão de nota ou de prova', 'decisao', 5::smallint, true, 50),
    ('segunda_chamada', 'Segunda chamada de avaliação', 'decisao', 5::smallint, true, 60),
    ('aproveitamento_estudos', 'Aproveitamento de estudos', 'decisao', 20::smallint, true, 70),
    ('trancamento', 'Trancamento de matrícula', 'decisao', 10::smallint, true, 80),
    ('cancelamento', 'Cancelamento de matrícula', 'decisao', 10::smallint, true, 90),
    ('transferencia_externa', 'Transferência para outra instituição', 'decisao', 10::smallint, true, 100),
    ('reabertura', 'Reabertura de matrícula', 'decisao', 10::smallint, true, 110),
    ('colacao_grau', 'Colação de grau', 'decisao', 15::smallint, true, 120),
    ('outro', 'Outro assunto', 'decisao', 10::smallint, true, 130)
$$;

-- Tipos efetivos da instituição (catálogo + ajustes da gestão).
create or replace function vertice_private.sec_types(p_institution uuid)
returns table(code text, label text, kind text, sla_days smallint, student_can_open boolean, active boolean, sort int)
language sql stable security definer set search_path = '' as $$
  select c.code, c.label, c.kind, coalesce(s.sla_days, c.sla_days), coalesce(s.student_can_open, c.student_can_open),
    coalesce(s.active, true), c.sort
  from vertice_private.sec_type_catalog() c
  left join vertice_secretaria.type_settings s on s.institution_id = p_institution and s.code = c.code
$$;

-- Soma dias úteis (segunda a sexta) a uma data.
create or replace function vertice_private.sec_add_business_days(p_start date, p_days int)
returns date language plpgsql immutable set search_path = '' as $$
declare d date := p_start; n int := 0;
begin
  while n < p_days loop
    d := d + 1;
    if extract(isodow from d) < 6 then n := n + 1; end if;
  end loop;
  return d;
end $$;

create or replace function vertice_private.sec_level(p_institution uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or coalesce(vertice_private.aal_efetivo(), '') <> 'aal2' then null
    when vertice_private.is_master() or vertice_private.member_role(p_institution) = 'gestor' then 'gestao'
    else (select s.function from vertice_secretaria.staff s
           join public.vertice_memberships m on m.user_id = s.user_id and m.institution_id = s.institution_id
          where s.institution_id = p_institution and s.user_id = auth.uid())
  end
$$;

create or replace function vertice_private.sec_require(p_institution uuid, p_min text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v text := vertice_private.sec_level(p_institution);
  rank_of constant jsonb := '{"consulta":1,"operador":2,"gestao":3}';
begin
  if v is null or (rank_of->>v)::int < (rank_of->>p_min)::int then
    raise exception 'Sem permissão na Secretaria acadêmica desta instituição.' using errcode = '42501';
  end if;
  return v;
end $$;

create or replace function vertice_private.sec_audit(p_institution uuid, p_entity text, p_id uuid, p_action text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into vertice_secretaria.audit(institution_id, entity, entity_id, action, details, actor_id)
  values (p_institution, p_entity, p_id, p_action, coalesce(p_details, '{}'::jsonb), auth.uid())
$$;

-- Abre o protocolo (uso interno: balcão e Área do Estudante). Numeração AAAA/NNNNNN por instituição.
create or replace function vertice_private.sec_open(p_institution uuid, p_student uuid, p_type text, p_description text,
  p_channel text, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare st public.vertice_student_registry; t record; v_year int := extract(year from now() at time zone 'America/Sao_Paulo');
  v_n int; v_id uuid; v_number text; v_due date;
begin
  select * into st from public.vertice_student_registry where id = p_student and institution_id = p_institution;
  if not found then raise exception 'Estudante não encontrado nesta instituição.' using errcode = '42501'; end if;
  select * into t from vertice_private.sec_types(p_institution) x where x.code = p_type;
  if not found or not t.active then raise exception 'Tipo de requerimento indisponível.' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_description, ''))) < 3 or length(p_description) > 2000 then
    raise exception 'Descreva o pedido (3 a 2.000 caracteres).' using errcode = '22023'; end if;
  insert into vertice_secretaria.counters(institution_id, year, last_number) values (p_institution, v_year, 1)
  on conflict (institution_id, year) do update set last_number = vertice_secretaria.counters.last_number + 1
  returning last_number into v_n;
  v_number := v_year || '/' || lpad(v_n::text, 6, '0');
  v_due := vertice_private.sec_add_business_days((now() at time zone 'America/Sao_Paulo')::date, t.sla_days);
  insert into vertice_secretaria.requests(institution_id, number, student_id, course_id, type_code, description, channel, sla_days, due_date, created_by)
  values (p_institution, v_number, st.id, st.course_id, p_type, btrim(p_description), p_channel, t.sla_days, v_due, p_actor)
  returning id into v_id;
  insert into vertice_secretaria.request_events(request_id, institution_id, kind, to_status, actor_kind, actor_id)
  values (v_id, p_institution, 'aberto', 'aberto', case when p_channel = 'area_estudante' then 'aluno' else 'equipe' end, p_actor);
  return jsonb_build_object('id', v_id, 'number', v_number, 'dueDate', v_due, 'slaDays', t.sla_days);
end $$;

revoke all on function vertice_private.sec_type_catalog(), vertice_private.sec_types(uuid),
  vertice_private.sec_add_business_days(date, int), vertice_private.sec_level(uuid), vertice_private.sec_require(uuid, text),
  vertice_private.sec_audit(uuid, text, uuid, text, jsonb), vertice_private.sec_open(uuid, uuid, text, text, text, uuid)
  from public, anon, authenticated;

-- ===== Equipe da secretaria =====

create or replace function public.vertice_gestao_sec_setup(p_institution uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v text := vertice_private.sec_require(p_institution, 'consulta');
begin
  return jsonb_build_object('level', v, 'rulesVersion', 'sec-protocolo-v1',
    'types', (select jsonb_agg(jsonb_build_object('code', t.code, 'label', t.label, 'kind', t.kind, 'slaDays', t.sla_days,
        'studentCanOpen', t.student_can_open, 'active', t.active) order by t.sort) from vertice_private.sec_types(p_institution) t),
    'staff', case when v = 'gestao' then coalesce((select jsonb_agg(jsonb_build_object('userId', s.user_id, 'email', u.email,
        'function', s.function, 'grantedAt', s.granted_at) order by u.email)
      from vertice_secretaria.staff s left join auth.users u on u.id = s.user_id where s.institution_id = p_institution), '[]'::jsonb) end,
    'team', coalesce((select jsonb_agg(jsonb_build_object('userId', x.user_id, 'email', x.email) order by x.email) from (
        select s.user_id, u.email from vertice_secretaria.staff s left join auth.users u on u.id = s.user_id
        where s.institution_id = p_institution and s.function = 'operador') x), '[]'::jsonb));
end $$;

create or replace function public.vertice_gestao_sec_staff_set(p_institution uuid, p_user uuid, p_function text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'gestao');
  if p_function is null then
    delete from vertice_secretaria.staff where institution_id = p_institution and user_id = p_user;
    perform vertice_private.sec_audit(p_institution, 'staff', p_user, 'retirado', '{}'::jsonb);
    return jsonb_build_object('ok', true);
  end if;
  if p_function not in ('operador', 'consulta') then raise exception 'Função inválida.' using errcode = '22023'; end if;
  if not exists (select 1 from public.vertice_memberships where institution_id = p_institution and user_id = p_user) then
    raise exception 'A pessoa precisa ter acesso à instituição antes de receber função na secretaria.' using errcode = '22023';
  end if;
  insert into vertice_secretaria.staff(institution_id, user_id, function, granted_by) values (p_institution, p_user, p_function, auth.uid())
  on conflict (institution_id, user_id) do update set function = excluded.function, granted_by = excluded.granted_by, granted_at = now();
  perform vertice_private.sec_audit(p_institution, 'staff', p_user, 'definido', jsonb_build_object('function', p_function));
  return jsonb_build_object('ok', true);
end $$;

-- Ajuste de tipo: prazo (1 a 60 dias úteis), abertura pelo aluno e ativo. Vale para protocolos novos.
create or replace function public.vertice_gestao_sec_type_save(p_institution uuid, p_code text, p_sla_days int,
  p_student_can_open boolean, p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'gestao');
  if not exists (select 1 from vertice_private.sec_type_catalog() c where c.code = p_code) then
    raise exception 'Tipo desconhecido.' using errcode = '22023'; end if;
  if p_sla_days is null or p_sla_days not between 1 and 60 then raise exception 'Prazo entre 1 e 60 dias úteis.' using errcode = '22023'; end if;
  insert into vertice_secretaria.type_settings(institution_id, code, sla_days, student_can_open, active, updated_by)
  values (p_institution, p_code, p_sla_days, coalesce(p_student_can_open, true), coalesce(p_active, true), auth.uid())
  on conflict (institution_id, code) do update set sla_days = excluded.sla_days, student_can_open = excluded.student_can_open,
    active = excluded.active, updated_by = excluded.updated_by, updated_at = now();
  perform vertice_private.sec_audit(p_institution, 'type', null, 'ajustado',
    jsonb_build_object('code', p_code, 'slaDays', p_sla_days, 'studentCanOpen', p_student_can_open, 'active', p_active));
  return jsonb_build_object('ok', true);
end $$;

-- Balcão: a secretaria registra um requerimento em nome do aluno.
create or replace function public.vertice_gestao_sec_request_open(p_institution uuid, p_student uuid, p_type text, p_description text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  perform vertice_private.sec_require(p_institution, 'operador');
  r := vertice_private.sec_open(p_institution, p_student, p_type, p_description, 'balcao', auth.uid());
  perform vertice_private.sec_audit(p_institution, 'request', (r->>'id')::uuid, 'aberto', jsonb_build_object('channel', 'balcao', 'type', p_type));
  return r;
end $$;

-- Mudança de estado. Regras (sec-protocolo-v1):
--   aberto → em_analise | cancelado
--   em_analise → pendente_aluno | deferido | indeferido | atendido | cancelado
--   pendente_aluno → em_analise | cancelado
--   'atendimento' fecha em atendido ou indeferido; 'decisao' fecha em deferido ou indeferido.
--   indeferido e cancelado exigem justificativa (10 a 1.000); pendente_aluno exige a orientação ao aluno.
create or replace function public.vertice_gestao_sec_request_transition(p_institution uuid, p_request uuid, p_to text,
  p_note_internal text default null, p_note_student text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r vertice_secretaria.requests; v_kind text; ok boolean;
begin
  perform vertice_private.sec_require(p_institution, 'operador');
  select * into r from vertice_secretaria.requests where id = p_request and institution_id = p_institution for update;
  if not found then raise exception 'Protocolo não encontrado.' using errcode = '42501'; end if;
  select kind into v_kind from vertice_private.sec_type_catalog() where code = r.type_code;
  ok := case r.status
    when 'aberto' then p_to in ('em_analise', 'cancelado')
    when 'em_analise' then p_to in ('pendente_aluno', 'cancelado', 'indeferido')
      or (p_to = 'atendido' and v_kind = 'atendimento') or (p_to = 'deferido' and v_kind = 'decisao')
    when 'pendente_aluno' then p_to in ('em_analise', 'cancelado')
    else false end;
  if not ok then raise exception 'Mudança de situação não permitida (% → %).', r.status, p_to using errcode = '22023'; end if;
  if p_to in ('indeferido', 'cancelado') and length(btrim(coalesce(p_note_student, ''))) < 10 then
    raise exception 'Informe ao aluno a justificativa (10 a 1.000 caracteres).' using errcode = '22023'; end if;
  if p_to = 'pendente_aluno' and length(btrim(coalesce(p_note_student, ''))) < 10 then
    raise exception 'Diga ao aluno o que falta (10 a 1.000 caracteres).' using errcode = '22023'; end if;
  if length(coalesce(p_note_student, '')) > 1000 or length(coalesce(p_note_internal, '')) > 1000 then
    raise exception 'Observação com mais de 1.000 caracteres.' using errcode = '22023'; end if;
  update vertice_secretaria.requests set status = p_to,
    closed_at = case when p_to in ('deferido', 'indeferido', 'atendido', 'cancelado') then now() end,
    closed_by = case when p_to in ('deferido', 'indeferido', 'atendido', 'cancelado') then auth.uid() end,
    assigned_to = coalesce(assigned_to, case when p_to = 'em_analise' then auth.uid() end)
  where id = r.id;
  insert into vertice_secretaria.request_events(request_id, institution_id, kind, from_status, to_status, note_internal, note_student, actor_kind, actor_id)
  values (r.id, p_institution, 'status', r.status, p_to, nullif(btrim(coalesce(p_note_internal, '')), ''), nullif(btrim(coalesce(p_note_student, '')), ''), 'equipe', auth.uid());
  perform vertice_private.sec_audit(p_institution, 'request', r.id, 'status', jsonb_build_object('from', r.status, 'to', p_to));
  return jsonb_build_object('ok', true, 'status', p_to);
end $$;

create or replace function public.vertice_gestao_sec_request_comment(p_institution uuid, p_request uuid, p_note_internal text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'operador');
  if not exists (select 1 from vertice_secretaria.requests where id = p_request and institution_id = p_institution) then
    raise exception 'Protocolo não encontrado.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_note_internal, ''))) not between 3 and 1000 then
    raise exception 'Anotação entre 3 e 1.000 caracteres.' using errcode = '22023'; end if;
  insert into vertice_secretaria.request_events(request_id, institution_id, kind, note_internal, actor_kind, actor_id)
  values (p_request, p_institution, 'comentario', btrim(p_note_internal), 'equipe', auth.uid());
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.vertice_gestao_sec_request_assign(p_institution uuid, p_request uuid, p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'operador');
  if p_user is not null and not (exists (select 1 from vertice_secretaria.staff s where s.institution_id = p_institution and s.user_id = p_user and s.function = 'operador')
      or exists (select 1 from public.vertice_memberships m where m.institution_id = p_institution and m.user_id = p_user and m.role = 'gestor')) then
    raise exception 'Responsável precisa ser operador da secretaria ou gestor.' using errcode = '22023'; end if;
  update vertice_secretaria.requests set assigned_to = p_user where id = p_request and institution_id = p_institution and closed_at is null;
  if not found then raise exception 'Protocolo não encontrado ou encerrado.' using errcode = '22023'; end if;
  insert into vertice_secretaria.request_events(request_id, institution_id, kind, actor_kind, actor_id, note_internal)
  values (p_request, p_institution, 'atribuido', 'equipe', auth.uid(), case when p_user is null then 'Sem responsável' end);
  return jsonb_build_object('ok', true);
end $$;

-- Lista para a equipe: filtro por situação ('abertos' = não encerrados), atrasados e busca por nome, matrícula ou número.
create or replace function public.vertice_gestao_sec_requests(p_institution uuid, p_status text default 'abertos',
  p_only_overdue boolean default false, p_search text default null, p_as_of date default current_date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(lower(btrim(coalesce(p_search, ''))), '');
begin
  perform vertice_private.sec_require(p_institution, 'consulta');
  return coalesce((select jsonb_agg(x order by (x->>'dueDate'), (x->>'number')) from (
    select jsonb_build_object('id', r.id, 'number', r.number, 'student', s.full_name, 'enrollmentCode', s.enrollment_code,
      'course', c.name, 'type', r.type_code, 'typeLabel', t.label, 'status', r.status, 'channel', r.channel,
      'openedAt', r.opened_at, 'dueDate', r.due_date, 'closedAt', r.closed_at, 'assignedTo', u.email,
      'daysOverdue', case when r.closed_at is null and r.due_date < p_as_of then p_as_of - r.due_date else 0 end) x
    from vertice_secretaria.requests r
    join public.vertice_student_registry s on s.id = r.student_id
    left join public.vertice_courses c on c.id = r.course_id
    left join vertice_private.sec_type_catalog() t on t.code = r.type_code
    left join auth.users u on u.id = r.assigned_to
    where r.institution_id = p_institution
      and (coalesce(p_status, 'abertos') = 'todos' or (p_status = 'abertos' and r.closed_at is null) or r.status = p_status)
      and (not coalesce(p_only_overdue, false) or (r.closed_at is null and r.due_date < p_as_of))
      and (q is null or lower(s.full_name) like '%' || q || '%' or lower(coalesce(s.enrollment_code, '')) like '%' || q || '%' or r.number like '%' || q || '%')
    order by r.due_date, r.number limit 300) z), '[]'::jsonb);
end $$;

create or replace function public.vertice_gestao_sec_request(p_institution uuid, p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'consulta');
  return (select jsonb_build_object('id', r.id, 'number', r.number, 'status', r.status, 'type', r.type_code, 'typeLabel', t.label, 'kind', t.kind,
      'description', r.description, 'channel', r.channel, 'openedAt', r.opened_at, 'dueDate', r.due_date, 'slaDays', r.sla_days,
      'closedAt', r.closed_at, 'assignedTo', r.assigned_to, 'assignedEmail', (select u.email from auth.users u where u.id = r.assigned_to),
      'student', jsonb_build_object('id', s.id, 'name', s.full_name, 'enrollmentCode', s.enrollment_code, 'academicStatus', s.academic_status,
        'course', (select c.name from public.vertice_courses c where c.id = r.course_id)),
      'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'fromStatus', e.from_status, 'toStatus', e.to_status,
          'noteInternal', e.note_internal, 'noteStudent', e.note_student, 'actorKind', e.actor_kind,
          'actor', case when e.actor_kind = 'equipe' then (select u.email from auth.users u where u.id = e.actor_id) end,
          'createdAt', e.created_at) order by e.created_at, e.id)
        from vertice_secretaria.request_events e where e.request_id = r.id), '[]'::jsonb))
    from vertice_secretaria.requests r join public.vertice_student_registry s on s.id = r.student_id
    left join vertice_private.sec_type_catalog() t on t.code = r.type_code
    where r.id = p_request and r.institution_id = p_institution);
end $$;

-- Indicadores. Sem protocolos: 'sem_protocolos' (nada vira zero).
create or replace function public.vertice_gestao_sec_overview(p_institution uuid, p_as_of date default current_date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'consulta');
  if not exists (select 1 from vertice_secretaria.requests where institution_id = p_institution) then
    return jsonb_build_object('state', 'sem_protocolos', 'asOf', p_as_of);
  end if;
  return (with r as (select * from vertice_secretaria.requests where institution_id = p_institution and opened_at::date <= p_as_of),
    fech as (select * from r where closed_at is not null and closed_at::date > p_as_of - 180)
  select jsonb_build_object('state', 'ok', 'asOf', p_as_of, 'rulesVersion', 'sec-protocolo-v1',
    'totals', jsonb_build_object('open', (select count(*) from r where closed_at is null),
      'overdue', (select count(*) from r where closed_at is null and due_date < p_as_of),
      'waitingStudent', (select count(*) from r where status = 'pendente_aluno'),
      'unassigned', (select count(*) from r where closed_at is null and assigned_to is null),
      'closed180', (select count(*) from fech)),
    'withinSlaPct', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where closed_at::date <= due_date) / count(*), 1) end from fech),
    'avgDaysToClose', (select case when count(*) = 0 then null else round(avg(closed_at::date - opened_at::date), 1) end from fech),
    'byStatus', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from r group by status) q),
    'byType', (select coalesce(jsonb_agg(x order by x->>'label'), '[]'::jsonb) from (
        select jsonb_build_object('code', r.type_code, 'label', t.label, 'total', count(*), 'open', count(*) filter (where r.closed_at is null),
          'overdue', count(*) filter (where r.closed_at is null and r.due_date < p_as_of)) x
        from r left join vertice_private.sec_type_catalog() t on t.code = r.type_code group by r.type_code, t.label) q)));
end $$;

revoke all on function public.vertice_gestao_sec_setup(uuid), public.vertice_gestao_sec_staff_set(uuid, uuid, text),
  public.vertice_gestao_sec_type_save(uuid, text, int, boolean, boolean), public.vertice_gestao_sec_request_open(uuid, uuid, text, text),
  public.vertice_gestao_sec_request_transition(uuid, uuid, text, text, text), public.vertice_gestao_sec_request_comment(uuid, uuid, text),
  public.vertice_gestao_sec_request_assign(uuid, uuid, uuid), public.vertice_gestao_sec_requests(uuid, text, boolean, text, date),
  public.vertice_gestao_sec_request(uuid, uuid), public.vertice_gestao_sec_overview(uuid, date) from public, anon;
grant execute on function public.vertice_gestao_sec_setup(uuid), public.vertice_gestao_sec_staff_set(uuid, uuid, text),
  public.vertice_gestao_sec_type_save(uuid, text, int, boolean, boolean), public.vertice_gestao_sec_request_open(uuid, uuid, text, text),
  public.vertice_gestao_sec_request_transition(uuid, uuid, text, text, text), public.vertice_gestao_sec_request_comment(uuid, uuid, text),
  public.vertice_gestao_sec_request_assign(uuid, uuid, uuid), public.vertice_gestao_sec_requests(uuid, text, boolean, text, date),
  public.vertice_gestao_sec_request(uuid, uuid), public.vertice_gestao_sec_overview(uuid, date) to authenticated;

-- ===== Área do Estudante (somente service_role) =====

-- Os próprios protocolos, com a linha do tempo que o aluno pode ver (sem anotações internas nem quem atendeu).
create or replace function public.vertice_student_portal_requests(p_institution uuid, p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.vertice_student_registry s where s.id = p_student and s.institution_id = p_institution) then
    return jsonb_build_object('types', '[]'::jsonb, 'requests', '[]'::jsonb);
  end if;
  return jsonb_build_object('rulesVersion', 'sec-protocolo-v1',
    'types', coalesce((select jsonb_agg(jsonb_build_object('code', t.code, 'label', t.label, 'slaDays', t.sla_days) order by t.sort)
      from vertice_private.sec_types(p_institution) t where t.active and t.student_can_open), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'typeLabel', t.label, 'description', r.description,
        'status', r.status, 'openedAt', r.opened_at, 'dueDate', r.due_date, 'closedAt', r.closed_at,
        'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'toStatus', e.to_status, 'noteStudent', e.note_student,
            'createdAt', e.created_at) order by e.created_at, e.id)
          from vertice_secretaria.request_events e where e.request_id = r.id and e.kind in ('aberto', 'status', 'resposta_aluno')), '[]'::jsonb))
        order by r.opened_at desc)
      from vertice_secretaria.requests r left join vertice_private.sec_type_catalog() t on t.code = r.type_code
      where r.student_id = p_student and r.institution_id = p_institution), '[]'::jsonb));
end $$;

-- Abertura pelo aluno: só tipos liberados; até 5 protocolos em 24 horas; um aberto por tipo.
create or replace function public.vertice_student_portal_request_open(p_institution uuid, p_student uuid, p_type text, p_description text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t record;
begin
  select * into t from vertice_private.sec_types(p_institution) x where x.code = p_type;
  if not found or not t.active or not t.student_can_open then raise exception 'Tipo de requerimento indisponível.' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_description, ''))) < 10 then raise exception 'Descreva o pedido com pelo menos 10 caracteres.' using errcode = '22023'; end if;
  if (select count(*) from vertice_secretaria.requests r where r.student_id = p_student and r.channel = 'area_estudante'
      and r.opened_at > now() - interval '24 hours') >= 5 then
    raise exception 'Limite de 5 requerimentos em 24 horas.' using errcode = '22023'; end if;
  if exists (select 1 from vertice_secretaria.requests r where r.student_id = p_student and r.institution_id = p_institution
      and r.type_code = p_type and r.closed_at is null) then
    raise exception 'Já existe um requerimento deste tipo em andamento.' using errcode = '22023'; end if;
  return vertice_private.sec_open(p_institution, p_student, p_type, p_description, 'area_estudante', null);
end $$;

-- Ações do aluno: responder a um pedido de complemento (volta para análise) ou cancelar enquanto não analisado.
create or replace function public.vertice_student_portal_request_action(p_institution uuid, p_student uuid, p_request uuid,
  p_action text, p_text text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r vertice_secretaria.requests;
begin
  select * into r from vertice_secretaria.requests where id = p_request and student_id = p_student and institution_id = p_institution for update;
  if not found then raise exception 'Requerimento não encontrado.' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_text, ''))) not between 3 and 1000 then raise exception 'Texto entre 3 e 1.000 caracteres.' using errcode = '22023'; end if;
  if p_action = 'responder' then
    if r.status <> 'pendente_aluno' then raise exception 'Este requerimento não aguarda resposta sua.' using errcode = '22023'; end if;
    update vertice_secretaria.requests set status = 'em_analise' where id = r.id;
    insert into vertice_secretaria.request_events(request_id, institution_id, kind, from_status, to_status, note_student, actor_kind)
    values (r.id, p_institution, 'resposta_aluno', r.status, 'em_analise', btrim(p_text), 'aluno');
  elsif p_action = 'cancelar' then
    if r.status not in ('aberto', 'pendente_aluno') then raise exception 'Só é possível cancelar antes da análise ou quando há pendência sua.' using errcode = '22023'; end if;
    update vertice_secretaria.requests set status = 'cancelado', closed_at = now() where id = r.id;
    insert into vertice_secretaria.request_events(request_id, institution_id, kind, from_status, to_status, note_student, actor_kind)
    values (r.id, p_institution, 'status', r.status, 'cancelado', btrim(p_text), 'aluno');
  else
    raise exception 'Ação inválida.' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.vertice_student_portal_requests(uuid, uuid), public.vertice_student_portal_request_open(uuid, uuid, text, text),
  public.vertice_student_portal_request_action(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.vertice_student_portal_requests(uuid, uuid), public.vertice_student_portal_request_open(uuid, uuid, text, text),
  public.vertice_student_portal_request_action(uuid, uuid, uuid, text, text) to service_role;

insert into public.vertice_module_catalog(code, name, tier, package, description, tabs, depends_on, display_order, active)
values ('GEST_SECRETARIA_ACADEMICA', 'Secretaria Acadêmica', 'gestao', 'gestao360',
  'Vértice Gestão: protocolo de requerimentos com prazos em dias úteis, decisão humana e acompanhamento pelo aluno.',
  array['secretaria-academica'], array[]::text[], 603, true)
on conflict (code) do update set name = excluded.name, description = excluded.description, tabs = excluded.tabs, active = excluded.active;

notify pgrst, 'reload schema';
commit;
