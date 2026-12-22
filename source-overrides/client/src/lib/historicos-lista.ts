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

/** Referência mínima de uma versão de matriz para a migração entre
 * versões da mesma grade (MatrixSummary da API a satisfaz). */
export interface MatrixVersionRef {
  id: string; courseId: string; courseName: string;
  label: string; version: number; status: string;
}

/** Linhas da tabela "Por curso e matriz" incluindo os DESTINOS de
 * migração que ainda não têm nenhum histórico.
 *
 * O resumo por matriz (summarizeTranscripts) só agrega matrizes COM
 * históricos — afinal ele nasce da lista de históricos. Mas a ação de
 * migrar mora na linha da matriz PUBLICADA de destino, e o caso para o
 * qual a migração existe é justamente a republicação: a nova versão
 * publicada com ZERO históricos e todos eles presos na versão anterior.
 * Sem a linha sintética (zerada) desse destino, o botão nunca aparece
 * (falha medida em produção, Matemática Semi GRADE 01 v3, 2026-12-21).
 *
 * Só entra como destino a matriz publicada, fora do resumo, que tenha
 * ao menos uma origem migrável no resumo: outra versão da mesma grade
 * (mesmo curso e rótulo) com históricos. A ordenação é a mesma do
 * resumo — curso, rótulo, versão — para o destino ficar ao lado das
 * suas origens. */
export function withMigrationTargetRows(
  byMatrix: readonly MatrixTranscriptSummary[],
  matrices: readonly MatrixVersionRef[],
): MatrixTranscriptSummary[] {
  const present = new Set(byMatrix.map(m => m.matrixId));
  const extra: MatrixTranscriptSummary[] = [];
  for (const m of matrices) {
    if (m.status !== 'published' || present.has(m.id)) continue;
    const hasOrigin = byMatrix.some(o => o.courseId === m.courseId
      && o.matrixLabel === m.label && o.matrixId !== m.id && o.transcripts > 0);
    if (!hasOrigin) continue;
    extra.push({
      matrixId: m.id, courseId: m.courseId, courseName: m.courseName,
      matrixLabel: m.label, matrixVersion: m.version,
      transcripts: 0, studentsWithPendencies: 0, pendingCount: 0,
    });
  }
  if (!extra.length) return [...byMatrix];
  return [...byMatrix, ...extra].sort((a, b) =>
    a.courseName.localeCompare(b.courseName, 'pt-BR')
    || a.matrixLabel.localeCompare(b.matrixLabel, 'pt-BR')
    || a.matrixVersion - b.matrixVersion);
}

/** Curso do cadastro da instituição (o que o Workspace já carrega). */
export interface InstitutionCourseRef {
  id: string; name: string;
}
/** Referência mínima de matriz para dizer o estado da grade de um curso. */
export interface MatrixStateRef {
  courseId: string; status: string;
}
/** Estado da matriz de um curso sem históricos, do mais pronto ao menos:
 * publicada vence rascunho, que vence arquivada; sem nenhuma, 'sem_matriz'. */
export type EmptyCourseMatrixState = 'publicada' | 'rascunho' | 'arquivada' | 'sem_matriz';
export interface CourseWithoutTranscripts {
  courseId: string; courseName: string;
  matrixState: EmptyCourseMatrixState; matrixCount: number;
}

/** Cursos da instituição com ZERO históricos importados — o recorte
 * "sem alunos em 2026/2" do painel. A fonte é o cruzamento do cadastro
 * de cursos (que inclui os cursos ainda sem matriz e sem histórico)
 * com os resumos importados e as matrizes da instituição: curso com
 * matriz publicada e nenhum histórico é o provável curso vazio no
 * semestre; curso sem matriz (ou só com rascunho) é curso ainda não
 * trabalhado na esteira. Ordenado pelo nome (pt-BR), ids duplicados
 * do cadastro contam uma vez só. */
export function coursesWithoutTranscripts(
  courses: readonly InstitutionCourseRef[],
  matrices: readonly MatrixStateRef[],
  list: readonly TranscriptListItem[],
): CourseWithoutTranscripts[] {
  const withTranscripts = new Set(list.map(t => t.courseId));
  const matricesByCourse = new Map<string, MatrixStateRef[]>();
  for (const m of matrices) {
    const arr = matricesByCourse.get(m.courseId) ?? [];
    arr.push(m);
    matricesByCourse.set(m.courseId, arr);
  }
  const seen = new Set<string>();
  const result: CourseWithoutTranscripts[] = [];
  for (const c of courses) {
    if (seen.has(c.id) || withTranscripts.has(c.id)) continue;
    seen.add(c.id);
    const own = matricesByCourse.get(c.id) ?? [];
    const matrixState: EmptyCourseMatrixState = own.some(m => m.status === 'published')
      ? 'publicada'
      : own.some(m => m.status === 'draft')
        ? 'rascunho'
        : own.length > 0 ? 'arquivada' : 'sem_matriz';
    result.push({ courseId: c.id, courseName: c.name, matrixState, matrixCount: own.length });
  }
  return result.sort((a, b) => a.courseName.localeCompare(b.courseName, 'pt-BR'));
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

export interface StudentLookupResult<T> {
  /** Resultados exibíveis (limitados), com o casamento exato de matrícula primeiro. */
  matches: T[];
  /** Total de alunos que casam com a busca, antes do limite de exibição. */
  totalMatches: number;
  /** Aluno cuja matrícula é EXATAMENTE a busca (apto a abrir direto), ou null. */
  exactEnrollment: T | null;
}

export const STUDENT_LOOKUP_LIMIT = 8;

/** Busca direta de aluno para o atalho "Trajetória do aluno": reaproveita
 * o mesmo casamento da lista (nome sem acento/caixa ou trecho da
 * matrícula), mas devolve poucos resultados ordenados para abrir a
 * trajetória em 1–2 cliques — matrícula exata primeiro, depois nome que
 * começa com a busca, depois os demais na ordem da lista. Busca vazia
 * não casa nada (o atalho só age quando o usuário digita). */
export function lookupStudents<T extends TranscriptListItem>(
  list: readonly T[], query: string, limit: number = STUDENT_LOOKUP_LIMIT,
): StudentLookupResult<T> {
  const q = normalizeText(query);
  if (!q) return { matches: [], totalMatches: 0, exactEnrollment: null };
  const filtered = filterTranscripts(list, { ...EMPTY_TRANSCRIPT_FILTERS, query });
  const exactEnrollment = filtered.find(t => normalizeText(t.enrollment) === q) ?? null;
  const rank = (t: T): number => {
    if (exactEnrollment && t.id === exactEnrollment.id) return 0;
    if (normalizeText(t.studentName).startsWith(q)) return 1;
    return 2;
  };
  const ordered = [...filtered].sort((a, b) => rank(a) - rank(b));
  return { matches: ordered.slice(0, Math.max(1, limit)), totalMatches: filtered.length, exactEnrollment };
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
