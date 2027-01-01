-- Vértice Gestão · bloco 2: sinal de risco financeiro no Sapiens e na Automação 360° (modo sombra).
-- 1) A fonte estratégica passa a ler o Financeiro do aluno (20270101180000) e liga as regras que já existiam no
--    catálogo e estavam sem fonte: finance.overdue (títulos com mais de 60 dias de atraso) e finance.arrears
--    (inadimplência em pontos-base; o gatilho do catálogo é acima de 10%). Regras continuam desligadas até a
--    IES configurar e aprovar; o executor só avalia configurações aprovadas (modo sombra por padrão).
-- 2) Cruzamento acadêmico (regra fin-aluno-cruzamento-v1): estudante com mais de 60 dias vencidos cujo histórico
--    importado mostra reprovação por nota (RN) ou por falta (RF) no semestre mais recente. Sem histórico, o estudante
--    aparece como "sem histórico" e não entra como risco. Vínculo por matrícula na mesma instituição.
-- 3) Sapiens: leitura agregada por curso (public.vertice_sapiens_finance_risk), só para Master e Gestor.
--    Nada individual sai do banco pela leitura do Sapiens; o nome só aparece no Financeiro, para quem já o acessa.
-- A fonte estratégica parte do texto vigente em produção (md5 do corpo f484e522e237f363bf561be88937e922, igual a
-- 20270101100000) e só acrescenta o bloco financeiro.
-- Reversão: reaplicar a função de 20270101100000, a visão geral de 20270101180000, drop das duas funções novas
--           e source_status 'pendente' em finance.overdue e finance.arrears.
begin;

create or replace function vertice_private.fin_academic_flags(p_institution uuid)
returns table(student_id uuid, has_transcript boolean, academic_risk boolean, last_semester text)
language sql stable security definer set search_path = '' as $$
  select r.id, t.id is not null, case when t.id is null then null else coalesce(l.risk, false) end, l.sem
  from public.vertice_student_registry r
  left join lateral (select x.id from vertice_private.vertice_student_transcripts x
     where x.institution_id = r.institution_id and r.enrollment_code is not null and x.enrollment = r.enrollment_code
     order by x.updated_at desc, x.id limit 1) t on true
  left join lateral (select e.semester sem, bool_or(e.situation in ('RF', 'RN')) risk
     from vertice_private.vertice_student_transcript_entries e where e.transcript_id = t.id and e.semester is not null
     group by e.semester order by e.semester desc limit 1) l on true
  where r.institution_id = p_institution
$$;
revoke all on function vertice_private.fin_academic_flags(uuid) from public, anon, authenticated;

create or replace function public.vertice_gestao_fin_overview(p_institution uuid, p_as_of date default current_date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_count bigint; v_level text;
begin
  v_level := vertice_private.fin_require(p_institution, 'consulta');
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
    ), s60 as (
      select distinct o.student_id from o where o.status = 'aberto' and o.open_net > 0 and o.days_late > 60
    ), fl as (
      select f.* from vertice_private.fin_academic_flags(p_institution) f join s60 on s60.student_id = f.student_id
    )
    select jsonb_build_object(
      'state', 'ok', 'asOf', p_as_of, 'rulesVersion', 'fin-aluno-v2',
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
      'crossing', jsonb_build_object('rulesVersion', 'fin-aluno-cruzamento-v1',
        'overdue60Students', (select count(*) from s60),
        'withAcademicRisk', (select count(*) from fl where fl.academic_risk),
        'withoutTranscript', (select count(*) from fl where not fl.has_transcript)),
      'topOverdue', (select coalesce(jsonb_agg(x order by (x->>'overdue')::numeric desc), '[]'::jsonb) from (
          select jsonb_build_object('studentId', o.student_id, 'student', r.full_name, 'enrollmentCode', r.enrollment_code,
            'overdue', sum(o.open_net), 'maxDaysLate', max(o.days_late), 'charges', count(*),
            'academicRisk', case when v_level = 'gestao' then (select f.academic_risk from vertice_private.fin_academic_flags(p_institution) f where f.student_id = o.student_id) end) x
          from o join public.vertice_student_registry r on r.id = o.student_id
          where o.status = 'aberto' and o.due_date < p_as_of and o.open_net > 0 group by o.student_id, r.full_name, r.enrollment_code
          order by sum(o.open_net) desc limit 20) q)
    ));
end $$;

-- Sapiens: risco financeiro × acadêmico por curso, só agregados.
create or replace function public.vertice_sapiens_finance_risk(p_institution uuid, p_as_of date default current_date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vertice_private.fin_require(p_institution, 'gestao');
  if not exists (select 1 from vertice_finance.charges where institution_id = p_institution and status <> 'cancelado') then
    return jsonb_build_object('state', 'sem_lancamentos', 'asOf', p_as_of);
  end if;
  return (
    with o as (
      select c.course_id, c.student_id, c.status, c.net_amount, c.due_date,
        greatest(c.net_amount - vertice_private.fin_paid(c.id), 0) open_net
      from vertice_finance.charges c where c.institution_id = p_institution and c.status <> 'cancelado' and c.due_date < p_as_of
    ), s as (
      select o.course_id, o.student_id, bool_or(o.status = 'aberto' and o.open_net > 0 and p_as_of - o.due_date > 60) late60
      from o group by o.course_id, o.student_id
    ), f as (select * from vertice_private.fin_academic_flags(p_institution))
    select jsonb_build_object('state', 'ok', 'asOf', p_as_of, 'rulesVersion', 'fin-aluno-cruzamento-v1',
      'courses', coalesce((select jsonb_agg(x order by x->>'course') from (
        select jsonb_build_object('courseId', q.course_id, 'course', coalesce(co.name, 'Sem curso'),
          'arrearsPct', case when q.due > 0 then round(100.0 * q.open / q.due, 1) end,
          'overdue60Students', q.n60, 'withAcademicRisk', q.risk, 'withoutTranscript', q.notr) x
        from (select o.course_id, sum(o.net_amount) due, sum(case when o.status = 'aberto' then o.open_net else 0 end) open,
                (select count(*) from s where s.course_id is not distinct from o.course_id and s.late60) n60,
                (select count(*) from s join f on f.student_id = s.student_id where s.course_id is not distinct from o.course_id and s.late60 and f.academic_risk) risk,
                (select count(*) from s join f on f.student_id = s.student_id where s.course_id is not distinct from o.course_id and s.late60 and not f.has_transcript) notr
              from o group by o.course_id) q
        left join public.vertice_courses co on co.id = q.course_id) z), '[]'::jsonb)));
end $$;
revoke all on function public.vertice_sapiens_finance_risk(uuid, date) from public, anon;
grant execute on function public.vertice_sapiens_finance_risk(uuid, date) to authenticated;

create or replace function public.vertice_automation_source_strategic(p_institution uuid, p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_now timestamptz := date_trunc('second', now()); v_iso text; v_entries jsonb;
  v_at jsonb; v_code text; v_n int; v_sem bigint; v_fora bigint; v_obs timestamptz; v_cap jsonb; v_fin_o jsonb; v_fin_a jsonb;
begin
  if not (auth.role() = 'service_role') then raise exception 'acesso negado' using errcode = '42501'; end if;
  v_iso := to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  select coalesce(jsonb_agg(e order by e->>'module', e->>'id'), '[]'::jsonb) into v_entries from (
    -- Egressos: convites entregues/enviados ainda sem resposta, por pesquisa real e aberta.
    select jsonb_build_object('institutionId', s.institution_id, 'courseId', s.course_id, 'module', 'alumni', 'id', 'survey:' || s.id,
      'revision', left(md5(concat_ws('|', s.status, s.closes_at, count(i.id), count(i.responded_at))), 32),
      'status', 'open', 'observedAt', v_iso, 'complete', true, 'definitionVersion', 'alumni-pending-v1',
      'windowStart', to_char(least(date_trunc('second', s.opens_at), v_now - interval '1 second') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'windowEnd', to_char(least(v_now, coalesce(s.closes_at, v_now)) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'metrics', jsonb_build_object('pendingSurveys', count(i.id) filter (where i.responded_at is null and i.delivery_status in ('enviado','entregue')))) e
    from public.vertice_alumni_surveys s
    left join public.vertice_alumni_survey_invitations i on i.survey_id = s.id
    where s.institution_id = p_institution and s.course_id is not distinct from p_course
      and s.status = 'ativa' and not coalesce(s.is_synthetic, false) and s.opens_at < v_now
      and (s.closes_at is null or s.closes_at > s.opens_at)
    group by s.id
    union all
    -- Concorrência: achados aprovados por pessoa (status approved) e ainda sem ação 5W2H vinculada.
    select jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'competition',
      'id', 'competition:' || coalesce(p_course::text, 'ies'),
      'revision', left(md5(coalesce(string_agg(f.id::text || ':' || f.status || ':' || coalesce(f.action_id::text, ''), ',' order by f.id), '')), 32),
      'status', 'validated', 'observedAt', v_iso, 'complete', true, 'definitionVersion', 'competition-approved-v1',
      'windowStart', to_char(least(date_trunc('second', min(f.created_at)), v_now - interval '1 second') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'windowEnd', v_iso, 'verified', true,
      'reviewId', 'findings:' || left(md5(coalesce(string_agg(f.id::text, ',' order by f.id) filter (where f.status = 'approved'), 'nenhum')), 16),
      'metrics', jsonb_build_object('confirmedChanges', count(f.id) filter (where f.status = 'approved' and f.action_id is null)))
    from vertice_planning.competitive_findings f
    where f.institution_id = p_institution and f.course_id is not distinct from p_course
    having count(f.id) > 0
  ) x;
  -- Financeiro do aluno (Vértice Gestão, 20270101180000): só quando há títulos vencidos no escopo.
  -- finance.overdue = títulos em aberto com principal pendente e mais de 60 dias de atraso (estoque).
  -- finance.arrears = principal vencido e não pago ÷ principal com vencimento até ontem, em centavos (BRL).
  -- Os lançamentos são registrados por pessoas autorizadas (livro financeiro com trilha); reviewId aponta o estado do livro.
  -- Cada entrada aponta a regra exata (ruleId), porque as duas têm estados diferentes no motor.
  select jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'finance', 'ruleId', 'finance.overdue',
      'id', 'finance:overdue60:' || coalesce(p_course::text, 'ies'), 'revision', left(md5(concat_ws('|', 'o', f.n60, f.rev)), 32),
      'status', 'open', 'observedAt', v_iso, 'complete', true, 'definitionVersion', 'fin-aluno-overdue60-v1',
      'windowStart', to_char(f.first_due, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'windowEnd', v_iso,
      'metrics', jsonb_build_object('overdueInvoices', f.n60)),
    jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'finance', 'ruleId', 'finance.arrears',
      'id', 'finance:arrears:' || coalesce(p_course::text, 'ies'), 'revision', left(md5(concat_ws('|', 'a', f.open_cents, f.due_cents, f.rev)), 32),
      'status', 'validated', 'observedAt', v_iso, 'complete', true, 'definitionVersion', 'fin-aluno-arrears-v1', 'currency', 'BRL',
      'verified', true, 'reviewId', 'ledger:' || left(f.rev, 16),
      'windowStart', to_char(f.first_due, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'windowEnd', v_iso,
      'metrics', jsonb_build_object('overdueCents', f.open_cents, 'dueCents', f.due_cents))
    into v_fin_o, v_fin_a
  from (
    select min(c.due_date)::timestamp first_due,
      count(*) filter (where c.status = 'aberto' and c.open_net > 0 and current_date - c.due_date > 60)::int n60,
      round(sum(case when c.status = 'aberto' then c.open_net else 0 end) * 100)::bigint open_cents,
      round(sum(c.net_amount) * 100)::bigint due_cents,
      md5(string_agg(c.id::text || ':' || c.status || ':' || c.open_net, ',' order by c.id)) rev
    from (select x.*, greatest(x.net_amount - vertice_private.fin_paid(x.id), 0) open_net from vertice_finance.charges x
          where x.institution_id = p_institution and x.status <> 'cancelado' and x.due_date < current_date
            and (p_course is null or x.course_id = p_course)) c
    having count(*) > 0 and sum(c.net_amount) > 0
  ) f;
  if v_fin_o is not null then v_entries := v_entries || jsonb_build_array(v_fin_o, v_fin_a); end if;
  -- Captação (Matrícula 360°, migração 49 de lá): bloco "atendimento" do último instantâneo lido.
  -- Só para instituição vinculada. Sem instantâneo, sem bloco ou curso sem código correspondente, a entrada sai
  -- incompleta (o motor registra a pendência e não alerta): ausência de dado não vira zero.
  if exists (select 1 from vertice_private.m360_links l where l.institution_id = p_institution) then
    select s.payload->'atendimento' into v_at from public.vertice_m360_snapshots s
     where s.institution_id = p_institution order by s.fetched_at desc limit 1;
    if v_at is not null and jsonb_typeof(v_at->'totais') = 'object' and (v_at->'politica'->>'versao') ~ '^captacao-sla-v1-([1-9]|10)du$' then
      v_obs := (v_at->>'gerado_em')::timestamptz;
      if p_course is null then
        v_n := 1; v_sem := (v_at->'totais'->>'sem_atendimento')::bigint; v_fora := (v_at->'totais'->>'fora_do_prazo')::bigint;
      else
        select nullif(btrim(c.code), '') into v_code from public.vertice_courses c where c.id = p_course and c.institution_id = p_institution;
        -- Vários cursos do Matrícula 360° (campus, turno) podem apontar para o mesmo curso da Vértice: somam.
        select count(*), sum((x->>'sem_atendimento')::bigint), sum((x->>'fora_do_prazo')::bigint) into v_n, v_sem, v_fora
          from jsonb_array_elements(coalesce(v_at->'cursos', '[]'::jsonb)) x
         where v_code is not null and lower(btrim(x->>'codigo_vertice')) = lower(v_code);
      end if;
    end if;
    if coalesce(v_n, 0) > 0 and v_obs is not null and v_obs <= v_now and v_sem is not null and v_fora is not null then
      v_cap := jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'capture',
        'id', 'capture:m360:' || coalesce(p_course::text, 'ies'),
        'revision', left(md5(concat_ws('|', v_at->'politica'->>'versao', v_sem, v_fora)), 32),
        'status', 'open', 'complete', true, 'definitionVersion', 'm360-atendimento-v1', 'policyVersion', v_at->'politica'->>'versao',
        'observedAt', to_char(date_trunc('second', v_obs) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'windowStart', to_char(date_trunc('second', v_obs) at time zone 'utc' - interval '30 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'windowEnd', to_char(date_trunc('second', v_obs) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'metrics', jsonb_build_object('unattendedLeads', v_sem, 'slaBreaches', v_fora));
    else
      v_cap := jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'capture',
        'id', 'capture:m360:' || coalesce(p_course::text, 'ies'), 'revision', 'indisponivel', 'status', 'open', 'complete', false,
        'observedAt', v_iso, 'definitionVersion', 'm360-atendimento-v1', 'metrics', '{}'::jsonb);
    end if;
    v_entries := v_entries || jsonb_build_array(v_cap);
  end if;
  return jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'id', 'strategic-v1', 'observedAt', v_iso, 'complete', true, 'entries', v_entries);
end $$;

revoke all on function public.vertice_automation_source_strategic(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vertice_automation_source_strategic(uuid, uuid) to service_role;

update vertice_automation.rules set source_status = 'identificada' where id in ('finance.overdue', 'finance.arrears') and source_status = 'pendente';

notify pgrst, 'reload schema';
commit;
