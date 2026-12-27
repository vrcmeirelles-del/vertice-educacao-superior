/**
 * Importação de planilhas (modelo IES) — parte pura e testável.
 *
 * O modelo (your_files/vertice-modelo-planilha-ies.xlsx) tem 7 abas de
 * dados: 1_Cursos, 2_Alunos, 3_Historicos, 4_Matrizes, 5_Professores,
 * 6_Alocacoes e 7_Frequencia. Os cabeçalhos do arquivo CONTÊM o "*"
 * das obrigatórias e dicas entre parênteses (ex.: "Curso*",
 * "Modalidade (Presencial/EAD/Semipresencial)*",
 * "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)"). O contrato primário é o
 * título exato; a leitura normaliza o cabeçalho (remove "*" e o sufixo
 * entre parênteses, trim, comparação insensível a caso e acentos) para
 * casar cada coluna com a sua especificação.
 *
 * Princípio (o mesmo dos demais importadores): a planilha é a fonte.
 * Linha incompleta, valor fora do domínio ou chave repetida dentro do
 * arquivo aparece como problema numerado; nada é completado, fundido
 * ou descartado em silêncio. O casamento com cursos e o destino de
 * cada conjunto são do servidor (RPC vertice_planilha_ies); aqui só
 * se lê e valida o arquivo.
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

/** Mapa coluna lógica → título real da linha, ou null quando alguma
 * coluna obrigatória não é encontrada. Prefixos mais específicos vêm
 * primeiro na especificação; cada título só serve a uma coluna. */
function columnMap(rows: Row[], spec: SetSpec): Map<string, string> | null {
  if (!rows.length) return null;
  const headers = Object.keys(rows[0]).map(h => ({ raw: h, norm: normalizeHeader(h) }));
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const c of spec.columns) {
    const hit = headers.find(h => !used.has(h.raw)
      && c.prefixes.some(p => h.norm === p || h.norm.startsWith(`${p} `)));
    if (hit) { map.set(c.key, hit.raw); used.add(hit.raw); }
    else if (c.required) return null;
  }
  return map;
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
  period: number; hours: number; kind: MatrizKind;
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
  /** Abas com nome de conjunto mas sem as colunas obrigatórias. */
  brokenSheets: { sheet: string; set: PlanilhaSetKey }[];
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
  const seenCode = new Set<string>(); const seenName = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    const input: CursoInput = {
      name: cellOf(row, map, 'name'), code: idOf(row, map, 'code'),
      modality: cellOf(row, map, 'modality'), shift: cellOf(row, map, 'shift'),
      degree: cellOf(row, map, 'degree'),
      totalHoursDeclared: toInt(cellOf(row, map, 'totalHoursDeclared')),
      currentGrade: cellOf(row, map, 'currentGrade'),
      referenceSemester: parseSemester(cellOf(row, map, 'referenceSemester')),
    };
    const missing: string[] = ([['curso', input.name], ['modalidade', input.modality]] as [string, string][])
      .filter(([, v]) => !v).map(([l]) => l);
    if (input.totalHoursDeclared === null || input.totalHoursDeclared <= 0) missing.push('CH total declarada');
    if (!input.referenceSemester) missing.push('semestre de referência (AAAA/S)');
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    if (input.code && seenCode.has(input.code)) {
      problems.push(`Linha ${line}: código de curso ${input.code} repetido.`); return;
    }
    const nameKey = normName(input.name);
    if (seenName.has(nameKey)) {
      problems.push(`Linha ${line}: curso ${input.name} repetido.`); return;
    }
    if (input.code) seenCode.add(input.code);
    seenName.add(nameKey);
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
  const seen = new Set<string>();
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
    const missing: string[] = ([['matrícula', input.enrollment], ['nome', input.name], ['curso', input.courseName]] as [string, string][])
      .filter(([, v]) => !v).map(([l]) => l);
    if (!ALUNO_STATUS[normName(statusRaw)]) missing.push(`status válido (veio "${statusRaw || 'vazio'}")`);
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    if (seen.has(input.enrollment)) {
      problems.push(`Linha ${line}: matrícula ${input.enrollment} repetida.`); return;
    }
    seen.add(input.enrollment);
    inputs.push(input);
  });
  return { set: 'alunos', inputs, problems };
};

const HISTORICO_SITUATIONS = ['AP', 'RN', 'RF', 'AD', 'AF', 'AC', 'EQ', 'TR', 'CU'];
const parseHistoricos: ParseRows<HistoricoInput> = (rows, map) => {
  const problems: string[] = []; const inputs: HistoricoInput[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    const situation = cellOf(row, map, 'situation').toUpperCase();
    const input: HistoricoInput = {
      enrollment: idOf(row, map, 'enrollment'),
      disciplineCode: idOf(row, map, 'disciplineCode').toUpperCase(),
      disciplineName: cellOf(row, map, 'disciplineName'),
      hours: toInt(cellOf(row, map, 'hours')) ?? -1,
      period: periodOf(cellOf(row, map, 'period')),
      semester: parseSemester(cellOf(row, map, 'semester')),
      grade: toNumber(cellOf(row, map, 'grade')),
      absences: toInt(cellOf(row, map, 'absences')),
      situation,
    };
    const missing: string[] = ([['matrícula', input.enrollment], ['código da disciplina', input.disciplineCode],
      ['nome da disciplina', input.disciplineName]] as [string, string][])
      .filter(([, v]) => !v).map(([l]) => l);
    if (input.hours < 0) missing.push('CH cursada');
    if (!input.semester) missing.push('ano/semestre cursado (AAAA/S)');
    if (!HISTORICO_SITUATIONS.includes(situation)) missing.push(`situação válida (veio "${situation || 'vazia'}")`);
    if (input.grade !== null && (input.grade < 0 || input.grade > 10)) missing.push('nota/MF entre 0 e 10');
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    const key = `${input.enrollment}|${input.disciplineCode}|${input.semester}`;
    if (seen.has(key)) {
      problems.push(`Linha ${line}: disciplina ${input.disciplineCode} da matrícula ${input.enrollment} repetida no semestre ${input.semester}.`); return;
    }
    seen.add(key);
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
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    const kindRaw = cellOf(row, map, 'kind');
    const kind = KIND_BY_LABEL[normName(kindRaw)];
    const input: MatrizComponentInput = {
      courseName: cellOf(row, map, 'courseName'), grade: cellOf(row, map, 'grade'),
      code: idOf(row, map, 'code').toUpperCase(), name: cellOf(row, map, 'name'),
      period: periodOf(cellOf(row, map, 'period')) ?? -1,
      hours: toInt(cellOf(row, map, 'hours')) ?? -1,
      kind: kind ?? 'obrigatoria',
    };
    const missing: string[] = ([['curso', input.courseName], ['grade', input.grade],
      ['código do componente', input.code], ['nome do componente', input.name]] as [string, string][])
      .filter(([, v]) => !v).map(([l]) => l);
    if (input.period < 0) missing.push('período na grade (1 a 12)');
    if (input.hours < 0) missing.push('CH do componente');
    if (!kind) missing.push(`tipo válido (veio "${kindRaw}")`);
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    const key = `${normName(input.courseName)}|${normName(input.grade)}|${input.code}`;
    if (seen.has(key)) {
      problems.push(`Linha ${line}: componente ${input.code} repetido na grade ${input.grade} de ${input.courseName}.`); return;
    }
    seen.add(key);
    inputs.push(input);
  });
  return { set: 'matrizes', inputs, problems };
};

const parseProfessores: ParseRows<ProfessorInput> = (rows, map) => {
  const problems: string[] = []; const inputs: ProfessorInput[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    const input: ProfessorInput = {
      code: idOf(row, map, 'code'), name: cellOf(row, map, 'name'),
      degree: cellOf(row, map, 'degree'), regime: cellOf(row, map, 'regime'),
      coordination: cellOf(row, map, 'coordination'),
      email: cellOf(row, map, 'email'), phone: cellOf(row, map, 'phone'),
    };
    if (!input.name) { problems.push(missingProblem(line, ['nome'])); return; }
    const key = normName(input.name);
    if (seen.has(key)) {
      problems.push(`Linha ${line}: professor ${input.name} repetido.`); return;
    }
    seen.add(key);
    inputs.push(input);
  });
  return { set: 'professores', inputs, problems };
};

const parseAlocacoes: ParseRows<AlocacaoInput> = (rows, map) => {
  const problems: string[] = []; const inputs: AlocacaoInput[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    const input: AlocacaoInput = {
      courseName: cellOf(row, map, 'courseName'),
      semester: parseSemester(cellOf(row, map, 'semester')),
      period: periodOf(cellOf(row, map, 'period')),
      classCode: cellOf(row, map, 'classCode'),
      disciplineCode: idOf(row, map, 'disciplineCode').toUpperCase(),
      disciplineName: cellOf(row, map, 'disciplineName'),
      teacherName: cellOf(row, map, 'teacherName'),
      teacherCode: idOf(row, map, 'teacherCode'),
    };
    const missing: string[] = ([['curso', input.courseName], ['código da disciplina', input.disciplineCode],
      ['disciplina', input.disciplineName], ['professor', input.teacherName]] as [string, string][])
      .filter(([, v]) => !v).map(([l]) => l);
    if (!input.semester) missing.push('ano/semestre (AAAA/S)');
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    const key = [normName(input.courseName), input.semester, normName(input.classCode),
      input.disciplineCode, normName(input.teacherName)].join('|');
    if (seen.has(key)) {
      problems.push(`Linha ${line}: alocação repetida (${input.disciplineCode} · ${input.teacherName} · ${input.semester}).`); return;
    }
    seen.add(key);
    inputs.push(input);
  });
  return { set: 'alocacoes', inputs, problems };
};

const FREQUENCIA_SITUATIONS = ['AP', 'RF', 'RN', 'TR', 'CU', 'DP', 'OU'];
const parseFrequencia: ParseRows<FrequenciaInput> = (rows, map) => {
  const problems: string[] = []; const inputs: FrequenciaInput[] = [];
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const line = i + 2;
    const situationRaw = cellOf(row, map, 'situation').toUpperCase();
    const input: FrequenciaInput = {
      enrollment: idOf(row, map, 'enrollment'),
      courseName: cellOf(row, map, 'courseName'),
      disciplineCode: idOf(row, map, 'disciplineCode').toUpperCase(),
      disciplineName: cellOf(row, map, 'disciplineName'),
      classCode: cellOf(row, map, 'classCode'),
      teacherName: cellOf(row, map, 'teacherName'),
      semester: parseSemester(cellOf(row, map, 'semester')),
      absences: toInt(cellOf(row, map, 'absences')) ?? -1,
      lessonsTotal: toInt(cellOf(row, map, 'lessonsTotal')),
      av1: toNumber(cellOf(row, map, 'av1')), av2: toNumber(cellOf(row, map, 'av2')),
      ef: toNumber(cellOf(row, map, 'ef')), mf: toNumber(cellOf(row, map, 'mf')),
      situation: FREQUENCIA_SITUATIONS.includes(situationRaw) ? situationRaw : 'OU',
    };
    const missing: string[] = ([['matrícula', input.enrollment], ['curso', input.courseName],
      ['código da disciplina', input.disciplineCode]] as [string, string][])
      .filter(([, v]) => !v).map(([l]) => l);
    if (!input.semester) missing.push('ano/semestre (AAAA/S)');
    if (input.absences < 0) missing.push('faltas');
    if (situationRaw && !FREQUENCIA_SITUATIONS.includes(situationRaw)) {
      missing.push(`situação válida (veio "${situationRaw}")`);
    }
    if (missing.length) { problems.push(missingProblem(line, missing)); return; }
    const key = [input.enrollment, normName(input.courseName), input.disciplineCode, input.semester].join('|');
    if (seen.has(key)) {
      problems.push(`Linha ${line}: frequência da matrícula ${input.enrollment} em ${input.disciplineCode} repetida no semestre ${input.semester}.`); return;
    }
    seen.add(key);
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

/**
 * Lê as abas já extraídas do XLSX (nome + linhas) e devolve os
 * conjuntos do modelo encontrados, com as linhas válidas e os
 * problemas de cada um. Aba com nome de conjunto mas sem as colunas
 * obrigatórias vai para `brokenSheets` — nunca é lida "mais ou
 * menos". Aba estranha ao modelo vai para `ignoredSheets`.
 */
export function parsePlanilhaSheets(
  sheets: { name: string; rows: Row[] | null }[],
): ParsedPlanilhaFile {
  const out: ParsedPlanilhaFile = { ignoredSheets: [], brokenSheets: [] };
  for (const sheet of sheets) {
    const byName = detectSetBySheetName(sheet.name);
    if (!sheet.rows) {
      if (byName) out.brokenSheets.push({ sheet: sheet.name, set: byName });
      else out.ignoredSheets.push(sheet.name);
      continue;
    }
    const set = byName ?? detectSetByHeaders(sheet.rows);
    if (!set) { out.ignoredSheets.push(sheet.name); continue; }
    const map = columnMap(sheet.rows, SET_SPEC[set]);
    if (!map) { out.brokenSheets.push({ sheet: sheet.name, set }); continue; }
    const parsed = PARSERS[set](sheet.rows, map) as ParsedSet<never>;
    const bag = out as unknown as Record<PlanilhaSetKey, ParsedSet<never> | undefined>;
    const previous = bag[set];
    if (previous) {
      previous.inputs.push(...parsed.inputs);
      previous.problems.push(...parsed.problems);
    } else {
      bag[set] = parsed;
    }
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
