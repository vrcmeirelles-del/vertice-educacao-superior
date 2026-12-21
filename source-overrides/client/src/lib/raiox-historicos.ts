/**
 * Raio-X do Curso — indicadores dos históricos importados (e-ORBIT).
 * Funções puras sobre o resumo agregado no servidor (ação 'course_summary'
 * da RPC vertice_student_transcripts, migração 20261220210000; reprovações
 * por disciplina — students/approved/failureRate — da 20261221090000). O bloco só
 * substitui as fontes antigas do Raio-X quando o curso TEM históricos
 * importados; sem importação, a tela segue exatamente como antes.
 */
import type { CourseTranscriptSummary } from '@/lib/historicos-aluno-api';

export type ImportedSummary = CourseTranscriptSummary;

/** O curso tem históricos importados para sustentar o bloco novo? */
export function hasImportedTranscripts(
  summary: CourseTranscriptSummary | null | undefined,
): summary is CourseTranscriptSummary {
  return !!summary && summary.transcripts > 0;
}

/** Reprovações totais (RF + RN) gravadas nos históricos do curso. */
export function failuresTotal(summary: CourseTranscriptSummary): number {
  return summary.failuresRf + summary.failuresRn;
}

/** Disciplinas com casamento confirmado (automático ou validado). */
export function matchedEntries(summary: CourseTranscriptSummary): number {
  return summary.automaticEntries + summary.validatedEntries;
}

/** Contagens de jubilamento, tolerando o resumo sem o objeto (defensivo). */
export function jubilamentoCounts(summary: CourseTranscriptSummary):
  { regular: number; lastYear: number; exceeded: number; noData: number } {
  return summary.jubilamento ?? { regular: 0, lastYear: 0, exceeded: 0, noData: 0 };
}

/** Alunos em atenção de jubilamento: limite excedido ou último ano. */
export function jubilamentoAttention(summary: CourseTranscriptSummary): number {
  const j = jubilamentoCounts(summary);
  return j.exceeded + j.lastYear;
}

/** Disciplinas casadas em destaque (o servidor já ordena por RF+RN). */
export function topDisciplines(summary: CourseTranscriptSummary, limit = 10):
  CourseTranscriptSummary['disciplines'] {
  return summary.disciplines.slice(0, Math.max(0, limit));
}

export type DisciplineRow = CourseTranscriptSummary['disciplines'][number];

/** Quantas disciplinas a tabela de reprovações mostra antes de expandir. */
export const DISCIPLINES_PREVIEW_COUNT = 15;

/**
 * O resumo traz os campos por disciplina da migração 20261221090000
 * (students/approved/failureRate)? Sem a migração, o servidor devolve a
 * lista no formato anterior e a tabela de reprovações fica no formato
 * compacto — degradação silenciosa, como no restante do bloco.
 */
export function hasDisciplineOutcomes(
  summary: CourseTranscriptSummary | null | undefined,
): boolean {
  const d = summary?.disciplines?.[0];
  return !!d && typeof d.students === 'number'
    && typeof d.approved === 'number' && 'failureRate' in d;
}

/** Reprovações de uma disciplina (RF + RN). */
export function disciplineFailures(d: DisciplineRow): number {
  return d.rf + d.rn;
}

/**
 * Taxa de reprovação da disciplina, em % com uma casa. Prefere o valor
 * do servidor (failureRate); sem ele, calcula de RF/RN/registros.
 * null quando não há registros para dividir.
 */
export function disciplineFailureRate(d: DisciplineRow): number | null {
  if (typeof d.failureRate === 'number') return d.failureRate;
  if (d.entries <= 0) return null;
  return Math.round(((d.rf + d.rn) / d.entries) * 1000) / 10;
}

/**
 * Disciplinas ordenadas por reprovações (RF+RN desc; desempate:
 * registros desc, nome). O servidor já devolve nessa ordem; a ordenação
 * aqui é defensiva e NÃO muta o resumo.
 */
export function disciplinesByFailures(summary: CourseTranscriptSummary): DisciplineRow[] {
  return [...summary.disciplines].sort((a, b) =>
    disciplineFailures(b) - disciplineFailures(a)
    || b.entries - a.entries
    || a.name.localeCompare(b.name));
}

/** Rótulo compacto da cobertura: "1º, 2º, 3º e 5º períodos". */
export function coveragePeriodsLabel(summary: CourseTranscriptSummary): string {
  const periods = summary.coverageByPeriod.map(c => c.period).sort((a, b) => a - b);
  if (periods.length === 0) return 'sem disciplinas por período';
  const items = periods.map(p => `${p}º`);
  const joined = items.length > 1
    ? `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`
    : items[0];
  return `${joined} ${periods.length === 1 ? 'período' : 'períodos'}`;
}

/** Data da importação mais recente do curso, em pt-BR (só a data). */
export function latestImportLabel(summary: CourseTranscriptSummary): string | null {
  if (!summary.latestImportAt) return null;
  const d = new Date(summary.latestImportAt);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('pt-BR');
}
