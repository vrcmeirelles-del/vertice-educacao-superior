/** Re-vinculação direta de históricos a outra matriz — lógica pura da
 * tela (só cliente): guardas do par origem → destino, opções dos
 * seletores e busca/paginação/resumo do detalhe por histórico que a
 * prévia do servidor devolve.
 *
 * A operação em si é do SERVIDOR (ações 'relink_preview' e
 * 'relink_apply' da RPC vertice_student_transcripts, migração
 * 20261222200000): ele re-vincula o histórico à matriz de destino e
 * refaz o casamento das disciplinas contra ela, com auditoria
 * 'matrix_relink' e preservação das decisões humanas. Esta lib NÃO
 * classifica disciplina nenhuma — a classificação por disciplina é a
 * do recasamento (planRematch/planMatrixMigration, em
 * historicos-aluno) e quem a executa é o servidor. O que mora aqui é
 * o que a tela precisa decidir sem rede:
 * - as GUARDAS do par, espelho das do servidor (mesma matriz, curso
 *   diferente, destino não publicado): a tela recusa antes de chamar,
 *   com a mesma mensagem — mas quem manda é o servidor, que valida de
 *   novo;
 * - as OPÇÕES dos seletores: origem é matriz COM históricos; destino
 *   é matriz PUBLICADA do MESMO curso, de qualquer grade (rótulo
 *   livre — é o que separa a re-vinculação da migração entre versões,
 *   que exige o mesmo rótulo);
 * - o DETALHE por histórico da prévia: linhas leves (matrícula e
 *   contadores, sem nomes) que podem ser milhares — busca por
 *   matrícula, recorte "só os que pedem atenção" (conflito ou
 *   validação humana sem correspondente no destino) e paginação de
 *   25, como nas demais listas do módulo.
 *
 * Interfaces estruturais mínimas: MatrixSummary (matrizes) e
 * MatrixTranscriptSummary (resumo por matriz) as satisfazem sem
 * acoplar esta lib às camadas de API/lista. */
import { paginateTranscripts, type MatrixTranscriptSummary, type TranscriptPage } from './historicos-lista';
import type { TranscriptRelinkDetailRow } from './historicos-aluno-api';

/** Referência mínima de matriz para as guardas e os seletores. */
export interface RelinkMatrixRef {
  id: string; courseId: string; courseName: string;
  label: string; version: number; status: string;
}

/** Guardas do par origem → destino, espelho das do servidor
 * (relink_preview/relink_apply): devolve a mensagem de recusa ou
 * null quando o par é válido. A ordem é a do servidor: mesma matriz,
 * curso diferente, destino não publicado. Origem pode estar em
 * qualquer situação (a grade errada pode estar arquivada); destino
 * precisa estar PUBLICADO e ser do MESMO curso — a troca de curso é
 * outro ato acadêmico, fora desta operação. */
export function validateRelinkPair(
  origin: RelinkMatrixRef | null | undefined,
  destination: RelinkMatrixRef | null | undefined,
): string | null {
  if (!origin || !destination) return 'Selecione a matriz de origem e a de destino.';
  if (origin.id === destination.id) return 'Origem e destino são a mesma matriz.';
  if (origin.courseId !== destination.courseId)
    return 'A re-vinculação só vale entre matrizes do mesmo curso (a troca de curso é outro ato acadêmico).';
  if (destination.status !== 'published') return 'A matriz de destino precisa estar publicada.';
  return null;
}

/** Opções de ORIGEM: matrizes que têm históricos vinculados (é deles
 * que a re-vinculação trata), na ordem do resumo por matriz (curso,
 * rótulo, versão). */
export function relinkOriginOptions(
  byMatrix: readonly MatrixTranscriptSummary[],
): MatrixTranscriptSummary[] {
  return byMatrix.filter(m => m.transcripts > 0);
}

/** Opções de DESTINO para uma origem: matrizes PUBLICADAS do mesmo
 * curso, exceto a própria origem — de QUALQUER grade/versão (rótulo
 * livre, inclusive outra versão da mesma grade: nesse recorte a
 * re-vinculação e a migração entre versões se sobrepõem, e a
 * re-vinculação é a operação que também aceita a grade diferente).
 * Ordenadas por rótulo e versão, para a grade certa ficar fácil de
 * achar. */
export function relinkDestinationOptions(
  matrices: readonly RelinkMatrixRef[],
  originId: string,
): RelinkMatrixRef[] {
  const origin = matrices.find(m => m.id === originId);
  if (!origin) return [];
  return matrices
    .filter(m => m.id !== originId && m.courseId === origin.courseId && m.status === 'published')
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR') || a.version - b.version);
}

/** Linha do detalhe por histórico da prévia (tipo da API, reexportado
 * para a tela importar tudo daqui). */
export type RelinkDetailRow = TranscriptRelinkDetailRow;

/** A linha pede atenção quando a aplicação NÃO a resolve por
 * completo: conflito (matrícula já tem histórico no destino — fica
 * fora) ou validação humana sem correspondente no destino (vira
 * pendência sinalizada, com a decisão anterior na auditoria). */
export function relinkRowNeedsAttention(row: RelinkDetailRow): boolean {
  return row.conflict || row.validatedUnmatched > 0;
}

export interface RelinkRowFilters { query?: string; onlyAttention?: boolean }

/** Busca por trecho da matrícula (a prévia só traz matrículas, sem
 * nomes) e recorte opcional "só os que pedem atenção". */
export function filterRelinkRows(
  rows: readonly RelinkDetailRow[], filters: RelinkRowFilters,
): RelinkDetailRow[] {
  const q = (filters.query ?? '').trim().toLowerCase();
  return rows.filter(r =>
    (!q || r.enrollment.toLowerCase().includes(q))
    && (!filters.onlyAttention || relinkRowNeedsAttention(r)));
}

export const RELINK_PAGE_SIZE = 25;

/** Paginação do detalhe (25 por página, com clamp — a mesma régua
 * das listas de históricos e de fantasmas do módulo). */
export function paginateRelinkRows(
  rows: readonly RelinkDetailRow[], page: number, pageSize: number = RELINK_PAGE_SIZE,
): TranscriptPage<RelinkDetailRow> {
  return paginateTranscripts(rows, page, pageSize);
}

export interface RelinkRowsSummary {
  transcripts: number; conflicts: number; relinkable: number;
  entries: number; matched: number; stillPending: number;
  validatedKept: number; validatedUnmatched: number; rejectedPreserved: number;
  /** Históricos com validação humana sem correspondente no destino. */
  transcriptsWithValidatedUnmatched: number;
}

/** Totais do detalhe por histórico — conferência linha a linha do
 * que a prévia agregada do servidor anuncia: a soma das linhas
 * re-vinculáveis bate com os agregados (matched/stillPending incluem
 * só as disciplinas classificáveis; rejeitadas ficam fora da
 * classificação e entram em rejectedPreserved). */
export function summarizeRelinkRows(rows: readonly RelinkDetailRow[]): RelinkRowsSummary {
  const s: RelinkRowsSummary = {
    transcripts: rows.length, conflicts: 0, relinkable: 0,
    entries: 0, matched: 0, stillPending: 0,
    validatedKept: 0, validatedUnmatched: 0, rejectedPreserved: 0,
    transcriptsWithValidatedUnmatched: 0,
  };
  for (const r of rows) {
    if (r.conflict) s.conflicts += 1; else s.relinkable += 1;
    s.entries += r.entries;
    s.matched += r.matched;
    s.stillPending += r.stillPending;
    s.validatedKept += r.validatedKept;
    s.validatedUnmatched += r.validatedUnmatched;
    s.rejectedPreserved += r.rejectedPreserved;
    if (r.validatedUnmatched > 0) s.transcriptsWithValidatedUnmatched += 1;
  }
  return s;
}
