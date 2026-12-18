/**
 * Matriz oficial do e-ORBIT — importador nativo (PDF de impressão).
 *
 * Fonte: Graduação > Relatórios > Matriz Curricular do e-ORBIT (imprime.php).
 * É a matriz oficial com códigos reais de disciplina; substitui a grade do
 * site (Word) como referência de cruzamento com os históricos.
 *
 * A impressão é gerada pelo navegador (Skia): a extração de texto entrega
 * fragmentos por célula — nomes quebram no meio da palavra e continuam no
 * fragmento seguinte, sem espaço. O parser trabalha sobre o fluxo de
 * fragmentos: localiza "Nº (CÓDIGO)", junta os fragmentos do nome até o
 * token de período ("1º Per.") e lê a CH seguinte. A forma de linha única
 * (texto montado da mesma impressão) também é aceita.
 * Nada é inferido: pré-requisito só entra quando a coluna vem preenchida, e
 * a CH total é a soma conferida dos componentes — divergência é da
 * curadoria, nunca correção silenciosa.
 */
import {
  inferComponentKind,
  normalizeName,
  type MatrixComponentInput,
  type ParsedCourseGrid,
  type RequirementGroupInput,
} from '@/lib/matrizes-integralizacao';

const HEADER_RE = /GRADE CURRICULAR VERS[ÃA]O\s+(\d+)\s+DO CURSO DE\s+(.+)/i;
const CODE_TOKEN_RE = /^\(([A-Za-z]{1,4}\d{1,4}[A-Za-z]?)\)$/;
const NUMBER_TOKEN_RE = /^\d{1,3}$/;
const PERIOD_TOKEN_RE = /^(\d{1,2})\s*[ºo°]\s*Per\.?$/i;
const PERIOD_SPLIT_RE = /^(\d{1,2})\s*[ºo°]$/;
const HOURS_TOKEN_RE = /^\d{1,4}$/;
const LINE_ROW_RE = /^(\d{1,3})\s+\(([A-Za-z]{1,4}\d{1,4}[A-Za-z]?)\)\s+(.+?)\s+(\d{1,2})\s*[ºo°]\s*Per\.?\s+(\d{1,4})\s*(.*)$/i;
const TABLE_HEADER_TOKENS = new Set(['nº', 'no', 'código', 'codigo', 'disciplina', 'período', 'periodo', 'c.h.', 'pré-', 'pre-', 'requisitos']);
const PAGE_NOISE_RE = /^(centr|universit|ário|ario|itop|unitop|página|pagina|usuário|usuario|data\/hora)/i;

export function isEorbitMatrixText(text: string): boolean {
  if (HEADER_RE.test(text.replace(/\s+/g, ' '))) return true;
  // Fragmentos da impressão quebram até dentro de "VERSÃO": sem espaços, casa.
  return /GRADECURRICULARVERS[ÃA]O\d+DOCURSODE/i.test(text.replace(/\s+/g, ''));
}

interface RawRow {
  sortOrder: number;
  code: string;
  name: string;
  period: number;
  hours: number;
  prerequisiteRaw: string;
}

function rowsFromLines(lines: string[]): RawRow[] {
  const rows: RawRow[] = [];
  for (const line of lines) {
    const m = line.match(LINE_ROW_RE);
    if (!m) continue;
    rows.push({
      sortOrder: Number(m[1]), code: m[2].toUpperCase(), name: m[3].trim(),
      period: Number(m[4]), hours: Number(m[5]), prerequisiteRaw: m[6].trim(),
    });
  }
  return rows;
}

function rowsFromFragments(lines: { token: string; raw: string }[]): RawRow[] {
  const tokens = lines.map(l => l.token);
  const rows: RawRow[] = [];
  let i = 0;
  while (i < tokens.length) {
    const codeMatch = (tokens[i + 1] ?? '').match(CODE_TOKEN_RE);
    if (!NUMBER_TOKEN_RE.test(tokens[i]) || !codeMatch) { i += 1; continue; }
    const sortOrder = Number(tokens[i]);
    const code = codeMatch[1].toUpperCase();
    let j = i + 2;
    const nameParts: string[] = [];
    let period = 0;
    while (j < tokens.length) {
      const p = tokens[j].match(PERIOD_TOKEN_RE);
      if (p) { period = Number(p[1]); j += 1; break; }
      const split = tokens[j].match(PERIOD_SPLIT_RE);
      if (split && /^Per\.?$/i.test(tokens[j + 1] ?? '')) { period = Number(split[1]); j += 2; break; }
      // raw preserva o espaço de fim de fragmento (palavra separada na fonte).
      nameParts.push(lines[j].raw);
      j += 1;
    }
    if (!period || !HOURS_TOKEN_RE.test(tokens[j] ?? '')) { i += 1; continue; }
    const hours = Number(tokens[j]);
    j += 1;
    // Pré-requisitos: tokens até a próxima linha da tabela. Ruído de quebra
    // de página (cabeçalho repetido/rodapé) invalida a coleta — a coluna é
    // vazia na fonte quando isso acontece.
    const preParts: string[] = [];
    let noise = false;
    while (j < tokens.length) {
      const nextCode = (tokens[j + 1] ?? '').match(CODE_TOKEN_RE);
      if (NUMBER_TOKEN_RE.test(tokens[j]) && nextCode) break;
      if (TABLE_HEADER_TOKENS.has(tokens[j].toLowerCase()) || PAGE_NOISE_RE.test(tokens[j])) { noise = true; break; }
      preParts.push(tokens[j]);
      j += 1;
      if (preParts.length > 4) { noise = true; break; }
    }
    rows.push({
      sortOrder, code, name: nameParts.join('').replace(/\s+/g, ' ').trim(),
      period, hours, prerequisiteRaw: noise ? '' : preParts.join(' ').trim(),
    });
    i = j;
  }
  return rows;
}

export function parseEorbitMatrixText(text: string): ParsedCourseGrid | null {
  const lines = text.split(/\r?\n/)
    .map(t => ({ raw: t.replace(/\s+/g, ' '), token: t.replace(/\s+/g, ' ').trim() }))
    .filter(l => l.token);
  const tokens = lines.map(l => l.token);
  // Cabeçalho: os fragmentos se completam sem espaço ("DIREIT" + "O").
  const headerJoined = tokens.slice(0, 20).join('');
  const header = headerJoined.match(HEADER_RE) ?? text.replace(/\s+/g, ' ').match(HEADER_RE);
  if (!header) return null;
  const courseName = header[2].replace(/\s*(Nº|N\.º|Código|Disciplina|Período|C\.H\.).*$/i, '').trim();
  const lineRows = rowsFromLines(tokens);
  const fragmentRows = rowsFromFragments(lines);
  const rawRows = lineRows.length >= fragmentRows.length ? lineRows : fragmentRows;
  if (!rawRows.length) return null;

  const nameCounts = new Map<string, number>();
  for (const r of rawRows) {
    const key = normalizeName(r.name);
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }
  const components: MatrixComponentInput[] = rawRows.map(r => {
    const kind = inferComponentKind(r.name);
    return {
      code: r.code,
      name: r.name,
      period: r.period,
      kind,
      hoursTotal: r.hours,
      repeatable:
        kind === 'atividades_complementares' || kind === 'extensao' ||
        (nameCounts.get(normalizeName(r.name)) ?? 0) > 1,
      sortOrder: r.sortOrder,
      prerequisites: r.prerequisiteRaw
        ? [{ rawText: r.prerequisiteRaw, kind: 'pre' as const }]
        : [],
    };
  });
  const groups: RequirementGroupInput[] = [];
  const optativas = components.filter(c => c.kind === 'optativa');
  if (optativas.length) {
    groups.push({
      kind: 'optativas',
      minComponents: optativas.length,
      minHours: optativas.reduce((sum, c) => sum + c.hoursTotal, 0),
    });
  }
  const ac = components.filter(c => c.kind === 'atividades_complementares');
  if (ac.length) {
    groups.push({ kind: 'atividades_complementares', minHours: ac.reduce((sum, c) => sum + c.hoursTotal, 0) });
  }
  return { courseName, components, periodTotalsDeclared: {}, groups };
}
