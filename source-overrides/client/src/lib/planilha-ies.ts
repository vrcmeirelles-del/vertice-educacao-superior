/**
 * Importação de planilhas (modelo IES) — parte pura e testável.
 *
 * O modelo (your_files/vertice-modelo-planilha-ies.xlsx) tem 7 abas de
 * dados: 1_Cursos, 2_Alunos, 3_Historicos, 4_Matrizes, 5_Professores,
 * 6_Alocacoes e 7_Frequencia. Os cabeçalhos do arquivo CONTÊM o "*"
 * das obrigatórias e dicas entre parênteses (ex.: "Curso*",
 * "Modalidade (Presencial/EAD/Semipresencial)*",
 * "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU/OU)"). O contrato primário é o
 * título exato; a leitura normaliza o cabeçalho (remove "*" e o sufixo
 * entre parênteses, trim, comparação insensível a caso e acentos) para
 * casar cada coluna com a sua especificação.
 *
 * Princípio (o mesmo dos demais importadores): a planilha é a fonte;
 * nada é completado, fundido ou descartado em silêncio. O casamento
 * com cursos e o destino de cada conjunto são do servidor (RPC
 * vertice_planilha_ies); aqui só se lê e valida o arquivo.
 *
 * Regra de leitura (decisão do Virgilio, 2026-12-27): linha sem a
 * chave de IDENTIDADE do conjunto (curso sem nome; aluno/histórico/
 * frequência sem matrícula; matriz sem curso/grade/código; alocação
 * sem curso/disciplina/professor; professor sem nome) ou com valor
 * fora do domínio é problema de leitura e não é enviada. Todo o
 * resto — campo obrigatório VAZIO e DUPLICIDADE dentro do arquivo —
 * a linha é enviada e vira PENDÊNCIA ROTULADA na prévia do servidor
 * (ch_declarada_ausente, codigo_repetido_na_grade,
 * periodo_ausente_optativa, nome_duplicado_cadastro, chave_repetida,
 * campo_obrigatorio), sem bloquear o registro.
 */
import { normName } from './professor-turma';

type Row = Record<string, unknown>;

export type PlanilhaSetKey =
  | 'cursos' | 'alunos' | 'historicos' | 'matrizes'
  | 'professores' | 'alocacoes' | 'frequencia';

const text = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();
/** Identificador como texto: preserva zeros à esquerda e remove o
 * ".0" que a leitura de célula numérica pode deixar. */
const idText = (v: unknown): string => text(v).replace(/\.0$/, '');

/** Cabeçalho do modelo → forma comparável: sem "*" e sem o sufixo
 * entre parênteses, normalizado como os nomes (normName). */
export function normalizeHeader(value: unknown): string {
  return normName(String(value ?? '').replace(/\([^)]*\)/g, ' ').replace(/\*/g, ' '));
}

interface ColumnSpec { key: string; prefixes: string[]; required: boolean }
export interface SetSpec { key: PlanilhaSetKey; sheetName: string; label: string; columns: ColumnSpec[] }

const col = (key: string, prefixes: string[], required = false): ColumnSpec => ({ key, prefixes, required });

export const PLANILHA_SETS: SetSpec[] = [
  {
    key: 'cursos', sheetName: '1_Cursos', label: 'Cursos',
    columns: [
      col('name', ['curso'], true),
      col('code', ['codigo do curso', 'codigo']),
      col('modality', ['modalidade'], true),
      col('shift', ['turno']),
      col('degree', ['grau']),
      col('totalHoursDeclared', ['ch total declarada', 'ch total', 'ch declarada'], true),
      col('currentGrade', ['grade vigente', 'grade']),
      col('referenceSemester', ['semestre de referencia', 'semestre'], true),
    ],
  },
  {
    key: 'alunos', sheetName: '2_Alunos', label: 'Alunos',
    columns: [
      col('enrollment', ['matricula'], true),
      col('name', ['nome completo', 'nome'], true),
      col('courseName', ['curso'], true),
      col('grade', ['grade do aluno', 'grade']),
      col('currentPeriod', ['periodo atual', 'periodo']),
      col('status', ['status', 'situacao'], true),
      col('entrySemester', ['ano semestre de ingresso', 'ingresso']),
      col('entryForm', ['forma de ingresso']),
      col('cpf', ['cpf']),
      col('email', ['e mail', 'email']),
      col('phone', ['telefone']),
    ],
  },
  {
    key: 'historicos', sheetName: '3_Historicos', label: 'Históricos',
    columns: [
      col('enrollment', ['matricula'], true),
      col('disciplineCode', ['codigo da disciplina cursada', 'codigo'], true),
      col('disciplineName', ['nome da disciplina', 'nome'], true),
      col('hours', ['ch cursada', 'ch'], true),
      col('period', ['periodo cursado', 'periodo']),
      col('semester', ['ano semestre cursado', 'semestre cursado', 'ano semestre'], true),
      col('grade', ['nota mf', 'nota']),
      col('absences', ['faltas']),
      col('situation', ['situacao'], true),
    ],
  },
  {
    key: 'matrizes', sheetName: '4_Matrizes', label: 'Matrizes',
    columns: [
      col('courseName', ['curso'], true),
      col('grade', ['grade'], true),
      col('code', ['codigo do componente', 'codigo'], true),
      col('name', ['nome do componente', 'nome'], true),
      col('period', ['periodo na grade', 'periodo'], true),
      col('hours', ['ch do componente', 'ch'], true),
      col('kind', ['tipo']),
    ],
  },
  {
    key: 'professores', sheetName: '5_Professores', label: 'Professores',
    columns: [
      col('code', ['codigo do professor', 'codigo']),
      col('name', ['nome completo', 'nome'], true),
      col('degree', ['titulacao']),
      col('regime', ['regime']),
      col('coordination', ['coordenacao vinculada', 'coordenacao']),
      col('email', ['e mail', 'email']),
      col('phone', ['telefone']),
    ],
  },
  {
    // Frequência antes de Alocações: a aba de frequência também tem
    // curso/semestre/código/disciplina/professor, e só matrícula e
    // faltas a distinguem da de alocações.
    key: 'frequencia', sheetName: '7_Frequencia', label: 'Frequência',
    columns: [
      col('enrollment', ['matricula'], true),
      col('courseName', ['curso'], true),
      col('disciplineCode', ['codigo da disciplina', 'codigo'], true),
      col('disciplineName', ['disciplina']),
      col('classCode', ['turma']),
      col('teacherName', ['professor']),
      col('semester', ['ano semestre', 'semestre'], true),
      col('absences', ['faltas'], true),
      col('lessonsTotal', ['aulas dadas', 'aulas']),
      col('av1', ['av1']),
      col('av2', ['av2']),
      col('ef', ['ef']),
      col('mf', ['mf']),
      col('situation', ['situacao']),
    ],
  },
  {
    key: 'alocacoes', sheetName: '6_Alocacoes', label: 'Alocações',
    columns: [
      col('courseName', ['curso'], true),
      col('semester', ['ano semestre', 'semestre'], true),
      col('period', ['periodo']),
      col('classCode', ['turma']),
      col('disciplineCode', ['codigo da disciplina'], true),
      col('disciplineName', ['disciplina'], true),
      col('teacherName', ['professor'], true),
      col('teacherCode', ['codigo do professor']),
    ],
  },
];

export const SET_SPEC: Record<PlanilhaSetKey, SetSpec> =
  Object.fromEntries(PLANILHA_SETS.map(s => [s.key, s])) as Record<PlanilhaSetKey, SetSpec>;

/** Mapa coluna lógica → título real, ou null quando alguma coluna
 * obrigatória não é encontrada. Prefixos mais específicos vêm
 * primeiro na especificação; cada título só serve a uma coluna. */
function columnMapForHeaders(headers: string[], spec: SetSpec): Map<string, string> | null {
  const hs = headers.map(h => ({ raw: h, norm: normalizeHeader(h) }));
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const c of spec.columns) {
    const hit = hs.find(h => !used.has(h.raw)
      && c.prefixes.some(p => h.norm === p || h.norm.startsWith(`${p} `)));
    if (hit) { map.set(c.key, hit.raw); used.add(hit.raw); }
    else if (c.required) return null;
  }
  return map;
}

function columnMap(rows: Row[], spec: SetSpec): Map<string, string> | null {
  if (!rows.length) return null;
  return columnMapForHeaders(Object.keys(rows[0]), spec);
}

export function detectSetBySheetName(name: string): PlanilhaSetKey | null {
  const wanted = name.trim().toLowerCase();
  return PLANILHA_SETS.find(s => s.sheetName.toLowerCase() === wanted)?.key ?? null;
}

/** Assinatura pelos cabeçalhos: vale quando TODAS as obrigatórias da
 * especificação aparecem. A ordem de PLANILHA_SETS desempata os
 * pares que partilham colunas (frequência × alocações). */
export function detectSetByHeaders(rows: Row[]): PlanilhaSetKey | null {
  for (const spec of PLANILHA_SETS) {
    if (columnMap(rows, spec)) return spec.key;
  }
  return null;
}

function detectSetByHeaderList(headers: string[]): PlanilhaSetKey | null {
  for (const spec of PLANILHA_SETS) {
    if (columnMapForHeaders(headers, spec)) return spec.key;
  }
  return null;
}

export function detectPlanilhaSet(sheetName: string, rows: Row[]): PlanilhaSetKey | null {
  return detectSetBySheetName(sheetName) ?? detectSetByHeaders(rows);
}

// ---------------------------------------------------------------------------
// Entradas tipadas (uma por linha válida do arquivo)
// ---------------------------------------------------------------------------
export interface CursoInput {
  name: string; code: string; modality: string; shift: string; degree: string;
  totalHoursDeclared: number | null; currentGrade: string; referenceSemester: string;
}
export type AlunoStatus = 'matriculado' | 'trancado' | 'cancelado' | 'formado';
export interface AlunoInput {
  enrollment: string; name: string; courseName: string; grade: string;
  currentPeriod: number | null; status: AlunoStatus;
  entrySemester: string; entryForm: string; cpf: string; email: string; phone: string;
}
export interface HistoricoInput {
  enrollment: string; disciplineCode: string; disciplineName: string;
  hours: number; period: number | null; semester: string;
  grade: number | null; absences: number | null; situation: string;
}
export type MatrizKind = 'obrigatoria' | 'optativa' | 'atividades_complementares' | 'estagio' | 'tcc' | 'extensao';
export interface MatrizComponentInput {
  courseName: string; grade: string; code: string; name: string;
  /** null quando a fonte não declara o período (optativa sem
   * período vira pendência no servidor, não problema de leitura). */
  period: number | null; hours: number; kind: MatrizKind;
}
export interface ProfessorInput {
  code: string; name: string; degree: string; regime: string;
  coordination: string; email: string; phone: string;
}
export interface AlocacaoInput {
  courseName: string; semester: string; period: number | null; classCode: string;
  disciplineCode: string; disciplineName: string; teacherName: string; teacherCode: string;
}
export interface FrequenciaInput {
  enrollment: string; courseName: string; disciplineCode: string; disciplineName: string;
  classCode: string; teacherName: string; semester: string;
  absences: number; lessonsTotal: number | null;
  av1: number | null; av2: number | null; ef: number | null; mf: number | null;
  situation: string;
}

export interface ParsedSet<T> { set: PlanilhaSetKey; inputs: T[]; problems: string[] }
export interface ParsedPlanilhaFile {
  cursos?: ParsedSet<CursoInput>;
  alunos?: ParsedSet<AlunoInput>;
  historicos?: ParsedSet<HistoricoInput>;
  matrizes?: ParsedSet<MatrizComponentInput>;
  professores?: ParsedSet<ProfessorInput>;
  alocacoes?: ParsedSet<AlocacaoInput>;
  frequencia?: ParsedSet<FrequenciaInput>;
  /** Abas que não são nenhum conjunto do modelo (ex.: LEIA-ME). */
  ignoredSheets: string[];
  /** Abas de conjunto não lidas. Sem `reason`: faltam as colunas
   * obrigatórias do modelo. Com `reason`: a leitura falhou pelo
   * motivo real (ex.: teto de linhas do leitor) — a tela exibe o
   * motivo, nunca o disfarça de "faltam colunas". */
  brokenSheets: { sheet: string; set: PlanilhaSetKey; reason?: string }[];
}

// ---------------------------------------------------------------------------
// Ajudantes de leitura
// ---------------------------------------------------------------------------
function cellOf(row: Row, map: Map<string, string>, key: string): string {
  const header = map.get(key);
  return header ? text(row[header]) : '';
}
function idOf(row: Row, map: Map<string, string>, key: string): string {
  const header = map.get(key);
  return header ? idText(row[header]) : '';
}
function toNumber(raw: string): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function toInt(raw: string): number | null {
  const n = toNumber(raw);
  return n !== null && Number.isInteger(n) ? n : null;
}
/** AAAA/S ou AAAA/0S → 'AAAA/S'; qualquer outra forma é inválida. */
export function parseSemester(raw: string): string {
  const m = text(raw).match(/^(20\d{2})\/0?([12])$/);
  return m ? `${m[1]}/${m[2]}` : '';
}
function periodOf(raw: string): number | null {
  const n = toInt(raw.replace(/[^\d]/g, '') || '');
  return n !== null && n >= 1 && n <= 12 ? n : null;
}

type ParseRows<T> = (rows: Row[], map: Map<string, string>) => ParsedSet<T>;

function missingProblem(line: number, labels: string[]): string {
  return `Linha ${line}: falta ${labels.join(', ')}.`;
}

const parseCursos: ParseRows<CursoInput> = (rows, map) => {
  const problems: string[] = []; const inputs: CursoInput[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    const semesterRaw = cellOf(row, map, 'referenceSemester');
    const input: CursoInput = {
      name: cellOf(row, map, 'name'), code: idOf(row, map, 'code'),
      modality: cellOf(row, map, 'modality'), shift: cellOf(row, map, 'shift'),
      degree: cellOf(row, map, 'degree'),
      totalHoursDeclared: toInt(cellOf(row, map, 'totalHoursDeclared')),
      currentGrade: cellOf(row, map, 'currentGrade'),
      referenceSemester: parseSemester(semesterRaw),
    };
    // Identidade do curso é o nome. Modalidade, CH declarada e
    // semestre vazios NÃO bloqueiam: a linha é enviada e o servidor
    // a rotula como pendência (ch_declarada_ausente/campo_obrigatorio).
    // Duplicidade também entra — o servidor marca chave_repetida.
    const missing: string[] = [];
    if (!input.name) missing.push('curso');
    if (semesterRaw && !input.referenceSemester) {
      missing.push(`semestre de referência válido (veio "${semesterRaw}")`);
    }
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    inputs.push(input);
  });
  return { set: 'cursos', inputs, problems };
};

const ALUNO_STATUS: Record<string, AlunoStatus> = {
  matriculado: 'matriculado', trancado: 'trancado',
  cancelado: 'cancelado', formado: 'formado',
};
const parseAlunos: ParseRows<AlunoInput> = (rows, map) => {
  const problems: string[] = []; const inputs: AlunoInput[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    const statusRaw = cellOf(row, map, 'status');
    const input: AlunoInput = {
      enrollment: idOf(row, map, 'enrollment'), name: cellOf(row, map, 'name'),
      courseName: cellOf(row, map, 'courseName'), grade: cellOf(row, map, 'grade'),
      currentPeriod: periodOf(cellOf(row, map, 'currentPeriod')),
      status: ALUNO_STATUS[normName(statusRaw)] ?? 'matriculado',
      entrySemester: cellOf(row, map, 'entrySemester'), entryForm: cellOf(row, map, 'entryForm'),
      cpf: idOf(row, map, 'cpf'), email: cellOf(row, map, 'email'), phone: cellOf(row, map, 'phone'),
    };
    // Identidade do aluno é a matrícula; sem ela não há registro.
    // Nome/curso vazios e matrícula repetida entram: o servidor
    // rotula a pendência (campo_obrigatorio/chave_repetida).
    const missing: string[] = [];
    if (!input.enrollment) missing.push('matrícula');
    if (!ALUNO_STATUS[normName(statusRaw)]) missing.push(`status válido (veio "${statusRaw || 'vazio'}")`);
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    inputs.push(input);
  });
  return { set: 'alunos', inputs, problems };
};

// OU é situação VÁLIDA (decisão do Virgilio, 2026-12-27): é o código
// que o próprio leitor de históricos da Vértice grava para as siglas
// da fonte TR/PF/CA/TI/TF. No arquivo real da UNITOP, 4.175 linhas de
// históricos trazem OU — sem ele no vocabulário, todas viravam
// "problema de leitura" sem serem.
const HISTORICO_SITUATIONS = ['AP', 'RN', 'RF', 'AD', 'AF', 'AC', 'EQ', 'TR', 'CU', 'OU'];
const parseHistoricos: ParseRows<HistoricoInput> = (rows, map) => {
  const problems: string[] = []; const inputs: HistoricoInput[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    const semesterRaw = cellOf(row, map, 'semester');
    const situationRaw = cellOf(row, map, 'situation');
    const hoursRaw = cellOf(row, map, 'hours');
    const situation = situationRaw.toUpperCase();
    const input: HistoricoInput = {
      enrollment: idOf(row, map, 'enrollment'),
      disciplineCode: idOf(row, map, 'disciplineCode').toUpperCase(),
      disciplineName: cellOf(row, map, 'disciplineName'),
      hours: toInt(hoursRaw) ?? -1,
      period: periodOf(cellOf(row, map, 'period')),
      semester: parseSemester(semesterRaw),
      grade: toNumber(cellOf(row, map, 'grade')),
      absences: toInt(cellOf(row, map, 'absences')),
      situation,
    };
    // Identidade é a matrícula. Código/nome/CH/situação VAZIOS
    // entram e viram pendência no servidor (campo_obrigatorio).
    // Semestre VAZIO também entra — mas NÃO é pendência: o
    // documento-fonte (hisd) não declara semestre por disciplina
    // e projetar é proibido, então no arquivo real da UNITOP a
    // coluna vem vazia em 100% das linhas; o servidor registra a
    // linha em staging com a ausência rotulada na evidência
    // (semesterMissing, corretiva 20261228180000). Semestre
    // PRESENTE mas fora do domínio segue como problema, e a
    // duplicidade entra para o servidor marcar chave_repetida.
    const missing: string[] = [];
    if (!input.enrollment) missing.push('matrícula');
    if (semesterRaw && !input.semester) missing.push('ano/semestre cursado válido (AAAA/S)');
    if (situationRaw && !HISTORICO_SITUATIONS.includes(situation)) missing.push(`situação válida (veio "${situationRaw}")`);
    if (hoursRaw && toInt(hoursRaw) === null) missing.push('CH cursada válida');
    if (input.grade !== null && (input.grade < 0 || input.grade > 10)) missing.push('nota/MF entre 0 e 10');
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    inputs.push(input);
  });
  return { set: 'historicos', inputs, problems };
};

const KIND_BY_LABEL: Record<string, MatrizKind> = {
  '': 'obrigatoria', obrigatoria: 'obrigatoria', optativa: 'optativa',
  ac: 'atividades_complementares', 'atividades complementares': 'atividades_complementares',
  estagio: 'estagio', tcc: 'tcc', extensao: 'extensao',
};
const parseMatrizes: ParseRows<MatrizComponentInput> = (rows, map) => {
  const problems: string[] = []; const inputs: MatrizComponentInput[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    const kindRaw = cellOf(row, map, 'kind');
    const periodRaw = cellOf(row, map, 'period');
    const hoursRaw = cellOf(row, map, 'hours');
    const kind = KIND_BY_LABEL[normName(kindRaw)];
    const input: MatrizComponentInput = {
      courseName: cellOf(row, map, 'courseName'), grade: cellOf(row, map, 'grade'),
      code: idOf(row, map, 'code').toUpperCase(), name: cellOf(row, map, 'name'),
      period: periodOf(periodRaw),
      hours: toInt(hoursRaw) ?? -1,
      kind: kind ?? 'obrigatoria',
    };
    // Identidade do componente: curso + grade + código. Nome e CH
    // vazios e optativa sem período entram (pendências do servidor:
    // campo_obrigatorio/periodo_ausente_optativa); código repetido
    // na mesma grade entra para o servidor marcar
    // codigo_repetido_na_grade. Valor presente fora do domínio
    // (período 13, tipo desconhecido, CH não numérica) é problema.
    const missing: string[] = [];
    if (!input.courseName) missing.push('curso');
    if (!input.grade) missing.push('grade');
    if (!input.code) missing.push('código do componente');
    if (periodRaw && input.period === null) missing.push('período na grade válido (1 a 12)');
    if (hoursRaw && toInt(hoursRaw) === null) missing.push('CH do componente válida');
    if (kindRaw && !kind) missing.push(`tipo válido (veio "${kindRaw}")`);
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    inputs.push(input);
  });
  return { set: 'matrizes', inputs, problems };
};

const parseProfessores: ParseRows<ProfessorInput> = (rows, map) => {
  const problems: string[] = []; const inputs: ProfessorInput[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    const input: ProfessorInput = {
      code: idOf(row, map, 'code'), name: cellOf(row, map, 'name'),
      degree: cellOf(row, map, 'degree'), regime: cellOf(row, map, 'regime'),
      coordination: cellOf(row, map, 'coordination'),
      email: cellOf(row, map, 'email'), phone: cellOf(row, map, 'phone'),
    };
    if (!input.name) { problems.push(missingProblem(line, ['nome'])); return; }
    // Nome repetido (com o mesmo código ou com códigos diferentes)
    // entra: o servidor marca nome_duplicado_cadastro e a promoção
    // NÃO une os cadastros em silêncio.
    inputs.push(input);
  });
  return { set: 'professores', inputs, problems };
};

const parseAlocacoes: ParseRows<AlocacaoInput> = (rows, map) => {
  const problems: string[] = []; const inputs: AlocacaoInput[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    const semesterRaw = cellOf(row, map, 'semester');
    const input: AlocacaoInput = {
      courseName: cellOf(row, map, 'courseName'),
      semester: parseSemester(semesterRaw),
      period: periodOf(cellOf(row, map, 'period')),
      classCode: cellOf(row, map, 'classCode'),
      disciplineCode: idOf(row, map, 'disciplineCode').toUpperCase(),
      disciplineName: cellOf(row, map, 'disciplineName'),
      teacherName: cellOf(row, map, 'teacherName'),
      teacherCode: idOf(row, map, 'teacherCode'),
    };
    // Identidade da alocação: curso + disciplina (nome) + professor
    // — é o que a Base Limpa e o Corpo Docente trazem. O CÓDIGO da
    // disciplina vazio entra: o servidor casa a disciplina pelo
    // NOME dentro do curso (matrizes publicadas, candidato único,
    // com desempate por período/turma da linha) e rotula a
    // pendência quando não casa ou empata (sem_casamento_por_nome
    // / nome_ambiguo_no_curso), em vez de a leitura descartar a
    // linha. Semestre vazio entra; duplicidade entra
    // (chave_repetida no servidor).
    const missing: string[] = [];
    if (!input.courseName) missing.push('curso');
    if (!input.disciplineName) missing.push('disciplina');
    if (!input.teacherName) missing.push('professor');
    if (semesterRaw && !input.semester) missing.push('ano/semestre válido (AAAA/S)');
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    inputs.push(input);
  });
  return { set: 'alocacoes', inputs, problems };
};

const FREQUENCIA_SITUATIONS = ['AP', 'RF', 'RN', 'TR', 'CU', 'DP', 'OU'];
const parseFrequencia: ParseRows<FrequenciaInput> = (rows, map) => {
  const problems: string[] = []; const inputs: FrequenciaInput[] = [];
  rows.forEach((row, i) => {
    const line = i + 2;
    const situationRaw = cellOf(row, map, 'situation').toUpperCase();
    const semesterRaw = cellOf(row, map, 'semester');
    const absencesRaw = cellOf(row, map, 'absences');
    const input: FrequenciaInput = {
      enrollment: idOf(row, map, 'enrollment'),
      courseName: cellOf(row, map, 'courseName'),
      disciplineCode: idOf(row, map, 'disciplineCode').toUpperCase(),
      disciplineName: cellOf(row, map, 'disciplineName'),
      classCode: cellOf(row, map, 'classCode'),
      teacherName: cellOf(row, map, 'teacherName'),
      semester: parseSemester(semesterRaw),
      absences: toInt(absencesRaw) ?? -1,
      lessonsTotal: toInt(cellOf(row, map, 'lessonsTotal')),
      av1: toNumber(cellOf(row, map, 'av1')), av2: toNumber(cellOf(row, map, 'av2')),
      ef: toNumber(cellOf(row, map, 'ef')), mf: toNumber(cellOf(row, map, 'mf')),
      situation: FREQUENCIA_SITUATIONS.includes(situationRaw) ? situationRaw : 'OU',
    };
    // Identidade é a matrícula. Curso/disciplina/semestre/faltas
    // vazios entram (pendência do servidor); duplicidade entra
    // (chave_repetida no servidor); valor presente fora do domínio
    // segue como problema.
    const missing: string[] = [];
    if (!input.enrollment) missing.push('matrícula');
    if (semesterRaw && !input.semester) missing.push('ano/semestre válido (AAAA/S)');
    if (absencesRaw && toInt(absencesRaw) === null) missing.push('faltas válidas');
    if (situationRaw && !FREQUENCIA_SITUATIONS.includes(situationRaw)) {
      missing.push(`situação válida (veio "${situationRaw}")`);
    }
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    inputs.push(input);
  });
  return { set: 'frequencia', inputs, problems };
};

const PARSERS: Record<PlanilhaSetKey, ParseRows<never>> = {
  cursos: parseCursos as ParseRows<never>,
  alunos: parseAlunos as ParseRows<never>,
  historicos: parseHistoricos as ParseRows<never>,
  matrizes: parseMatrizes as ParseRows<never>,
  professores: parseProfessores as ParseRows<never>,
  alocacoes: parseAlocacoes as ParseRows<never>,
  frequencia: parseFrequencia as ParseRows<never>,
};

export interface PlanilhaSheetInput {
  name: string;
  /** Linhas de dados (sem o cabeçalho); null quando a aba não foi lida. */
  rows: Row[] | null;
  /** Cabeçalhos da aba, quando a leitura os separou das linhas —
   * é o que permite validar uma aba só com cabeçalho (0 linhas). */
  header?: string[] | null;
  /** Motivo real da falha de leitura (ex.: teto de linhas), quando
   * a extração da aba lançou erro. */
  error?: string | null;
}

/**
 * Lê as abas já extraídas do XLSX e devolve os conjuntos do modelo
 * encontrados, com as linhas válidas e os problemas de cada um.
 * Aba com nome de conjunto mas sem as colunas obrigatórias vai para
 * `brokenSheets` — nunca é lida "mais ou menos". Aba cuja leitura
 * falhou vai para `brokenSheets` COM o motivo real. Aba só com o
 * cabeçalho e colunas válidas é um conjunto VAZIO (0 linhas), não
 * uma aba quebrada. Aba estranha ao modelo vai para `ignoredSheets`.
 */
export function parsePlanilhaSheets(sheets: PlanilhaSheetInput[]): ParsedPlanilhaFile {
  const out: ParsedPlanilhaFile = { ignoredSheets: [], brokenSheets: [] };
  const merge = (parsed: ParsedSet<never>) => {
    const bag = out as unknown as Record<PlanilhaSetKey, ParsedSet<never> | undefined>;
    const previous = bag[parsed.set];
    if (previous) {
      previous.inputs.push(...parsed.inputs);
      previous.problems.push(...parsed.problems);
    } else {
      bag[parsed.set] = parsed;
    }
  };
  for (const sheet of sheets) {
    const byName = detectSetBySheetName(sheet.name);
    if (sheet.error) {
      const set = byName ?? (sheet.header?.length ? detectSetByHeaderList(sheet.header) : null);
      if (set) out.brokenSheets.push({ sheet: sheet.name, set, reason: sheet.error });
      else out.ignoredSheets.push(sheet.name);
      continue;
    }
    if (!sheet.rows) {
      if (byName) out.brokenSheets.push({ sheet: sheet.name, set: byName });
      else out.ignoredSheets.push(sheet.name);
      continue;
    }
    if (!sheet.rows.length) {
      // Aba só com o cabeçalho: conjunto vazio quando as colunas são
      // as do modelo; sem cabeçalho conhecido, não é conjunto.
      const headers = sheet.header ?? [];
      const set = byName ?? (headers.length ? detectSetByHeaderList(headers) : null);
      if (!set) { out.ignoredSheets.push(sheet.name); continue; }
      if (!headers.length || !columnMapForHeaders(headers, SET_SPEC[set])) {
        out.brokenSheets.push({ sheet: sheet.name, set });
        continue;
      }
      merge({ set, inputs: [], problems: [] } as ParsedSet<never>);
      continue;
    }
    const set = byName ?? detectSetByHeaders(sheet.rows);
    if (!set) { out.ignoredSheets.push(sheet.name); continue; }
    const map = columnMap(sheet.rows, SET_SPEC[set]);
    if (!map) { out.brokenSheets.push({ sheet: sheet.name, set }); continue; }
    merge(PARSERS[set](sheet.rows, map) as ParsedSet<never>);
  }
  return out;
}

/** Nome do aluno por matrícula a partir da aba de alunos do mesmo
 * arquivo — a aba de frequência não traz nome, e o destino
 * (vertice_student_attendance_entries) exige o nome do aluno. */
export function studentNamesByEnrollment(parsed: ParsedPlanilhaFile): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of parsed.alunos?.inputs ?? []) out[a.enrollment] = a.name;
  return out;
}

/** Docentes no formato do módulo Professor × Turma, a partir da aba
 * de professores do mesmo arquivo (a promoção das alocações reusa
 * aquele importador, que faz o upsert e os códigos de cadastro). */
export function teachersForAllocations(parsed: ParsedPlanilhaFile):
  { name: string; email: string; coordination: string; codes: string[] }[] {
  return (parsed.professores?.inputs ?? []).map(p => ({
    name: p.name, email: p.email, coordination: p.coordination,
    codes: p.code ? [p.code] : [],
  }));
}

// ---------------------------------------------------------------------------
// Fatiamento da prévia/aplicação (migração 20261228120000)
// ---------------------------------------------------------------------------
/** Limiar e tamanho de fatia por VOLUME: conjuntos com mais de
 * 2.000 linhas têm prévia e aplicação executadas em fatias de até
 * 2.000 linhas. O gargalo é o caminho de produção (payload gigante
 * via PostgREST + instância compartilhada): a prévia inteira de
 * Históricos roda em 2,2 s na bancada e morre em produção. */
export const PLANILHA_CHUNK_SIZE = 2000;
/** Fatia da APLICAÇÃO dos conjuntos caros por linha: a promoção
 * de Alocações e Frequência chama os importadores de destino e
 * reagrega os desfechos por grupo — a aplicação de Alocações com
 * 634 linhas estourou o relógio de produção em 2026-12-28, com a
 * prévia passando folgada. Para esses conjuntos, a aplicação
 * fatia a partir de 200 linhas, em fatias de até 200. */
export const PLANILHA_APPLY_CHUNK_SIZE = 200;
const APPLY_CHUNK_SETS: PlanilhaSetKey[] = ['alocacoes', 'frequencia'];

export function planilhaChunkSize(set: PlanilhaSetKey, phase: 'preview' | 'apply'): number {
  return phase === 'apply' && APPLY_CHUNK_SETS.includes(set)
    ? PLANILHA_APPLY_CHUNK_SIZE : PLANILHA_CHUNK_SIZE;
}
export function planilhaNeedsChunks(set: PlanilhaSetKey, rows: number,
  phase: 'preview' | 'apply'): boolean {
  return rows > planilhaChunkSize(set, phase);
}

const normKeyText = (v: string): string => normName(v).replace(/ /g, '');
const fieldText = (row: unknown, key: string): string =>
  String((row as Record<string, unknown>)?.[key] ?? '');

/** Grupo de promoção da linha — a partição que a fatia NUNCA
 * divide, porque o servidor promove/substitui por grupo:
 * matrizes pela partição exata do groupKey do plano (curso
 * normalizado sem espaços + grade); alocações por curso
 * normalizado + semestre (o destino é upsert por código de
 * alocação — a fatia por grupo é coerência a mais); frequência
 * por curso normalizado + semestre + disciplina + turma +
 * professor (refina o groupKey do servidor, que usa o curso
 * resolvido). Conjuntos sem grupo devolvem null (fatia simples). */
export function planilhaGroupKey(set: PlanilhaSetKey, row: unknown): string | null {
  switch (set) {
    case 'matrizes':
      return `${normKeyText(fieldText(row, 'courseName'))}|${fieldText(row, 'grade').trim().toLowerCase()}`;
    case 'alocacoes':
      return `${normName(fieldText(row, 'courseName'))}|${fieldText(row, 'semester')}`;
    case 'frequencia':
      return [
        normKeyText(fieldText(row, 'courseName')), fieldText(row, 'semester'),
        fieldText(row, 'disciplineCode').trim().toUpperCase(),
        fieldText(row, 'classCode').trim().toUpperCase(),
        normKeyText(fieldText(row, 'teacherName')),
      ].join('|');
    default:
      return null;
  }
}

/** Fatia as linhas em chamadas de até `size`, sem dividir um
 * grupo entre fatias: os grupos (sequências de linhas com a
 * mesma chave de grupo) são empacotados inteiros — um grupo
 * entra na fatia corrente só se couber nela; um grupo maior que
 * a fatia vai sozinho numa fatia maior (grupos reais têm dezenas
 * de linhas). A ordem das linhas é preservada. */
export function slicePlanilhaRows<T>(set: PlanilhaSetKey, rows: readonly T[],
  size: number): T[][] {
  if (!rows.length) return [];
  if (planilhaGroupKey(set, rows[0]) === null) {
    const out: T[][] = [];
    for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
    return out;
  }
  const slices: T[][] = [];
  let current: T[] = [];
  let run: T[] = [];
  let runGroup: string | null = null;
  const flushRun = () => {
    if (!run.length) return;
    if (current.length && current.length + run.length > size) {
      slices.push(current);
      current = [];
    }
    current.push(...run);
    run = [];
  };
  for (const row of rows) {
    const group = planilhaGroupKey(set, row);
    if (run.length && group !== runGroup) flushRun();
    run.push(row);
    runGroup = group;
  }
  flushRun();
  if (current.length) slices.push(current);
  return slices;
}
