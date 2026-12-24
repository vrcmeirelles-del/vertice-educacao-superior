/**
 * Evidência de frequência dos candidatos a fantasma (Vértice Gestão,
 * Fase 1, fatia 1.1). Parte pura: recebe as contagens agregadas da RPC
 * vertice_ghost_evidence e diz o que elas indicam sobre um candidato.
 *
 * Nada aqui confirma fantasma. A indicação orienta a conferência humana;
 * o financeiro continua fora desta leitura.
 */
import type { GhostRecordInput } from './historicos-fantasmas';

/** Contagens das disciplinas do histórico importado. */
export interface TranscriptEvidence {
  total: number; approved: number; inProgress: number; rf: number;
  /** Disciplinas com nota maior que zero. */
  graded: number;
  /** Disciplinas em que a fonte declara faltas (inclusive zero). */
  declared: number;
  absences: number;
  /** Disciplinas com faltas acima de 25% da CH. */
  overLimit: number;
}
/** Contagens das linhas do Resumo final da mesma matrícula e curso. */
export interface SummaryEvidence {
  total: number; approved: number; rf: number;
  graded: number; declared: number; absences: number;
}
export interface GhostEvidenceRecord {
  id: string; transcript: TranscriptEvidence; summary: SummaryEvidence | null;
}
export interface GhostEvidence { generatedAt: string; records: GhostEvidenceRecord[] }

export type EvidenceReading =
  | 'atividade' | 'reprovado_por_falta' | 'faltas_sem_rf' | 'faltas_zeradas' | 'sem_frequencia';

export const EVIDENCE_READING_LABEL: Record<EvidenceReading, string> = {
  atividade: 'Há nota ou aprovação — enfraquece o candidato',
  reprovado_por_falta: 'Reprovação por falta na fonte — reforça o candidato',
  faltas_sem_rf: 'Há faltas, sem reprovação por falta — conferir',
  faltas_zeradas: 'Fonte declara 0 faltas e nenhuma nota — conferir se o diário foi lançado',
  sem_frequencia: 'Sem frequência declarada na fonte',
};
export const EVIDENCE_READINGS = Object.keys(EVIDENCE_READING_LABEL) as EvidenceReading[];

/** Ordem deliberada: qualquer atividade vem antes das faltas, para um
 * aluno com nota nunca aparecer como candidato reforçado. */
export function readGhostEvidence(e: GhostEvidenceRecord): EvidenceReading {
  const t = e.transcript; const s = e.summary;
  if (t.approved + t.graded + (s?.approved ?? 0) + (s?.graded ?? 0) > 0) return 'atividade';
  if (t.rf + (s?.rf ?? 0) > 0) return 'reprovado_por_falta';
  if (t.absences + (s?.absences ?? 0) > 0) return 'faltas_sem_rf';
  if (t.declared + (s?.declared ?? 0) > 0) return 'faltas_zeradas';
  return 'sem_frequencia';
}

/** Preenche `situations` dos resumos para analyzeGhosts usar a definição
 * completa das categorias. Registro sem evidência fica como estava. */
export function withGhostSituations<T extends GhostRecordInput>(
  list: readonly T[], byId: ReadonlyMap<string, GhostEvidenceRecord>,
): T[] {
  return list.map(item => {
    const t = byId.get(item.id)?.transcript;
    return t ? { ...item, situations: {
      total: t.total, approved: t.approved, inProgress: t.inProgress, rf: t.rf } } : item;
  });
}

/** Linha de contexto do cartão, com as fontes separadas. */
export function describeGhostEvidence(e: GhostEvidenceRecord): string {
  const t = e.transcript;
  const parts = [t.declared
    ? `Histórico: ${t.absences} falta(s) em ${t.declared} de ${t.total} disciplina(s) com faltas declaradas, `
      + `${t.overLimit} acima de 25% da CH, ${t.rf} RF, ${t.inProgress} em curso`
    : `Histórico: faltas não declaradas em ${t.total} disciplina(s), ${t.inProgress} em curso`];
  parts.push(e.summary
    ? `Resumo final: ${e.summary.declared ? `${e.summary.absences} falta(s)` : 'faltas não declaradas'} em `
      + `${e.summary.total} disciplina(s), ${e.summary.rf} RF, ${e.summary.approved} aprovada(s)`
    : 'Resumo final: não importado');
  return parts.join(' · ');
}
