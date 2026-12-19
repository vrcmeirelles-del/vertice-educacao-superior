/** Lista de históricos — resumo, busca, filtros e paginação (só cliente).
 *
 * A RPC `list` de vertice_student_transcripts devolve apenas RESUMOS
 * (metadados leves por aluno, sem as disciplinas), então agregar,
 * filtrar e paginar no cliente é seguro mesmo com milhares de
 * históricos: o custo é linear sobre os resumos e a RENDERIZAÇÃO fica
 * limitada a uma página (TRANSCRIPT_PAGE_SIZE cartões). Paginação no
 * servidor exigiria mudar a RPC/migração e só se justifica se o volume
 * de resumos — não o de alunos renderizados — virar problema.
 *
 * Interface estrutural mínima: TranscriptSummary (historicos-aluno-api)
 * a satisfaz sem acoplar esta lib à camada de API. */

export interface TranscriptListItem {
  id: string; matrixId: string; courseId: string; courseName: string;
  matrixLabel: string; matrixVersion: number; studentName: string;
  enrollment: string; entryCount: number; pendingCount: number;
  /** Snapshot de reprovações (RF/RN) gravado na importação; null em
   * registros anteriores à etapa que passou a gravá-lo. É o único sinal
   * de "situação" presente no resumo — não há campo de situação do
   * aluno (matriculado/trancado/…) no payload da lista. */
  failureCount: number | null;
}

export interface CourseTranscriptSummary {
  courseId: string; courseName: string; transcripts: number;
  studentsWithPendencies: number; pendingCount: number;
}
export interface MatrixTranscriptSummary {
  matrixId: string; courseId: string; courseName: string;
  matrixLabel: string; matrixVersion: number; transcripts: number;
  studentsWithPendencies: number; pendingCount: number;
}
export interface TranscriptsSummary {
  total: number; studentsWithPendencies: number; pendingCount: number;
  courseCount: number; byCourse: CourseTranscriptSummary[];
  byMatrix: MatrixTranscriptSummary[];
}

export function summarizeTranscripts(list: readonly TranscriptListItem[]): TranscriptsSummary {
  const courses = new Map<string, CourseTranscriptSummary>();
  const matrices = new Map<string, MatrixTranscriptSummary>();
  let studentsWithPendencies = 0;
  let pendingCount = 0;
  for (const t of list) {
    const hasPending = t.pendingCount > 0;
    if (hasPending) studentsWithPendencies += 1;
    pendingCount += t.pendingCount;
    const course = courses.get(t.courseId) ?? {
      courseId: t.courseId, courseName: t.courseName, transcripts: 0,
      studentsWithPendencies: 0, pendingCount: 0,
    };
    course.transcripts += 1;
    if (hasPending) course.studentsWithPendencies += 1;
    course.pendingCount += t.pendingCount;
    courses.set(t.courseId, course);
    const matrix = matrices.get(t.matrixId) ?? {
      matrixId: t.matrixId, courseId: t.courseId, courseName: t.courseName,
      matrixLabel: t.matrixLabel, matrixVersion: t.matrixVersion, transcripts: 0,
      studentsWithPendencies: 0, pendingCount: 0,
    };
    matrix.transcripts += 1;
    if (hasPending) matrix.studentsWithPendencies += 1;
    matrix.pendingCount += t.pendingCount;
    matrices.set(t.matrixId, matrix);
  }
  const byName = (a: { courseName: string }, b: { courseName: string }) =>
    a.courseName.localeCompare(b.courseName, 'pt-BR');
  return {
    total: list.length, studentsWithPendencies, pendingCount,
    courseCount: courses.size,
    byCourse: [...courses.values()].sort(byName),
    byMatrix: [...matrices.values()].sort((a, b) =>
      byName(a, b) || a.matrixLabel.localeCompare(b.matrixLabel, 'pt-BR') || a.matrixVersion - b.matrixVersion),
  };
}

/** Situação derivada do snapshot disponível no resumo (reprovações). */
export type SituationFilter = 'todas' | 'com_reprovacoes' | 'sem_reprovacoes';

export interface TranscriptFilters {
  /** Busca livre: casa com o nome (sem acento/caixa) ou com a matrícula. */
  query: string;
  courseId: string;
  matrixId: string;
  /** true = só alunos com pendingCount > 0. */
  onlyPending: boolean;
  situation: SituationFilter;
}

export const EMPTY_TRANSCRIPT_FILTERS: TranscriptFilters = {
  query: '', courseId: '', matrixId: '', onlyPending: false, situation: 'todas',
};

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
}

export function filterTranscripts<T extends TranscriptListItem>(
  list: readonly T[], filters: TranscriptFilters,
): T[] {
  const query = normalizeText(filters.query);
  return list.filter(t => {
    if (filters.courseId && t.courseId !== filters.courseId) return false;
    if (filters.matrixId && t.matrixId !== filters.matrixId) return false;
    if (filters.onlyPending && t.pendingCount <= 0) return false;
    if (filters.situation === 'com_reprovacoes' && !(t.failureCount != null && t.failureCount > 0)) return false;
    if (filters.situation === 'sem_reprovacoes' && t.failureCount != null && t.failureCount > 0) return false;
    if (query) {
      const inEnrollment = t.enrollment.toLocaleLowerCase('pt-BR').includes(query);
      if (!inEnrollment && !normalizeText(t.studentName).includes(query)) return false;
    }
    return true;
  });
}

export const TRANSCRIPT_PAGE_SIZE = 25;

export interface TranscriptPage<T> {
  items: T[]; page: number; pageCount: number; total: number;
  /** Posições 1-based do primeiro/último item na página (0 quando vazio). */
  from: number; to: number;
}

/** Pagina com clamp: página fora do intervalo cai na última válida. */
export function paginateTranscripts<T>(
  items: readonly T[], page: number, pageSize: number = TRANSCRIPT_PAGE_SIZE,
): TranscriptPage<T> {
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, Math.trunc(page) || 1), pageCount);
  const start = (safePage - 1) * pageSize;
  const slice = items.slice(start, start + pageSize);
  return {
    items: slice, page: safePage, pageCount, total,
    from: slice.length ? start + 1 : 0,
    to: slice.length ? start + slice.length : 0,
  };
}
