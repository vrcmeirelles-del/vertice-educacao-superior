-- Vértice Gestão · bloco 1: Financeiro do aluno com lançamento nativo.
-- A IES cadastra planos de mensalidade, bolsas e descontos; a Vértice gera o carnê por regra fixa,
-- registra baixas e calcula em aberto, vencido, faixas de atraso e inadimplência. Sem IA e sem estimativa:
-- instituição sem lançamento aparece como "sem lançamentos", nunca como zero.
-- MFA segue a regra de cada instituição (vertice_private.aal_efetivo), como no restante do portal.
-- Acesso: Master e Gestor (gestão completa); pessoas autorizadas pela gestão como "operador" (carnê, avulsos,
-- baixas) ou "consulta" (leitura). Cargo continua sendo só identificação e não dá acesso financeiro.
-- Multa limitada a 2% (CDC, art. 52, § 1º). Juros de mora e desconto de pontualidade seguem o contrato da IES.
-- Fórmula do valor devido numa data D (vertice_private.fin_due_at):
--   D <= vencimento: líquido − desconto de pontualidade
--   D >  vencimento: líquido + líquido × multa% + líquido × juros% ao mês × dias de atraso ÷ 30 (juros simples, pro rata)
begin;

-- Cargos de identificação para as áreas que alimentarão a Vértice Gestão (sem permissão própria).
create or replace function vertice_private.cargo_valido(c text)
returns boolean language sql immutable set search_path = '' as $$
  select c is null or c = any (array['reitor','vice_reitor','pro_reitor','diretor_geral','diretor_academico','diretor_pedagogico',
    'procurador_institucional','coordenador_cpa','membro_cpa','secretaria_academica','coordenador_curso','docente','tecnico_administrativo',
    'financeiro','comercial','outro'])
$$;

create schema if not exists vertice_finance;

create table if not exists vertice_finance.staff (
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  user_id uuid not null,
  function text not null check (function in ('operador', 'consulta')),
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  primary key (institution_id, user_id)
);

create table if not exists vertice_finance.tuition_plans (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  course_id uuid references public.vertice_courses(id) on delete restrict,
  name text not null check (length(btrim(name)) between 3 and 120),
  reference_period text not null check (reference_period ~ '^[0-9]{4}\.[12]$'),
  monthly_amount numeric(12,2) not null check (monthly_amount > 0 and monthly_amount <= 100000),
  installments smallint not null check (installments between 1 and 12),
  first_due_date date not null,
  late_fee_pct numeric(5,2) not null check (late_fee_pct between 0 and 2),
  interest_month_pct numeric(5,2) not null check (interest_month_pct between 0 and 1),
  punctuality_pct numeric(5,2) not null default 0 check (punctuality_pct between 0 and 50),
  status text not null default 'vigente' check (status in ('vigente', 'encerrado')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tuition_plans_inst on vertice_finance.tuition_plans(institution_id, reference_period);

create table if not exists vertice_finance.student_discounts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  student_id uuid not null references public.vertice_student_registry(id) on delete cascade,
  reference_period text not null check (reference_period ~ '^[0-9]{4}\.[12]$'),
  kind text not null check (kind in ('bolsa_institucional', 'prouni', 'fies', 'convenio', 'merito', 'irmaos', 'outro')),
  pct numeric(5,2) not null check (pct > 0 and pct <= 100),
  note text check (note is null or length(note) <= 300),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (student_id, reference_period, kind)
);
create index if not exists student_discounts_inst on vertice_finance.student_discounts(institution_id, reference_period);

create table if not exists vertice_finance.charges (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  student_id uuid not null references public.vertice_student_registry(id) on delete restrict,
  course_id uuid,
  plan_id uuid references vertice_finance.tuition_plans(id) on delete restrict,
  origin text not null check (origin in ('carne', 'avulso')),
  reference_period text,
  installment_no smallint,
  description text not null check (length(btrim(description)) between 3 and 160),
  due_date date not null,
  gross_amount numeric(12,2) not null check (gross_amount > 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  net_amount numeric(12,2) generated always as (gross_amount - discount_amount) stored,
  punctuality_amount numeric(12,2) not null default 0 check (punctuality_amount >= 0),
  late_fee_pct numeric(5,2) not null default 0 check (late_fee_pct between 0 and 2),
  interest_month_pct numeric(5,2) not null default 0 check (interest_month_pct between 0 and 1),
  status text not null default 'aberto' check (status in ('aberto', 'pago', 'cancelado')),
  settled_on date,
  cancel_reason text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  check (discount_amount <= gross_amount),
  check (punctuality_amount <= gross_amount - discount_amount),
  check ((origin = 'carne' and plan_id is not null and installment_no is not null) or origin = 'avulso'),
  check ((status = 'cancelado') = (cancel_reason is not null))
);
create unique index if not exists charges_carne_unique on vertice_finance.charges(plan_id, student_id, installment_no) where origin = 'carne';
create index if not exists charges_inst_due on vertice_finance.charges(institution_id, due_date);
create index if not exists charges_student on vertice_finance.charges(student_id);

create table if not exists vertice_finance.payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  charge_id uuid not null references vertice_finance.charges(id) on delete restrict,
  paid_on date not null,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('pix', 'boleto', 'cartao', 'dinheiro', 'transferencia', 'outro')),
  reference text check (reference is null or length(reference) <= 120),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid,
  reversal_reason text,
  check ((reversed_at is null) = (reversal_reason is null))
);
create index if not exists payments_charge on vertice_finance.payments(charge_id);

create table if not exists vertice_finance.ledger_audit (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  entity text not null,
  entity_id uuid,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists ledger_audit_inst on vertice_finance.ledger_audit(institution_id, created_at desc);

do $$ declare t text; begin
  foreach t in array array['staff','tuition_plans','student_discounts','charges','payments','ledger_audit'] loop
    execute format('alter table vertice_finance.%I enable row level security', t);
    execute format('revoke all on vertice_finance.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- Nível de acesso financeiro: 'gestao' (Master/Gestor), 'operador', 'consulta' ou null.
create or replace function vertice_private.fin_level(p_institution uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or coalesce(vertice_private.aal_efetivo(), '') <> 'aal2' then null
    when vertice_private.is_master() or vertice_private.member_role(p_institution) = 'gestor' then 'gestao'
    else (select s.function from vertice_finance.staff s
           join public.vertice_memberships m on m.user_id = s.user_id and m.institution_id = s.institution_id
          where s.institution_id = p_institution and s.user_id = auth.uid())
  end
$$;

create or replace function vertice_private.fin_require(p_institution uuid, p_min text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v text := vertice_private.fin_level(p_institution);
  rank_of constant jsonb := '{"consulta":1,"operador":2,"gestao":3}';
begin
  if v is null or (rank_of->>v)::int < (rank_of->>p_min)::int then
    raise exception 'Sem permissão no Financeiro do aluno desta instituição.' using errcode = '42501';
  end if;
  return v;
end $$;

create or replace function vertice_private.fin_due_at(p_net numeric, p_punct numeric, p_due date, p_fee numeric, p_interest numeric, p_at date)
returns numeric language sql immutable set search_path = '' as $$
  select case when p_at <= p_due then p_net - p_punct
    else p_net + round(p_net * p_fee / 100, 2) + round(p_net * p_interest / 100 * (p_at - p_due) / 30.0, 2) end
$$;

create or replace function vertice_private.fin_paid(p_charge uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from vertice_finance.payments where charge_id = p_charge and reversed_at is null
$$;

create or replace function vertice_private.fin_audit(p_institution uuid, p_entity text, p_id uuid, p_action text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into vertice_finance.ledger_audit(institution_id, entity, entity_id, action, details, actor_id)
  values (p_institution, p_entity, p_id, p_action, coalesce(p_details, '{}'::jsonb), auth.uid())
$$;

revoke all on function vertice_private.fin_level(uuid), vertice_private.fin_require(uuid, text),
  vertice_private.fin_due_at(numeric, numeric, date, numeric, numeric, date), vertice_private.fin_paid(uuid),
  vertice_private.fin_audit(uuid, text, uuid, text, jsonb) from public, anon, authenticated;

-- Configuração: nível, planos, bolsas do período, equipe financeira (só para a gestão).
create or replace function public.vertice_gestao_fin_setup(p_institution uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v text := vertice_private.fin_require(p_institution, 'consulta');
begin
  return jsonb_build_object(
    'level', v,
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'courseId', p.course_id, 'courseName', c.name, 'name', p.name,
        'referencePeriod', p.reference_period, 'monthlyAmount', p.monthly_amount, 'installments', p.installments, 'firstDueDate', p.first_due_date,
        'lateFeePct', p.late_fee_pct, 'interestMonthPct', p.interest_month_pct, 'punctualityPct', p.punctuality_pct, 'status', p.status,
        'charges', (select count(*) from vertice_finance.charges ch where ch.plan_id = p.id and ch.status <> 'cancelado'))
        order by p.reference_period desc, p.name)
      from vertice_finance.tuition_plans p left join public.vertice_courses c on c.id = p.course_id where p.institution_id = p_institution), '[]'::jsonb),
    'discounts', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'studentId', d.student_id, 'studentName', r.full_name,
        'enrollmentCode', r.enrollment_code, 'referencePeriod', d.reference_period, 'kind', d.kind, 'pct', d.pct, 'note', d.note)
        order by d.reference_period desc, r.full_name)
      from vertice_finance.student_discounts d join public.vertice_student_registry r on r.id = d.student_id where d.institution_id = p_institution), '[]'::jsonb),
    'staff', case when v = 'gestao' then coalesce((select jsonb_agg(jsonb_build_object('userId', s.user_id, 'email', u.email, 'function', s.function, 'grantedAt', s.granted_at) order by u.email)
      from vertice_finance.staff s left join auth.users u on u.id = s.user_id where s.institution_id = p_institution), '[]'::jsonb) else null end
  );
end $$;

create or replace function public.vertice_gestao_fin_staff_set(p_institution uuid, p_user uuid, p_function text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.fin_require(p_institution, 'gestao');
  if p_function is null then
    delete from vertice_finance.staff where institution_id = p_institution and user_id = p_user;
    perform vertice_private.fin_audit(p_institution, 'staff', p_user, 'retirado', '{}'::jsonb);
    return jsonb_build_object('ok', true);
  end if;
  if p_function not in ('operador', 'consulta') then raise exception 'Função financeira inválida.' using errcode = '22023'; end if;
  if not exists (select 1 from public.vertice_memberships where institution_id = p_institution and user_id = p_user) then
    raise exception 'A pessoa precisa ter acesso à instituição antes de receber função financeira.' using errcode = '22023';
  end if;
  insert into vertice_finance.staff(institution_id, user_id, function, granted_by) values (p_institution, p_user, p_function, auth.uid())
  on conflict (institution_id, user_id) do update set function = excluded.function, granted_by = excluded.granted_by, granted_at = now();
  perform vertice_private.fin_audit(p_institution, 'staff', p_user, 'definido', jsonb_build_object('function', p_function));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.vertice_gestao_fin_plan_save(p_institution uuid, p_plan jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := nullif(p_plan->>'id', '')::uuid; v_course uuid := nullif(p_plan->>'courseId', '')::uuid; v_used bigint;
begin
  perform vertice_private.fin_require(p_institution, 'gestao');
  if v_course is not null and not exists (select 1 from public.vertice_courses where id = v_course and institution_id = p_institution) then
    raise exception 'Curso não pertence à instituição.' using errcode = '22023';
  end if;
  if v_id is null then
    insert into vertice_finance.tuition_plans(institution_id, course_id, name, reference_period, monthly_amount, installments, first_due_date,
      late_fee_pct, interest_month_pct, punctuality_pct, created_by)
    values (p_institution, v_course, p_plan->>'name', p_plan->>'referencePeriod', (p_plan->>'monthlyAmount')::numeric, (p_plan->>'installments')::smallint,
      (p_plan->>'firstDueDate')::date, (p_plan->>'lateFeePct')::numeric, (p_plan->>'interestMonthPct')::numeric, coalesce((p_plan->>'punctualityPct')::numeric, 0), auth.uid())
    returning id into v_id;
    perform vertice_private.fin_audit(p_institution, 'plano', v_id, 'criado', p_plan);
    return v_id;
  end if;
  if not exists (select 1 from vertice_finance.tuition_plans where id = v_id and institution_id = p_institution) then
    raise exception 'Plano não encontrado.' using errcode = '42501';
  end if;
  select count(*) into v_used from vertice_finance.charges where plan_id = v_id and status <> 'cancelado';
  if v_used > 0 then
    -- Com carnê emitido, só nome e situação mudam: valores já lançados não são reescritos.
    update vertice_finance.tuition_plans set name = p_plan->>'name', status = coalesce(p_plan->>'status', status), updated_at = now() where id = v_id;
  else
    update vertice_finance.tuition_plans set course_id = v_course, name = p_plan->>'name', reference_period = p_plan->>'referencePeriod',
      monthly_amount = (p_plan->>'monthlyAmount')::numeric, installments = (p_plan->>'installments')::smallint, first_due_date = (p_plan->>'firstDueDate')::date,
      late_fee_pct = (p_plan->>'lateFeePct')::numeric, interest_month_pct = (p_plan->>'interestMonthPct')::numeric,
      punctuality_pct = coalesce((p_plan->>'punctualityPct')::numeric, 0), status = coalesce(p_plan->>'status', status), updated_at = now()
    where id = v_id;
  end if;
  perform vertice_private.fin_audit(p_institution, 'plano', v_id, 'alterado', p_plan || jsonb_build_object('carneEmitido', v_used > 0));
  return v_id;
end $$;

create or replace function public.vertice_gestao_fin_discount_save(p_institution uuid, p_student uuid, p_period text, p_kind text, p_pct numeric, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform vertice_private.fin_require(p_institution, 'gestao');
  if not exists (select 1 from public.vertice_student_registry where id = p_student and institution_id = p_institution) then
    raise exception 'Estudante não pertence à instituição.' using errcode = '22023';
  end if;
  insert into vertice_finance.student_discounts(institution_id, student_id, reference_period, kind, pct, note, created_by)
  values (p_institution, p_student, p_period, p_kind, p_pct, nullif(btrim(p_note), ''), auth.uid())
  on conflict (student_id, reference_period, kind) do update set pct = excluded.pct, note = excluded.note, created_by = excluded.created_by, created_at = now()
  returning id into v_id;
  perform vertice_private.fin_audit(p_institution, 'desconto', v_id, 'definido', jsonb_build_object('period', p_period, 'kind', p_kind, 'pct', p_pct));
  return v_id;
end $$;

create or replace function public.vertice_gestao_fin_discount_remove(p_institution uuid, p_discount uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.fin_require(p_institution, 'gestao');
  delete from vertice_finance.student_discounts where id = p_discount and institution_id = p_institution;
  if not found then raise exception 'Desconto não encontrado.' using errcode = '42501'; end if;
  perform vertice_private.fin_audit(p_institution, 'desconto', p_discount, 'removido', '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- Carnê: uma parcela por mês a partir do primeiro vencimento; bolsas do período somadas (teto 100%).
-- Idempotente: parcela já emitida para o mesmo plano, estudante e número não é duplicada.
-- Com p_dry_run = true nada é gravado; a resposta mostra o que seria emitido.
create or replace function public.vertice_gestao_fin_carne_generate(p_institution uuid, p_plan uuid, p_students uuid[], p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p vertice_finance.tuition_plans; r record; i int; v_disc numeric; v_gross numeric; v_discount numeric; v_punct numeric; v_due date;
  v_new int := 0; v_skip int := 0; v_students int := 0; v_total numeric := 0; v_preview jsonb := '[]'::jsonb; v_exists boolean;
begin
  perform vertice_private.fin_require(p_institution, 'operador');
  select * into p from vertice_finance.tuition_plans where id = p_plan and institution_id = p_institution;
  if not found then raise exception 'Plano não encontrado.' using errcode = '42501'; end if;
  if p.status <> 'vigente' then raise exception 'Plano encerrado não emite carnê.' using errcode = '22023'; end if;
  if p.course_id is null and coalesce(cardinality(p_students), 0) = 0 then
    raise exception 'Plano sem curso exige a lista de estudantes.' using errcode = '22023';
  end if;
  for r in
    select s.id, s.full_name, s.enrollment_code, s.course_id from public.vertice_student_registry s
     where s.institution_id = p_institution
       and (coalesce(cardinality(p_students), 0) = 0 or s.id = any(p_students))
       and (p.course_id is null or s.course_id = p.course_id)
       and (coalesce(cardinality(p_students), 0) > 0 or s.academic_status = 'active')
     order by s.full_name, s.id
  loop
    v_students := v_students + 1;
    select least(coalesce(sum(d.pct), 0), 100) into v_disc from vertice_finance.student_discounts d where d.student_id = r.id and d.reference_period = p.reference_period;
    v_gross := p.monthly_amount;
    v_discount := round(v_gross * v_disc / 100, 2);
    v_punct := round((v_gross - v_discount) * p.punctuality_pct / 100, 2);
    for i in 1..p.installments loop
      v_due := (p.first_due_date + make_interval(months => i - 1))::date;
      select exists (select 1 from vertice_finance.charges where plan_id = p.id and student_id = r.id and installment_no = i and origin = 'carne') into v_exists;
      if v_exists then v_skip := v_skip + 1; continue; end if;
      if v_gross - v_discount <= 0 then v_skip := v_skip + 1; continue; end if;
      v_new := v_new + 1; v_total := v_total + (v_gross - v_discount);
      if p_dry_run then
        if jsonb_array_length(v_preview) < 24 then
          v_preview := v_preview || jsonb_build_object('student', r.full_name, 'installment', i, 'dueDate', v_due, 'gross', v_gross, 'discount', v_discount, 'net', v_gross - v_discount, 'punctuality', v_punct);
        end if;
      else
        insert into vertice_finance.charges(institution_id, student_id, course_id, plan_id, origin, reference_period, installment_no, description, due_date,
          gross_amount, discount_amount, punctuality_amount, late_fee_pct, interest_month_pct, created_by)
        values (p_institution, r.id, r.course_id, p.id, 'carne', p.reference_period, i, format('Mensalidade %s · parcela %s/%s', p.reference_period, i, p.installments), v_due,
          v_gross, v_discount, v_punct, p.late_fee_pct, p.interest_month_pct, auth.uid());
      end if;
    end loop;
  end loop;
  if not p_dry_run and v_new > 0 then
    perform vertice_private.fin_audit(p_institution, 'carne', p.id, 'emitido', jsonb_build_object('parcelas', v_new, 'estudantes', v_students, 'total', v_total));
  end if;
  return jsonb_build_object('dryRun', p_dry_run, 'students', v_students, 'newInstallments', v_new, 'skipped', v_skip, 'total', v_total, 'preview', v_preview);
end $$;

create or replace function public.vertice_gestao_fin_charge_add(p_institution uuid, p_student uuid, p_due date, p_amount numeric, p_description text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_course uuid;
begin
  perform vertice_private.fin_require(p_institution, 'operador');
  select course_id into v_course from public.vertice_student_registry where id = p_student and institution_id = p_institution;
  if not found then raise exception 'Estudante não pertence à instituição.' using errcode = '22023'; end if;
  insert into vertice_finance.charges(institution_id, student_id, course_id, origin, description, due_date, gross_amount, created_by)
  values (p_institution, p_student, v_course, 'avulso', btrim(p_description), p_due, p_amount, auth.uid()) returning id into v_id;
  perform vertice_private.fin_audit(p_institution, 'titulo', v_id, 'avulso', jsonb_build_object('amount', p_amount, 'due', p_due));
  return v_id;
end $$;

create or replace function public.vertice_gestao_fin_payment_register(p_institution uuid, p_charge uuid, p_paid_on date, p_amount numeric, p_method text, p_reference text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c vertice_finance.charges; v_id uuid; v_due numeric; v_paid numeric;
begin
  perform vertice_private.fin_require(p_institution, 'operador');
  select * into c from vertice_finance.charges where id = p_charge and institution_id = p_institution for update;
  if not found then raise exception 'Título não encontrado.' using errcode = '42501'; end if;
  if c.status <> 'aberto' then raise exception 'Só título em aberto recebe baixa.' using errcode = '22023'; end if;
  if p_paid_on > current_date then raise exception 'Data de pagamento no futuro.' using errcode = '22023'; end if;
  insert into vertice_finance.payments(institution_id, charge_id, paid_on, amount, method, reference, created_by)
  values (p_institution, p_charge, p_paid_on, p_amount, p_method, nullif(btrim(p_reference), ''), auth.uid()) returning id into v_id;
  v_due := vertice_private.fin_due_at(c.net_amount, c.punctuality_amount, c.due_date, c.late_fee_pct, c.interest_month_pct, p_paid_on);
  v_paid := vertice_private.fin_paid(p_charge);
  if v_paid >= v_due then
    update vertice_finance.charges set status = 'pago', settled_on = p_paid_on where id = p_charge;
  end if;
  perform vertice_private.fin_audit(p_institution, 'baixa', v_id, 'registrada', jsonb_build_object('charge', p_charge, 'amount', p_amount, 'paidOn', p_paid_on, 'dueAtPayment', v_due));
  return jsonb_build_object('paymentId', v_id, 'dueAtPayment', v_due, 'paidTotal', v_paid, 'settled', v_paid >= v_due);
end $$;

create or replace function public.vertice_gestao_fin_payment_reverse(p_institution uuid, p_payment uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_charge uuid;
begin
  perform vertice_private.fin_require(p_institution, 'gestao');
  if length(btrim(coalesce(p_reason, ''))) not between 10 and 500 then raise exception 'Justificativa de 10 a 500 caracteres.' using errcode = '22023'; end if;
  update vertice_finance.payments set reversed_at = now(), reversed_by = auth.uid(), reversal_reason = btrim(p_reason)
   where id = p_payment and institution_id = p_institution and reversed_at is null returning charge_id into v_charge;
  if v_charge is null then raise exception 'Baixa não encontrada ou já estornada.' using errcode = '42501'; end if;
  update vertice_finance.charges set status = 'aberto', settled_on = null where id = v_charge and status = 'pago';
  perform vertice_private.fin_audit(p_institution, 'baixa', p_payment, 'estornada', jsonb_build_object('reason', btrim(p_reason)));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.vertice_gestao_fin_charge_cancel(p_institution uuid, p_charge uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.fin_require(p_institution, 'gestao');
  if length(btrim(coalesce(p_reason, ''))) not between 10 and 500 then raise exception 'Justificativa de 10 a 500 caracteres.' using errcode = '22023'; end if;
  if vertice_private.fin_paid(p_charge) > 0 then raise exception 'Estorne as baixas antes de cancelar o título.' using errcode = '22023'; end if;
  update vertice_finance.charges set status = 'cancelado', cancel_reason = btrim(p_reason) where id = p_charge and institution_id = p_institution and status = 'aberto';
  if not found then raise exception 'Título em aberto não encontrado.' using errcode = '42501'; end if;
  perform vertice_private.fin_audit(p_institution, 'titulo', p_charge, 'cancelado', jsonb_build_object('reason', btrim(p_reason)));
  return jsonb_build_object('ok', true);
end $$;

-- Visão geral na data de referência. Inadimplência = valor líquido vencido e não pago ÷ valor líquido com vencimento até a data.
-- Multa e juros não entram nos totais (aparecem no extrato do estudante); título pago no principal sem os encargos
-- continua em aberto, mas não conta como inadimplente na visão geral.
create or replace function public.vertice_gestao_fin_overview(p_institution uuid, p_as_of date default current_date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_count bigint;
begin
  perform vertice_private.fin_require(p_institution, 'consulta');
  select count(*) into v_count from vertice_finance.charges where institution_id = p_institution and status <> 'cancelado';
  if v_count = 0 then
    return jsonb_build_object('state', 'sem_lancamentos', 'asOf', p_as_of);
  end if;
  return (
    with t as (
      select c.*, vertice_private.fin_paid(c.id) paid, coalesce(co.name, 'Sem curso') course_name,
        case when c.status = 'aberto' and c.due_date < p_as_of then p_as_of - c.due_date else 0 end days_late
      from vertice_finance.charges c left join public.vertice_courses co on co.id = c.course_id
      where c.institution_id = p_institution and c.status <> 'cancelado'
    ), o as (
      select *, greatest(net_amount - paid, 0) open_net from t
    )
    select jsonb_build_object(
      'state', 'ok', 'asOf', p_as_of, 'rulesVersion', 'fin-aluno-v1',
      'totals', jsonb_build_object(
        'issued', (select sum(net_amount) from o),
        'received', (select coalesce(sum(paid), 0) from o),
        'open', (select coalesce(sum(open_net), 0) from o where status = 'aberto'),
        'overdue', (select coalesce(sum(open_net), 0) from o where status = 'aberto' and due_date < p_as_of),
        'dueUntilAsOf', (select coalesce(sum(net_amount), 0) from o where due_date < p_as_of),
        'overdueStudents', (select count(distinct student_id) from o where status = 'aberto' and due_date < p_as_of and open_net > 0),
        'students', (select count(distinct student_id) from o),
        'charges', (select count(*) from o)),
      'delinquencyPct', (select case when coalesce(sum(net_amount), 0) = 0 then null
          else round(100.0 * sum(case when status = 'aberto' then open_net else 0 end) / sum(net_amount), 1) end from o where due_date < p_as_of),
      'aging', jsonb_build_object(
        'd1_30', (select coalesce(sum(open_net), 0) from o where days_late between 1 and 30),
        'd31_60', (select coalesce(sum(open_net), 0) from o where days_late between 31 and 60),
        'd61_90', (select coalesce(sum(open_net), 0) from o where days_late between 61 and 90),
        'd90p', (select coalesce(sum(open_net), 0) from o where days_late > 90)),
      'byCourse', (select coalesce(jsonb_agg(x order by x->>'course'), '[]'::jsonb) from (
          select jsonb_build_object('course', course_name, 'issued', sum(net_amount), 'received', sum(paid),
            'overdue', sum(case when status = 'aberto' and due_date < p_as_of then open_net else 0 end),
            'overdueStudents', count(distinct case when status = 'aberto' and due_date < p_as_of and open_net > 0 then student_id end)) x
          from o group by course_name) q),
      'byMonth', (select coalesce(jsonb_agg(x order by x->>'month'), '[]'::jsonb) from (
          select jsonb_build_object('month', to_char(due_date, 'YYYY-MM'), 'issued', sum(net_amount), 'received', sum(paid),
            'open', sum(case when status = 'aberto' then open_net else 0 end)) x
          from o group by to_char(due_date, 'YYYY-MM')) q),
      'topOverdue', (select coalesce(jsonb_agg(x order by (x->>'overdue')::numeric desc), '[]'::jsonb) from (
          select jsonb_build_object('studentId', o.student_id, 'student', r.full_name, 'enrollmentCode', r.enrollment_code,
            'overdue', sum(o.open_net), 'maxDaysLate', max(o.days_late), 'charges', count(*)) x
          from o join public.vertice_student_registry r on r.id = o.student_id
          where o.status = 'aberto' and o.due_date < p_as_of and o.open_net > 0 group by o.student_id, r.full_name, r.enrollment_code
          order by sum(o.open_net) desc limit 20) q)
    ));
end $$;

create or replace function public.vertice_gestao_fin_student_statement(p_institution uuid, p_student uuid, p_as_of date default current_date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.vertice_student_registry;
begin
  perform vertice_private.fin_require(p_institution, 'consulta');
  select * into s from public.vertice_student_registry where id = p_student and institution_id = p_institution;
  if not found then raise exception 'Estudante não encontrado.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'student', jsonb_build_object('id', s.id, 'name', s.full_name, 'enrollmentCode', s.enrollment_code, 'academicStatus', s.academic_status),
    'asOf', p_as_of,
    'charges', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'description', c.description, 'dueDate', c.due_date, 'gross', c.gross_amount,
        'discount', c.discount_amount, 'net', c.net_amount, 'punctuality', c.punctuality_amount, 'status', c.status, 'settledOn', c.settled_on,
        'cancelReason', c.cancel_reason, 'paid', vertice_private.fin_paid(c.id),
        'dueToday', case when c.status = 'aberto' then greatest(vertice_private.fin_due_at(c.net_amount, c.punctuality_amount, c.due_date, c.late_fee_pct, c.interest_month_pct, p_as_of) - vertice_private.fin_paid(c.id), 0) end,
        'daysLate', case when c.status = 'aberto' and c.due_date < p_as_of then p_as_of - c.due_date else 0 end,
        'payments', coalesce((select jsonb_agg(jsonb_build_object('id', pm.id, 'paidOn', pm.paid_on, 'amount', pm.amount, 'method', pm.method,
            'reference', pm.reference, 'reversed', pm.reversed_at is not null, 'reversalReason', pm.reversal_reason) order by pm.paid_on, pm.created_at)
          from vertice_finance.payments pm where pm.charge_id = c.id), '[]'::jsonb))
      order by c.due_date, c.installment_no nulls last) from vertice_finance.charges c where c.student_id = p_student and c.institution_id = p_institution), '[]'::jsonb)
  );
end $$;

revoke all on function public.vertice_gestao_fin_setup(uuid), public.vertice_gestao_fin_staff_set(uuid, uuid, text),
  public.vertice_gestao_fin_plan_save(uuid, jsonb), public.vertice_gestao_fin_discount_save(uuid, uuid, text, text, numeric, text),
  public.vertice_gestao_fin_discount_remove(uuid, uuid), public.vertice_gestao_fin_carne_generate(uuid, uuid, uuid[], boolean),
  public.vertice_gestao_fin_charge_add(uuid, uuid, date, numeric, text), public.vertice_gestao_fin_payment_register(uuid, uuid, date, numeric, text, text),
  public.vertice_gestao_fin_payment_reverse(uuid, uuid, text), public.vertice_gestao_fin_charge_cancel(uuid, uuid, text),
  public.vertice_gestao_fin_overview(uuid, date), public.vertice_gestao_fin_student_statement(uuid, uuid, date) from public, anon;
grant execute on function public.vertice_gestao_fin_setup(uuid), public.vertice_gestao_fin_staff_set(uuid, uuid, text),
  public.vertice_gestao_fin_plan_save(uuid, jsonb), public.vertice_gestao_fin_discount_save(uuid, uuid, text, text, numeric, text),
  public.vertice_gestao_fin_discount_remove(uuid, uuid), public.vertice_gestao_fin_carne_generate(uuid, uuid, uuid[], boolean),
  public.vertice_gestao_fin_charge_add(uuid, uuid, date, numeric, text), public.vertice_gestao_fin_payment_register(uuid, uuid, date, numeric, text, text),
  public.vertice_gestao_fin_payment_reverse(uuid, uuid, text), public.vertice_gestao_fin_charge_cancel(uuid, uuid, text),
  public.vertice_gestao_fin_overview(uuid, date), public.vertice_gestao_fin_student_statement(uuid, uuid, date) to authenticated;

insert into public.vertice_module_catalog(code, name, tier, package, description, tabs, depends_on, display_order, active)
values ('GEST_FINANCEIRO_ALUNO', 'Financeiro do Aluno', 'gestao', 'gestao360',
  'Vértice Gestão: planos de mensalidade, bolsas, carnê, baixas e inadimplência por regra fixa.', array['financeiro-aluno'], array[]::text[], 602, true)
on conflict (code) do update set name = excluded.name, description = excluded.description, tabs = excluded.tabs, active = excluded.active;

commit;
