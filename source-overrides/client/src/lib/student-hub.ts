/**
 * Área do Estudante — parte pura e testável.
 * O histórico vem do último arquivo importado do e-ORBIT para a matrícula (vertice_student_portal_history).
 * A trajetória usa o mesmo cálculo da coordenação (computeTrajectory), com uma diferença deliberada:
 * disciplina ainda em conferência pela coordenação (pendência de casamento com a matriz) não conta
 * como cumprida para o aluno. Nada é estimado aqui: sem histórico importado, não há trajetória.
 */
import { computeTrajectory, situationLabel, type MatchResult, type SituationCode, type TranscriptEntryInput, type Trajectory } from './historicos-aluno';
import type { MatrixComponentInput } from './matrizes-integralizacao';

export const STUDENT_SESSION_KEYS = ['vx-student-session', 'vx-student-trail-session'] as const;
export const ACCESS_CODE_ALPHABET = /^[A-HJ-NP-Z2-9]{8}$/;

export interface HubHistoryEntry { period: number; semester: string | null; code: string; name: string; hours: number;
  grade: number | null; absences: number | null; situation: string; matchStatus: string; componentCode: string | null }
export interface HubComponent { code: string; name: string; period: number; kind: string; hoursTotal: number; repeatable: boolean;
  prerequisites: { rawText: string; prerequisiteCode: string | null }[] }
export interface HubHistory {
  transcript: null | { courseName: string | null; matrixLabel: string | null; entrySemester: string | null; entryMode: string | null;
    declaredCompletedHours: number | null; enrollmentSemesters: number | null; overallAverage: number | null; failureCount: number | null;
    importedAt: string };
  entries?: HubHistoryEntry[]; components?: HubComponent[]; unavailable?: boolean;
}
/** Extrato do próprio aluno (vertice_student_portal_finance, regra fin-aluno-extrato-v1). Valores em reais. */
export type HubFinance =
  | { state: 'sem_lancamentos' | 'indisponivel'; asOf?: string }
  | { state: 'ok'; asOf: string; rulesVersion: string;
      summary: { openToday: number; overdueToday: number; overdueCount: number; paidTotal: number;
        next: { dueDate: string; description: string; amountUntilDue: number } | null };
      plans: { name: string; referencePeriod: string; lateFeePct: number; interestMonthPct: number; punctualityPct: number }[];
      charges: { description: string; dueDate: string; gross: number; discount: number; net: number; punctuality: number;
        status: 'aberto' | 'pago'; settledOn: string | null; paid: number; dueToday: number | null; daysLate: number;
        payments: { paidOn: string; amount: number; method: string }[] }[] };
/** Requerimentos à secretaria (vertice_student_portal_requests, regra sec-protocolo-v1). Sem anotações internas. */
export type HubRequestStatus = 'aberto' | 'em_analise' | 'pendente_aluno' | 'deferido' | 'indeferido' | 'atendido' | 'cancelado';
export type HubRequests =
  | { unavailable: true }
  | { rulesVersion?: string; types: { code: string; label: string; slaDays: number }[];
      requests: { id: string; number: string; typeLabel: string; description: string; status: HubRequestStatus; openedAt: string; dueDate: string; closedAt: string | null;
        events: { kind: 'aberto' | 'status' | 'resposta_aluno'; toStatus: HubRequestStatus | null; noteStudent: string | null; createdAt: string }[];
        /** Documento emitido pela secretaria neste protocolo (declaração de matrícula), quando houver. */
        document?: import('./declaracao-pdf').DeclarationData | null }[] };
export interface HubData {
  student: { full_name: string; enrollment_code: string; course_name: string | null; current_semester: number | null; enrollment_date: string | null };
  modules: { ac: boolean; estagio: boolean; trilha: boolean; conecta: boolean };
  history: HubHistory;
  /** Ausente em respostas de versões anteriores da função de borda. */
  finance?: HubFinance;
  /** Ausente em respostas de versões anteriores da função de borda. */
  requests?: HubRequests;
  activities: {
    ac: { credited_minutes: number; required_minutes: number | null; pending: number; submissions: { title: string; status: string; created_at: string; documentary_minutes: number | null }[] };
    internships: { id: string; lifecycle: string; starts_at: string | null; ends_at: string | null; advisor_name: string | null }[];
    extension: { title: string; semester: string | null }[];
  };
}

/** Aceita "abcd-2345", "ABCD 2345" etc.; devolve os 8 caracteres ou null. */
export function normalizeAccessCode(value: string): string | null {
  const v = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ACCESS_CODE_ALPHABET.test(v) ? v : null;
}

const KNOWN: SituationCode[] = ['AD','AF','RF','RN','AC','EQ','TR','DP','CU','OU'];
const asSituation = (s: string): SituationCode => (KNOWN as string[]).includes(s) ? s as SituationCode : 'OU';

/** Disciplinas agrupadas por semestre letivo, na ordem cronológica; sem semestre informado vai ao fim. */
export function historyBySemester(entries: HubHistoryEntry[]) {
  const groups = new Map<string, HubHistoryEntry[]>();
  for (const e of entries) {
    const k = e.semester ?? 'Semestre não informado';
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups.entries()].sort(([a], [b]) => (a === 'Semestre não informado' ? 1 : b === 'Semestre não informado' ? -1 : a.localeCompare(b)))
    .map(([semester, list]) => ({ semester, entries: list.sort((x, y) => x.period - y.period || x.code.localeCompare(y.code)) }));
}

export const studentSituationLabel = (s: string): string => situationLabel(s);

/** Trajetória do aluno contra a matriz do histórico. null quando não há histórico ou matriz. */
export function studentTrajectory(history: HubHistory): (Trajectory & { inReview: number }) | null {
  const components = history.components ?? [], entries = history.entries ?? [];
  if (!history.transcript || !components.length) return null;
  const comps: MatrixComponentInput[] = components.map((c, i) => ({ code: c.code, name: c.name, period: c.period, kind: c.kind as never,
    hoursTotal: c.hoursTotal, repeatable: c.repeatable, sortOrder: i + 1,
    prerequisites: c.prerequisites.map((p) => ({ rawText: p.rawText, kind: 'pre' as const, prerequisiteCode: p.prerequisiteCode ?? undefined })) }) as MatrixComponentInput);
  const input: TranscriptEntryInput[] = entries.map((e) => ({ period: e.period, semester: e.semester, code: e.code, name: e.name,
    hours: e.hours, grade: e.grade, situation: asSituation(e.situation), rawLine: '', absences: e.absences }));
  const inReview = entries.filter((e) => e.matchStatus === 'pendencia').length;
  const matches: MatchResult[] = entries.map((e, i) => ({ entryIndex: i, status: 'automatico', rule: 'divergente', evidence: '',
    componentCode: e.matchStatus === 'pendencia' ? null : e.componentCode }) as MatchResult);
  return { ...computeTrajectory(comps, input, matches), pendingCount: inReview, inReview };
}

export function minutesLabel(m: number | null | undefined): string {
  if (!m || m <= 0) return '0h';
  const h = Math.floor(m / 60), min = m % 60;
  return min ? `${h}h${String(min).padStart(2, '0')}` : `${h}h`;
}

export function formatDateBR(value: string | null | undefined): string {
  if (!value) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

/** Situação de um título para o aluno. Sem estimativa: usa só o que o servidor calculou. */
export function chargeStatusLabel(c: { status: 'aberto' | 'pago'; daysLate: number; dueToday: number | null }): string {
  if (c.status === 'pago') return 'Pago';
  if (c.dueToday !== null && Number(c.dueToday) <= 0) return 'Sem saldo a pagar';
  return c.daysLate > 0 ? `Vencido há ${c.daysLate} dia${c.daysLate === 1 ? '' : 's'}` : 'A vencer';
}
/** A aba financeira só aparece quando a IES lança mensalidades na Vértice. */
export const hasFinance = (data: HubData): boolean => data.finance?.state === 'ok';

export const REQUEST_STATUS_LABEL: Record<HubRequestStatus, string> = {
  aberto: 'Recebido', em_analise: 'Em análise', pendente_aluno: 'Aguardando você', deferido: 'Deferido', indeferido: 'Indeferido', atendido: 'Atendido', cancelado: 'Cancelado',
};
/** A aba de requerimentos aparece quando a IES libera algum tipo ao aluno ou quando ele já tem protocolo. */
export function hasRequests(data: HubData): boolean {
  const r = data.requests;
  return !!r && !('unavailable' in r) && (r.types.length > 0 || r.requests.length > 0);
}
/** Última mensagem da secretaria ao aluno (pendência, indeferimento ou orientação). */
export function lastStudentNote(req: { events: { noteStudent: string | null; kind: string }[] }): string | null {
  for (let i = req.events.length - 1; i >= 0; i--) if (req.events[i].kind === 'status' && req.events[i].noteStudent) return req.events[i].noteStudent;
  return null;
}
