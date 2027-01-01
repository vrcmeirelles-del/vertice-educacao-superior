// Vértice Gestão · Secretaria acadêmica. Contratos das RPCs vertice_gestao_sec_* (migração 20270101220000),
// rótulos e regras puras. As transições espelham public.vertice_gestao_sec_request_transition; o banco é a fonte.
export type SecLevel = 'gestao' | 'operador' | 'consulta';
export type ReqStatus = 'aberto' | 'em_analise' | 'pendente_aluno' | 'deferido' | 'indeferido' | 'atendido' | 'cancelado';
export type ReqKind = 'atendimento' | 'decisao';
export type ReqType = { code: string; label: string; kind: ReqKind; slaDays: number; studentCanOpen: boolean; active: boolean };
export type SecStaff = { userId: string; email: string | null; function: 'operador' | 'consulta'; grantedAt: string };
export type SecSetup = { level: SecLevel; rulesVersion: string; types: ReqType[]; staff: SecStaff[] | null; team: { userId: string; email: string | null }[] };
export type ReqRow = { id: string; number: string; student: string; enrollmentCode: string | null; course: string | null; type: string; typeLabel: string;
  status: ReqStatus; channel: 'balcao' | 'area_estudante'; openedAt: string; dueDate: string; closedAt: string | null; assignedTo: string | null; daysOverdue: number };
export type ReqEvent = { kind: 'aberto' | 'status' | 'comentario' | 'atribuido' | 'resposta_aluno'; fromStatus: ReqStatus | null; toStatus: ReqStatus | null;
  noteInternal: string | null; noteStudent: string | null; actorKind: 'equipe' | 'aluno'; actor: string | null; createdAt: string };
export type ReqDetail = { id: string; number: string; status: ReqStatus; type: string; typeLabel: string; kind: ReqKind; description: string; channel: 'balcao' | 'area_estudante';
  openedAt: string; dueDate: string; slaDays: number; closedAt: string | null; assignedTo: string | null; assignedEmail: string | null;
  student: { id: string; name: string; enrollmentCode: string | null; academicStatus: string | null; course: string | null }; events: ReqEvent[] };
export type SecOverview =
  | { state: 'sem_protocolos'; asOf: string }
  | { state: 'ok'; asOf: string; rulesVersion: string;
      totals: { open: number; overdue: number; waitingStudent: number; unassigned: number; closed180: number };
      withinSlaPct: number | null; avgDaysToClose: number | null; byStatus: Partial<Record<ReqStatus, number>>;
      byType: { code: string; label: string; total: number; open: number; overdue: number }[] };

export const SEC_LEVEL_LABEL: Record<SecLevel, string> = { gestao: 'Gestão da secretaria', operador: 'Operador da secretaria', consulta: 'Consulta' };
export const REQ_STATUS_LABEL: Record<ReqStatus, string> = {
  aberto: 'Aberto', em_analise: 'Em análise', pendente_aluno: 'Aguardando o aluno', deferido: 'Deferido', indeferido: 'Indeferido', atendido: 'Atendido', cancelado: 'Cancelado',
};
export const CHANNEL_LABEL = { balcao: 'Balcão', area_estudante: 'Área do Estudante' } as const;
export const CLOSED: ReqStatus[] = ['deferido', 'indeferido', 'atendido', 'cancelado'];

/** Próximas situações permitidas (regra sec-protocolo-v1). */
export function nextStatuses(status: ReqStatus, kind: ReqKind): ReqStatus[] {
  if (status === 'aberto') return ['em_analise', 'cancelado'];
  if (status === 'em_analise') return ['pendente_aluno', kind === 'atendimento' ? 'atendido' : 'deferido', 'indeferido', 'cancelado'];
  if (status === 'pendente_aluno') return ['em_analise', 'cancelado'];
  return [];
}
/** Texto ao aluno obrigatório (10 a 1.000): indeferimento, cancelamento e pedido de complemento. */
export const needsStudentNote = (to: ReqStatus) => to === 'indeferido' || to === 'cancelado' || to === 'pendente_aluno';

export const ACTION_LABEL: Partial<Record<ReqStatus, string>> = {
  em_analise: 'Iniciar análise', pendente_aluno: 'Pedir complemento', deferido: 'Deferir', atendido: 'Marcar como atendido', indeferido: 'Indeferir', cancelado: 'Cancelar protocolo',
};

/** Situação do prazo. Protocolos encerrados mostram se fecharam dentro do prazo. */
export function deadlineLabel(r: { status: ReqStatus; dueDate: string; closedAt: string | null }, asOf: string): { text: string; tone: 'ok' | 'alerta' | 'atraso' | 'neutro' } {
  const days = Math.round((Date.parse(r.dueDate + 'T00:00:00Z') - Date.parse(asOf + 'T00:00:00Z')) / 86400000);
  if (r.closedAt) return r.closedAt.slice(0, 10) <= r.dueDate ? { text: 'Encerrado no prazo', tone: 'neutro' } : { text: 'Encerrado após o prazo', tone: 'neutro' };
  if (days < 0) return { text: `Atrasado há ${-days} dia${days === -1 ? '' : 's'}`, tone: 'atraso' };
  if (days === 0) return { text: 'Vence hoje', tone: 'alerta' };
  if (days <= 2) return { text: `Vence em ${days} dia${days === 1 ? '' : 's'}`, tone: 'alerta' };
  return { text: `Vence em ${days} dias`, tone: 'ok' };
}

export function secMessage(e: { message?: string; code?: string } | null | undefined): string {
  const m = e?.message ?? '';
  if (/Sem permissão/.test(m) || e?.code === '42501') return m || 'Sem permissão para esta ação.';
  return m || 'Não foi possível concluir. Nada foi alterado.';
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function parseSecSetup(v: unknown): SecSetup {
  if (!isObj(v) || !['gestao', 'operador', 'consulta'].includes(String(v.level)) || !Array.isArray(v.types)) throw new Error('setup inválido');
  return { level: v.level as SecLevel, rulesVersion: String(v.rulesVersion ?? ''), types: v.types as ReqType[],
    staff: Array.isArray(v.staff) ? (v.staff as SecStaff[]) : null, team: Array.isArray(v.team) ? (v.team as SecSetup['team']) : [] };
}
export function parseSecOverview(v: unknown): SecOverview {
  if (isObj(v) && v.state === 'sem_protocolos') return v as SecOverview;
  if (!isObj(v) || v.state !== 'ok' || !isObj(v.totals) || !Array.isArray(v.byType)) throw new Error('visão inválida');
  return v as SecOverview;
}
export function parseReqList(v: unknown): ReqRow[] {
  if (!Array.isArray(v)) throw new Error('lista inválida');
  return v as ReqRow[];
}

export type AttendancePreview = { state: 'ok' | 'incompleto' | 'sem_dados'; semester: string; disciplines?: number; missing?: number;
  absences?: number; lessons?: number; pct?: number };
/** Texto da prévia: diz antes de emitir se haverá percentual (resumo completo) ou atestação. Nunca mostra percentual parcial. */
export function attendanceText(a: AttendancePreview | null): string {
  if (!a) return 'Informe o período letivo para consultar o resumo de frequência.';
  if (a.state === 'ok') return `Resumo de frequência de ${a.semester}: ${a.disciplines} disciplina(s), ${a.absences} falta(s) em ${a.lessons} aula(s) dadas. `
    + `A declaração sairá com frequência de ${(a.pct ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%.`;
  if (a.state === 'incompleto') return `O resumo de ${a.semester} está incompleto: ${a.missing} de ${a.disciplines} disciplina(s) sem faltas ou aulas dadas. Sem percentual parcial: a emissão depende da atestação da secretaria.`;
  return `Não há resumo de frequência importado para ${a.semester}. A emissão depende da atestação da secretaria.`;
}

export type TranscriptPreview = { state: 'ok' | 'sem_historico' | 'sem_linhas'; importedAt?: string; disciplines?: number; matrixLabel?: string | null;
  declaredCompletedHours?: number | null; overallAverage?: number | string | null; failureCount?: number | null };
/** Prévia do histórico parcial (sec-historico-v1): de onde vêm as linhas e de quando; sem histórico, a emissão não é possível. */
export function transcriptText(h: TranscriptPreview | null, loading = false): string {
  if (loading) return 'Consultando o histórico importado…';
  if (!h) return 'Não foi possível consultar o histórico importado.';
  const quando = h.importedAt ? h.importedAt.slice(0, 10).split('-').reverse().join('/') : '—';
  if (h.state === 'ok') return `O documento copia o histórico importado em ${quando}: ${h.disciplines} registro(s) de disciplina`
    + `${h.matrixLabel ? `, matriz ${h.matrixLabel}` : ''}, carga horária integralizada declarada ${h.declaredCompletedHours ?? '—'} h. `
    + 'Nada é recalculado; se o histórico estiver desatualizado, importe o mais recente antes de emitir.';
  if (h.state === 'sem_linhas') return `O histórico importado em ${quando} não tem disciplinas. Importe o histórico do aluno antes de emitir ou indefira com justificativa.`;
  return 'Não há histórico importado para esta matrícula. Importe o histórico do aluno antes de emitir ou indefira com justificativa.';
}
