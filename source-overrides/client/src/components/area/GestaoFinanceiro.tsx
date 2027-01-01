import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import {
  AGING, KIND_LABEL, LEVEL_LABEL, METHOD_LABEL, STATUS_LABEL, currentPeriod, dateBR, emptyPlan, finMessage, installmentDates, money,
  parseOverview, parseSetup, parseStatement, pct, validatePlan,
  type CarneResult, type DiscountKind, type Method, type Overview, type PlanDraft, type Setup, type Statement,
} from '@/lib/gestao-financeiro';
import './gestao-financeiro.css';

type Course = { id: string; name: string };
type Student = { id: string; full_name: string | null; enrollment_code: string | null; course_id: string | null; academic_status: string | null };
type Member = { userId: string; email: string; role: string };
type View = 'visao' | 'estudantes' | 'planos' | 'carne' | 'bolsas' | 'equipe';
const today = () => new Date().toISOString().slice(0, 10);

export default function GestaoFinanceiro({ institutionId, courses }: { institutionId: string; courses: Course[] }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>('visao');
  const [students, setStudents] = useState<Student[]>([]);
  const [query, setQuery] = useState('');
  const [statement, setStatement] = useState<Statement | null>(null);
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(null);
  const [carnePlan, setCarnePlan] = useState(''), [carne, setCarne] = useState<CarneResult | null>(null);
  const [pay, setPay] = useState<{ chargeId: string; amount: string; paidOn: string; method: Method; reference: string } | null>(null);
  const [extra, setExtra] = useState<{ due: string; amount: string; description: string } | null>(null);
  const [disc, setDisc] = useState<{ studentId: string; period: string; kind: DiscountKind; pct: string; note: string }>({ studentId: '', period: currentPeriod(today()), kind: 'bolsa_institucional', pct: '', note: '' });
  const [members, setMembers] = useState<Member[] | null>(null);

  const level = setup?.level;
  const canOperate = level === 'gestao' || level === 'operador';
  const isGestao = level === 'gestao';

  const load = useCallback(async () => {
    setError('');
    const [s, o] = await Promise.all([
      supabase.rpc('vertice_gestao_fin_setup', { p_institution: institutionId }),
      supabase.rpc('vertice_gestao_fin_overview', { p_institution: institutionId, p_as_of: today() }),
    ]);
    if (s.error) { setSetup(null); setError(finMessage(s.error)); return; }
    try { setSetup(parseSetup(s.data)); setOverview(o.error ? null : parseOverview(o.data)); if (o.error) setError(finMessage(o.error)); }
    catch { setSetup(null); setError('A resposta não pôde ser verificada. Nada é exibido como zero.'); }
  }, [institutionId]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!setup) return;
    void supabase.from('vertice_student_registry').select('id,full_name,enrollment_code,course_id,academic_status')
      .eq('institution_id', institutionId).order('full_name').limit(2000)
      .then(({ data }) => setStudents((data ?? []) as Student[]));
  }, [setup, institutionId]);

  useEffect(() => {
    if (view !== 'equipe' || !isGestao || members) return;
    void supabase.rpc('vertice_access_panel', { p_institution: institutionId }).then(({ data }) => {
      const list = Array.isArray((data as { members?: unknown })?.members) ? (data as { members: Member[] }).members : [];
      setMembers(list.map((m) => ({ userId: m.userId, email: m.email, role: m.role })));
    });
  }, [view, isGestao, members, institutionId]);

  const courseName = useMemo(() => Object.fromEntries(courses.map((c) => [c.id, c.name])), [courses]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? students.filter((s) => `${s.full_name ?? ''} ${s.enrollment_code ?? ''}`.toLowerCase().includes(q)) : students).slice(0, 50);
  }, [students, query]);

  async function run(fn: () => PromiseLike<{ data?: unknown; error: { message?: string; code?: string } | null }>, ok: string) {
    setBusy(true); setError(''); setNotice('');
    const { data, error: e } = await fn();
    setBusy(false);
    if (e) { setError(finMessage(e)); return null; }
    setNotice(ok); await load();
    return data ?? true;
  }

  async function openStatement(studentId: string) {
    setPay(null); setExtra(null);
    const { data, error: e } = await supabase.rpc('vertice_gestao_fin_student_statement', { p_institution: institutionId, p_student: studentId, p_as_of: today() });
    if (e) { setError(finMessage(e)); return; }
    try { setStatement(parseStatement(data)); } catch { setError('Extrato com formato inesperado. Nada é exibido como zero.'); }
  }

  async function savePlan(ev: FormEvent) {
    ev.preventDefault();
    if (!planDraft) return;
    const v = validatePlan(planDraft);
    if ('error' in v) { setError(v.error); return; }
    if (await run(() => supabase.rpc('vertice_gestao_fin_plan_save', { p_institution: institutionId, p_plan: v.payload }), 'Plano salvo.')) setPlanDraft(null);
  }

  async function previewCarne(dry: boolean) {
    if (!carnePlan) { setError('Escolha o plano.'); return; }
    setBusy(true); setError(''); setNotice('');
    const { data, error: e } = await supabase.rpc('vertice_gestao_fin_carne_generate', { p_institution: institutionId, p_plan: carnePlan, p_students: null, p_dry_run: dry });
    setBusy(false);
    if (e) { setError(finMessage(e)); return; }
    const r = data as CarneResult; setCarne(r);
    if (!dry) { setNotice(`Carnê emitido: ${r.newInstallments} parcelas para ${r.students} estudantes.`); await load(); }
  }

  async function registerPayment(ev: FormEvent) {
    ev.preventDefault();
    if (!pay || !statement) return;
    const amount = Number(pay.amount.replace(/\./g, '').replace(',', '.'));
    if (!(amount > 0)) { setError('Informe o valor pago.'); return; }
    const r = await run(() => supabase.rpc('vertice_gestao_fin_payment_register', { p_institution: institutionId, p_charge: pay.chargeId, p_paid_on: pay.paidOn,
      p_amount: amount, p_method: pay.method, p_reference: pay.reference }), 'Baixa registrada.');
    if (r) { setPay(null); await openStatement(statement.student.id); }
  }

  async function addExtra(ev: FormEvent) {
    ev.preventDefault();
    if (!extra || !statement) return;
    const amount = Number(extra.amount.replace(/\./g, '').replace(',', '.'));
    if (!(amount > 0) || !extra.due || extra.description.trim().length < 3) { setError('Informe vencimento, valor e descrição.'); return; }
    const r = await run(() => supabase.rpc('vertice_gestao_fin_charge_add', { p_institution: institutionId, p_student: statement.student.id, p_due: extra.due,
      p_amount: amount, p_description: extra.description }), 'Cobrança avulsa lançada.');
    if (r) { setExtra(null); await openStatement(statement.student.id); }
  }

  async function withReason(label: string, rpc: string, args: Record<string, unknown>) {
    const reason = window.prompt(`${label}: escreva a justificativa (10 a 500 caracteres).`);
    if (reason === null) return;
    if (reason.trim().length < 10) { setError('Justificativa de 10 a 500 caracteres.'); return; }
    const r = await run(() => supabase.rpc(rpc, { p_institution: institutionId, ...args, p_reason: reason }), `${label} registrado.`);
    if (r && statement) await openStatement(statement.student.id);
  }

  async function saveDiscount(ev: FormEvent) {
    ev.preventDefault();
    const value = Number(disc.pct.replace(',', '.'));
    if (!disc.studentId || !(value > 0 && value <= 100)) { setError('Escolha o estudante e um percentual entre 0 e 100.'); return; }
    if (await run(() => supabase.rpc('vertice_gestao_fin_discount_save', { p_institution: institutionId, p_student: disc.studentId, p_period: disc.period,
      p_kind: disc.kind, p_pct: value, p_note: disc.note }), 'Bolsa ou desconto salvo. Vale para carnês emitidos a partir de agora.')) setDisc({ ...disc, pct: '', note: '' });
  }

  if (!setup) return <section className="gf"><h2>Financeiro do aluno</h2>{error ? <p role="alert" className="gf-erro">{error}</p> : <p role="status">Carregando…</p>}</section>;

  const tabs: [View, string][] = [['visao', 'Visão geral'], ['estudantes', 'Estudantes e baixas'], ['planos', 'Planos'], ['carne', 'Emitir carnê'], ['bolsas', 'Bolsas e descontos'],
    ...(isGestao ? [['equipe', 'Equipe financeira'] as [View, string]] : [])];

  return <section className="gf">
    <header className="gf-topo">
      <div><span className="gf-selo">Vértice Gestão</span><h2>Financeiro do aluno</h2>
        <p>Lançamento nativo: planos, bolsas, carnê, baixas e inadimplência calculados por regra fixa. Cada valor vem dos lançamentos desta instituição.</p></div>
      <span className="gf-nivel">{LEVEL_LABEL[setup.level]}</span>
    </header>
    <nav className="gf-abas" aria-label="Seções do financeiro">{tabs.map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => { setView(k); setError(''); setNotice(''); }}>{l}</button>)}</nav>
    {error && <p role="alert" className="gf-erro">{error}</p>}
    {notice && <p role="status" className="gf-ok">{notice}</p>}

    {view === 'visao' && (!overview ? <p className="gf-vazio">Visão geral indisponível.</p> : overview.state === 'sem_lancamentos'
      ? <div className="gf-vazio"><strong>Sem lançamentos financeiros.</strong><p>Nada é mostrado como zero. Para começar: cadastre um plano em <em>Planos</em>, registre bolsas em <em>Bolsas e descontos</em> e emita o carnê.</p></div>
      : <>
        <div className="gf-cards">
          <article><span>Emitido (líquido)</span><strong>{money(overview.totals.issued)}</strong><small>{overview.totals.charges} títulos · {overview.totals.students} estudantes</small></article>
          <article><span>Recebido</span><strong>{money(overview.totals.received)}</strong></article>
          <article className="gf-alerta"><span>Vencido e não pago</span><strong>{money(overview.totals.overdue)}</strong><small>{overview.totals.overdueStudents} estudantes</small></article>
          <article><span>Inadimplência</span><strong>{pct(overview.delinquencyPct)}</strong><small>vencido ÷ valor com vencimento até {dateBR(overview.asOf)}</small></article>
        </div>
        <div className="gf-grade">
          <div className="gf-bloco"><h3>Faixas de atraso</h3><table><tbody>{AGING.map((a) => <tr key={a.key}><th>{a.label}</th><td>{money(overview.aging[a.key])}</td></tr>)}</tbody></table></div>
          <div className="gf-bloco"><h3>Por curso</h3><table><thead><tr><th>Curso</th><th>Emitido</th><th>Recebido</th><th>Vencido</th></tr></thead>
            <tbody>{overview.byCourse.map((c) => <tr key={c.course}><th>{c.course}</th><td>{money(c.issued)}</td><td>{money(c.received)}</td><td>{money(c.overdue)}</td></tr>)}</tbody></table></div>
        </div>
        <div className="gf-bloco"><h3>Por mês de vencimento</h3><table><thead><tr><th>Mês</th><th>Emitido</th><th>Recebido</th><th>Em aberto</th></tr></thead>
          <tbody>{overview.byMonth.map((m) => <tr key={m.month}><th>{m.month.split('-').reverse().join('/')}</th><td>{money(m.issued)}</td><td>{money(m.received)}</td><td>{money(m.open)}</td></tr>)}</tbody></table></div>
        {overview.crossing && <div className="gf-bloco gf-cruzamento"><h3>Cruzamento com o acadêmico</h3>
          <p><strong>{overview.crossing.overdue60Students}</strong> estudante(s) com mais de 60 dias vencidos; <strong>{overview.crossing.withAcademicRisk}</strong> com reprovação por nota ou falta no semestre mais recente do histórico
            {overview.crossing.withoutTranscript > 0 && <>; {overview.crossing.withoutTranscript} sem histórico importado (não contam como risco)</>}.</p>
          <small>Regra {overview.crossing.rulesVersion}. Sinal para conversa com o estudante, não decisão: a abordagem é da coordenação e do financeiro.</small></div>}
        {overview.topOverdue.length > 0 && <div className="gf-bloco"><h3>Maiores valores vencidos</h3><table><thead><tr><th>Estudante</th><th>Matrícula</th><th>Vencido</th><th>Maior atraso</th>{overview.topOverdue.some((s) => s.academicRisk != null) && <th>Acadêmico</th>}<th></th></tr></thead>
          <tbody>{overview.topOverdue.map((s) => <tr key={s.studentId}><th>{s.student}</th><td>{s.enrollmentCode ?? '—'}</td><td>{money(s.overdue)}</td><td>{s.maxDaysLate} dias</td>
            {overview.topOverdue.some((x) => x.academicRisk != null) && <td>{s.academicRisk === true ? <span className="gf-tag-risco">Reprovação recente</span> : s.academicRisk === false ? 'Sem reprovação recente' : '—'}</td>}
            <td><button type="button" onClick={() => { setView('estudantes'); void openStatement(s.studentId); }}>Abrir extrato</button></td></tr>)}</tbody></table></div>}
        <p className="gf-nota">Regra {overview.rulesVersion}. Multa e juros não entram nos totais; aparecem no extrato de cada estudante.</p>
      </>)}

    {view === 'estudantes' && <div className="gf-duas">
      <div className="gf-bloco"><h3>Estudantes</h3>
        <label>Buscar por nome ou matrícula<input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex.: D001"/></label>
        {students.length === 0 ? <p className="gf-vazio">Nenhum estudante na base da instituição.</p> :
          <ul className="gf-lista">{filtered.map((s) => <li key={s.id}><button type="button" aria-current={statement?.student.id === s.id} onClick={() => void openStatement(s.id)}>
            <strong>{s.full_name ?? 'Sem nome'}</strong><span>{s.enrollment_code ?? '—'} · {courseName[s.course_id ?? ''] ?? 'Sem curso'}</span></button></li>)}</ul>}
      </div>
      <div className="gf-bloco">{!statement ? <p className="gf-vazio">Escolha um estudante para ver o extrato.</p> : <>
        <h3>{statement.student.name}</h3><p className="gf-nota">Matrícula {statement.student.enrollmentCode ?? '—'} · valores atualizados em {dateBR(statement.asOf)}</p>
        {statement.charges.length === 0 ? <p className="gf-vazio">Sem títulos para este estudante.</p> :
          <table className="gf-extrato"><thead><tr><th>Título</th><th>Vencimento</th><th>Líquido</th><th>Pago</th><th>Devido hoje</th><th>Situação</th><th></th></tr></thead>
            <tbody>{statement.charges.map((c) => <tr key={c.id} className={c.daysLate > 0 ? 'gf-atraso' : ''}>
              <th>{c.description}{c.discount > 0 && <small> · desconto {money(c.discount)}</small>}</th><td>{dateBR(c.dueDate)}</td><td>{money(c.net)}</td><td>{money(c.paid)}</td>
              <td>{c.status === 'aberto' ? money(c.dueToday) : '—'}{c.daysLate > 0 && <small> · {c.daysLate} dias</small>}</td>
              <td>{STATUS_LABEL[c.status]}{c.status === 'pago' && c.settledOn ? ` em ${dateBR(c.settledOn)}` : ''}</td>
              <td className="gf-acoes">
                {canOperate && c.status === 'aberto' && <button type="button" onClick={() => setPay({ chargeId: c.id, amount: String(c.dueToday ?? c.net).replace('.', ','), paidOn: today(), method: 'pix', reference: '' })}>Dar baixa</button>}
                {isGestao && c.status === 'aberto' && c.paid === 0 && <button type="button" className="gf-perigo" onClick={() => void withReason('Cancelamento', 'vertice_gestao_fin_charge_cancel', { p_charge: c.id })}>Cancelar</button>}
                {isGestao && c.payments.filter((p) => !p.reversed).map((p) => <button key={p.id} type="button" className="gf-perigo" onClick={() => void withReason('Estorno', 'vertice_gestao_fin_payment_reverse', { p_payment: p.id })}>Estornar {money(p.amount)}</button>)}
              </td></tr>)}</tbody></table>}
        {pay && <form className="gf-form" onSubmit={registerPayment}><h4>Registrar baixa</h4>
          <label>Data do pagamento<input type="date" value={pay.paidOn} max={today()} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })}/></label>
          <label>Valor pago<input inputMode="decimal" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })}/></label>
          <label>Forma<select value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value as Method })}>{Object.entries(METHOD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Referência (opcional)<input value={pay.reference} maxLength={120} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Nosso número, ID do Pix…"/></label>
          <div className="gf-botoes"><button className="corp-button small" disabled={busy}>Registrar baixa</button><button type="button" onClick={() => setPay(null)}>Cancelar</button></div>
          <p className="gf-nota">Se o valor cobrir o devido na data, o título fica pago. Pagamento parcial mantém o título em aberto.</p></form>}
        {canOperate && !pay && (extra ? <form className="gf-form" onSubmit={addExtra}><h4>Cobrança avulsa</h4>
          <label>Descrição<input value={extra.description} maxLength={160} onChange={(e) => setExtra({ ...extra, description: e.target.value })} placeholder="Ex.: 2ª via de diploma"/></label>
          <label>Vencimento<input type="date" value={extra.due} onChange={(e) => setExtra({ ...extra, due: e.target.value })}/></label>
          <label>Valor<input inputMode="decimal" value={extra.amount} onChange={(e) => setExtra({ ...extra, amount: e.target.value })}/></label>
          <div className="gf-botoes"><button className="corp-button small" disabled={busy}>Lançar</button><button type="button" onClick={() => setExtra(null)}>Cancelar</button></div></form>
          : <button type="button" className="gf-secundario" onClick={() => setExtra({ due: today(), amount: '', description: '' })}>+ Cobrança avulsa</button>)}
      </>}</div>
    </div>}

    {view === 'planos' && <div className="gf-bloco">
      <h3>Planos de mensalidade</h3>
      {setup.plans.length === 0 ? <p className="gf-vazio">Nenhum plano cadastrado.</p> :
        <table><thead><tr><th>Plano</th><th>Curso</th><th>Período</th><th>Mensalidade</th><th>Parcelas</th><th>Multa · juros · pontualidade</th><th>Carnê</th><th></th></tr></thead>
          <tbody>{setup.plans.map((p) => <tr key={p.id}><th>{p.name}{p.status === 'encerrado' && <small> · encerrado</small>}</th><td>{p.courseName ?? 'Todos (lista)'}</td><td>{p.referencePeriod}</td>
            <td>{money(p.monthlyAmount)}</td><td>{p.installments}× a partir de {dateBR(p.firstDueDate)}</td><td>{pct(p.lateFeePct)} · {pct(p.interestMonthPct)} a.m. · {pct(p.punctualityPct)}</td>
            <td>{p.charges > 0 ? `${p.charges} títulos` : 'Não emitido'}</td>
            <td>{isGestao && <button type="button" onClick={() => setPlanDraft({ id: p.id, name: p.name, courseId: p.courseId ?? '', referencePeriod: p.referencePeriod, monthlyAmount: String(p.monthlyAmount).replace('.', ','),
              installments: String(p.installments), firstDueDate: p.firstDueDate, lateFeePct: String(p.lateFeePct), interestMonthPct: String(p.interestMonthPct), punctualityPct: String(p.punctualityPct), status: p.status })}>Editar</button>}</td></tr>)}</tbody></table>}
      {isGestao && !planDraft && <button type="button" className="gf-secundario" onClick={() => setPlanDraft(emptyPlan(currentPeriod(today())))}>+ Novo plano</button>}
      {!isGestao && <p className="gf-nota">Planos são definidos pela gestão financeira.</p>}
      {planDraft && <form className="gf-form" onSubmit={savePlan}><h4>{planDraft.id ? 'Editar plano' : 'Novo plano'}</h4>
        {planDraft.id && setup.plans.find((p) => p.id === planDraft.id)?.charges ? <p className="gf-aviso">Carnê já emitido: só nome e situação podem mudar. Valores lançados não são reescritos.</p> : null}
        <label>Nome<input value={planDraft.name} onChange={(e) => setPlanDraft({ ...planDraft, name: e.target.value })} placeholder="Ex.: Direito noturno 2027.1"/></label>
        <label>Curso<select value={planDraft.courseId} onChange={(e) => setPlanDraft({ ...planDraft, courseId: e.target.value })}><option value="">Todos (informar estudantes)</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Período<input value={planDraft.referencePeriod} onChange={(e) => setPlanDraft({ ...planDraft, referencePeriod: e.target.value })} placeholder="2027.1"/></label>
        <label>Mensalidade (R$)<input inputMode="decimal" value={planDraft.monthlyAmount} onChange={(e) => setPlanDraft({ ...planDraft, monthlyAmount: e.target.value })}/></label>
        <label>Parcelas<input type="number" min={1} max={12} value={planDraft.installments} onChange={(e) => setPlanDraft({ ...planDraft, installments: e.target.value })}/></label>
        <label>Primeiro vencimento<input type="date" value={planDraft.firstDueDate} onChange={(e) => setPlanDraft({ ...planDraft, firstDueDate: e.target.value })}/></label>
        <label>Multa por atraso (%)<input inputMode="decimal" value={planDraft.lateFeePct} onChange={(e) => setPlanDraft({ ...planDraft, lateFeePct: e.target.value })}/></label>
        <label>Juros de mora (% ao mês)<input inputMode="decimal" value={planDraft.interestMonthPct} onChange={(e) => setPlanDraft({ ...planDraft, interestMonthPct: e.target.value })}/></label>
        <label>Desconto de pontualidade (%)<input inputMode="decimal" value={planDraft.punctualityPct} onChange={(e) => setPlanDraft({ ...planDraft, punctualityPct: e.target.value })}/></label>
        {planDraft.id && <label>Situação<select value={planDraft.status} onChange={(e) => setPlanDraft({ ...planDraft, status: e.target.value as 'vigente' | 'encerrado' })}><option value="vigente">Vigente</option><option value="encerrado">Encerrado</option></select></label>}
        {/^\d{4}-\d{2}-\d{2}$/.test(planDraft.firstDueDate) && Number(planDraft.installments) >= 1 && Number(planDraft.installments) <= 12 &&
          <p className="gf-nota">Vencimentos: {installmentDates(planDraft.firstDueDate, Number(planDraft.installments)).map(dateBR).join(' · ')}</p>}
        <p className="gf-nota">Multa limitada a 2% (CDC, art. 52, § 1º). Juros e pontualidade conforme o contrato de prestação de serviços educacionais da IES.</p>
        <div className="gf-botoes"><button className="corp-button small" disabled={busy}>Salvar plano</button><button type="button" onClick={() => setPlanDraft(null)}>Cancelar</button></div>
      </form>}
    </div>}

    {view === 'carne' && <div className="gf-bloco">
      <h3>Emitir carnê</h3>
      {!canOperate ? <p className="gf-nota">A emissão é feita pela gestão ou pelo operador financeiro.</p> : <>
        <p>O carnê cobre os estudantes ativos do curso do plano. Bolsas do período são aplicadas (soma limitada a 100%). Parcela já emitida não se repete.</p>
        <label>Plano<select value={carnePlan} onChange={(e) => { setCarnePlan(e.target.value); setCarne(null); }}><option value="">Escolha…</option>
          {setup.plans.filter((p) => p.status === 'vigente' && p.courseId).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.referencePeriod}</option>)}</select></label>
        <div className="gf-botoes"><button type="button" className="gf-secundario" disabled={busy || !carnePlan} onClick={() => void previewCarne(true)}>Simular emissão</button>
          {carne?.dryRun && carne.newInstallments > 0 && <button type="button" className="corp-button small" disabled={busy} onClick={() => void previewCarne(false)}>Confirmar e emitir {carne.newInstallments} parcelas</button>}</div>
        {carne && <div className="gf-resultado">
          <p><strong>{carne.dryRun ? 'Simulação (nada foi gravado)' : 'Emitido'}:</strong> {carne.students} estudantes · {carne.newInstallments} parcelas novas · {money(carne.total)} · {carne.skipped} já existentes ou isentas</p>
          {carne.dryRun && carne.preview.length > 0 && <table><thead><tr><th>Estudante</th><th>Parcela</th><th>Vencimento</th><th>Bruto</th><th>Bolsa</th><th>Líquido</th><th>Pontual</th></tr></thead>
            <tbody>{carne.preview.map((r, i) => <tr key={i}><th>{r.student}</th><td>{r.installment}</td><td>{dateBR(r.dueDate)}</td><td>{money(r.gross)}</td><td>{money(r.discount)}</td><td>{money(r.net)}</td><td>{money(r.net - r.punctuality)}</td></tr>)}</tbody></table>}
        </div>}
      </>}
    </div>}

    {view === 'bolsas' && <div className="gf-bloco">
      <h3>Bolsas e descontos</h3>
      {setup.discounts.length === 0 ? <p className="gf-vazio">Nenhuma bolsa ou desconto registrado.</p> :
        <table><thead><tr><th>Estudante</th><th>Período</th><th>Tipo</th><th>Percentual</th><th>Observação</th><th></th></tr></thead>
          <tbody>{setup.discounts.map((d) => <tr key={d.id}><th>{d.studentName} <small>{d.enrollmentCode ?? ''}</small></th><td>{d.referencePeriod}</td><td>{KIND_LABEL[d.kind]}</td><td>{pct(d.pct)}</td><td>{d.note ?? '—'}</td>
            <td>{isGestao && <button type="button" className="gf-perigo" onClick={() => void run(() => supabase.rpc('vertice_gestao_fin_discount_remove', { p_institution: institutionId, p_discount: d.id }), 'Removido. Títulos já emitidos não mudam.')}>Remover</button>}</td></tr>)}</tbody></table>}
      {isGestao ? <form className="gf-form" onSubmit={saveDiscount}><h4>Registrar bolsa ou desconto</h4>
        <label>Estudante<select value={disc.studentId} onChange={(e) => setDisc({ ...disc, studentId: e.target.value })}><option value="">Escolha…</option>{students.map((s) => <option key={s.id} value={s.id}>{s.full_name ?? 'Sem nome'} · {s.enrollment_code ?? '—'}</option>)}</select></label>
        <label>Período<input value={disc.period} onChange={(e) => setDisc({ ...disc, period: e.target.value })}/></label>
        <label>Tipo<select value={disc.kind} onChange={(e) => setDisc({ ...disc, kind: e.target.value as DiscountKind })}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Percentual<input inputMode="decimal" value={disc.pct} onChange={(e) => setDisc({ ...disc, pct: e.target.value })} placeholder="Ex.: 50"/></label>
        <label>Observação (opcional)<input value={disc.note} maxLength={300} onChange={(e) => setDisc({ ...disc, note: e.target.value })}/></label>
        <div className="gf-botoes"><button className="corp-button small" disabled={busy}>Salvar</button></div>
        <p className="gf-nota">FIES: registre o percentual financiado; o carnê cobra do estudante só a parte dele.</p></form>
        : <p className="gf-nota">Bolsas e descontos são definidos pela gestão financeira.</p>}
    </div>}

    {view === 'equipe' && isGestao && <div className="gf-bloco">
      <h3>Equipe financeira</h3>
      <p>Dados financeiros de estudantes só aparecem para a gestão e para quem for autorizado aqui. Cargo não dá acesso.</p>
      {setup.staff && setup.staff.length > 0 ? <table><thead><tr><th>Pessoa</th><th>Função</th><th></th></tr></thead>
        <tbody>{setup.staff.map((s) => <tr key={s.userId}><th>{s.email ?? s.userId}</th><td>{s.function === 'operador' ? 'Operador (carnê, avulsos e baixas)' : 'Consulta'}</td>
          <td><button type="button" className="gf-perigo" onClick={() => void run(() => supabase.rpc('vertice_gestao_fin_staff_set', { p_institution: institutionId, p_user: s.userId, p_function: null }), 'Função retirada.')}>Retirar</button></td></tr>)}</tbody></table>
        : <p className="gf-vazio">Ninguém além da gestão tem acesso ao financeiro.</p>}
      {members === null ? <p role="status">Carregando pessoas da instituição…</p> :
        <ul className="gf-lista">{members.filter((m) => m.role !== 'gestor' && !setup.staff?.some((s) => s.userId === m.userId)).map((m) => <li key={m.userId} className="gf-linha">
          <span>{m.email}</span>
          <span><button type="button" onClick={() => void run(() => supabase.rpc('vertice_gestao_fin_staff_set', { p_institution: institutionId, p_user: m.userId, p_function: 'operador' }), 'Operador autorizado.')}>Tornar operador</button>
            <button type="button" onClick={() => void run(() => supabase.rpc('vertice_gestao_fin_staff_set', { p_institution: institutionId, p_user: m.userId, p_function: 'consulta' }), 'Consulta autorizada.')}>Dar consulta</button></span></li>)}</ul>}
    </div>}
  </section>;
}
