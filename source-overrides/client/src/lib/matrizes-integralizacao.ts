/**
 * Matrizes e Integralização 360° — etapa 1 (hospedagem de matrizes).
 *
 * Parte pura e testável: leitura das grades em Word (XML do DOCX), normalização,
 * inferência de tipo/repetível e validações de curadoria. Nada aqui decide pelo
 * usuário: divergências viram itens de conferência, nunca correção silenciosa.
 * A persistência fica em matrizes-integralizacao-api.ts (RPC com MFA e escopo).
 */

export type MatrixStatus = 'draft' | 'published' | 'archived';
export type ComponentKind =
  | 'obrigatoria' | 'optativa' | 'atividades_complementares' | 'estagio' | 'tcc' | 'extensao';

export interface PrerequisiteInput {
  rawText: string;
  kind: 'pre' | 'co';
  prerequisiteCode?: string;
  resolved?: boolean;
}

export interface MatrixComponentInput {
  code: string;
  name: string;
  period: number;
  kind: ComponentKind;
  classCode?: string;
  hoursTotal: number;
  hoursTheory?: number;
  hoursPractice?: number;
  hoursExtension?: number;
  repeatable: boolean;
  sortOrder: number;
  prerequisites: PrerequisiteInput[];
}

export interface RequirementGroupInput {
  kind: 'optativas' | 'atividades_complementares' | 'extensao';
  minHours?: number;
  minComponents?: number;
}

export interface ParsedCourseGrid {
  courseName: string;
  /** false quando a fonte NÃO identifica o curso (ex.: impressão do
   * e-ORBIT cujo cabeçalho sai em branco, sem versão nem nome do curso):
   * courseName vem vazio e vale o curso selecionado pelo usuário no
   * diálogo de importação. Ausente = o nome veio do arquivo. */
  courseNameFromFile?: boolean;
  components: MatrixComponentInput[];
  /** Total declarado por período na fonte (conferência, não componente). */
  periodTotalsDeclared: Record<number, number>;
  /** CH total do curso declarada na fonte, quando presente. */
  totalHoursDeclared?: number;
  groups: RequirementGroupInput[];
}

export interface ValidationIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
}

/** Normalização para casamento: sem acento/caixa/pontuação, espaços únicos. */
export function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** "68", "68 h", "4.200" → número; vazio/traço → undefined. */
export function parseHours(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const cleaned = value.trim().replace(/\./g, '').replace(',', '.');
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*h?$/i);
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isFinite(n) ? Math.round(n) : undefined;
}

export function inferComponentKind(name: string, classCode?: string): ComponentKind {
  const n = normalizeName(name);
  if (/\boptativ[ao]\b/.test(n)) return 'optativa';
  if (n.includes('atividades complementares') || n.includes('atividade complementar')) {
    return 'atividades_complementares';
  }
  if (n.includes('estagio')) return 'estagio';
  if (/\btcc\b/.test(n) || n.includes('trabalho de curso') || n.includes('trabalho de conclusao')) {
    return 'tcc';
  }
  if (n.includes('extensionista') || n.includes('projeto resoc') || classCode?.trim().toUpperCase() === 'E') {
    return 'extensao';
  }
  return 'obrigatoria';
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&');
}

/** Texto visível de um trecho de XML do Word (w:t), com tab/quebra como espaço. */
function xmlText(fragment: string): string {
  const withBreaks = fragment.replace(/<w:(?:tab|br|cr)\b[^>]*\/?>/g, ' ');
  const parts: string[] = [];
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(withBreaks)) !== null) parts.push(decodeXmlEntities(m[1]));
  return parts.join('').replace(/\s+/g, ' ').trim();
}

function paragraphStyle(fragment: string): string {
  const m = fragment.match(/<w:pStyle\s+w:val="([^"]+)"/);
  return m ? m[1] : '';
}

function isCourseHeading(style: string): boolean {
  const s = normalizeName(style).replace(/ /g, '');
  return s.includes('heading1') || s.includes('titulo1') || s === 'title' || s.includes('ttulo1');
}

type ColumnRole = 'name' | 'class' | 'prerequisite' | 'theory' | 'practice' | 'extension' | 'hours' | 'ignore';

function columnRole(header: string): ColumnRole {
  const h = normalizeName(header);
  if (h.startsWith('componente') || h === 'natureza' || h === 'atividade' || h === 'estagio') return 'name';
  if (h === 'classe') return 'class';
  if (h.startsWith('pre requisito') || h.startsWith('prerequisito')) return 'prerequisite';
  if (h.startsWith('teor')) return 'theory';
  if (h.startsWith('prat')) return 'practice';
  if (h.startsWith('ext')) return 'extension';
  if (h === 'ch' || h.startsWith('carga horaria') || h === 'horas') return 'hours';
  return 'ignore';
}

const TOTAL_ROW = /^(total|carga horaria total|carga horaria)\b/;

interface RawComponent extends Omit<MatrixComponentInput, 'code' | 'sortOrder' | 'repeatable'> {}

/**
 * Lê o word/document.xml de um DOCX de grades: um curso por título de nível 1,
 * tabelas por período ("Nº período"), tolerando as variantes de cabeçalho e de
 * CH encontradas nas grades reais. Linhas de total viram conferência declarada.
 */
export function parseGradesDocxXml(xml: string): ParsedCourseGrid[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error('Documento Word com entidades externas não é permitido.');
  }
  const courses: ParsedCourseGrid[] = [];
  let current: { name: string; raw: RawComponent[]; periodTotals: Record<number, number>; total?: number } | null = null;
  let period = 0;

  const finishCourse = () => {
    if (!current || current.raw.length === 0) return;
    const nameCounts = new Map<string, number>();
    for (const c of current.raw) {
      const key = normalizeName(c.name);
      nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }
    const components: MatrixComponentInput[] = current.raw.map((c, i) => ({
      ...c,
      code: `CMP-${String(i + 1).padStart(3, '0')}`,
      sortOrder: i + 1,
      repeatable:
        c.kind === 'atividades_complementares' ||
        c.kind === 'extensao' ||
        (nameCounts.get(normalizeName(c.name)) ?? 0) > 1,
    }));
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
    courses.push({
      courseName: current.name,
      components,
      periodTotalsDeclared: current.periodTotals,
      totalHoursDeclared: current.total,
      groups,
    });
  };

  // Varredura sequencial: tabela é consumida inteira (parágrafos internos não vazam).
  const blockRe = /<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:p(?:\s[^>]*)?\/>/g;
  let block: RegExpExecArray | null;
  while ((block = blockRe.exec(xml)) !== null) {
    const fragment = block[0];
    if (fragment.startsWith('<w:p')) {
      const text = xmlText(fragment);
      if (!text) continue;
      if (isCourseHeading(paragraphStyle(fragment)) && normalizeName(text) !== 'grades curriculares') {
        finishCourse();
        current = { name: text, raw: [], periodTotals: {} };
        period = 0;
        continue;
      }
      const periodMatch = text.match(/^(\d{1,2})\s*[ºo°]\s*per[ií]odo/i);
      if (periodMatch && current) period = Number(periodMatch[1]);
      // Seção de síntese encerra as tabelas de componentes do curso.
      if (current && /^s[ií]ntese\b/i.test(text)) period = 0;
      continue;
    }
    // Tabela
    if (!current) continue;
    const rows: string[][] = [];
    const rowRe = /<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g;
    let row: RegExpExecArray | null;
    while ((row = rowRe.exec(fragment)) !== null) {
      const cells: string[] = [];
      const cellRe = /<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g;
      let cell: RegExpExecArray | null;
      while ((cell = cellRe.exec(row[0])) !== null) cells.push(xmlText(cell[0]));
      if (cells.length) rows.push(cells);
    }
    if (rows.length < 2) continue;
    const header = rows[0];
    // Tabelas-síntese (Área/Natureza/Atividade/Formação, ou com coluna Período):
    // não são componentes; só interessa a CH total do curso declarada.
    const headerNorm = header.map(normalizeName);
    const isSummary =
      ['area', 'natureza', 'atividade', 'componente da formacao'].includes(headerNorm[0]) ||
      headerNorm.includes('periodo');
    if (isSummary) {
      for (const cells of rows.slice(1)) {
        const label = normalizeName(cells[0]);
        if (/^(carga horaria total|total do curso)/.test(label)) {
          const total = parseHours(cells[cells.length - 1]);
          if (total) current.total = total;
        }
      }
      continue;
    }
    if (period < 1) {
      // Síntese com cabeçalho de componente: aproveita só o total do curso.
      for (const cells of rows.slice(1)) {
        if (TOTAL_ROW.test(normalizeName(cells[0]))) {
          const total = parseHours(cells[cells.length - 1]);
          if (total && total >= 1000) current.total = total;
        }
      }
      continue;
    }
    const roles = header.map(columnRole);
    if (!roles.includes('name')) continue;
    for (const cells of rows.slice(1)) {
      const byRole = (role: ColumnRole) => {
        const idx = roles.indexOf(role);
        return idx >= 0 ? (cells[idx] ?? '') : '';
      };
      let name = byRole('name').trim();
      if (!name) continue;
      let hours = parseHours(byRole('hours'));
      // Linha de coluna única com CH no fim do texto ("Disciplina · 68 h").
      if (hours === undefined && cells.length === 1) {
        const trailing = name.match(/^(.*?)[\s·\-–]+(\d+(?:\.\d+)?)\s*h$/i);
        if (trailing) {
          name = trailing[1].trim();
          hours = parseHours(trailing[2]);
        }
      }
      if (TOTAL_ROW.test(normalizeName(name))) {
        if (hours !== undefined) {
          if (/^(carga horaria total|total do curso)/.test(normalizeName(name))) current.total = hours;
          else current.periodTotals[period] = hours;
        }
        continue;
      }
      const classCode = byRole('class').trim() || undefined;
      const prerequisiteRaw = byRole('prerequisite').trim();
      current.raw.push({
        name,
        period,
        kind: inferComponentKind(name, classCode),
        classCode,
        hoursTotal: hours ?? 0,
        hoursTheory: parseHours(byRole('theory')),
        hoursPractice: parseHours(byRole('practice')),
        hoursExtension: parseHours(byRole('extension')),
        prerequisites:
          prerequisiteRaw && prerequisiteRaw !== '-' && prerequisiteRaw !== '—'
            ? [{ rawText: prerequisiteRaw, kind: 'pre' as const }]
            : [],
      });
    }
  }
  finishCourse();
  return courses;
}

export interface MatrixValidationOptions {
  /**
   * A origem é a matriz OFICIAL importada do e-ORBIT (matriz nativa).
   * Nela, código de componente repetido é dado da fonte: vira pendência
   * de conferência (warning), não erro — a publicação é admitida com a
   * pendência registrada (decisão de Virgilio, 2026-12-18). Nas demais
   * origens (grades em Word, matriz criada/editada manualmente), código
   * repetido segue erro que impede publicar.
   */
  officialSource?: boolean;
}

/**
 * Validações de curadoria sobre um rascunho (importado ou editado).
 * Erro impede publicar; aviso exige conferência humana, não bloqueia salvar.
 */
export function validateMatrixDraft(
  components: MatrixComponentInput[],
  totalHoursDeclared?: number,
  periodTotalsDeclared: Record<number, number> = {},
  options: MatrixValidationOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (components.length === 0) {
    issues.push({ level: 'error', code: 'sem-componentes', message: 'Nenhum componente na matriz.' });
    return issues;
  }
  const hoursSum = components.reduce((sum, c) => sum + (c.hoursTotal || 0), 0);
  if (totalHoursDeclared !== undefined && hoursSum !== totalHoursDeclared) {
    // Na matriz oficial do e-ORBIT, divergência que NÃO cabe no ajuste
    // plausível das AC é pendência da fonte (warning): a fonte pode estar
    // parcial e a publicação registra a divergência sem forçar as AC
    // (decisão de Virgilio, 2026-12-18). Nas demais origens — e na
    // oficial quando a divergência ainda cabe no ajuste — segue erro.
    const plan = planComplementaryAdjustment(components, totalHoursDeclared, {
      officialSource: options.officialSource,
    });
    issues.push({
      level: plan.status === 'pendencia-fonte' ? 'warning' : 'error',
      code: 'ch-total-divergente',
      message: `Soma dos componentes (${hoursSum}h) diverge da CH total declarada (${totalHoursDeclared}h).`,
    });
  }
  for (const [periodKey, declared] of Object.entries(periodTotalsDeclared)) {
    const period = Number(periodKey);
    const sum = components.filter(c => c.period === period).reduce((s, c) => s + (c.hoursTotal || 0), 0);
    if (sum !== declared) {
      issues.push({
        level: 'warning',
        code: 'ch-periodo-divergente',
        message: `${period}º período soma ${sum}h, mas a fonte declara ${declared}h.`,
      });
    }
  }
  const byName = new Map<string, MatrixComponentInput[]>();
  for (const c of components) {
    const key = normalizeName(c.name);
    byName.set(key, [...(byName.get(key) ?? []), c]);
    if (!c.name.trim()) {
      issues.push({ level: 'error', code: 'sem-nome', message: `Componente ${c.code} sem nome.` });
    }
    if (!c.hoursTotal || c.hoursTotal <= 0) {
      issues.push({
        level: 'warning',
        code: 'sem-ch',
        message: `"${c.name}" (${c.period}º período) sem carga horária indicada na fonte.`,
      });
    }
    if (c.period < 1 || c.period > 12) {
      issues.push({ level: 'error', code: 'periodo-invalido', message: `"${c.name}" com período inválido (${c.period}).` });
    }
  }
  const codes = new Set<string>();
  for (const c of components) {
    const code = c.code.trim().toLowerCase();
    if (codes.has(code)) {
      issues.push({
        // Matriz oficial do e-ORBIT: a repetição veio da fonte e é
        // pendência de conferência (não impede publicar). Nas demais
        // origens, segue erro impeditivo, como na curadoria manual.
        level: options.officialSource ? 'warning' : 'error',
        code: 'codigo-repetido',
        message: `Código de componente repetido: ${c.code}.`,
      });
    }
    codes.add(code);
  }
  for (const [, group] of byName) {
    if (group.length > 1 && !group.every(c => c.repeatable)) {
      issues.push({
        level: 'warning',
        code: 'duplicidade',
        message: `"${group[0].name}" aparece ${group.length} vezes (${group.map(c => `${c.period}º`).join(', ')}) sem estar marcado como repetível.`,
      });
    }
  }
  for (const c of components) {
    for (const pre of c.prerequisites) {
      const matches = byName.get(normalizeName(pre.rawText)) ?? [];
      const byCode = pre.prerequisiteCode
        ? components.filter(x => x.code.toLowerCase() === pre.prerequisiteCode!.toLowerCase())
        : [];
      if (matches.length !== 1 && byCode.length !== 1) {
        issues.push({
          level: 'warning',
          code: 'prerequisito-nao-resolvido',
          message: `Pré-requisito de "${c.name}" não resolve na própria matriz: "${pre.rawText}".`,
        });
      }
    }
  }
  const periods = new Set(components.map(c => c.period));
  const maxPeriod = Math.max(...periods);
  for (let p = 1; p <= maxPeriod; p += 1) {
    if (!periods.has(p)) {
      issues.push({ level: 'warning', code: 'periodo-vazio', message: `Nenhum componente no ${p}º período.` });
    }
  }
  return issues;
}

export function matrixHoursSum(components: MatrixComponentInput[]): number {
  return components.reduce((sum, c) => sum + (c.hoursTotal || 0), 0);
}

export interface ComplementaryAdjustmentPlan {
  status: 'sem-divergencia' | 'ajustavel' | 'bloqueado' | 'sem-declarada' | 'pendencia-fonte';
  hoursSum: number;
  totalHoursDeclared: number | null;
  /** Soma menos declarada (negativo = falta CH na soma). */
  divergence: number | null;
  /** Ajuste a aplicar nas Atividades Complementares (declarada menos soma). */
  adjustment: number;
  acHours: number;
  acComponentCount: number;
  newAcHours: number | null;
  /** Teto de plausibilidade das AC: maior entre 200h e 10% da CH declarada. */
  acCap: number | null;
  reason: string;
}

/**
 * Plano de validação da divergência de CH atribuída às Atividades
 * Complementares (decisão de Virgilio, 2026-12-17). Nunca força: AC
 * negativa/zerada, AC final acima do teto de plausibilidade ou soma zerada
 * (componentes sem CH na fonte) bloqueiam a publicação com o motivo claro —
 * são os casos de Estética e Cosmética e de Terapia Ocupacional.
 *
 * Exceção da fonte oficial (decisão de Virgilio, 2026-12-18, mesmo
 * espírito dos códigos repetidos): quando a matriz é a OFICIAL do
 * e-ORBIT (`officialSource`) e a divergência não cabe no ajuste plausível
 * das AC, o plano é 'pendencia-fonte' — publica SEM mexer nas AC e a
 * divergência fica registrada como pendência. É o caso da grade 01 do
 * Direito (fonte parcial: soma 1.880h × 4.200h declaradas). Manual/Word
 * seguem bloqueados; soma zerada segue bloqueada em qualquer origem.
 */
export function planComplementaryAdjustment(
  components: MatrixComponentInput[],
  totalHoursDeclared?: number | null,
  options: { officialSource?: boolean } = {},
): ComplementaryAdjustmentPlan {
  const hoursSum = matrixHoursSum(components);
  const ac = components.filter(c => c.kind === 'atividades_complementares');
  const acHours = ac.reduce((sum, c) => sum + (c.hoursTotal || 0), 0);
  const base = { hoursSum, acHours, acComponentCount: ac.length };
  if (!totalHoursDeclared || totalHoursDeclared <= 0) {
    return {
      ...base, status: 'sem-declarada', totalHoursDeclared: null, divergence: null,
      adjustment: 0, newAcHours: null, acCap: null,
      reason: 'CH total declarada não informada: informe a CH declarada para conferir o fechamento antes de publicar.',
    };
  }
  const divergence = hoursSum - totalHoursDeclared;
  const adjustment = -divergence;
  const acCap = Math.max(200, Math.ceil(totalHoursDeclared * 0.1));
  const newAcHours = acHours + adjustment;
  if (divergence === 0) {
    return {
      ...base, status: 'sem-divergencia', totalHoursDeclared, divergence, adjustment: 0,
      newAcHours: acHours, acCap, reason: 'A soma dos componentes fecha a CH declarada.',
    };
  }
  if (components.length === 0 || hoursSum === 0) {
    return {
      ...base, status: 'bloqueado', totalHoursDeclared, divergence, adjustment,
      newAcHours, acCap,
      reason: 'Componentes sem carga horária na fonte (soma 0h): a divergência não é das Atividades Complementares e precisa de curadoria da CH dos componentes.',
    };
  }
  if (newAcHours <= 0 || newAcHours > acCap) {
    if (options.officialSource) {
      const fmt = (n: number) => n.toLocaleString('pt-BR');
      return {
        ...base, status: 'pendencia-fonte', totalHoursDeclared, divergence, adjustment,
        newAcHours, acCap,
        reason: `Pendência da fonte oficial (e-ORBIT): a soma dos componentes (${fmt(hoursSum)}h) diverge da CH declarada (${fmt(totalHoursDeclared)}h) em ${fmt(divergence)}h; a matriz será publicada com a divergência registrada, sem ajuste nas Atividades Complementares.`,
      };
    }
    if (newAcHours <= 0) {
      return {
        ...base, status: 'bloqueado', totalHoursDeclared, divergence, adjustment,
        newAcHours, acCap,
        reason: `A divergência de ${divergence}h não cabe nas Atividades Complementares (${acHours}h): o ajuste deixaria as AC em ${newAcHours}h. Corrija na curadoria.`,
      };
    }
    return {
      ...base, status: 'bloqueado', totalHoursDeclared, divergence, adjustment,
      newAcHours, acCap,
      reason: `A divergência de ${divergence}h levaria as Atividades Complementares de ${acHours}h para ${newAcHours}h, acima do teto de plausibilidade de ${acCap}h (10% da CH declarada). A causa é outra: corrija na curadoria, sem forçar as AC.`,
    };
  }
  return {
    ...base, status: 'ajustavel', totalHoursDeclared, divergence, adjustment,
    newAcHours, acCap,
    reason: ac.length === 0
      ? `Será criado o componente Atividades Complementares com ${newAcHours}h para fechar a CH declarada.`
      : `As Atividades Complementares passam de ${acHours}h para ${newAcHours}h (${adjustment > 0 ? '+' : ''}${adjustment}h) e a soma fecha a CH declarada.`,
  };
}
