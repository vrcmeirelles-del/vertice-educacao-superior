/**
 * Professor × turma (Vértice Gestão, fatia 1.3). Parte pura: leitura da
 * planilha de alocação (abas "Alocacao limpa" e "Docentes limpos"),
 * sugestão de curso, pacote por curso e recortes da lista.
 *
 * Princípio: a planilha é a fonte. Linha incompleta ou código repetido
 * aparece como problema; nada é completado nem descartado em silêncio.
 */
type Row = Record<string, unknown>;

export interface TeacherInput { name: string; email: string; coordination: string; codes: string[] }
export interface AllocationInput {
  courseName: string; period: number | null; classCode: string;
  disciplineName: string; teacherName: string; allocationCode: string; source: 'base_limpa';
}
export interface ParsedAllocationFile {
  teachers: TeacherInput[]; allocations: AllocationInput[];
  /** Semestre comum às turmas; '' quando elas divergem ou não o trazem. */
  semester: string;
  problems: string[];
}

export function normName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
const text = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();

/** Valor da coluna cujo título normalizado começa por um dos prefixos. */
function pick(row: Row, ...prefixes: string[]): string {
  const key = Object.keys(row).find(k => prefixes.some(p => normName(k).startsWith(p)));
  return key ? text(row[key]) : '';
}
const hasColumns = (rows: Row[], ...prefixes: string[]) => rows.length > 0
  && prefixes.every(p => Object.keys(rows[0]).some(k => normName(k).startsWith(p)));

/** Aba de alocação ativa: a de vínculos retirados tem as mesmas colunas
 * mais o motivo da retirada, e nunca é importada. */
export const isAllocationSheet = (rows: Row[]) =>
  hasColumns(rows, 'curso', 'turma', 'disciplina', 'professor', 'cod') && !hasColumns(rows, 'motivo');
export const isTeacherSheet = (rows: Row[]) => hasColumns(rows, 'professor', 'codigo principal');

const SEMESTER_RE = /(20\d{2})\/0?([12])(?!\d)/;

export function parseAllocationRows(allocationRows: Row[], teacherRows: Row[]): ParsedAllocationFile {
  const problems: string[] = [];
  const allocations: AllocationInput[] = [];
  const registrationByTeacher = new Map<string, Set<string>>();
  const seen = new Set<string>();
  const semesters = new Set<string>();
  allocationRows.forEach((row, i) => {
    const line = i + 2;
    const a: AllocationInput = {
      courseName: pick(row, 'curso'), period: null, classCode: pick(row, 'turma'),
      disciplineName: pick(row, 'disciplina'), teacherName: pick(row, 'professor'),
      allocationCode: pick(row, 'cod').replace(/\.0$/, ''), source: 'base_limpa',
    };
    const missing = ([['curso', a.courseName], ['turma', a.classCode], ['disciplina', a.disciplineName],
      ['professor', a.teacherName], ['código do vínculo', a.allocationCode]] as const)
      .filter(([, v]) => !v).map(([label]) => label);
    if (missing.length) { problems.push(`Linha ${line}: falta ${missing.join(', ')}.`); return; }
    if (seen.has(a.allocationCode)) { problems.push(`Linha ${line}: código de vínculo ${a.allocationCode} repetido.`); return; }
    seen.add(a.allocationCode);
    const period = Number(pick(row, 'periodo').match(/\d{1,2}/)?.[0]);
    if (Number.isInteger(period) && period >= 1 && period <= 12) a.period = period;
    const s = a.classCode.match(SEMESTER_RE);
    semesters.add(s ? `${s[1]}/${s[2]}` : '');
    const registration = pick(row, 'matricula').replace(/\.0$/, '');
    const key = normName(a.teacherName);
    if (!registrationByTeacher.has(key)) registrationByTeacher.set(key, new Set());
    if (registration) registrationByTeacher.get(key)!.add(registration);
    allocations.push(a);
  });
  const teachers = new Map<string, TeacherInput>();
  for (const row of teacherRows) {
    const name = pick(row, 'professor');
    if (!name) continue;
    const key = normName(name);
    if (teachers.has(key)) { problems.push(`Docente ${name} aparece mais de uma vez na aba de docentes.`); continue; }
    const codes = [pick(row, 'codigo principal'), ...pick(row, 'outros codigos').split(/[,;]/)]
      .map(c => c.trim().replace(/\.0$/, '')).filter(Boolean);
    teachers.set(key, { name, email: pick(row, 'e mail', 'email'), coordination: pick(row, 'coordenacao'), codes });
  }
  for (const [key, codes] of registrationByTeacher) {
    const t = teachers.get(key);
    if (t) t.codes = Array.from(new Set([...t.codes, ...codes]));
  }
  return {
    teachers: Array.from(teachers.values()), allocations, problems,
    semester: semesters.size === 1 ? Array.from(semesters)[0] : '',
  };
}

export interface CourseOption {
  id: string; name: string; hasPublishedMatrix: boolean;
  /** Código do cadastro: distingue cursos de mesmo nome na escolha. */
  code?: string | null;
}
export interface CourseSuggestion { courseId: string; exact: boolean }

/** Curso do portal para o nome da planilha. `exact` só com nome igual e
 * candidato único (nomes repetidos: vale o único com matriz publicada).
 * Fora disso, no máximo sugere, e a tela pede confirmação. */
export function suggestCourse(name: string, courses: readonly CourseOption[]): CourseSuggestion | null {
  const only = (list: CourseOption[]): CourseOption | null => {
    if (list.length === 1) return list[0];
    const published = list.filter(c => c.hasPublishedMatrix);
    return published.length === 1 ? published[0] : null;
  };
  const key = normName(name);
  const same = courses.filter(c => normName(c.name) === key);
  if (same.length) { const c = only(same); return c ? { courseId: c.id, exact: true } : null; }
  const near = only(courses.filter(c => normName(c.name).startsWith(`${key} `) && c.hasPublishedMatrix));
  return near ? { courseId: near.id, exact: false } : null;
}

export interface CourseBatch {
  courseId: string; courseNames: string[];
  allocations: AllocationInput[]; teachers: TeacherInput[];
}
/** Um pacote por curso do portal: cada chamada fica pequena e o escopo de
 * curso é conferido no servidor. Cursos sem destino ficam em `unmapped`. */
export function buildCourseBatches(file: ParsedAllocationFile, courseMap: Readonly<Record<string, string>>):
{ batches: CourseBatch[]; unmapped: string[] } {
  const byCourse = new Map<string, CourseBatch>();
  const unmapped = new Set<string>();
  const teachers = new Map(file.teachers.map(t => [normName(t.name), t]));
  for (const a of file.allocations) {
    const courseId = courseMap[a.courseName];
    if (!courseId) { unmapped.add(a.courseName); continue; }
    let b = byCourse.get(courseId);
    if (!b) { b = { courseId, courseNames: [], allocations: [], teachers: [] }; byCourse.set(courseId, b); }
    if (!b.courseNames.includes(a.courseName)) b.courseNames.push(a.courseName);
    b.allocations.push(a);
    const t = teachers.get(normName(a.teacherName));
    if (t && !b.teachers.includes(t)) b.teachers.push(t);
  }
  return { batches: Array.from(byCourse.values()), unmapped: Array.from(unmapped) };
}

export type OfferStatus = 'automatico' | 'por_matriz' | 'pendencia' | 'validado' | 'revertido';
export interface OfferCandidate {
  componentId: string; code: string; name: string; period: number | null;
  hours: number | null; matrixLabel: string; matrixVersion: number;
}
export interface Offer {
  id: string; semester: string; courseId: string; courseName: string; period: number | null;
  classCode: string | null; disciplineName: string;
  teacherId: string | null; teacherName: string | null; teacherRegistered: boolean;
  allocationCode: string; status: OfferStatus; reason: string | null;
  hoursMin: number | null; hoursMax: number | null; candidates: OfferCandidate[] | null; updatedAt: string;
}

/** Turma sem o sufixo do semestre, só para exibição. */
export const classLabel = (classCode: string | null): string =>
  (classCode ?? '').replace(/\s*-?\s*20\d{2}\/0?[12](?!\d)/, '').trim() || '—';

/** Ofertas da mesma turma e disciplina com mais de um vínculo: a
 * titularidade precisa ser definida pela coordenação. */
export function sharedOfferIds(offers: readonly Offer[]): Set<string> {
  const groups = new Map<string, string[]>();
  for (const o of offers) {
    const key = [o.semester, o.courseId, o.classCode ?? '', normName(o.disciplineName)].join('|');
    groups.set(key, [...(groups.get(key) ?? []), o.id]);
  }
  return new Set(Array.from(groups.values()).filter(g => g.length > 1).flat());
}

export type OfferView = 'todas' | 'pendencia' | 'titularidade' | 'sem_cadastro';
export interface OfferFilters { query: string; courseId: string; classCode: string; view: OfferView }
export function filterOffers(offers: readonly Offer[], f: OfferFilters, shared: ReadonlySet<string>): Offer[] {
  const q = normName(f.query);
  return offers.filter(o => (!f.courseId || o.courseId === f.courseId)
    && (!f.classCode || o.classCode === f.classCode)
    && (f.view !== 'pendencia' || o.status === 'pendencia')
    && (f.view !== 'titularidade' || shared.has(o.id))
    && (f.view !== 'sem_cadastro' || !o.teacherRegistered)
    && (!q || normName(`${o.disciplineName} ${o.teacherName ?? ''} ${o.classCode ?? ''}`).includes(q)));
}
