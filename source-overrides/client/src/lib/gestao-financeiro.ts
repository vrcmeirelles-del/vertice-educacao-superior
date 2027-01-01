// Vértice Gestão · Financeiro do aluno. Contratos das RPCs vertice_gestao_fin_* (migração 20270101180000),
// rótulos e cálculos puros. A regra do valor devido espelha vertice_private.fin_due_at; o banco é a fonte.
export type FinLevel = 'gestao' | 'operador' | 'consulta';
export type Plan = { id: string; courseId: string | null; courseName: string | null; name: string; referencePeriod: string; monthlyAmount: number;
  installments: number; firstDueDate: string; lateFeePct: number; interestMonthPct: number; punctualityPct: number; status: 'vigente' | 'encerrado'; charges: number };
export type Discount = { id: string; studentId: string; studentName: string; enrollmentCode: string | null; referencePeriod: string; kind: DiscountKind; pct: number; note: string | null };
export type Staff = { userId: string; email: string | null; function: 'operador' | 'consulta'; grantedAt: string };
export type Setup = { level: FinLevel; plans: Plan[]; discounts: Discount[]; staff: Staff[] | null };
export type DiscountKind = 'bolsa_institucional' | 'prouni' | 'fies' | 'convenio' | 'merito' | 'irmaos' | 'outro';
export type Method = 'pix' | 'boleto' | 'cartao' | 'dinheiro' | 'transferencia' | 'outro';
export type Overview =
  | { state: 'sem_lancamentos'; asOf: string }
  | { state: 'ok'; asOf: string; rulesVersion: string; delinquencyPct: number | null;
      totals: { issued: number; received: number; open: number; overdue: number; dueUntilAsOf: number; overdueStudents: number; students: number; charges: number };
      aging: { d1_30: number; d31_60: number; d61_90: number; d90p: number };
      byCourse: { course: string; issued: number; received: number; overdue: number; overdueStudents: number }[];
      byMonth: { month: string; issued: number; received: number; open: number }[];
      crossing?: { rulesVersion: string; overdue60Students: number; withAcademicRisk: number; withoutTranscript: number };
      topOverdue: { studentId: string; student: string; enrollmentCode: string | null; overdue: number; maxDaysLate: number; charges: number; academicRisk?: boolean | null }[] };
/** Leitura do Sapiens: só agregados por curso (public.vertice_sapiens_finance_risk). */
export type SapiensFinanceRisk =
  | { state: 'sem_lancamentos'; asOf: string }
  | { state: 'ok'; asOf: string; rulesVersion: string;
      courses: { courseId: string | null; course: string; arrearsPct: number | null; overdue60Students: number; withAcademicRisk: number; withoutTranscript: number }[] };
/** Faixa do sinal por curso. Inadimplência acima de 10% é o gatilho de finance.arrears no catálogo da Automação 360°. */
export function riskBand(c: { arrearsPct: number | null; withAcademicRisk: number }): 'critico' | 'atencao' | 'estavel' | 'sem_dado' {
  if (c.arrearsPct === null) return 'sem_dado';
  if (c.arrearsPct > 10 && c.withAcademicRisk > 0) return 'critico';
  if (c.arrearsPct > 10 || c.withAcademicRisk > 0) return 'atencao';
  return 'estavel';
}
export type Payment = { id: string; paidOn: string; amount: number; method: Method; reference: string | null; reversed: boolean; reversalReason: string | null };
export type Charge = { id: string; description: string; dueDate: string; gross: number; discount: number; net: number; punctuality: number;
  status: 'aberto' | 'pago' | 'cancelado'; settledOn: string | null; cancelReason: string | null; paid: number; dueToday: number | null; daysLate: number; payments: Payment[] };
export type Statement = { student: { id: string; name: string; enrollmentCode: string | null; academicStatus: string | null }; asOf: string; charges: Charge[] };
export type CarneResult = { dryRun: boolean; students: number; newInstallments: number; skipped: number; total: number;
  preview: { student: string; installment: number; dueDate: string; gross: number; discount: number; net: number; punctuality: number }[] };

export const LEVEL_LABEL: Record<FinLevel, string> = { gestao: 'Gestão financeira', operador: 'Operador financeiro', consulta: 'Consulta' };
export const KIND_LABEL: Record<DiscountKind, string> = {
  bolsa_institucional: 'Bolsa institucional', prouni: 'ProUni', fies: 'Parcela financiada (FIES)', convenio: 'Convênio',
  merito: 'Mérito', irmaos: 'Desconto família', outro: 'Outro',
};
export const METHOD_LABEL: Record<Method, string> = { pix: 'Pix', boleto: 'Boleto', cartao: 'Cartão', dinheiro: 'Dinheiro', transferencia: 'Transferência', outro: 'Outro' };
export const STATUS_LABEL: Record<Charge['status'], string> = { aberto: 'Em aberto', pago: 'Pago', cancelado: 'Cancelado' };
export const AGING: { key: keyof Extract<Overview, { state: 'ok' }>['aging']; label: string }[] = [
  { key: 'd1_30', label: '1 a 30 dias' }, { key: 'd31_60', label: '31 a 60 dias' }, { key: 'd61_90', label: '61 a 90 dias' }, { key: 'd90p', label: 'Mais de 90 dias' },
];

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? '—' : brl.format(Number(v)));
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? 'Sem base' : `${String(v).replace('.', ',')}%`);
export const dateBR = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');
const round2 = (n: number) => Math.round(n * 100) / 100;
const days = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

/** Mesma regra de vertice_private.fin_due_at: até o vencimento, líquido − pontualidade; depois, multa + juros simples pro rata. */
export function dueAt(net: number, punctuality: number, dueDate: string, lateFeePct: number, interestMonthPct: number, at: string): number {
  const late = days(dueDate, at);
  if (late <= 0) return round2(net - punctuality);
  return round2(net + round2(net * lateFeePct / 100) + round2(net * interestMonthPct / 100 * late / 30));
}

/** Parcelas mensais a partir do primeiro vencimento (mesmo dia do mês). */
export function installmentDates(firstDueDate: string, installments: number): string[] {
  const [y, m, d] = firstDueDate.split('-').map(Number);
  return Array.from({ length: installments }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - 1 + i, 1));
    const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    dt.setUTCDate(Math.min(d, last));
    return dt.toISOString().slice(0, 10);
  });
}

export type PlanDraft = { id?: string; name: string; courseId: string; referencePeriod: string; monthlyAmount: string; installments: string;
  firstDueDate: string; lateFeePct: string; interestMonthPct: string; punctualityPct: string; status?: 'vigente' | 'encerrado' };
export const emptyPlan = (period: string): PlanDraft => ({ name: '', courseId: '', referencePeriod: period, monthlyAmount: '', installments: '6',
  firstDueDate: '', lateFeePct: '2', interestMonthPct: '1', punctualityPct: '0' });
const num = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.'));

/** Validação da tela; o banco repete as mesmas travas. Devolve a primeira mensagem ou o payload pronto. */
export function validatePlan(d: PlanDraft): { error: string } | { payload: Record<string, unknown> } {
  if (d.name.trim().length < 3) return { error: 'Dê um nome ao plano (mínimo de 3 caracteres).' };
  if (!/^\d{4}\.[12]$/.test(d.referencePeriod)) return { error: 'Período no formato 2027.1 ou 2027.2.' };
  const amount = num(d.monthlyAmount); if (!(amount > 0 && amount <= 100000)) return { error: 'Informe o valor da mensalidade.' };
  const inst = Number(d.installments); if (!Number.isInteger(inst) || inst < 1 || inst > 12) return { error: 'Parcelas de 1 a 12.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.firstDueDate)) return { error: 'Informe o primeiro vencimento.' };
  const fee = num(d.lateFeePct); if (!(fee >= 0 && fee <= 2)) return { error: 'Multa entre 0% e 2% (CDC, art. 52, § 1º).' };
  const interest = num(d.interestMonthPct); if (!(interest >= 0 && interest <= 1)) return { error: 'Juros de mora entre 0% e 1% ao mês, conforme o contrato.' };
  const punct = num(d.punctualityPct); if (!(punct >= 0 && punct <= 50)) return { error: 'Desconto de pontualidade entre 0% e 50%.' };
  return { payload: { ...(d.id ? { id: d.id } : {}), name: d.name.trim(), courseId: d.courseId || null, referencePeriod: d.referencePeriod,
    monthlyAmount: amount, installments: inst, firstDueDate: d.firstDueDate, lateFeePct: fee, interestMonthPct: interest, punctualityPct: punct,
    ...(d.status ? { status: d.status } : {}) } };
}

/** Período letivo corrente pela data (jan–jun = .1; jul–dez = .2). */
export const currentPeriod = (iso: string) => `${iso.slice(0, 4)}.${Number(iso.slice(5, 7)) <= 6 ? 1 : 2}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Contrato inesperado vira erro: a tela nunca mostra zero no lugar de dado ausente. */
export function parseSetup(raw: unknown): Setup {
  if (!isObj(raw) || !['gestao', 'operador', 'consulta'].includes(String(raw.level)) || !Array.isArray(raw.plans) || !Array.isArray(raw.discounts)) throw new Error('contrato');
  return raw as unknown as Setup;
}
export function parseOverview(raw: unknown): Overview {
  if (!isObj(raw) || (raw.state !== 'ok' && raw.state !== 'sem_lancamentos')) throw new Error('contrato');
  if (raw.state === 'ok' && (!isObj(raw.totals) || !isObj(raw.aging) || !Array.isArray(raw.byCourse))) throw new Error('contrato');
  return raw as unknown as Overview;
}
export function parseSapiensRisk(raw: unknown): SapiensFinanceRisk {
  if (!isObj(raw) || (raw.state !== 'ok' && raw.state !== 'sem_lancamentos')) throw new Error('contrato');
  if (raw.state === 'ok' && !Array.isArray(raw.courses)) throw new Error('contrato');
  return raw as unknown as SapiensFinanceRisk;
}
export function parseStatement(raw: unknown): Statement {
  if (!isObj(raw) || !isObj(raw.student) || !Array.isArray(raw.charges)) throw new Error('contrato');
  return raw as unknown as Statement;
}

/** Mensagem do banco em linguagem da gestão. */
export function finMessage(e: { message?: string; code?: string } | null | undefined): string {
  const m = e?.message ?? '';
  if (/Sem permissão/.test(m) || e?.code === '42501') return m || 'Sem permissão para esta ação.';
  if (/charges_carne_unique|duplicate/.test(m)) return 'Parcela já emitida para este estudante.';
  if (/check/i.test(m)) return 'Valor fora do permitido. Confira multa (até 2%), juros (até 1% a.m.) e valores.';
  return m || 'Não foi possível concluir. Nada foi alterado.';
}
