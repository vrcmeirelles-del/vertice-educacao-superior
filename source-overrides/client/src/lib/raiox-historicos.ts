/**
 * Raio-X do Curso — indicadores dos históricos importados (e-ORBIT).
 * Funções puras sobre o resumo agregado no servidor (ação 'course_summary'
 * da RPC vertice_student_transcripts, migração 20261220210000). O bloco só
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
