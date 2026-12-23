/**
 * Frequência consolidada — Resumo final do e-ORBIT (Fase 0.1 do roadmap 360).
 * Parte pura e testável: leitor da página de impressão do Resumo final
 * (Graduação > Diário eletrônico > "Imprimir - Resumo final",
 * rfin/imprime.php), resumos e o cálculo do percentual de faltas.
 *
 * O que a fonte traz (mapa de 2026-12-22,
 * your_files/vertice-mapa-frequencia-eorbit-2026-12-22.md): por
 * aluno/disciplina, FALTAS (total da disciplina), AV1, AV2, EF, MF, RF
 * e SITUAÇÃO (AP/RF/TR); rodapé com totais da turma. NÃO há percentual
 * de frequência em nenhum lugar da fonte — ele é calculado aqui:
 * faltas ÷ denominador, onde o denominador é o total de aulas dadas
 * quando a página o declara ("AULAS DADAS"/"TOTAL DE AULAS") e, na
 * falta dele, a CH do componente casado da matriz. Sem nenhum dos
 * dois, o percentual é null — nunca inventado.
 *
 * A coluna RF do Resumo final é NOTA (recuperação final, ao lado de
 * AV1/AV2/EF/MF); RF como SITUAÇÃO é "reprovado por falta". Os dois
 * vivem em campos distintos (rfGrade × situation) para a fatia
 * seguinte (Fantasmas) não confundir nota com situação.
 *
 * A entrada do leitor é o TEXTO da página de impressão: o PDF gerado
 * pela impressão (lido por extractPdfText, como nos históricos) ou o
 * HTML salvo (convertido por htmlToText). Duas formas de linha, como
 * nos leitores de históricos: linha única montada e célula por linha.
 */

export type AttendanceSituation = 'AP' | 'RF' | 'RN' | 'TR' | 'CU' | 'DP' | 'OU';

export interface AttendanceEntryInput {
  enrollment: string; studentName: string;
  /** Faltas totais da disciplina no semestre. null quando a fonte
   * traz "-" (sem declaração) — nunca presumir zero. */
  absences: number | null;
  /** Notas da fonte; "-" vira null. rfGrade é a coluna RF (nota de
   * recuperação final), NÃO a situação. */
  av1: number | null; av2: number | null; ef: number | null;
  mf: number | null; rfGrade: number | null;
  situation: AttendanceSituation;
  rawLine: string;
}

export interface ParsedAttendanceSummary {
  courseName: string;
  /** Semestre letivo AAAA/[12]; '' quando não legível na página. */
  semester: string;
  /** Código da disciplina como impresso; '' quando a página só traz o nome. */
  disciplineCode: string;
  disciplineName: string;
  teacherName: string;
  classCode: string;
  /** Total de aulas dadas declarado na página; null sem declaração. */
  lessonsTotal: number | null;
  entries: AttendanceEntryInput[];
  warnings: string[];
}

const SITUATIONS: AttendanceSituation[] = ['AP', 'RF', 'RN', 'TR', 'CU', 'DP', 'OU'];
const SITUATION_SRC = SITUATIONS.join('|');
const GRADE_SRC = String.raw`\d{1,2}(?:[.,]\d{1,2})?|-`;
const ENROLLMENT_SRC = String.raw`\d{6,12}`;

/** Linha única: [Nº] MATRÍCULA NOME FALTAS AV1 AV2 EF MF RF SITUAÇÃO. */
const ROW_LINE_RE = new RegExp(
  `^(?:\\d{1,3}\\s+)?(${ENROLLMENT_SRC})\\s+([A-Za-zÀ-Ú][A-Za-zÀ-Ú .']*?)\\s+(\\d{1,3}|-)\\s+` +
  `(${GRADE_SRC})\\s+(${GRADE_SRC})\\s+(${GRADE_SRC})\\s+(${GRADE_SRC})\\s+(${GRADE_SRC})\\s+` +
  `(${SITUATION_SRC})\\s*$`, 'i');

const ENROLLMENT_LINE_RE = new RegExp(`^${ENROLLMENT_SRC}$`);
const SEQ_LINE_RE = /^\d{1,3}$/;
const ABSENCES_CELL_RE = /^(\d{1,3}|-)$/;
const GRADE_CELL_RE = new RegExp(`^(${GRADE_SRC})$`, 'i');
const SITUATION_CELL_RE = new RegExp(`^(${SITUATION_SRC})$`, 'i');
const NAME_CELL_RE = /^[A-Za-zÀ-Ú][A-Za-zÀ-Ú .']+$/;

function toGrade(raw: string): number | null {
  if (raw === '-') return null;
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
}
function toAbsences(raw: string): number | null {
  if (raw === '-') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function toSituation(raw: string): AttendanceSituation {
  const s = raw.toUpperCase() as AttendanceSituation;
  return SITUATIONS.includes(s) ? s : 'OU';
}

function entryFromParts(
  enrollment: string, name: string, absences: string,
  av1: string, av2: string, ef: string, mf: string, rf: string,
  situation: string, rawLine: string,
): AttendanceEntryInput {
  return {
    enrollment, studentName: name.replace(/\s+/g, ' ').trim(),
    absences: toAbsences(absences),
    av1: toGrade(av1), av2: toGrade(av2), ef: toGrade(ef),
    mf: toGrade(mf), rfGrade: toGrade(rf),
    situation: toSituation(situation), rawLine,
  };
}

/** Linhas na forma montada (texto corrido da impressão). */
function entriesFromLines(lines: string[]): AttendanceEntryInput[] {
  const out: AttendanceEntryInput[] = [];
  for (const line of lines) {
    const m = line.match(ROW_LINE_RE);
    if (m) out.push(entryFromParts(m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], line));
  }
  return out;
}

/** Linhas na forma célula por linha (extração nativa da impressão):
 * [Nº?] MATRÍCULA / NOME / FALTAS / AV1 / AV2 / EF / MF / RF / SITUAÇÃO. */
function entriesFromCells(lines: string[]): AttendanceEntryInput[] {
  const out: AttendanceEntryInput[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    let j = i;
    if (SEQ_LINE_RE.test(lines[j]) && j + 1 < lines.length && ENROLLMENT_LINE_RE.test(lines[j + 1])) j += 1;
    if (!ENROLLMENT_LINE_RE.test(lines[j])) continue;
    const cells = lines.slice(j, j + 9);
    if (cells.length < 9) break;
    const [, name, absences, av1, av2, ef, mf, rf, situation] = cells;
    if (!NAME_CELL_RE.test(name) || !ABSENCES_CELL_RE.test(absences)
      || ![av1, av2, ef, mf, rf].every(c => GRADE_CELL_RE.test(c))
      || !SITUATION_CELL_RE.test(situation)) continue;
    out.push(entryFromParts(cells[0], name, absences, av1, av2, ef, mf, rf, situation, cells.join(' ')));
    i = j + 8;
  }
  return out;
}

/** Valor de um rótulo do cabeçalho ("CURSO: valor" na mesma linha ou,
 * quando a extração quebra o rótulo, o valor na linha seguinte). */
function labelValue(lines: string[], label: RegExp): string {
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(label);
    if (!m) continue;
    const inline = (m[1] ?? '').trim();
    if (inline) return inline;
    const next = (lines[i + 1] ?? '').trim();
    if (next && !/^[A-Za-zÀ-Ú ]+:$/.test(next)) return next;
  }
  return '';
}

/** Semestre letivo do cabeçalho: rótulo explícito primeiro; senão o
 * primeiro AAAA/S das linhas iniciais (antes da tabela de alunos). */
function headerSemester(lines: string[]): string {
  const norm = (raw: string): string => {
    const m = raw.match(/(20\d{2})\s*\/\s*0?([12])\b/);
    return m ? `${m[1]}/${m[2]}` : '';
  };
  for (const target of [/semestre(?:\s+letivo)?\s*:\s*(.*)/i, /per[íi]odo(?:\s+letivo)?\s*:\s*(.*)/i]) {
    const v = norm(labelValue(lines, target));
    if (v) return v;
  }
  for (const line of lines.slice(0, 40)) {
    if (ROW_LINE_RE.test(line)) break;
    const v = norm(line);
    if (v) return v;
  }
  return '';
}

/**
 * Lê o texto da página do Resumo final. Devolve null quando o texto
 * não é reconhecido como Resumo final (sem o marcador da página ou
 * sem nenhuma linha de aluno) — o chamador mostra a recusa, nada é
 * importado por engano de outro relatório (o Relatório de faltas, por
 * exemplo, só tem matrícula e faltas: não casa com as 9 colunas).
 */
export function parseAttendanceSummaryText(text: string): ParsedAttendanceSummary | null {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const looksResumoFinal = lines.some(l => /resumo\s+final/i.test(l))
    || (lines.some(l => /^faltas$/i.test(l) || /\bfaltas\b/i.test(l))
      && lines.some(l => /situa[çc][ãa]o/i.test(l)));
  let entries = entriesFromLines(lines);
  if (!entries.length) entries = entriesFromCells(lines);
  if (!looksResumoFinal || !entries.length) return null;

  const warnings: string[] = [];
  const disciplineRaw = labelValue(lines, /^disciplina\s*:\s*(.*)$/i);
  let disciplineCode = '';
  let disciplineName = disciplineRaw;
  const dm = disciplineRaw.match(/^([A-Za-z]{1,6}\d{1,4}[A-Za-z0-9.-]*)\s*[-–—]?\s+(.+)$/);
  if (dm && /[A-Za-zÀ-Ú]{3,}/.test(dm[2])) {
    disciplineCode = dm[1].toUpperCase();
    disciplineName = dm[2].trim();
  }
  const lessonsRaw = labelValue(lines, /^(?:aulas\s+dadas|total\s+de\s+aulas|n[ºo]\.?\s+de\s+aulas)\s*:\s*(\d{1,4})/i);
  const lessonsTotal = lessonsRaw ? Number(lessonsRaw) : null;

  // Rodapé: total de alunos declarado × lidos — divergência vira aviso
  // na prévia, nunca correção silenciosa.
  const declaredRaw = (() => {
    for (const l of lines) {
      const m = l.match(/total\s+de\s+alunos\s*:?\s*(\d{1,4})/i);
      if (m) return Number(m[1]);
    }
    return null;
  })();
  if (declaredRaw !== null && declaredRaw !== entries.length) {
    warnings.push(`Rodapé declara ${declaredRaw} aluno(s) e a leitura encontrou ${entries.length} linha(s) — confira antes de confirmar.`);
  }
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.enrollment)) warnings.push(`Matrícula ${e.enrollment} aparece mais de uma vez na página.`);
    seen.add(e.enrollment);
  }
  return {
    courseName: labelValue(lines, /^curso\s*:\s*(.*)$/i),
    semester: headerSemester(lines),
    disciplineCode, disciplineName,
    teacherName: labelValue(lines, /^professor(?:\(a\))?\s*:\s*(.*)$/i),
    classCode: labelValue(lines, /^turma\s*:\s*(.*)$/i),
    lessonsTotal: lessonsTotal !== null && Number.isFinite(lessonsTotal) && lessonsTotal > 0 ? lessonsTotal : null,
    entries, warnings,
  };
}

export interface AttendanceSummaryTotals {
  students: number;
  /** Soma das faltas declaradas (linhas sem declaração ficam fora). */
  totalAbsences: number;
  /** Linhas sem faltas declaradas na fonte. */
  absencesMissing: number;
  bySituation: Record<string, number>;
  /** Situação RF (reprovado por falta) — distinto da nota rfGrade. */
  rfCount: number;
  approvedCount: number;
  /** Média das médias finais (MF) com nota; null sem nenhuma. */
  averageFinalGrade: number | null;
}

export function summarizeAttendanceEntries(entries: readonly AttendanceEntryInput[]): AttendanceSummaryTotals {
  const bySituation: Record<string, number> = {};
  let totalAbsences = 0; let absencesMissing = 0;
  let mfSum = 0; let mfCount = 0;
  for (const e of entries) {
    bySituation[e.situation] = (bySituation[e.situation] ?? 0) + 1;
    if (e.absences === null) absencesMissing += 1; else totalAbsences += e.absences;
    if (e.mf !== null) { mfSum += e.mf; mfCount += 1; }
  }
  return {
    students: entries.length, totalAbsences, absencesMissing, bySituation,
    rfCount: bySituation.RF ?? 0, approvedCount: bySituation.AP ?? 0,
    averageFinalGrade: mfCount ? Math.round((mfSum / mfCount) * 100) / 100 : null,
  };
}

/**
 * Percentual de faltas (uma casa decimal): faltas ÷ denominador × 100.
 * Denominador: aulas dadas declaradas na fonte; sem elas, a CH do
 * componente casado. Sem denominador ou sem faltas declaradas, null —
 * a fonte não traz percentual e a Vértice não inventa denominador.
 */
export function computeAbsencePercent(
  absences: number | null, lessonsTotal: number | null, componentHours: number | null,
): number | null {
  if (absences === null) return null;
  const denominator = lessonsTotal ?? componentHours;
  if (!denominator || denominator <= 0) return null;
  return Math.round((absences * 1000) / denominator) / 10;
}

/** HTML salvo da página de impressão → texto em linhas: quebras de
 * linha de bloco viram \n, células viram linhas próprias (a forma
 * célula por linha do leitor), tags somem e entidades comuns voltam
 * a ser texto. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(?:tr|table|div|p|li|h\d)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return withBreaks
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
}
