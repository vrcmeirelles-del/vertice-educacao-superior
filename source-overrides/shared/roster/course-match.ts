// Sincronização de matrículas: distribui cada aluno no curso certo da instituição.
// Antes, todos os alunos iam para o primeiro curso cadastrado. Agora o curso informado pela API da IES é comparado
// com o código e com o nome dos cursos (sem acento, maiúsculas ou pontuação). Sem correspondência única, o aluno
// não é vinculado e entra na contagem de pendências. Instituição com um único curso mantém o comportamento anterior.
// Cópia idêntica em supabase/functions/vertice-roster-sync/course-match.ts (conferida no CI).
export type CourseRef = { id: string; name: string | null; code: string | null };

export const normalizeCourse = (v: unknown) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function groupByCourse<T extends { curso: string }>(rows: T[], courses: CourseRef[]) {
  const groups = new Map<string, T[]>();
  let unmatched = 0, ambiguous = 0;
  const add = (id: string, row: T) => { const g = groups.get(id); if (g) g.push(row); else groups.set(id, [row]); };
  if (courses.length === 1) { for (const r of rows) add(courses[0].id, r); return { groups, unmatched, ambiguous }; }
  const index = (pick: (c: CourseRef) => unknown) => {
    const m = new Map<string, Set<string>>();
    for (const c of courses) { const k = normalizeCourse(pick(c)); if (k) m.set(k, (m.get(k) ?? new Set()).add(c.id)); }
    return m;
  };
  const byCode = index((c) => c.code), byName = index((c) => c.name);
  for (const r of rows) {
    const k = normalizeCourse(r.curso);
    const hit = k ? (byCode.get(k) ?? byName.get(k)) : undefined;
    if (!hit) unmatched++;
    else if (hit.size > 1) ambiguous++;
    else add([...hit][0], r);
  }
  return { groups, unmatched, ambiguous };
}
