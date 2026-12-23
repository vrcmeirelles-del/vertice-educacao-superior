/**
 * Históricos e trajetória do aluno — parte pura e testável.
 * Parser do texto nativo do PDF, casamento lógico com a matriz publicada e
 * cálculo de integralização/o que falta. Divergência nunca é corrigida aqui:
 * vira pendência de validação humana com evidência.
 */
import { normalizeName, type MatrixComponentInput } from '@/lib/matrizes-integralizacao';
import { ANY_CODE_SRC } from '@/lib/eorbit-matriz';

export type SituationCode = 'AD'|'AF'|'RF'|'RN'|'AC'|'EQ'|'TR'|'DP'|'CU'|'OU';
export interface TranscriptEntryInput {
  /** Semestre letivo da disciplina (AAAA/1 ou AAAA/2), com três proveniências
   * possíveis, nesta ordem de confiança:
   *  - DECLARADO: o layout simples do e-ORBIT (hist) traz a coluna
   *    ANO/SEMESTRE por disciplina e o valor é o do documento;
   *  - DERIVADO: o layout DETALHADO (hisd) não traz ano/semestre por
   *    disciplina; por determinação do usuário (2026-12-18), o semestre é
   *    derivado do período + ingresso — semestre de ingresso (da data de
   *    ingresso do cabeçalho) + (período − 1) semestres — só para
   *    disciplinas cursadas NA UNITOP. É uma estimativa nominal de
   *    progressão, não o termo declarado pela fonte, e tem TETO no
   *    semestre da data de emissão do histórico: disciplina que consta no
   *    documento foi cursada até a emissão, nunca depois. Quando a fórmula
   *    projeta além da emissão (ingresso recente com período avançado, ex.:
   *    transferido), o semestre NÃO é outro termo inventado: fica null e o
   *    caso é contado em EorbitTranscript.undeterminedSemesterCount, com
   *    aviso explícito na prévia da importação;
   *  - null: disciplinas de aproveitamento/origem externa (AC/EQ) do hisd —
   *    foram cursadas na instituição de origem, em semestre desconhecido —
   *    qualquer disciplina quando a data de ingresso não é legível, e as
   *    disciplinas cuja derivação projetaria semestre futuro (acima).
   * A coluna vertice_student_transcript_entries.semester aceita NULL e
   * valida o formato apenas dos valores preenchidos. */
  period: number; semester: string | null; code: string; name: string;
  hours: number; grade: number | null; situation: SituationCode; rawLine: string;
  /** Faltas da disciplina (coluna FALTAS do layout DETALHADO do e-ORBIT).
   * null quando a fonte não declara faltas por disciplina (layout simples
   * hist e linhas de aproveitamento do hisd, cuja coluna vem vazia). Nunca
   * inventar frequência: sem declaração da fonte, grava NULL. */
  absences: number | null;
  /** Sigla original da fonte quando difere da gravada (ex.: layout do e-ORBIT). */
  sourceSituation?: string;
}
export interface ParsedTranscript {
  studentName: string; enrollment: string; courseName: string;
  entrySemester: string; entryMode: string; declaredCompletedHours: number | null;
  /** Semestre da data de emissão do histórico (AAAA/[12]): é a referência
   * para contar os semestres de vínculo. '' quando a fonte não declara a
   * emissão de forma legível. */
  referenceSemester: string;
  /** Semestres de vínculo decorridos do ingresso até a referência, contando
   * o ingresso como 1º semestre (snapshot gravado no registro do histórico,
   * insumo do controle de jubilamento). null sem ingresso ou sem referência
   * legíveis. Tempo CORRIDO: NÃO desconta trancamentos — o hisd mostra só a
   * situação atual do aluno, não o histórico de vínculos por semestre;
   * descontar exigiria essa outra fonte. */
  enrollmentSemesters: number | null;
  /** CH total do curso declarada na fonte (ex.: "CARGA HORÁRIA: 3780" do e-ORBIT). */
  declaredTotalHours: number | null;
  /** Snapshot de desempenho calculado das disciplinas lidas (ver
   * computeStudentStats): gravado no registro do histórico para o Raio X
   * consultar sem recalcular. */
  overallAverage: number | null; failureCount: number;
  entries: TranscriptEntryInput[]; warnings: string[];
}
export const APPROVED_SITUATIONS: SituationCode[] = ['AD','AF','AC','EQ','TR'];
export function situationLabel(s: string): string {
  return ({AD:'Aprovado',AF:'Aprovado por frequência',RF:'Reprovado por falta',RN:'Reprovado por nota',
    AC:'Aproveitamento',EQ:'Equivalência',TR:'Transferência',DP:'Dependência',CU:'Cursando',OU:'Outra'} as Record<string,string>)[s] ?? s;
}
/**
 * Situações gravadas que contam como REPROVAÇÃO no snapshot do aluno:
 * RF (reprovado por falta) e RN (reprovado por nota). O RA do e-ORBIT —
 * "reprovado após prova final" — chega aqui como RN pelo mapa de siglas
 * (EORBIT_SITUATION_MAP, com a sigla original preservada em
 * sourceSituation), portanto RA/RN/RF da fonte são exatamente RF+RN
 * gravados. DP (dependência), CU (cursando) e OU (trancado e demais
 * siglas sem aproveitamento) NÃO são reprovação registrada e não entram.
 */
export const FAILURE_SITUATIONS: SituationCode[] = ['RF', 'RN'];
export interface StudentStats { overallAverage: number | null; failureCount: number; gradedCount: number }
/**
 * Média global e nº de reprovações do aluno, calculados das disciplinas do
 * histórico na importação e gravados como snapshot no registro.
 * Média global = média aritmética das médias finais das disciplinas COM
 * nota lançada (grade !== null), arredondada a 2 casas; disciplinas sem
 * nota — aproveitamento/equivalência sem média (AC/EQ com "-"), cursando,
 * trancadas — ficam fora da média. Sem nenhuma nota, a média é null
 * (não é zero). Reprovações: ver FAILURE_SITUATIONS.
 */
export function computeStudentStats(entries: TranscriptEntryInput[]): StudentStats {
  const graded = entries.filter(e => e.grade !== null);
  const overallAverage = graded.length
    ? Math.round((graded.reduce((sum, e) => sum + (e.grade ?? 0), 0) / graded.length) * 100) / 100
    : null;
  return {
    overallAverage,
    failureCount: entries.filter(e => FAILURE_SITUATIONS.includes(e.situation)).length,
    gradedCount: graded.length,
  };
}
export function entryCategory(s: string): 'aprovada'|'aproveitada'|'equivalente'|'nao_cumprida' {
  if (s==='AC'||s==='TR') return 'aproveitada';
  if (s==='EQ') return 'equivalente';
  if (APPROVED_SITUATIONS.includes(s as SituationCode)) return 'aprovada';
  return 'nao_cumprida';
}

/** Semestre letivo de um ano/mês: jan–jun → AAAA/1; jul–dez → AAAA/2. */
export function semesterFromYearMonth(year: number, month: number): string {
  return `${year}/${month <= 6 ? 1 : 2}`;
}

const semesterIndex = (semester: string): number | null => {
  const m = semester.match(/^(\d{4})\/([12])$/);
  return m ? Number(m[1]) * 2 + (Number(m[2]) - 1) : null;
};

/** Soma n semestres a um termo AAAA/[12] (ex.: 2025/2 + 1 = 2026/1). */
export function addSemesters(semester: string, n: number): string {
  const idx = semesterIndex(semester);
  if (idx === null) return semester;
  const next = idx + n;
  return `${Math.floor(next / 2)}/${(next % 2) + 1}`;
}

/**
 * Nº de semestres de `from` até `to` contando os dois extremos — é a contagem
 * de vínculo: o semestre de ingresso é o 1º semestre de vínculo do aluno.
 * null quando algum termo é inválido ou `to` é anterior a `from`.
 */
export function countSemestersInclusive(from: string, to: string): number | null {
  const a = semesterIndex(from); const b = semesterIndex(to);
  if (a === null || b === null || b < a) return null;
  return b - a + 1;
}

const PT_MONTH_INDEX: Record<string, number> = {
  JANEIRO: 1, FEVEREIRO: 2, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6,
  JULHO: 7, AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12,
};

/**
 * Data de ingresso por extenso do e-ORBIT ("JULHO de 2025") → semestre de
 * ingresso (2025/2). null quando o texto não é um mês/ano reconhecível —
 * sem data legível, nada é derivado.
 */
export function admissionSemesterFromText(value: string): string | null {
  const clean = value.replace(/\s+/g, ' ').trim().toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const m = clean.match(/^([A-Z]+)\s*DE\s*(\d{4})$/);
  if (!m) return null;
  const month = PT_MONTH_INDEX[m[1]];
  return month ? semesterFromYearMonth(Number(m[2]), month) : null;
}

/** Data brasileira "18/12/2026 09:35:08" → semestre da data (2026/2). */
export function semesterFromDateBR(value: string): string | null {
  const m = value.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? semesterFromYearMonth(Number(m[3]), month) : null;
}

/**
 * Limite máximo de integralização (jubilamento) — PARÂMETRO A CONFIRMAR
 * pelo usuário/regimento, NÃO é fato institucional confirmado: duração
 * regular do curso + 50% (Direito: 10 períodos → 15 semestres), com o
 * acréscimo arredondado para cima. É a regra usual adotada como parâmetro
 * único e configurável neste ponto até o prazo oficial ser cadastrado;
 * mudar aqui muda todo o controle de jubilamento.
 */
export const MAX_INTEGRALIZATION_FACTOR = 1.5;

export type JubilamentoStatus = 'sem_dados' | 'regular' | 'ultimo_ano' | 'excedido';
export interface JubilamentoControl {
  enrollmentSemesters: number | null;
  /** Duração regular do curso em semestres (nº de períodos da matriz). */
  regularSemesters: number;
  maxSemesters: number;
  remainingSemesters: number | null;
  status: JubilamentoStatus;
}

/** Duração regular do curso em semestres = maior período da matriz vinculada. */
export function regularDurationSemesters(components: { period: number }[]): number {
  return components.reduce((max, c) => Math.max(max, c.period), 0);
}

/**
 * Controle de tempo de integralização/jubilamento do aluno: compara os
 * semestres de vínculo (tempo corrido desde o ingresso, SEM descontar
 * trancamentos — limitação da fonte, ver ParsedTranscript.enrollmentSemesters)
 * com o limite máximo derivado da duração regular da matriz vinculada.
 * Alerta: 'ultimo_ano' quando restam até 2 semestres (o último ano do
 * limite); 'excedido' quando o vínculo já passou do limite.
 */
export function computeJubilamentoControl(
  enrollmentSemesters: number | null, regularSemesters: number,
): JubilamentoControl {
  const maxSemesters = Math.ceil(regularSemesters * MAX_INTEGRALIZATION_FACTOR);
  if (enrollmentSemesters === null || regularSemesters <= 0) {
    return { enrollmentSemesters, regularSemesters, maxSemesters, remainingSemesters: null, status: 'sem_dados' };
  }
  const remainingSemesters = maxSemesters - enrollmentSemesters;
  const status: JubilamentoStatus = remainingSemesters < 0 ? 'excedido'
    : remainingSemesters <= 2 ? 'ultimo_ano' : 'regular';
  return { enrollmentSemesters, regularSemesters, maxSemesters, remainingSemesters, status };
}

/** Linha típica: "1 2023/1 D01 Introdução ao Direito 60 8,5 AD" (ordens toleradas).
 * O código usa ANY_CODE_SRC, compartilhada com o parser de matrizes:
 * prefixo alfabético SEM teto de letras e ao menos um dígito — com o
 * teto antigo de 4 letras, a LIBRA01 (LIBRAS) era descartada em silêncio
 * também nos históricos, nos dois layouts e nas duas formas de cada um —
 * OU puramente numérico de 2 dígitos, o formato que a fonte usa para
 * parte das disciplinas da Enfermagem (06 FISIOLOGIA, 07 IMUNOLOGIA,
 * 62–66 PROJETOS INTEGRADORES). Nos históricos o código numérico só é
 * aceito na posição da coluna de código de cada layout (após o período
 * ou o ano/semestre, ou na célula própria), nunca solto no texto: nº de
 * linha, CH e notas não viram código. */
const ENTRY_RE = new RegExp(
  `^(\\d{1,2})\\s+(\\d{4}\\/[12])\\s+(${ANY_CODE_SRC})\\s+(.+?)\\s+(\\d{1,4})\\s+(\\d{1,2}(?:[.,]\\d{1,2})?|-)\\s+(AD|AF|RF|RN|AC|EQ|TR|DP|CU)\\b`, 'i');

/**
 * Layout do e-ORBIT (Histórico Escolar): a extração de texto nativo entrega
 * uma célula por linha — rótulo e valor separados, e cada disciplina em 7
 * linhas (período, ano/semestre, nome, código, CH, média, situação). A linha
 * única equivalente (texto colado da impressão) também é aceita.
 * Siglas da legenda do e-ORBIT que não existem no vocabulário gravado são
 * mapeadas de forma conservadora, sem inventar aproveitamento: CR (Cursando)
 * vira CU; RA (Reprovado após prova final) vira RN; TR no e-ORBIT é
 * Trancado — não transferência — e DE/PF/TF/TI/CA viram OU (não cumprida).
 * A sigla original fica em sourceSituation e na linha-fonte.
 */
const EORBIT_SITUATION_MAP: Record<string, SituationCode> = {
  AD: 'AD', AF: 'AF', RF: 'RF', RN: 'RN', AC: 'AC', EQ: 'EQ', DP: 'DP', CU: 'CU',
  CR: 'CU', RA: 'RN', TR: 'OU', DE: 'OU', PF: 'OU', TF: 'OU', TI: 'OU', CA: 'OU',
};
const EORBIT_SITUATIONS = Object.keys(EORBIT_SITUATION_MAP).join('|');
const EORBIT_ENTRY_LINE_RE = new RegExp(
  `^(\\d{1,2})\\s*[ºo°]\\s+(\\d{4}\\/(?:0?[12]))\\s+(.+?)\\s+(${ANY_CODE_SRC})\\s+(\\d{1,4})\\s+(\\d{1,2}(?:[.,]\\d{1,2})?|-)\\s+(${EORBIT_SITUATIONS})\\b`, 'i');

function normalizeSemester(semester: string): string {
  return semester.replace(/\/(0)(\d)$/, '/$2');
}

function eorbitEntry(
  period: string, semester: string | null, name: string, code: string, hours: string,
  grade: string, situation: string, rawLine: string, absences: number | null = null,
): TranscriptEntryInput {
  const source = situation.toUpperCase();
  const mapped = EORBIT_SITUATION_MAP[source] ?? 'OU';
  return {
    period: Number(period), semester: semester ? normalizeSemester(semester) : null, code: code.toUpperCase(),
    name: name.trim(), hours: Number(hours),
    grade: grade === '-' ? null : Number(grade.replace(',', '.')),
    situation: mapped, rawLine, absences,
    ...(mapped !== source ? { sourceSituation: source } : {}),
  };
}

/** Valor de um rótulo do e-ORBIT: depois dos dois-pontos ou na linha seguinte. */
function labelValue(lines: string[], label: RegExp): string {
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(label);
    if (!m) continue;
    const inline = (m[1] ?? '').trim();
    if (inline) return inline;
    const next = (lines[i + 1] ?? '').trim();
    if (next && !/:$/.test(next)) return next;
    return '';
  }
  return '';
}

interface EorbitTranscript {
  studentName: string; enrollment: string; courseName: string; entryMode: string;
  /** Semestre de ingresso derivado da DATA DE INGRESSO do cabeçalho
   * ("JULHO de 2025" → 2025/2); '' quando a data não é legível. */
  entrySemester: string;
  /** Semestre da DATA EMISSÃO do documento; '' quando não legível. */
  referenceSemester: string;
  /** Nº de disciplinas do layout DETALHADO cujo semestre derivado pela
   * fórmula ingresso + (período − 1) cairia DEPOIS do semestre de emissão
   * e foi deixado null (semestre não determinável pela fórmula). Sempre 0
   * no layout simples, que declara o semestre por disciplina. */
  undeterminedSemesterCount: number;
  declaredTotalHours: number | null; declaredCompletedHours: number | null;
  entries: TranscriptEntryInput[];
}

/**
 * Como labelEndIndex, mas com janela maior de fragmentos: os rótulos de
 * data do cabeçalho quebram em até 7 pedaços na extração nativa
 * ("D"+"A"+"T"+"A"+"EMISS"+"Ã"+"O:"), além dos 5 que labelEndIndex cobre.
 */
function labelEndIndexWide(lines: string[], target: string, maxParts = 8): number {
  const t = compactLabel(target);
  for (let i = 0; i < lines.length; i += 1) {
    let acc = '';
    for (let j = i; j < Math.min(i + maxParts, lines.length); j += 1) {
      acc += compactLabel(lines[j]);
      if (acc === t) return j + 1;
      if (!t.startsWith(acc)) break;
    }
  }
  return -1;
}

/**
 * Semestre de ingresso a partir da data de ingresso do cabeçalho do e-ORBIT.
 * O rótulo vem fatiado na extração nativa ("D"+"A"+"T"+"A"+"INGRESSO:") e o
 * valor pode vir fatiado também ("JULH"+"O de 2025"): tenta o rótulo
 * recomposto com junções crescentes do valor, e a forma de linha única
 * ("DATA [DE] INGRESSO: JULHO de 2025"). '' se nada legível.
 */
function eorbitAdmissionSemester(lines: string[]): string {
  for (const target of ['DATAINGRESSO:', 'DATADEINGRESSO:']) {
    const end = labelEndIndexWide(lines, target);
    if (end < 0) continue;
    for (let parts = 1; parts <= 4; parts += 1) {
      const sem = admissionSemesterFromText(lines.slice(end, end + parts).join(''));
      if (sem) return sem;
    }
  }
  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(/data(?:\s+de)?\s+ingresso\s*:\s*(.*)$/i);
    if (!m) continue;
    const sem = admissionSemesterFromText(m[1] || (lines[i + 1] ?? ''));
    if (sem) return sem;
  }
  return '';
}

/**
 * Semestre de referência = semestre da data de emissão do histórico
 * ("DATA EMISSÃO: 18/12/2026 09:35:08" → 2026/2), a fonte escolhida para
 * fechar a contagem de semestres de vínculo na importação. '' se ilegível.
 */
function eorbitEmissionSemester(lines: string[]): string {
  for (const target of ['DATAEMISSÃO:', 'DATAEMISSAO:']) {
    const end = labelEndIndexWide(lines, target);
    if (end < 0) continue;
    const sem = semesterFromDateBR(lines[end] ?? '');
    if (sem) return sem;
  }
  for (const line of lines) {
    const m = line.match(/data\s+emiss[ãa]o\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
    if (m) { const sem = semesterFromDateBR(m[1]); if (sem) return sem; }
  }
  return '';
}

/** Reconhece o histórico do e-ORBIT (célula por linha ou linha única). */
export function parseEorbitTranscript(lines: string[]): EorbitTranscript | null {
  const isLabel = (re: RegExp) => lines.some(l => re.test(l));
  const looksEorbit =
    isLabel(/^matr[íi]cula\s*:/i) && (isLabel(/^carga hor[áa]ria\s*:/i) || isLabel(/^hist[óo]rico escolar$/i));
  const entries: TranscriptEntryInput[] = [];
  // Forma de linha única (texto da impressão já montado).
  for (const line of lines) {
    const m = line.match(EORBIT_ENTRY_LINE_RE);
    if (m) entries.push(eorbitEntry(m[1], m[2], m[3], m[4], m[5], m[6], m[7], line));
  }
  // Forma célula por linha: 7 linhas consecutivas por disciplina.
  if (!entries.length) {
    const periodRe = /^(\d{1,2})\s*[ºo°]$/;
    const semesterRe = /^(\d{4}\/(?:0?[12]))$/;
    const codeRe = new RegExp(`^(${ANY_CODE_SRC})$`);
    const hoursRe = /^\d{1,4}$/;
    const gradeRe = /^(\d{1,2}(?:[.,]\d{1,2})?|-)$/;
    const situationRe = new RegExp(`^(${EORBIT_SITUATIONS})$`, 'i');
    for (let i = 0; i + 6 < lines.length; i += 1) {
      const p = lines[i].match(periodRe); const s = lines[i + 1].match(semesterRe);
      if (!p || !s) continue;
      const name = lines[i + 2];
      const c = lines[i + 3].match(codeRe);
      const h = lines[i + 4].match(hoursRe);
      const g = lines[i + 5].match(gradeRe);
      const sit = lines[i + 6].match(situationRe);
      if (!c || !h || !g || !sit || !name || codeRe.test(name) || periodRe.test(name)) continue;
      const rawLine = lines.slice(i, i + 7).join(' ');
      entries.push(eorbitEntry(p[1], s[1], name, c[1], lines[i + 4], g[1], sit[1], rawLine));
      i += 6;
    }
  }
  if (!looksEorbit && !entries.length) return null;
  const grabNum = (re: RegExp) => { for (const l of lines) { const m = l.match(re); if (m) return m[1]; } return ''; };
  // "CARGA HORÁRIA: 3780" pode vir no meio da linha do curso ou como rótulo
  // com o valor na linha seguinte; "CURSADA" não casa com o total (exige ':').
  const totalRaw = grabNum(/carga hor[áa]ria\s*:\s*([\d.]+)/i)
    || labelValue(lines, /^carga hor[áa]ria\s*:\s*([\d.]+)?/i);
  const completedRaw = grabNum(/carga hor[áa]ria cursada\s*:\s*([\d.]+)/i)
    || labelValue(lines, /^carga hor[áa]ria cursada\s*:\s*([\d.]+)?/i);
  const toHours = (v: string) => { const n = Number(v.replace(/\./g, '')); return v && Number.isFinite(n) ? n : null; };
  return {
    studentName: labelValue(lines, /^aluno\s*:\s*(.*)$/i),
    enrollment: labelValue(lines, /^matr[íi]cula\s*:\s*([A-Za-z0-9.-]+)?/i),
    courseName: labelValue(lines, /^curso\s*:\s*(.*)$/i),
    entryMode: labelValue(lines, /^forma de ingresso\s*:\s*(.*)$/i),
    // O semestre de cada disciplina deste layout é o DECLARADO na coluna
    // ANO/SEMESTRE (não muda); ingresso/emissão alimentam só os snapshots.
    entrySemester: eorbitAdmissionSemester(lines),
    referenceSemester: eorbitEmissionSemester(lines),
    // Layout simples declara o semestre por disciplina: nada é derivado.
    undeterminedSemesterCount: 0,
    declaredTotalHours: toHours(totalRaw),
    declaredCompletedHours: toHours(completedRaw),
    entries,
  };
}

/**
 * Layout DETALHADO do e-ORBIT (hisd — Histórico Escolar Detalhado, o relatório
 * gerado em lote por matrícula): a tabela é outra — PERÍODO | CÓDIGO |
 * DISCIPLINA | TIPO | CRÉDITOS | C.H. | 1º NVA | 2º NVA | NEF | MÉDIA |
 * FALTAS | SITUAÇÃO. O código vem ANTES do nome, a CH é a coluna "C.H." e a
 * nota que vale é a coluna MÉDIA (a 4ª coluna de notas; as parciais 1º/2º NVA
 * e o NEF vêm antes e podem ser "-"). Em linhas AC (aproveitamento) a coluna
 * FALTAS vem vazia — e a MÉDIA também pode ser "-".
 * Na extração nativa (impressão Skia) cada célula é uma linha e os textos
 * longos quebram em fragmentos que se completam sem espaço ("DIREIT"+"O"),
 * inclusive os rótulos do cabeçalho ("MA"+"TRÍCULA:") e o rodapé, onde a
 * cursada NÃO é "CARGA HORÁRIA CURSADA:" numa linha só: o rótulo quebra em
 * fragmentos e o valor vem depois ("CAR"+"GA HORÁRIA"+"CURS"+"AD"+"A:"+"900").
 * Não há coluna de ano/semestre neste layout. Por determinação do usuário
 * (2026-12-18), o semestre de cada disciplina cursada NA UNITOP é DERIVADO
 * do período + ingresso: semestre de ingresso (da DATA DE INGRESSO do
 * cabeçalho, "JULHO de 2025" → 2025/2) + (período − 1) semestres, com TETO
 * no semestre da data de emissão do histórico: se a fórmula projeta além
 * da emissão (ingresso recente, período avançado), o semestre fica null e
 * o caso é sinalizado na prévia — projeção futura não é semestre cursado.
 * É proveniência distinta do semestre DECLARADO do layout simples (hist):
 * aqui é estimativa nominal de progressão, documentada em
 * TranscriptEntryInput.semester. Disciplinas AC/EQ (aproveitamento/origem
 * externa) NÃO recebem semestre derivado — foram cursadas na instituição
 * de origem, em semestre desconhecido — e ficam null; sem data de ingresso
 * legível, todas ficam null (nada é chutado).
 * FALTAS é lida na âncora da linha e persistida (coluna absences das
 * disciplinas do histórico): insumo de frequência para o Raio X. Nas
 * linhas AC a coluna vem vazia na fonte e as faltas ficam null.
 */
const DETAILED_PERIOD_RE = /^(\d{1,2})\s*[ºo°]$/;
const DETAILED_CODE_RE = new RegExp(`^(${ANY_CODE_SRC})$`);
const DETAILED_INT_RE = /^\d{1,4}$/;
const DETAILED_GRADE_RE = /^(\d{1,2}(?:[.,]\d{1,2})?|-)$/;
const DETAILED_SITUATION_RE = new RegExp(`^(${EORBIT_SITUATIONS})$`, 'i');
const DETAILED_TYPE_RE = /^[A-Za-zÀ-Ú]{2,6}$/;
const DETAILED_LINE_RE = new RegExp(
  `^(\\d{1,2})\\s*[ºo°]\\s+(${ANY_CODE_SRC})\\s+(.+?)\\s+([A-Za-z]{2,6})\\s+(\\d{1,3})\\s+(\\d{1,4})\\s+` +
  `(\\d{1,2}(?:[.,]\\d{1,2})?|-)\\s+(\\d{1,2}(?:[.,]\\d{1,2})?|-)\\s+(\\d{1,2}(?:[.,]\\d{1,2})?|-)\\s+(\\d{1,2}(?:[.,]\\d{1,2})?|-)\\s+` +
  `(?:(\\d{1,3})\\s+)?(${EORBIT_SITUATIONS})\\s*$`, 'i');

function detailedEntry(
  period: string, name: string, code: string, hours: string,
  media: string, situation: string, rawLine: string, absences: number | null,
): TranscriptEntryInput {
  // Nasce com semestre null (o layout não declara ano/semestre por
  // disciplina); a derivação período + ingresso é aplicada ao final de
  // parseEorbitDetailedTranscript, quando o ingresso já foi lido. O restante
  // reusa o mapeamento de siglas do e-ORBIT (TR = Trancado → OU, CR → CU etc.).
  return eorbitEntry(period, null, name, code, hours, media, situation, rawLine, absences);
}

/** Linhas de disciplina na forma de linha única (texto montado da impressão). */
function detailedEntriesFromLines(lines: string[]): TranscriptEntryInput[] {
  const entries: TranscriptEntryInput[] = [];
  for (const line of lines) {
    const m = line.match(DETAILED_LINE_RE);
    if (!m) continue;
    // Grupos: 1 período, 2 código, 3 nome, 4 tipo, 5 créditos, 6 CH,
    // 7–10 notas (a 10ª é a MÉDIA), 11 faltas (opcional), 12 situação.
    entries.push(detailedEntry(m[1], m[3], m[2], m[6], m[10], m[12], line,
      m[11] !== undefined ? Number(m[11]) : null));
  }
  return entries;
}

/**
 * Código da disciplina na forma célula-por-linha, a partir do fragmento em
 * `start`: a célula do código pode sair FATIADA em fragmentos consecutivos
 * do fluxo ("F"+"ARM07" = FARM07, "MA"+"T04" = MAT04, "1"+"1" = 11) e
 * nenhuma das metades, sozinha, é um código válido — sem recomposição, a
 * disciplina inteira era descartada (auditoria de semestres 2026-12-21, G1:
 * 1.824 disciplinas perdidas em 529 históricos). Junta fragmentos até
 * formar um código do vocabulário (ANY_CODE_SRC). Formado o código, ele
 * ainda pode estar truncado no meio do sufixo numérico: o restante do
 * sufixo vira um fragmento só de dígitos no lugar do primeiro fragmento do
 * nome ("E1"+"1" = E11, com o nome lido "1BIOSSEGURANÇA…"; "B1"+"151"+"13"
 * = B115113) — fragmentos só de dígitos são absorvidos enquanto a junção
 * continuar um código válido (nome de disciplina não começa com fragmento
 * só de dígitos neste layout). Devolve o código e quantos fragmentos ele
 * consumiu, ou null quando nenhuma junção forma código.
 */
function slicedCodeAt(lines: string[], start: number): { code: string; fragments: number } | null {
  let acc = lines[start] ?? '';
  let n = 1;
  while (!DETAILED_CODE_RE.test(acc) && n < 4 && start + n < lines.length) {
    acc += lines[start + n]; n += 1;
  }
  if (!DETAILED_CODE_RE.test(acc)) return null;
  while (n < 5 && start + n < lines.length) {
    const frag = lines[start + n];
    if (!/^\d+$/.test(frag) || acc.length + frag.length > 14) break;
    if (!DETAILED_CODE_RE.test(acc + frag)) break;
    acc += frag; n += 1;
  }
  return { code: acc, fragments: n };
}

/**
 * Forma célula-por-linha: período, código, fragmentos do nome e a âncora da
 * cauda — tipo, créditos, C.H., 4 notas, faltas (opcional) e situação. A
 * âncora completa é específica o bastante para não casar com texto comum.
 */
function detailedEntriesFromFragments(lines: string[]): TranscriptEntryInput[] {
  const entries: TranscriptEntryInput[] = [];
  let i = 0;
  while (i < lines.length) {
    const p = lines[i].match(DETAILED_PERIOD_RE);
    const c = p ? slicedCodeAt(lines, i + 1) : null;
    if (!p || !c) { i += 1; continue; }
    const nameStart = i + 1 + c.fragments;
    let end = -1; let media = ''; let situation = ''; let hours = ''; let nameEnd = -1;
    let absences: number | null = null;
    for (let k = nameStart + 1; k <= nameStart + 14 && k + 6 < lines.length; k += 1) {
      const tipo = lines[k];
      if (!DETAILED_TYPE_RE.test(tipo) || DETAILED_SITUATION_RE.test(tipo)) continue;
      if (!DETAILED_INT_RE.test(lines[k + 1] ?? '') || !DETAILED_INT_RE.test(lines[k + 2] ?? '')) continue;
      if (![3, 4, 5, 6].every(off => DETAILED_GRADE_RE.test(lines[k + off] ?? ''))) continue;
      const after = lines[k + 7] ?? '';
      // A sigla da situação pode vir fatiada em duas letras ("A"+"C").
      const splitSit = (a: string, b: string) => (/^[A-Za-z]$/.test(a) && /^[A-Za-z]$/.test(b) && DETAILED_SITUATION_RE.test(a + b) ? a + b : '');
      // A FALTAS também pode vir fatiada em dois fragmentos de dígitos
      // ("1"+"1" = 11; "1"+"16" = 116): sem a âncora desse fatiamento, a
      // cauda não casa na própria linha e a varredura funde a disciplina
      // com a seguinte (visto no hisd real da Enfermagem, na linha do
      // código 06) ou a descarta (visto no hisd real da Biomedicina, na
      // linha do código B01, FALTAS 116 fatiada "1"+"16").
      const splitAbsences = (a: string, b: string) => (
        /^\d{1,2}$/.test(a) && /^\d{1,3}$/.test(b) && a.length + b.length <= 4 ? a + b : '');
      if (DETAILED_SITUATION_RE.test(after)) { // AC: FALTAS vazia na fonte.
        situation = after; end = k + 8; absences = null;
      } else if (DETAILED_INT_RE.test(after) && DETAILED_SITUATION_RE.test(lines[k + 8] ?? '')) {
        situation = lines[k + 8]; end = k + 9; absences = Number(after);
      } else if (splitSit(after, lines[k + 8] ?? '')) {
        situation = splitSit(after, lines[k + 8] ?? ''); end = k + 9; absences = null;
      } else if (DETAILED_INT_RE.test(after) && splitSit(lines[k + 8] ?? '', lines[k + 9] ?? '')) {
        situation = splitSit(lines[k + 8] ?? '', lines[k + 9] ?? ''); end = k + 10; absences = Number(after);
      } else if (splitAbsences(after, lines[k + 8] ?? '') && DETAILED_SITUATION_RE.test(lines[k + 9] ?? '')) {
        situation = lines[k + 9]; end = k + 10; absences = Number(after + lines[k + 8]);
      } else if (splitAbsences(after, lines[k + 8] ?? '') && splitSit(lines[k + 9] ?? '', lines[k + 10] ?? '')) {
        situation = splitSit(lines[k + 9] ?? '', lines[k + 10] ?? ''); end = k + 11; absences = Number(after + lines[k + 8]);
      } else continue;
      hours = lines[k + 2]; media = lines[k + 6]; nameEnd = k;
      break;
    }
    if (end < 0 || nameEnd < 0) { i += 1; continue; }
    const name = lines.slice(nameStart, nameEnd).join('').replace(/\s+/g, ' ').trim();
    if (!name) { i += 1; continue; }
    entries.push(detailedEntry(p[1], name, c.code, hours, media, situation, lines.slice(i, end).join(' '), absences));
    i = end;
  }
  return entries;
}

const compactLabel = (s: string) => s.replace(/\s+/g, '').toUpperCase();

/** Índice logo após um rótulo que pode vir fatiado em fragmentos ("MA"+"TRÍCULA:"). */
function labelEndIndex(lines: string[], target: string, from = 0): number {
  const t = compactLabel(target);
  for (let i = from; i < lines.length; i += 1) {
    let acc = '';
    for (let j = i; j < Math.min(i + 5, lines.length); j += 1) {
      acc += compactLabel(lines[j]);
      if (acc === t) return j + 1;
      if (!t.startsWith(acc)) break;
    }
  }
  return -1;
}

const DETAILED_LABEL_LIKE_RE = /[:：]\s*$|^(data|cpf|sexo|rg|curso:|tipo|modalidade|habilita|enade|forma|ingresso:|situa)/i;

/** Valor de um rótulo fatiado: fragmentos seguintes até o próximo rótulo. */
function collectFragmentValue(lines: string[], start: number, maxParts = 8, stopRe?: RegExp): string {
  const parts: string[] = [];
  for (let i = start; i < lines.length && parts.length < maxParts; i += 1) {
    if (parts.length && (DETAILED_LABEL_LIKE_RE.test(lines[i]) || (stopRe?.test(lines[i]) ?? false))) break;
    parts.push(lines[i]);
  }
  return parts.join('').replace(/\s+/g, ' ').trim();
}

const DETAILED_ENTRY_MODES = ['VESTIBULAR', 'TRANSFERÊNCIA', 'TRANSFERENCIA', 'REINGRESSO', 'ENEM', 'PORTADOR DE DIPLOMA', 'MOBILIDADE ACADÊMICA'];

/** Reconhece o Histórico Escolar DETALHADO do e-ORBIT (hisd). */
export function parseEorbitDetailedTranscript(lines: string[]): EorbitTranscript | null {
  const entries = detailedEntriesFromFragments(lines);
  const allEntries = entries.length ? entries : detailedEntriesFromLines(lines);
  if (!allEntries.length) return null;
  const grabNum = (re: RegExp) => { for (const l of lines) { const m = l.match(re); if (m) return m[1]; } return ''; };
  const toHours = (v: string) => { const n = Number(v.replace(/\./g, '')); return v && Number.isFinite(n) ? n : null; };
  const numericAt = (idx: number) => (idx >= 0 && idx < lines.length && /^[\d.]+$/.test(lines[idx]) ? lines[idx] : '');

  let enrollment = '';
  const enrollEnd = labelEndIndex(lines, 'MATRÍCULA:');
  if (enrollEnd >= 0 && /^[A-Za-z0-9][A-Za-z0-9.-]{2,}$/.test(lines[enrollEnd] ?? '')) enrollment = lines[enrollEnd];
  if (!enrollment) enrollment = grabNum(/matr[íi]cula\s*:\s*([A-Za-z0-9.-]+)/i);

  let studentName = '';
  const alunoEnd = labelEndIndex(lines, 'ALUNO:');
  if (alunoEnd >= 0) studentName = collectFragmentValue(lines, alunoEnd);
  if (!studentName) studentName = labelValue(lines, /^aluno\s*:\s*(.*)$/i);

  let courseName = '';
  const cursoEnd = labelEndIndex(lines, 'CURSO:');
  if (cursoEnd >= 0) courseName = collectFragmentValue(lines, cursoEnd, 4, /^car/i);
  if (!courseName) courseName = labelValue(lines, /^curso\s*:\s*(.*)$/i);

  // "FORMA" + "INGRESSO:" (o "DE" some na renderização): o rótulo é o
  // INGRESSO: precedido de FORMA; o valor fatiado para no modo conhecido.
  let entryMode = '';
  for (let i = 1; i < lines.length; i += 1) {
    if (!/^ingresso\s*:$/i.test(lines[i]) || !/forma/i.test(lines[i - 1])) continue;
    const parts: string[] = [];
    for (let j = i + 1; j < lines.length && parts.length < 6; j += 1) {
      if (parts.length && DETAILED_LABEL_LIKE_RE.test(lines[j])) break;
      parts.push(lines[j]);
      if (DETAILED_ENTRY_MODES.includes(parts.join('').replace(/\s+/g, ' ').trim().toUpperCase())) break;
    }
    entryMode = parts.join('').replace(/\s+/g, ' ').trim();
    break;
  }
  if (!entryMode) entryMode = labelValue(lines, /^forma de ingresso\s*:\s*(.*)$/i);

  const totalRaw = grabNum(/carga hor[áa]ria\s*:\s*([\d.]+)/i)
    || numericAt(labelEndIndex(lines, 'CARGA HORÁRIA:'));
  let completedRaw = grabNum(/carga hor[áa]ria cursada\s*:\s*([\d.]+)/i)
    || numericAt(labelEndIndex(lines, 'CARGA HORÁRIA CURSADA:'));
  if (!completedRaw) {
    // Forma montada (layout): "CURSADA:" numa linha e o valor solto nas linhas acima.
    for (let i = 0; i < lines.length && !completedRaw; i += 1) {
      if (!/cursada\s*:/i.test(lines[i])) continue;
      for (let j = i - 1; j >= Math.max(0, i - 2) && !completedRaw; j -= 1) {
        const tok = (lines[j] ?? '').split(/\s+/).find(t => /^\d{2,5}$/.test(t));
        if (tok) completedRaw = tok;
      }
    }
  }
  const entrySemester = eorbitAdmissionSemester(lines);
  const referenceSemester = eorbitEmissionSemester(lines);
  // Derivação do semestre (determinação do usuário, 2026-12-18): disciplina
  // de período p cursada NA UNITOP → ingresso + (p − 1) semestres. AC/EQ são
  // origem externa (semestre desconhecido) e permanecem null; sem ingresso
  // legível, todas permanecem null. A situação usada é a GRAVADA (mapeada):
  // AD/AF/RF/RN/CU/OU/DP derivam — inclusive trancado (TR→OU), cancelado
  // (CA→OU) e prova final (PF→OU), que são vínculos com a UNITOP.
  // TETO DA DERIVAÇÃO (correção do usuário, 2026-12-18): o semestre derivado
  // NUNCA é posterior ao semestre da data de emissão do histórico — o que
  // consta no documento foi cursado até a emissão. Para ingresso recente em
  // período avançado (transferido), a fórmula projetaria semestres futuros
  // (2027/1, 2027/2, 2028/1…) como se já cursados: nesses casos NÃO se
  // inventa outro semestre — a disciplina fica com semester null e o caso é
  // contado em undeterminedSemesterCount, que a prévia exibe como aviso
  // explícito (mesmo espírito do PR #355: não inventar semestre). Sem data
  // de emissão legível não há teto verificável e a fórmula vale como está;
  // nos históricos reais do e-ORBIT a emissão é sempre legível.
  const emissionIndex = referenceSemester ? semesterIndex(referenceSemester) : null;
  let undeterminedSemesterCount = 0;
  const derivedEntries = allEntries.map(e => {
    if (!entrySemester || e.situation === 'AC' || e.situation === 'EQ') return e;
    const derived = addSemesters(entrySemester, e.period - 1);
    const derivedIndex = semesterIndex(derived);
    if (emissionIndex !== null && derivedIndex !== null && derivedIndex > emissionIndex) {
      undeterminedSemesterCount += 1;
      return { ...e, semester: null };
    }
    return { ...e, semester: derived };
  });
  return {
    studentName, enrollment, courseName, entryMode,
    entrySemester, referenceSemester, undeterminedSemesterCount,
    declaredTotalHours: toHours(totalRaw),
    declaredCompletedHours: toHours(completedRaw),
    entries: derivedEntries,
  };
}

/** Corta rótulos seguintes colados na mesma linha ("FULANO DATA NASCIMENTO: ..."). */
function cutTrailingLabels(value: string, labels: RegExp): string {
  return value.replace(labels, '').trim();
}

export function parseTranscriptText(text: string): ParsedTranscript {
  const lines = text.split(/\r?\n/).map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
  const warnings: string[] = [];
  const grab = (re: RegExp) => { for (const l of lines) { const m=l.match(re); if(m) return m[1].trim(); } return ''; };
  let studentName = grab(/(?:aluno|acad[êe]mico|nome)\s*:\s*(.+)/i);
  let enrollment = grab(/(?:matr[íi]cula|registro acad[êe]mico|ra)\s*:\s*([A-Za-z0-9.-]+)/i);
  let courseName = grab(/curso\s*:\s*(.+)/i);
  let entrySemester = grab(/ingresso\s*:\s*(\d{4}\/[12])/i);
  let referenceSemester = '';
  let entryMode = grab(/(?:forma|modo) de ingresso\s*:\s*(.+)/i);
  const declaredRaw = grab(/(?:ch|carga hor[áa]ria) (?:cursada|integralizada|conclu[íi]da)\s*:\s*([\d.]+)/i);
  let declaredCompletedHours: number | null = declaredRaw ? Number(declaredRaw.replace(/\./g,'')) : null;
  const totalRaw = grab(/carga hor[áa]ria total\s*:\s*([\d.]+)/i) || grab(/^carga hor[áa]ria\s*:\s*([\d.]+)/i);
  let declaredTotalHours: number | null = totalRaw ? Number(totalRaw.replace(/\./g,'')) : null;
  let entries: TranscriptEntryInput[] = [];
  for (const line of lines) {
    const m = line.match(ENTRY_RE);
    if (!m) continue;
    entries.push({ period:Number(m[1]), semester:m[2], code:m[3].toUpperCase(), name:m[4].trim(),
      hours:Number(m[5]), grade:m[6]==='-'?null:Number(m[6].replace(',','.')),
      situation:m[7].toUpperCase() as SituationCode, rawLine:line, absences:null });
  }
  // Layouts do e-ORBIT: células por linha que o parser genérico não reconhece;
  // quando um deles aparece, ele prevalece. O DETALHADO (hisd, código antes do
  // nome) é o mais específico e é tentado primeiro; o simples (hist) segue.
  let undeterminedSemesterCount = 0;
  const applyEorbit = (parsed: EorbitTranscript) => {
    entries = parsed.entries;
    undeterminedSemesterCount = parsed.undeterminedSemesterCount;
    studentName = parsed.studentName || studentName;
    enrollment = parsed.enrollment || enrollment;
    courseName = parsed.courseName || courseName;
    entryMode = parsed.entryMode || entryMode;
    // Ingresso/emissão do e-ORBIT vêm da data por extenso do cabeçalho e da
    // data de emissão do documento (não do termo AAAA/S genérico acima).
    if (parsed.entrySemester) entrySemester = parsed.entrySemester;
    if (parsed.referenceSemester) referenceSemester = parsed.referenceSemester;
    declaredTotalHours = parsed.declaredTotalHours ?? declaredTotalHours;
    declaredCompletedHours = parsed.declaredCompletedHours ?? declaredCompletedHours;
  };
  const detailed = parseEorbitDetailedTranscript(lines);
  if (detailed && detailed.entries.length) {
    applyEorbit(detailed);
  } else {
    const eorbit = parseEorbitTranscript(lines);
    if (eorbit && eorbit.entries.length) applyEorbit(eorbit);
  }
  studentName = cutTrailingLabels(studentName, /\s+(data nascimento|cpf|sexo|carteira de identidade)\b.*$/i);
  courseName = cutTrailingLabels(courseName, /\s+(habilita[çc][ãa]o|tipo|modalidade|carga hor[áa]ria)\b.*$/i);
  if (!entries.length) warnings.push('Nenhuma disciplina reconhecida: confira se o PDF tem texto nativo no formato esperado.');
  if (!studentName) warnings.push('Nome do aluno não localizado no PDF: informe na confirmação.');
  if (!enrollment) warnings.push('Matrícula não localizada no PDF: informe na confirmação.');
  if (entries.length && !entrySemester && entries.some(e => e.semester === null)) {
    warnings.push('Data de ingresso não legível no histórico: o semestre das disciplinas sem termo declarado ficou em branco e os semestres de vínculo não foram calculados (nada foi inventado).');
  }
  if (undeterminedSemesterCount > 0) {
    warnings.push(`${undeterminedSemesterCount} disciplina(s) ficaram sem semestre: pela fórmula ingresso + período, o semestre cairia depois da emissão do histórico (${referenceSemester}) — projeção futura não é semestre cursado. É o caso de ingresso recente em período avançado (ex.: transferência): o semestre dessas disciplinas não é determinável pela fórmula e ficou em branco (nada foi inventado).`);
  }
  if (entries.length && declaredCompletedHours !== null) {
    const readSum = entries.reduce((sum, e) => sum + e.hours, 0);
    if (readSum !== declaredCompletedHours) {
      warnings.push(`Soma das disciplinas lidas (${readSum}h) difere da CH cursada declarada (${declaredCompletedHours}h): confira a leitura antes de confirmar.`);
    }
  }
  const stats = computeStudentStats(entries);
  // Semestres de vínculo: do ingresso até a referência (data de emissão do
  // histórico), contando o ingresso como 1º. Tempo corrido, sem desconto de
  // trancamentos (a fonte não traz o histórico de vínculos por semestre).
  const enrollmentSemesters = entrySemester && referenceSemester
    ? countSemestersInclusive(entrySemester, referenceSemester) : null;
  return { studentName, enrollment, courseName, entrySemester, entryMode,
    referenceSemester, enrollmentSemesters,
    declaredCompletedHours, declaredTotalHours, entries, warnings,
    overallAverage: stats.overallAverage, failureCount: stats.failureCount };
}

async function tryInflateLatin(raw: string): Promise<string | null> {
  try {
    const data = Uint8Array.from(raw, c => c.charCodeAt(0) & 0xff);
    const ds = new DecompressionStream('deflate');
    const out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
    const ob = new Uint8Array(out);
    let content = '';
    for (let i = 0; i < ob.length; i += 8192) content += String.fromCharCode(...ob.subarray(i, i + 8192));
    return content;
  } catch { return null; }
}

async function inflateLatin(raw: string): Promise<string> {
  /* stream sem compressão: devolve o dado cru */
  return (await tryInflateLatin(raw)) ?? raw;
}

function hexToUtf16(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  let out = '';
  for (let i = 0; i + 4 <= clean.length; i += 4) {
    out += String.fromCharCode(parseInt(clean.slice(i, i + 4), 16));
  }
  return out;
}

/**
 * Candidatas a fatia de um stream a partir do seu primeiro byte, na ordem
 * de confiança: (1) o /Length declarado no dicionário do objeto; (2) a
 * busca pelo delimitador "\nendstream". A ordem importa porque o
 * delimitador rouba o último byte quando o dado comprimido termina em
 * "\r" — o "\r" do dado + o "\n" separador casam com o delimitador, o
 * stream perde o byte final e a descompressão falha. Foi o que truncou o
 * CMap /ToUnicode da fonte dos valores (F8) do hist-02700552: sem o mapa,
 * TODOS os valores do documento (matrícula, nome, datas e a tabela
 * inteira de disciplinas) decodificavam para vazio e a extração só
 * entregava os rótulos, em outra fonte — 0 disciplinas e cabeçalho não
 * localizado, em cascata. A fatia pelo /Length vem primeiro, mas não é
 * cega: há geradores que declaram /Length errado, então quem chama usa a
 * primeira candidata que descompacta (bestStreamContent); se nenhuma
 * descompacta, vale a última (stream sem compressão, dado cru).
 */
function streamCandidates(latin: string, start: number, dictText: string): { raw: string; end: number }[] {
  const out: { raw: string; end: number }[] = [];
  const len = Number(dictText.match(/\/Length\s+(\d+)/)?.[1]);
  if (Number.isFinite(len) && len > 0) out.push({ raw: latin.slice(start, start + len), end: start + len });
  const endMark = latin.indexOf('\nendstream', start);
  if (endMark >= 0 && (out.length === 0 || endMark !== out[0].end)) {
    out.push({ raw: latin.slice(start, endMark), end: endMark });
  }
  return out;
}

/** Conteúdo do stream: a primeira fatia candidata que descompacta; se
 * nenhuma descompacta, o dado cru da última candidata (stream sem
 * compressão). null quando não há candidata (stream não localizado). */
async function bestStreamContent(
  latin: string, start: number, dictText: string,
): Promise<{ content: string; end: number } | null> {
  const candidates = streamCandidates(latin, start, dictText);
  if (!candidates.length) return null;
  for (const c of candidates) {
    const inflated = await tryInflateLatin(c.raw);
    if (inflated !== null) return { content: inflated, end: c.end };
  }
  const last = candidates[candidates.length - 1];
  return { content: last.raw, end: last.end };
}

/** Mapa CID → Unicode de um CMap /ToUnicode (bfchar e bfrange). */
export function parseToUnicodeCMap(cmapText: string): Map<number, string> {
  const map = new Map<number, string>();
  const charRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
  const bfchar = cmapText.match(/beginbfchar[\s\S]*?endbfchar/g) ?? [];
  for (const block of bfchar) {
    let m: RegExpExecArray | null;
    while ((m = charRe.exec(block)) !== null) map.set(parseInt(m[1], 16), hexToUtf16(m[2]));
  }
  const rangeRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<([0-9A-Fa-f]+)>|\[((?:\s*<[^>]+>)+)\s*\])/g;
  const bfrange = cmapText.match(/beginbfrange[\s\S]*?endbfrange/g) ?? [];
  for (const block of bfrange) {
    let m: RegExpExecArray | null;
    while ((m = rangeRe.exec(block)) !== null) {
      const from = parseInt(m[1], 16); const to = parseInt(m[2], 16);
      if (m[4]) {
        const base = hexToUtf16(m[4]);
        const code = base.charCodeAt(base.length - 1);
        for (let cid = from; cid <= to && cid - from < 4096; cid += 1) {
          map.set(cid, base.slice(0, -1) + String.fromCharCode(code + (cid - from)));
        }
      } else if (m[5]) {
        const targets = [...m[5].matchAll(/<([0-9A-Fa-f]+)>/g)].map(x => hexToUtf16(x[1]));
        targets.forEach((txt, idx) => map.set(from + idx, txt));
      }
    }
  }
  return map;
}

/**
 * Fontes Type0/CID (impressões do Chrome/Skia, como as do e-ORBIT): o texto
 * vem em hex de CIDs e só o /ToUnicode de cada fonte o traduz. Resolve
 * nome da fonte → CMap a partir dos objetos do PDF.
 */
async function fontCidMaps(latin: string): Promise<Map<string, Map<number, string>>> {
  const result = new Map<string, Map<number, string>>();
  const cmapByObj = new Map<number, Map<number, string>>();
  const streamOf = async (objNum: number): Promise<string | null> => {
    const re = new RegExp(`\\b${objNum}\\s+0\\s+obj\\b[\\s\\S]*?stream\\r?\\n`);
    const head = re.exec(latin);
    if (!head) return null;
    const best = await bestStreamContent(latin, head.index + head[0].length, head[0]);
    return best?.content ?? null;
  };
  const fontToUnicode = new Map<number, number>();
  const dictRe = /(\d+)\s+0\s+obj\s*<<([\s\S]{0,800}?)>>/g;
  let d: RegExpExecArray | null;
  while ((d = dictRe.exec(latin)) !== null) {
    const tu = d[2].match(/\/ToUnicode\s+(\d+)\s+0\s+R/);
    if (tu) fontToUnicode.set(Number(d[1]), Number(tu[1]));
  }
  const resourcesRe = /\/Font\s*<<([^>]*)>>/g;
  let r: RegExpExecArray | null;
  while ((r = resourcesRe.exec(latin)) !== null) {
    const entryRe = /\/([A-Za-z0-9]+)\s+(\d+)\s+0\s+R/g;
    let e: RegExpExecArray | null;
    while ((e = entryRe.exec(r[1])) !== null) {
      const tuObj = fontToUnicode.get(Number(e[2]));
      if (tuObj === undefined) continue;
      if (!cmapByObj.has(tuObj)) {
        const cmapText = await streamOf(tuObj);
        if (cmapText) cmapByObj.set(tuObj, parseToUnicodeCMap(cmapText));
      }
      const cmap = cmapByObj.get(tuObj);
      if (cmap) result.set(e[1], cmap);
    }
  }
  return result;
}

function decodeCidHex(hex: string, cmap: Map<number, string>): string {
  const clean = hex.replace(/\s+/g, '');
  let out = '';
  for (let i = 0; i + 4 <= clean.length; i += 4) {
    const cid = parseInt(clean.slice(i, i + 4), 16);
    out += cmap.get(cid) ?? '';
  }
  return out;
}

/** Extrai texto de PDF com texto nativo: streams FlateDecode + Tj/TJ literais
 * e hex CID com /ToUnicode (Type0). Sem OCR. */
export async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  let latin=''; for(let i=0;i<bytes.length;i+=8192) latin+=String.fromCharCode(...bytes.subarray(i,i+8192));
  if (!latin.startsWith('%PDF')) throw new Error('Arquivo não é um PDF válido.');
  const cidMaps = await fontCidMaps(latin);
  const singleCidMap = cidMaps.size === 1 ? [...cidMaps.values()][0] : null;
  const chunks: string[] = [];
  const streamRe = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  const unescape = (s:string)=>s.replace(/\\([nrt()\\])/g,(_,c)=>({n:'\n',r:'',t:' ', '(': '(',')':')','\\':'\\'} as Record<string,string>)[c])
    .replace(/\\(\d{1,3})/g,(_,o)=>String.fromCharCode(parseInt(o,8)));
  while ((m = streamRe.exec(latin)) !== null) {
    if (latin.slice(m.index - 3, m.index) === 'end') continue; // o "stream" de "endstream" não abre stream
    const start = m.index + m[0].length;
    // O dicionário deste objeto é o trecho desde o "endobj" anterior até a
    // palavra "stream": é dele que sai o /Length que fatia o stream.
    const before = latin.slice(Math.max(0, m.index - 1024), m.index);
    const prevEnd = before.lastIndexOf('endobj');
    const best = await bestStreamContent(latin, start, prevEnd >= 0 ? before.slice(prevEnd + 6) : before);
    if (best === null) break;
    streamRe.lastIndex = best.end;
    const content = best.content;
    if (!/(Tj|TJ|BT)/.test(content)) continue;
    if (/beginbfchar|beginbfrange/.test(content)) continue; // CMap não é conteúdo
    const textRe = /\/([A-Za-z0-9]+)\s+[\d.]+\s+Tf|\((?:\\.|[^\\()])*\)\s*(?:Tj|TJ|')|\[(?:[^\]])*\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*(?:Tj|')|BT|ET|T\*|Td|TD/g;
    let t: RegExpExecArray | null; let line=''; let font = '';
    const flush = () => {
      if (line.trim()) chunks.push(line.trim());
      // Run só de espaço (quebra de palavra do Skia): vira espaço ao fim do
      // fragmento anterior, para a junção dos fragmentos não colar palavras.
      else if (line && chunks.length) chunks[chunks.length - 1] += ' ';
      line='';
    };
    const append = (part: string) => { if (part) line += (line && !line.endsWith(' ') && !part.startsWith(' ') ? ' ' : '') + part; };
    while ((t=textRe.exec(content))!==null) {
      const tok=t[0];
      if (t[1]) { font = t[1]; continue; }
      if (/^(BT|ET|T\*|Td|TD)$/.test(tok)) { flush(); continue; }
      if (t[2]) { // hex CID
        const cmap = cidMaps.get(font) ?? singleCidMap;
        if (cmap) append(decodeCidHex(t[2], cmap));
        continue;
      }
      const parts=[...tok.matchAll(/\((?:\\.|[^\\()])*\)/g)].map(x=>unescape(x[0].slice(1,-1)));
      const hexParts=[...tok.matchAll(/<([0-9A-Fa-f\s]+)>/g)].map(x=>{
        const cmap = cidMaps.get(font) ?? singleCidMap;
        return cmap ? decodeCidHex(x[1], cmap) : '';
      });
      append([...parts, ...hexParts].join(''));
    }
    flush();
  }
  const text = chunks.join('\n');
  if (!text.trim()) throw new Error('PDF sem texto nativo extraível (digitalizado?). OCR não é feito nesta etapa.');
  return text;
}

export interface PdfTextRun {
  text: string;
  /** Stream de conteúdo (página) em que o run foi desenhado, na ordem do arquivo. */
  page: number;
  /** Origem do run no espaço de texto vigente (Tm/Td), antes da CTM da página. */
  x: number;
  y: number;
  /** true quando o Tm vigente inverte o eixo (`1 0 0 -1`, impressão do Skia):
   * y maior = mais abaixo na página. */
  yDown: boolean;
  fontSize: number;
  /** Índice do bloco BT na página: runs do mesmo bloco são fragmentos
   * contíguos do mesmo texto (ligados por Td) — célula de tabela, título etc. */
  block: number;
  /** Ordem de desenho dentro da página (desempate). */
  seq: number;
}

const unescapeRun = (s: string) => s.replace(/\\([nrt()\\])/g, (_, c) => ({ n: '\n', r: '', t: ' ', '(': '(', ')': ')', '\\': '\\' } as Record<string, string>)[c])
  .replace(/\\(\d{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));

/**
 * Runs de texto com a posição em que foram desenhados. Nas impressões do
 * Skia (Chrome/Chromium) cada célula é um bloco BT com a origem absoluta no
 * Tm e os fragmentos internos ligados por Td — o Tj NÃO avança a posição
 * (as larguras da fonte subsetada são degeneradas; quem posiciona é Tm/Td).
 * É a mesma varredura de streams do extractPdfText, acrescida de Tm/Td.
 */
async function extractPdfRuns(buffer: ArrayBuffer): Promise<PdfTextRun[]> {
  const bytes = new Uint8Array(buffer);
  let latin = ''; for (let i = 0; i < bytes.length; i += 8192) latin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  if (!latin.startsWith('%PDF')) throw new Error('Arquivo não é um PDF válido.');
  const cidMaps = await fontCidMaps(latin);
  const singleCidMap = cidMaps.size === 1 ? [...cidMaps.values()][0] : null;
  const runs: PdfTextRun[] = [];
  const streamRe = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  let page = -1;
  while ((m = streamRe.exec(latin)) !== null) {
    if (latin.slice(m.index - 3, m.index) === 'end') continue; // o "stream" de "endstream" não abre stream
    const start = m.index + m[0].length;
    const before = latin.slice(Math.max(0, m.index - 1024), m.index);
    const prevEnd = before.lastIndexOf('endobj');
    const best = await bestStreamContent(latin, start, prevEnd >= 0 ? before.slice(prevEnd + 6) : before);
    if (best === null) break;
    streamRe.lastIndex = best.end;
    const content = best.content;
    if (!/(Tj|TJ|BT)/.test(content)) continue;
    if (/beginbfchar|beginbfrange/.test(content)) continue; // CMap não é conteúdo
    page += 1;
    const tokenRe = /\/([A-Za-z0-9]+)\s+([\d.]+)\s+Tf|(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+Tm|(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(Td|TD)|\((?:\\.|[^\\()])*\)\s*(?:Tj|')|\[(?:[^\]])*\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*(?:Tj|')|\bBT\b|\bET\b/g;
    let t: RegExpExecArray | null;
    let font = ''; let fontSize = 0; let block = -1; let seq = 0;
    let px = 0; let py = 0; let yDown = true;
    const decodeToken = (tok: string): string => {
      const parts = [...tok.matchAll(/\((?:\\.|[^\\()])*\)/g)].map(x => unescapeRun(x[0].slice(1, -1)));
      const hexParts = [...tok.matchAll(/<([0-9A-Fa-f\s]+)>/g)].map(x => {
        const cmap = cidMaps.get(font) ?? singleCidMap;
        return cmap ? decodeCidHex(x[1], cmap) : '';
      });
      return [...parts, ...hexParts].join('');
    };
    while ((t = tokenRe.exec(content)) !== null) {
      const tok = t[0];
      if (t[1]) { font = t[1]; fontSize = Number(t[2]); continue; }
      if (t[3] !== undefined) { // Tm: a b c d e f — origem absoluta do bloco
        px = Number(t[7]); py = Number(t[8]); yDown = Number(t[6]) < 0; continue;
      }
      if (t[11] !== undefined) { px += Number(t[9]); py += Number(t[10]); continue; } // Td/TD
      if (tok === 'BT') { block += 1; px = 0; py = 0; continue; }
      if (tok === 'ET') continue;
      const text = decodeToken(tok);
      if (text) runs.push({ text, page, x: px, y: py, yDown, fontSize, block, seq: seq++ });
    }
  }
  return runs;
}

/**
 * Reconstrói as linhas visuais do PDF pela posição dos runs: página (ordem
 * dos streams), faixa da tabela (a sub-linha do espinha e as continuações
 * da célula quebrada) e x. Dentro da linha, runs do mesmo bloco BT são
 * fragmentos contíguos e se
 * juntam sem espaço ("A" + "TIVIDADES..." , "1º Per" + "."); blocos
 * distintos são células vizinhas e se juntam com um espaço.
 *
 * Existe porque a ordem bruta do stream não é a ordem visual em toda
 * impressão do portal: na matriz de Administração (grade 06) os fragmentos
 * saem agrupados por coluna e o "Per." se separa do ponto, e a leitura por
 * fluxo não monta linha nenhuma. O extractPdfText (ordem do stream) segue
 * sendo o caminho dos históricos — esta reconstrução é a leitura usada
 * pelo importador de matrizes do e-ORBIT.
 */
interface PdfSubLine { y: number; runs: PdfTextRun[] }

/** Junta os runs de uma sub-linha visual (mesmo y) em x crescente: fragmentos
 * do mesmo bloco BT colam sem espaço; blocos distintos ganham um espaço. */
function joinSubLineRuns(runs: PdfTextRun[]): string {
  const ordered = [...runs].sort((a, b) => a.x - b.x || a.seq - b.seq);
  let line = '';
  ordered.forEach((r, i) => { line += (i > 0 && r.block !== ordered[i - 1].block ? ' ' : '') + r.text; });
  return line;
}

/**
 * Monta uma faixa (linha de tabela) a partir das sub-linhas visuais que a
 * compõem. Numa linha de tabela do e-ORBIT, as células de texto longo
 * (nome da disciplina) quebram em duas sub-linhas desenhadas a ±8 do
 * centro da faixa, onde ficam as demais células (Nº, código, período, CH).
 * A sub-linha do centro é o "espinha" da faixa — é a que contém o run mais
 * à esquerda e o mais à direita da faixa. As demais sub-linhas só entram
 * na faixa se forem estritamente interiores ao vão do espinha (a coluna
 * do nome, entre o código e o período) ou estiverem além de uma das
 * pontas: o texto delas é inserido na posição do seu x, na ordem vertical
 * em caso de empate. Uma célula pode ocupar o próprio centro (a linha do
 * meio do nome fica na sub-linha do espinha) e ter partes acima e abaixo.
 * Se alguma sub-linha cruzar as pontas do espinha (conteúdo que não é
 * linha de tabela, ex.: parágrafo corrido), a faixa é devolvida como as
 * sub-linhas separadas, sem forçar a montagem.
 */
function assembleBand(subLines: PdfSubLine[]): string[] {
  if (subLines.length === 1) return [joinSubLineRuns(subLines[0].runs)];
  const minX = (sl: PdfSubLine) => Math.min(...sl.runs.map(r => r.x));
  const maxX = (sl: PdfSubLine) => Math.max(...sl.runs.map(r => r.x));
  // Fim estimado de uma sub-linha: origem do último fragmento + largura
  // aproximada do texto (as larguras /W da fonte subsetada são degeneradas;
  // 0,58× a fonte por caractere reproduz os avanços medidos do Skia).
  const endX = (sl: PdfSubLine) => Math.max(...sl.runs.map(r => r.x + r.text.length * (r.fontSize || 10) * 0.58));
  const bandMinX = Math.min(...subLines.map(minX));
  const bandMaxX = Math.max(...subLines.map(maxX));
  const spine = subLines.find(sl => minX(sl) <= bandMinX + 0.01 && maxX(sl) >= bandMaxX - 0.01);
  if (!spine) return subLines.map(sl => joinSubLineRuns(sl.runs));
  const spineMin = minX(spine); const spineMax = maxX(spine);
  const others: PdfSubLine[] = [];
  for (const sl of subLines) {
    if (sl === spine) continue;
    const lo = minX(sl); const hi = maxX(sl);
    const interior = lo > spineMin + 1 && hi < spineMax - 1;
    const foraDasPontas = lo >= spineMax - 1 || hi <= spineMin + 1;
    if (!interior && !foraDasPontas) return subLines.map(s => joinSubLineRuns(s.runs));
    others.push(sl);
  }
  // Colunas quebradas: sub-linhas vizinhas em x formam uma coluna; os
  // fragmentos do espinha que caem no vão da coluna (a parte do meio de
  // uma célula de três linhas) entram no bloco da coluna. Dentro do bloco,
  // a ordem é a vertical (sub-linha de cima, do meio, de baixo).
  interface Cluster { lo: number; hi: number; subs: PdfSubLine[] }
  const clusters: Cluster[] = [];
  for (const sl of [...others].sort((a, b) => minX(a) - minX(b))) {
    const last = clusters[clusters.length - 1];
    if (last && minX(sl) <= last.hi + 2) { last.subs.push(sl); last.hi = Math.max(last.hi, endX(sl)); }
    else clusters.push({ lo: minX(sl), hi: endX(sl), subs: [sl] });
  }
  const claimed = new Set<PdfTextRun>();
  interface Seg { x: number; seq: number; text: string; block: number }
  const segs: Seg[] = [];
  clusters.forEach((cl, ci) => {
    const memberRuns = spine.runs.filter(r => r.x >= cl.lo - 2 && r.x <= cl.hi + 2);
    memberRuns.forEach(r => claimed.add(r));
    const groups: { y: number; runs: PdfTextRun[] }[] = cl.subs.map(sl => ({ y: sl.y, runs: sl.runs }));
    if (memberRuns.length) groups.push({ y: spine.y, runs: memberRuns });
    groups.sort((a, b) => a.y - b.y);
    segs.push({
      x: cl.lo, seq: Math.min(...cl.subs.map(sl => Math.min(...sl.runs.map(r => r.seq)))),
      text: groups.map(g => joinSubLineRuns(g.runs)).join(' '), block: -1 - ci,
    });
  });
  for (const r of spine.runs) {
    if (!claimed.has(r)) segs.push({ x: r.x, seq: r.seq, text: r.text, block: r.block });
  }
  segs.sort((a, b) => a.x - b.x || a.seq - b.seq);
  let line = '';
  segs.forEach((s, i) => { line += (i > 0 && s.block !== segs[i - 1].block ? ' ' : '') + s.text; });
  return [line];
}

export async function extractPdfTextByPosition(buffer: ArrayBuffer): Promise<string> {
  const runs = await extractPdfRuns(buffer);
  const lines: string[] = [];
  const byPage = new Map<number, PdfTextRun[]>();
  for (const r of runs) {
    const arr = byPage.get(r.page) ?? [];
    arr.push(r);
    byPage.set(r.page, arr);
  }
  for (const page of [...byPage.keys()].sort((a, b) => a - b)) {
    const pageRuns = byPage.get(page)!;
    const yKey = (r: PdfTextRun) => (r.yDown ? r.y : -r.y);
    const sorted = [...pageRuns].sort((a, b) => yKey(a) - yKey(b) || a.x - b.x || a.seq - b.seq);
    // 1) Sub-linhas visuais: runs de mesmo y (tolerância mínima).
    const subLines: PdfSubLine[] = [];
    for (const r of sorted) {
      const last = subLines[subLines.length - 1];
      if (last && Math.abs(yKey(r) - last.y) <= 2) last.runs.push(r);
      else subLines.push({ y: yKey(r), runs: [r] });
    }
    // 2) Faixas de tabela: a sub-linha "espinha" de cada linha da tabela é
    // a que contém um run na borda esquerda da página (a coluna do Nº).
    // As sub-linhas sem borda esquerda são as continuações da célula de
    // texto que quebrou (acima/abaixo do centro, a até ~1,25× a fonte —
    // a altura da linha da célula) e pertencem ao espinha mais próximo;
    // o salto até a linha seguinte da tabela é sempre maior que isso.
    // Sub-linha longe de qualquer espinha (título, rodapé) fica sozinha.
    const pageMinX = Math.min(...pageRuns.map(r => r.x));
    const isSpine = (sl: PdfSubLine) => sl.runs.some(r => r.x <= pageMinX + 4);
    const bands = new Map<PdfSubLine, PdfSubLine[]>();
    const spines = subLines.filter(isSpine);
    for (const sl of subLines) if (isSpine(sl)) bands.set(sl, [sl]);
    for (const sl of subLines) {
      if (isSpine(sl)) continue;
      let best: PdfSubLine | null = null; let bestDist = Infinity;
      for (const sp of spines) {
        const d = Math.abs(sl.y - sp.y);
        if (d < bestDist) { bestDist = d; best = sp; }
      }
      const tol = 1.25 * (sl.runs[0]?.fontSize || 10);
      if (best && bestDist <= tol) bands.get(best)!.push(sl);
      else bands.set(sl, [sl]);
    }
    const ordered = [...bands.values()].sort((a, b) =>
      Math.min(...a.map(s => s.y)) - Math.min(...b.map(s => s.y)));
    for (const band of ordered) {
      lines.push(...assembleBand([...band].sort((a, b) => a.y - b.y)));
    }
  }
  const text = lines.map(l => l.trim()).filter(Boolean).join('\n');
  if (!text.trim()) throw new Error('PDF sem texto nativo extraível (digitalizado?). OCR não é feito nesta etapa.');
  return text;
}

export interface MatchResult {
  entryIndex: number; status: 'automatico'|'pendencia';
  componentCode: string | null; rule: 'codigo_exato'|'nome_ch'|'divergente';
  evidence: string;
}
/**
 * Chave de comparação de nome tolerante a espaços: a normalização usual
 * com TODOS os espaços removidos. O parser do hisd funde palavras do
 * nome gravado ("HISTÓRIAE FILOSOFIADAEDUCAÇÃO", "SOCIOLOGIAE
 * ANTROPOLOGIADAEDUCAÇÃO" — caso real da Matemática Semi, matrícula
 * 10500098) e a matriz tem o nome limpo; comparar sem espaços casa os
 * dois lados sem afrouxar nenhuma outra exigência. A unicidade é
 * avaliada sobre esta forma: dois componentes que só diferem por
 * espaços colidem e a disciplina segue em pendência. É a mesma forma
 * das regras de nome do recasamento (PR C) e, a partir da migração
 * 20261221210000, também da regra nome_ch da importação no servidor.
 */
const nameKeyNoSpaces = (name: string): string => normalizeName(name).replace(/ /g, '');

/** Regra de Virgilio: lógico automático auditado; divergente = pendência. */
export function matchEntries(entries: TranscriptEntryInput[], components: MatrixComponentInput[]): MatchResult[] {
  return entries.map((e,i)=>{
    const byCode = components.filter(c=>c.code.trim().toUpperCase()===e.code);
    if (byCode.length===1) return {entryIndex:i,status:'automatico',componentCode:byCode[0].code,rule:'codigo_exato',
      evidence:`Código ${e.code} exato na matriz.`};
    const byNameHours = components.filter(c=>nameKeyNoSpaces(c.name)===nameKeyNoSpaces(e.name)&&c.hoursTotal===e.hours);
    if (byNameHours.length===1) return {entryIndex:i,status:'automatico',componentCode:byNameHours[0].code,rule:'nome_ch',
      evidence:`Nome e mesma CH (${e.hours}h), candidato único (comparação sem espaços).`};
    const near = components.filter(c=>nameKeyNoSpaces(c.name)===nameKeyNoSpaces(e.name));
    return {entryIndex:i,status:'pendencia',componentCode:null,rule:'divergente',
      evidence: near.length?`Nome igual com CH divergente ou candidato não único (${near.map(c=>`${c.code} ${c.hoursTotal}h`).join(', ')}).`
        :'Sem candidato por código nem por nome+CH na matriz publicada.'};
  });
}

export type RematchRuleName = 'codigo_exato' | 'code_period' | 'code_name' | 'name_cross_code'
  | 'equivalencia_publicada' | 'divergente';
export interface RematchDecision {
  entryIndex: number; rule: RematchRuleName;
  componentId: string | null; componentCode: string | null; evidence: string;
  /** Conjunto publicado que resolveu a pendência (regra
   * 'equivalencia_publicada'): id do conjunto, versão e id do item. */
  equivalence?: { setId: string; setVersion: number; itemId: string };
  /** O código aparece em conjuntos publicados com destinos
   * divergentes: a regra de equivalência não resolve (conflito). */
  equivalenceConflict?: boolean;
}
/**
 * Mapeamento de um conjunto de equivalências PUBLICADO, já filtrado
 * para a matriz de destino do recasamento (no servidor, a leitura é
 * das tabelas vertice_equivalence_*; aqui, o chamador entrega a
 * lista): código de ORIGEM do item homologado → componente de
 * destino, com a identificação do conjunto para a auditoria.
 */
export interface PublishedEquivalenceMapping {
  sourceCode: string; componentId: string; componentCode: string;
  setId: string; setVersion: number; itemId: string;
}
/**
 * Chave de comparação de nome das regras de nome do recasamento
 * (code_name e name_cross_code): a mesma forma sem espaços de
 * nameKeyNoSpaces (ver o comentário lá). A unicidade é avaliada sobre
 * esta forma: dois componentes que só diferem por espaços colidem e a
 * disciplina segue em pendência (PR C, migração 20261220236000).
 */
const rematchNameKey = nameKeyNoSpaces;

/**
 * Espelho puro das regras do recasamento no servidor (ações
 * rematch_preview/rematch_apply da RPC, migrações 20261220230000,
 * 20261220233000, 20261220236000 e 20261222210000): dado o conjunto de
 * disciplinas EM PENDÊNCIA e os componentes da matriz publicada (com
 * id), decide o que o servidor casaria, nesta ordem: código exato
 * único → equivalência publicada (código do histórico é origem de
 * item homologado de conjunto PUBLICADO com destino nesta matriz;
 * mapeamento humano supera as regras por nome; conflito entre
 * conjuntos — mesmo código, destinos diferentes — não resolve por
 * esta regra) → código duplicado desambiguado pelo período cursado →
 * código duplicado desambiguado por nome + mesma CH → código AUSENTE
 * na matriz com nome + mesma CH + mesmo período (name_cross_code,
 * codificação de outra geração). Nas duas regras de nome, a
 * comparação é tolerante a espaços (ver rematchNameKey). O servidor
 * é a autoridade; esta função é a especificação executável usada
 * pelos testes e por quem lê o código. Sem o terceiro parâmetro
 * (migração/re-vinculação não o passam), a regra de equivalência não
 * se aplica — como no servidor, onde migrate/relink não leem
 * conjuntos.
 */
export function planRematch(
  entries: readonly { code: string; name: string; hours: number; period: number }[],
  components: readonly { id: string; code: string; name: string; period: number; hoursTotal: number }[],
  equivalences: readonly PublishedEquivalenceMapping[] = [],
): RematchDecision[] {
  const eqByCode = new Map<string, PublishedEquivalenceMapping[]>();
  for (const m of equivalences) {
    const key = m.sourceCode.trim().toUpperCase();
    const list = eqByCode.get(key) ?? [];
    list.push(m);
    eqByCode.set(key, list);
  }
  return entries.map((e, i) => {
    const byCode = components.filter(c => c.code.trim().toUpperCase() === e.code.trim().toUpperCase());
    const eqList = eqByCode.get(e.code.trim().toUpperCase()) ?? [];
    const eqTargets = [...new Set(eqList.map(m => m.componentId))];
    const eqConflict = eqTargets.length > 1 ? { equivalenceConflict: true } : {};
    if (byCode.length === 1) return { entryIndex: i, rule: 'codigo_exato', componentId: byCode[0].id,
      componentCode: byCode[0].code, ...eqConflict, evidence: 'Recasamento: código exato único na matriz publicada.' };
    if (eqTargets.length === 1) {
      // Desempate determinístico, como no servidor: maior versão do
      // conjunto (a lista chega ordenada pelo chamador; aqui vence a
      // maior versão entre os mapeamentos para o mesmo componente).
      const chosen = eqList.filter(m => m.componentId === eqTargets[0])
        .sort((x, y) => y.setVersion - x.setVersion)[0];
      return { entryIndex: i, rule: 'equivalencia_publicada', componentId: chosen.componentId,
        componentCode: chosen.componentCode,
        evidence: `Recasamento: código do histórico é origem de item homologado em conjunto de equivalências publicado (conjunto v${chosen.setVersion}) para este componente.`,
        equivalence: { setId: chosen.setId, setVersion: chosen.setVersion, itemId: chosen.itemId } };
    }
    if (byCode.length > 1) {
      const byPeriod = byCode.filter(c => c.period === e.period);
      if (byPeriod.length === 1) return { entryIndex: i, rule: 'code_period', componentId: byPeriod[0].id,
        componentCode: byPeriod[0].code, ...eqConflict,
        evidence: `Recasamento: código duplicado na matriz; o período cursado (${e.period}º) aponta um único candidato.` };
      const byName = byCode.filter(c => rematchNameKey(c.name) === rematchNameKey(e.name) && c.hoursTotal === e.hours);
      if (byName.length === 1) return { entryIndex: i, rule: 'code_name', componentId: byName[0].id,
        componentCode: byName[0].code, ...eqConflict,
        evidence: 'Recasamento: código duplicado na matriz; nome (comparação sem espaços) e mesma CH apontam um único candidato.' };
    }
    if (byCode.length === 0) {
      const byCross = components.filter(c => rematchNameKey(c.name) === rematchNameKey(e.name)
        && c.hoursTotal === e.hours && c.period === e.period);
      if (byCross.length === 1) return { entryIndex: i, rule: 'name_cross_code', componentId: byCross[0].id,
        componentCode: byCross[0].code, ...eqConflict,
        evidence: `Recasamento: código do histórico não consta na matriz; nome (comparação sem espaços), mesma CH e mesmo período cursado (${e.period}º) apontam um único candidato (codificação de outra geração).` };
    }
    return { entryIndex: i, rule: 'divergente', componentId: null, componentCode: null, ...eqConflict,
      evidence: eqTargets.length > 1
        ? 'Recasamento não resolve: conjuntos de equivalências publicados mapeiam este código para componentes diferentes (conflito para revisão humana dos conjuntos).'
        : 'Recasamento não resolve: sem candidato único por código, equivalência publicada, período, nome+CH ou nome+CH+período.' };
  });
}

export type MigrationEntryStatus = 'pendencia' | 'automatico' | 'validado' | 'rejeitado';
export type MigrationAction =
  /** Pendência resolvida pela classificação: vira 'automatico' no destino. */
  | 'recasar'
  /** Pendência não resolvida: segue pendência no destino. */
  | 'segue_pendencia'
  /** Automático/validado resolvido: aponta para o componente do destino, status preservado. */
  | 'remap'
  /** Automático/validado sem correspondente no destino: volta a pendência. */
  | 'volta_pendencia'
  /** Rejeitado (decisão humana de não vincular): não é tocado. */
  | 'preservado';
export interface MigrationDecision {
  entryIndex: number; action: MigrationAction;
  rule: RematchRuleName | null; componentId: string | null; componentCode: string | null;
}
/**
 * Espelho puro da migração de históricos entre versões da mesma grade
 * (ações migrate_preview/migrate_apply da RPC, migração
 * 20261221210000): dada a situação de cada disciplina do histórico na
 * versão de ORIGEM e os componentes da versão de DESTINO, decide o que
 * o servidor fará com ela. A classificação é a do recasamento
 * (planRematch) contra os componentes do destino:
 *   pendencia  → resolvida: 'recasar'; não resolvida: 'segue_pendencia';
 *   automatico → resolvida: 'remap' (segue automático); não resolvida:
 *     'volta_pendencia' (o componente da versão antiga não existe na
 *     nova);
 *   validado   → resolvida: 'remap' com a decisão humana intacta; não
 *     resolvida: 'volta_pendencia', com a decisão anterior preservada
 *     no details da auditoria;
 *   rejeitado  → 'preservado': a migração não toca decisão de não
 *     vincular, só o histórico muda de versão.
 * O servidor é a autoridade; esta função é a especificação executável.
 */
export function planMatrixMigration(
  entries: readonly { status: MigrationEntryStatus; code: string; name: string; hours: number; period: number }[],
  targetComponents: readonly { id: string; code: string; name: string; period: number; hoursTotal: number }[],
): MigrationDecision[] {
  const classified = planRematch(entries, targetComponents);
  return entries.map((e, i) => {
    const d = classified[i];
    const resolved = d.rule !== 'divergente';
    if (e.status === 'rejeitado')
      return { entryIndex: i, action: 'preservado', rule: null, componentId: null, componentCode: null };
    if (e.status === 'pendencia')
      return resolved
        ? { entryIndex: i, action: 'recasar', rule: d.rule, componentId: d.componentId, componentCode: d.componentCode }
        : { entryIndex: i, action: 'segue_pendencia', rule: null, componentId: null, componentCode: null };
    // automatico | validado
    return resolved
      ? { entryIndex: i, action: 'remap', rule: d.rule, componentId: d.componentId, componentCode: d.componentCode }
      : { entryIndex: i, action: 'volta_pendencia', rule: null, componentId: null, componentCode: null };
  });
}

export type RefreshStoredStatus = 'pendencia' | 'automatico' | 'validado' | 'rejeitado';
export type RefreshAction =
  /** Disciplina já gravada com decisão humana (validado/rejeitado):
   * a atualização NÃO toca — a decisão é do coordenador, não do leitor. */
  | 'preservada'
  /** Disciplina já gravada (automático/pendência) reencontrada na nova
   * leitura: a linha é mantida (mesmo id) e os campos de leitura e o
   * casamento são recalculados pelo servidor. */
  | 'mantida'
  /** Disciplina que a leitura antiga DESCARTOU (ex.: código fatiado no
   * fluxo do PDF, corrigido no PR #398) e a nova leitura traz: entra
   * como disciplina nova do MESMO histórico, com o casamento da
   * importação. */
  | 'adicionada';
export interface RefreshStoredEntry {
  id: string; period: number; semester: string | null; code: string; name: string;
  hours: number; rawLine: string; matchStatus: RefreshStoredStatus;
}
export interface RefreshDecision {
  entryIndex: number; action: RefreshAction;
  existingId: string | null; codeChanged: boolean;
}
export interface RefreshPlan {
  decisions: RefreshDecision[];
  /** Gravadas que a nova leitura não reencontrou: NUNCA apagadas —
   * seguem no histórico e são só contadas/listadas para conferência. */
  missing: RefreshStoredEntry[];
  existing: number; read: number; kept: number; preservedHuman: number;
  added: number; codeCorrections: number;
}
/**
 * Espelho puro da recuperação de leitura de um histórico já importado
 * (ações refresh_preview/refresh_apply da RPC, migração
 * 20261221230000): dada a leitura NOVA do mesmo PDF (parser corrigido
 * pelo PR #398) e as disciplinas JÁ GRAVADAS do histórico, decide o que
 * a atualização faz com cada disciplina da nova leitura. O recasamento
 * (rematch) NÃO recupera disciplina descartada na leitura original:
 * ele só reprocessa linhas gravadas em pendência, e a disciplina
 * descartada nunca virou linha (o servidor não guarda o payload bruto
 * da importação — só as disciplinas lidas). E o import_confirm, embora
 * substitua as linhas na MESMA matriz (upsert por (instituição,
 * matrícula, matriz) + delete de todas as linhas), apaga junto as
 * validações humanas já feitas. A recuperação é a terceira via:
 * aditiva e corretiva, sem apagar nada.
 *
 * Identidade entre a disciplina gravada e a da nova leitura, nesta
 * ordem, um-para-um (a k-ésima ocorrência de um lado casa com a
 * k-ésima do outro — o documento-fonte tem linhas duplicadas exatas):
 *   1. rawLine idêntica (a linha do documento é a mesma; o que o
 *      leitor corrigiu foi a INTERPRETAÇÃO dela — código fatiado,
 *      dígito migrado);
 *   2. semestre + período + código + nome (sem espaços) + CH;
 *   3. semestre + período + nome (sem espaços) + CH (o código pode ter
 *      sido corrigido pela nova leitura: E1 → E11).
 * O servidor é a autoridade; esta função é a especificação executável
 * usada pelos testes e por quem lê o código.
 */
export function planTranscriptRefresh(
  existing: readonly RefreshStoredEntry[],
  entries: readonly TranscriptEntryInput[],
): RefreshPlan {
  const claimed = new Array<boolean>(existing.length).fill(false);
  const paired = new Array<number>(entries.length).fill(-1);
  const keyRaw = (rawLine: string) => rawLine.trim();
  const keyFull = (x: { semester: string | null; period: number; code: string; name: string; hours: number }) =>
    [x.semester ?? '', x.period, x.code.trim().toUpperCase(), nameKeyNoSpaces(x.name), x.hours].join('|');
  const keyNoCode = (x: { semester: string | null; period: number; name: string; hours: number }) =>
    [x.semester ?? '', x.period, nameKeyNoSpaces(x.name), x.hours].join('|');
  const pairBy = (keyOf: (x: { semester: string | null; period: number; code: string; name: string; hours: number; rawLine: string }) => string) => {
    const queues = new Map<string, number[]>();
    existing.forEach((x, xi) => {
      if (claimed[xi]) return;
      const k = keyOf(x); const q = queues.get(k); if (q) q.push(xi); else queues.set(k, [xi]);
    });
    entries.forEach((e, i) => {
      if (paired[i] >= 0) return;
      const q = queues.get(keyOf(e));
      if (q && q.length) { const xi = q.shift()!; claimed[xi] = true; paired[i] = xi; }
    });
  };
  pairBy(x => keyRaw(x.rawLine));
  pairBy(keyFull);
  pairBy(keyNoCode);
  const decisions: RefreshDecision[] = entries.map((e, i) => {
    const xi = paired[i];
    if (xi < 0) return { entryIndex: i, action: 'adicionada', existingId: null, codeChanged: false };
    const old = existing[xi];
    const codeChanged = old.code.trim().toUpperCase() !== e.code.trim().toUpperCase();
    if (old.matchStatus === 'validado' || old.matchStatus === 'rejeitado')
      return { entryIndex: i, action: 'preservada', existingId: old.id, codeChanged };
    return { entryIndex: i, action: 'mantida', existingId: old.id, codeChanged };
  });
  const missing = existing.filter((_, xi) => !claimed[xi]);
  return {
    decisions, missing,
    existing: existing.length, read: entries.length,
    kept: decisions.filter(d => d.action === 'mantida').length,
    preservedHuman: decisions.filter(d => d.action === 'preservada').length,
    added: decisions.filter(d => d.action === 'adicionada').length,
    /** Correção de código só acontece em disciplina MANTIDA: a
     * preservada (decisão humana) não é tocada, nem no código. */
    codeCorrections: decisions.filter(d => d.action === 'mantida' && d.codeChanged).length,
  };
}

export interface Trajectory {
  matrixTotalHours: number; completedHours: number; remainingHours: number; percent: number;
  byCategory: Record<string,{count:number;hours:number}>;
  bySemester: {semester:string;count:number;hours:number}[];
  missing: {code:string;name:string;period:number;hours:number;prerequisites:string[]}[];
  pendingCount: number;
}
export function computeTrajectory(
  components: MatrixComponentInput[], entries: TranscriptEntryInput[], matches: MatchResult[],
  decided: Record<number,string|null> = {},
): Trajectory {
  const doneCodes = new Set<string>(); const byCategory: Trajectory['byCategory']={};
  const sem = new Map<string,{semester:string;count:number;hours:number}>();
  let pendingCount=0;
  entries.forEach((e,i)=>{
    const code = decided[i]!==undefined ? decided[i] : matches[i]?.componentCode;
    if (matches[i]?.status==='pendencia' && decided[i]===undefined) pendingCount++;
    if (!code || entryCategory(e.situation)==='nao_cumprida') return;
    const comp = components.find(c=>c.code===code); if(!comp) return;
    if (!comp.repeatable && doneCodes.has(code)) return;
    doneCodes.add(code);
    const cat=entryCategory(e.situation);
    byCategory[cat]=byCategory[cat]??{count:0,hours:0};
    byCategory[cat].count++; byCategory[cat].hours+=comp.hoursTotal;
    const semKey = e.semester ?? 'não informado';
    const s=sem.get(semKey)??{semester:semKey,count:0,hours:0};
    s.count++; s.hours+=comp.hoursTotal; sem.set(semKey,s);
  });
  const matrixTotalHours=components.reduce((s,c)=>s+c.hoursTotal,0);
  const completedHours=Object.values(byCategory).reduce((s,v)=>s+v.hours,0);
  const missing=components.filter(c=>!doneCodes.has(c.code)).map(c=>({
    code:c.code,name:c.name,period:c.period,hours:c.hoursTotal,
    prerequisites:c.prerequisites.filter(p=>!p.prerequisiteCode||!doneCodes.has(p.prerequisiteCode)).map(p=>p.rawText),
  })).sort((a,b)=>a.period-b.period);
  return { matrixTotalHours, completedHours, remainingHours:Math.max(0,matrixTotalHours-completedHours),
    percent: matrixTotalHours?Math.round(completedHours/matrixTotalHours*1000)/10:0,
    byCategory, bySemester:[...sem.values()].sort((a,b)=>a.semester.localeCompare(b.semester)), missing, pendingCount };
}
