-- Área do Estudante · extrato financeiro do próprio aluno (leitura do Financeiro do aluno, 20270101180000).
-- Só a Edge Function vertice-student-portal chama (service_role), depois de validar a sessão acadêmica do aluno;
-- o aluno nunca chega às tabelas. Devolve somente os títulos dele, na instituição dele.
-- O que o aluno vê: títulos ativos (aberto ou pago), valor bruto, desconto, líquido, desconto de pontualidade,
-- valor de hoje com multa e juros (mesma regra da gestão, vertice_private.fin_due_at), pagamentos válidos e as
-- regras do plano (multa, juros ao mês, pontualidade), para conferência.
-- O que não vê: títulos cancelados e pagamentos estornados (com os motivos), referência interna do pagamento,
-- quem lançou, bolsas de outros alunos e qualquer sinal de risco ou cruzamento acadêmico.
-- Sem título ativo, a resposta é {"state":"sem_lancamentos"}: a tela diz isso e não mostra zero.
-- Regra versionada: fin-aluno-extrato-v1. Nenhuma tabela nova.
-- Reversão: drop function public.vertice_student_portal_finance(uuid, uuid, date).
begin;

create or replace function public.vertice_student_portal_finance(p_institution uuid, p_student uuid, p_as_of date default current_date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.vertice_student_registry s where s.id = p_student and s.institution_id = p_institution) then
    return jsonb_build_object('state', 'sem_lancamentos', 'asOf', p_as_of);
  end if;
  if not exists (select 1 from vertice_finance.charges c where c.student_id = p_student and c.institution_id = p_institution and c.status <> 'cancelado') then
    return jsonb_build_object('state', 'sem_lancamentos', 'asOf', p_as_of);
  end if;
  return (
    with t as (
      select c.*, vertice_private.fin_paid(c.id) paid,
        case when c.status = 'aberto' then greatest(vertice_private.fin_due_at(c.net_amount, c.punctuality_amount, c.due_date,
          c.late_fee_pct, c.interest_month_pct, p_as_of) - vertice_private.fin_paid(c.id), 0) end due_today,
        case when c.status = 'aberto' and c.due_date < p_as_of then p_as_of - c.due_date else 0 end days_late
      from vertice_finance.charges c
      where c.student_id = p_student and c.institution_id = p_institution and c.status <> 'cancelado'
    )
    select jsonb_build_object('state', 'ok', 'asOf', p_as_of, 'rulesVersion', 'fin-aluno-extrato-v1',
      'summary', jsonb_build_object(
        'openToday', (select coalesce(sum(due_today), 0) from t where status = 'aberto'),
        'overdueToday', (select coalesce(sum(due_today), 0) from t where status = 'aberto' and due_date < p_as_of),
        'overdueCount', (select count(*) from t where status = 'aberto' and due_date < p_as_of and due_today > 0),
        'paidTotal', (select coalesce(sum(paid), 0) from t),
        'next', (select jsonb_build_object('dueDate', due_date, 'description', description,
            'amountUntilDue', greatest(net_amount - punctuality_amount - paid, 0))
          from t where status = 'aberto' and due_date >= p_as_of order by due_date, installment_no nulls last limit 1)),
      'plans', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'referencePeriod', p.reference_period,
          'lateFeePct', p.late_fee_pct, 'interestMonthPct', p.interest_month_pct, 'punctualityPct', p.punctuality_pct) order by p.reference_period, p.name)
        from vertice_finance.tuition_plans p where p.institution_id = p_institution and p.id in (select t.plan_id from t where t.plan_id is not null)), '[]'::jsonb),
      'charges', coalesce((select jsonb_agg(jsonb_build_object('description', t.description, 'dueDate', t.due_date,
          'gross', t.gross_amount, 'discount', t.discount_amount, 'net', t.net_amount, 'punctuality', t.punctuality_amount,
          'status', t.status, 'settledOn', t.settled_on, 'paid', t.paid, 'dueToday', t.due_today, 'daysLate', t.days_late,
          'payments', coalesce((select jsonb_agg(jsonb_build_object('paidOn', pm.paid_on, 'amount', pm.amount, 'method', pm.method)
              order by pm.paid_on, pm.created_at)
            from vertice_finance.payments pm where pm.charge_id = t.id and pm.reversed_at is null), '[]'::jsonb))
        order by t.due_date, t.installment_no nulls last) from t), '[]'::jsonb)));
end $$;
revoke all on function public.vertice_student_portal_finance(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.vertice_student_portal_finance(uuid, uuid, date) to service_role;

notify pgrst, 'reload schema';
commit;
