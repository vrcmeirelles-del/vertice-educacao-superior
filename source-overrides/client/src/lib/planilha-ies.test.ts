import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  detectSetByHeaders, detectSetBySheetName, normalizeHeader, parsePlanilhaSheets,
  parseSemester, planilhaChunkSize, planilhaGroupKey, planilhaNeedsChunks,
  slicePlanilhaRows, studentNamesByEnrollment, teachersForAllocations,
  type PlanilhaSetKey,
} from './planilha-ies';
import { buildSetPayload, chunkPayload } from './planilha-ies-api';
import { MODEL_SHEETS } from './planilha-ies.fixture';
import { REAL_SAMPLE_SHEETS } from './planilha-ies-real.fixture';

/** Linha no formato de readXlsxRows: chaves são os cabeçalhos EXATOS
 * do modelo (fixture gerada do .xlsx real). */
const mk = (sheet: string, values: Record<string, unknown> = {}) => {
  const row: Record<string, unknown> = {};
  for (const h of MODEL_SHEETS[sheet]) row[h] = '';
  return { ...row, ...values };
};

describe('normalizeHeader', () => {
  it('remove o "*" das obrigatórias e o sufixo entre parênteses', () => {
    expect(normalizeHeader('Curso*')).toBe('curso');
    expect(normalizeHeader('Modalidade (Presencial/EAD/Semipresencial)*')).toBe('modalidade');
    expect(normalizeHeader('Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)')).toBe('situacao');
    expect(normalizeHeader('CH total declarada do curso*')).toBe('ch total declarada do curso');
    expect(normalizeHeader('E-mail')).toBe('e mail');
    expect(normalizeHeader('Nota/MF')).toBe('nota mf');
  });
  it('aceita o título já limpo (contrato primário sem enfeite)', () => {
    expect(normalizeHeader('  código do componente ')).toBe('codigo do componente');
  });
});

describe('detecção de conjunto', () => {
  it('pelo nome exato da aba do modelo', () => {
    expect(detectSetBySheetName('1_Cursos')).toBe('cursos');
    expect(detectSetBySheetName('2_Alunos')).toBe('alunos');
    expect(detectSetBySheetName('3_Historicos')).toBe('historicos');
    expect(detectSetBySheetName('4_Matrizes')).toBe('matrizes');
    expect(detectSetBySheetName('5_Professores')).toBe('professores');
    expect(detectSetBySheetName('6_Alocacoes')).toBe('alocacoes');
    expect(detectSetBySheetName('7_Frequencia')).toBe('frequencia');
    expect(detectSetBySheetName('LEIA-ME')).toBeNull();
  });
  it('pelos cabeçalhos, com os cabeçalhos reais do modelo', () => {
    for (const [sheet, expected] of [
      ['1_Cursos', 'cursos'], ['2_Alunos', 'alunos'], ['3_Historicos', 'historicos'],
      ['4_Matrizes', 'matrizes'], ['5_Professores', 'professores'],
      ['6_Alocacoes', 'alocacoes'], ['7_Frequencia', 'frequencia'],
    ] as const) {
      expect(detectSetByHeaders([mk(sheet)])).toBe(expected);
    }
  });
  it('frequência não é confundida com alocações (matrícula e faltas decidem)', () => {
    expect(detectSetByHeaders([mk('7_Frequencia')])).toBe('frequencia');
    expect(detectSetByHeaders([mk('6_Alocacoes')])).toBe('alocacoes');
  });
  it('aba de texto livre não é conjunto nenhum', () => {
    expect(detectSetByHeaders([{ 'MODELO DE DADOS — VÉRTICE EDUCAÇÃO SUPERIOR': 'x' }])).toBeNull();
  });
});

describe('parseSemester', () => {
  it('normaliza AAAA/0S e rejeita o resto', () => {
    expect(parseSemester('2026/2')).toBe('2026/2');
    expect(parseSemester('2026/02')).toBe('2026/2');
    expect(parseSemester('2026-2')).toBe('');
    expect(parseSemester('26/2')).toBe('');
    expect(parseSemester('')).toBe('');
  });
});

describe('parsePlanilhaSheets', () => {
  it('lê os sete conjuntos com os cabeçalhos reais e normaliza os valores', () => {
    const parsed = parsePlanilhaSheets([
      { name: 'LEIA-ME', rows: null },
      { name: '1_Cursos', rows: [mk('1_Cursos', {
        'Curso*': 'DIREITO', 'Código do curso no sistema': '46',
        'Modalidade (Presencial/EAD/Semipresencial)*': 'Presencial',
        'CH total declarada do curso*': '4200', 'Grade vigente': 'G01',
        'Semestre de referência*': '2026/02' })] },
      { name: '2_Alunos', rows: [mk('2_Alunos', {
        'Matrícula*': '00102439', 'Nome completo*': 'ALUNO TESTE', 'Curso*': 'DIREITO',
        'Status (Matriculado/Trancado/Cancelado/Formado)*': 'Matriculado' })] },
      { name: '3_Historicos', rows: [mk('3_Historicos', {
        'Matrícula*': '00102439', 'Código da disciplina cursada*': 'dir15',
        'Nome da disciplina*': 'TEORIA DO CRIME', 'CH cursada*': '80',
        'Ano/semestre cursado*': '2026/1', 'Nota/MF': '7,5', 'Faltas': '4',
        'Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)': 'AP' })] },
      { name: '4_Matrizes', rows: [mk('4_Matrizes', {
        'Curso*': 'DIREITO', 'Grade*': 'G01', 'Código do componente*': 'DIR15',
        'Nome do componente*': 'TEORIA DO CRIME', 'Período na grade*': '3',
        'CH do componente*': '80', 'Tipo (Obrigatória/Optativa/AC/Estágio/TCC)': 'AC' })] },
      { name: '5_Professores', rows: [mk('5_Professores', {
        'Código do professor': '42926', 'Nome completo*': 'DOCENTE TESTE',
        'E-mail': 'docente@exemplo.test' })] },
      { name: '6_Alocacoes', rows: [mk('6_Alocacoes', {
        'Curso*': 'DIREITO', 'Ano/semestre*': '2026/2', 'Código da disciplina*': 'DIR15',
        'Disciplina*': 'TEORIA DO CRIME', 'Professor*': 'DOCENTE TESTE' })] },
      { name: '7_Frequencia', rows: [mk('7_Frequencia', {
        'Matrícula*': '00102439', 'Curso*': 'DIREITO', 'Código da disciplina*': 'DIR15',
        'Ano/semestre*': '2026/2', 'Faltas*': '4', 'Aulas dadas': '40', 'MF': '7,5',
        'Situação (AP/RF/TR)': 'AP' })] },
    ]);
    expect(parsed.ignoredSheets).toEqual(['LEIA-ME']);
    expect(parsed.brokenSheets).toEqual([]);
    expect(parsed.cursos?.problems).toEqual([]);
    expect(parsed.cursos?.inputs[0]).toMatchObject({
      name: 'DIREITO', code: '46', totalHoursDeclared: 4200, referenceSemester: '2026/2' });
    // Matrícula como texto, zeros à esquerda preservados.
    expect(parsed.alunos?.inputs[0].enrollment).toBe('00102439');
    expect(parsed.alunos?.inputs[0].status).toBe('matriculado');
    expect(parsed.historicos?.inputs[0]).toMatchObject({
      disciplineCode: 'DIR15', grade: 7.5, absences: 4, situation: 'AP' });
    expect(parsed.matrizes?.inputs[0].kind).toBe('atividades_complementares');
    expect(parsed.alocacoes?.inputs[0]).toMatchObject({ semester: '2026/2', disciplineCode: 'DIR15' });
    expect(parsed.frequencia?.inputs[0]).toMatchObject({ absences: 4, lessonsTotal: 40, mf: 7.5 });
    expect(studentNamesByEnrollment(parsed)).toEqual({ '00102439': 'ALUNO TESTE' });
    expect(teachersForAllocations(parsed)).toEqual([
      { name: 'DOCENTE TESTE', email: 'docente@exemplo.test', coordination: '', codes: ['42926'] }]);
  });

  it('valor fora do domínio vira problema; duplicidade e obrigatório vazio entram (pendência é do servidor)', () => {
    const parsed = parsePlanilhaSheets([
      { name: '2_Alunos', rows: [
        mk('2_Alunos', { 'Matrícula*': '1', 'Nome completo*': 'A', 'Curso*': 'DIREITO',
          'Status (Matriculado/Trancado/Cancelado/Formado)*': 'Matriculado' }),
        mk('2_Alunos', { 'Matrícula*': '1', 'Nome completo*': 'B', 'Curso*': 'DIREITO',
          'Status (Matriculado/Trancado/Cancelado/Formado)*': 'Matriculado' }),
        mk('2_Alunos', { 'Matrícula*': '2', 'Nome completo*': '', 'Curso*': 'DIREITO',
          'Status (Matriculado/Trancado/Cancelado/Formado)*': 'Evadido' }),
      ] },
      { name: '3_Historicos', rows: [
        mk('3_Historicos', { 'Matrícula*': '1', 'Código da disciplina cursada*': 'X1',
          'Nome da disciplina*': 'D', 'CH cursada*': '80', 'Ano/semestre cursado*': '2026/3',
          'Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)': 'ZZ' }),
      ] },
      { name: '4_Matrizes', rows: [
        mk('4_Matrizes', { 'Curso*': 'DIREITO', 'Grade*': 'G01', 'Código do componente*': 'DIR15',
          'Nome do componente*': 'D', 'Período na grade*': '3', 'CH do componente*': '80' }),
        mk('4_Matrizes', { 'Curso*': 'DIREITO', 'Grade*': 'G01', 'Código do componente*': 'DIR15',
          'Nome do componente*': 'D', 'Período na grade*': '3', 'CH do componente*': '80' }),
      ] },
    ]);
    // Matrícula repetida entra (o servidor marca chave_repetida);
    // status fora do domínio segue como problema de leitura.
    expect(parsed.alunos?.inputs).toHaveLength(2);
    expect(parsed.alunos?.problems).toEqual([
      'Linha 4: falta status válido (veio "Evadido").',
    ]);
    expect(parsed.historicos?.inputs).toHaveLength(0);
    expect(parsed.historicos?.problems[0]).toContain('ano/semestre cursado');
    expect(parsed.historicos?.problems[0]).toContain('situação válida');
    // Código repetido na mesma grade entra (codigo_repetido_na_grade
    // é pendência do servidor, não problema de leitura).
    expect(parsed.matrizes?.inputs).toHaveLength(2);
    expect(parsed.matrizes?.problems).toEqual([]);
  });

  it('aba com nome de conjunto mas sem as colunas obrigatórias é recusada, não lida pela metade', () => {
    const parsed = parsePlanilhaSheets([
      { name: '2_Alunos', rows: [{ Nome: 'A', Curso: 'DIREITO' }] },
    ]);
    expect(parsed.alunos).toBeUndefined();
    expect(parsed.brokenSheets).toEqual([{ sheet: '2_Alunos', set: 'alunos' }]);
  });
});

describe('regra de pendência (decisão do Virgilio, 2026-12-27)', () => {
  it('cursos: CH declarada em branco entra — a pendência ch_declarada_ausente é do servidor', () => {
    const parsed = parsePlanilhaSheets([
      { name: '1_Cursos', rows: [mk('1_Cursos', {
        'Curso*': 'DIREITO', 'Código do curso no sistema': '46',
        'Modalidade (Presencial/EAD/Semipresencial)*': 'Presencial',
        'Semestre de referência*': '2026/2' })] },
    ]);
    expect(parsed.cursos?.problems).toEqual([]);
    expect(parsed.cursos?.inputs).toHaveLength(1);
    expect(parsed.cursos?.inputs[0].totalHoursDeclared).toBeNull();
  });

  it('cursos: duplicidade de nome/código entra; curso sem nome é problema de identidade', () => {
    const parsed = parsePlanilhaSheets([
      { name: '1_Cursos', rows: [
        mk('1_Cursos', { 'Curso*': 'DIREITO',
          'Modalidade (Presencial/EAD/Semipresencial)*': 'Presencial',
          'CH total declarada do curso*': '4200', 'Semestre de referência*': '2026/2' }),
        mk('1_Cursos', { 'Curso*': 'DIREITO',
          'Modalidade (Presencial/EAD/Semipresencial)*': 'Presencial',
          'CH total declarada do curso*': '4200', 'Semestre de referência*': '2026/2' }),
        mk('1_Cursos', { 'Curso*': '',
          'Modalidade (Presencial/EAD/Semipresencial)*': 'Presencial',
          'CH total declarada do curso*': '4200', 'Semestre de referência*': '2026/2' }),
      ] },
    ]);
    expect(parsed.cursos?.inputs).toHaveLength(2);
    expect(parsed.cursos?.problems).toEqual(['Linha 4: falta curso.']);
  });

  it('matrizes: optativa sem período entra com period null (pendência periodo_ausente_optativa é do servidor)', () => {
    const parsed = parsePlanilhaSheets([
      { name: '4_Matrizes', rows: [mk('4_Matrizes', {
        'Curso*': 'DIREITO', 'Grade*': 'G01', 'Código do componente*': 'DIR90',
        'Nome do componente*': 'TÓPICOS ESPECIAIS', 'CH do componente*': '40',
        'Tipo (Obrigatória/Optativa/AC/Estágio/TCC)': 'Optativa' })] },
    ]);
    expect(parsed.matrizes?.problems).toEqual([]);
    expect(parsed.matrizes?.inputs).toHaveLength(1);
    expect(parsed.matrizes?.inputs[0]).toMatchObject({ code: 'DIR90', kind: 'optativa', period: null });
  });

  it('matrizes: sem curso/grade/código não há identidade — problema de leitura', () => {
    const parsed = parsePlanilhaSheets([
      { name: '4_Matrizes', rows: [mk('4_Matrizes', {
        'Curso*': 'DIREITO', 'Grade*': 'G01',
        'Nome do componente*': 'D', 'Período na grade*': '3', 'CH do componente*': '80' })] },
    ]);
    expect(parsed.matrizes?.inputs).toHaveLength(0);
    expect(parsed.matrizes?.problems).toEqual(['Linha 2: falta código do componente.']);
  });

  it('professores: nome repetido com códigos diferentes entra — cadastros não são unidos na leitura', () => {
    const parsed = parsePlanilhaSheets([
      { name: '5_Professores', rows: [
        mk('5_Professores', { 'Código do professor': '111', 'Nome completo*': 'DOCENTE REPETIDO' }),
        mk('5_Professores', { 'Código do professor': '222', 'Nome completo*': 'DOCENTE REPETIDO' }),
      ] },
    ]);
    expect(parsed.professores?.problems).toEqual([]);
    expect(parsed.professores?.inputs.map(p => p.code)).toEqual(['111', '222']);
  });

  it('históricos: situação OU é válida (código que o leitor da Vértice grava para TR/PF/CA/TI/TF da fonte)', () => {
    const parsed = parsePlanilhaSheets([
      { name: '3_Historicos', rows: [mk('3_Historicos', {
        'Matrícula*': '00102439', 'Código da disciplina cursada*': 'DIR15',
        'Nome da disciplina*': 'TEORIA DO CRIME', 'CH cursada*': '80',
        'Ano/semestre cursado*': '2025/2',
        'Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)': 'OU' })] },
    ]);
    expect(parsed.historicos?.problems).toEqual([]);
    expect(parsed.historicos?.inputs).toHaveLength(1);
    expect(parsed.historicos?.inputs[0].situation).toBe('OU');
  });

  it('históricos: matrícula presente com código/semestre/situação vazios entra (a decisão é do servidor)', () => {
    const parsed = parsePlanilhaSheets([
      { name: '3_Historicos', rows: [mk('3_Historicos', { 'Matrícula*': '00102439' })] },
    ]);
    expect(parsed.historicos?.problems).toEqual([]);
    expect(parsed.historicos?.inputs).toHaveLength(1);
  });

  it('alocações: sem o código da disciplina (mas com o nome) entra — a pendência é do servidor', () => {
    const parsed = parsePlanilhaSheets([
      { name: '6_Alocacoes', rows: [mk('6_Alocacoes', {
        'Curso*': 'DIREITO', 'Ano/semestre*': '2026/2',
        'Disciplina*': 'TEORIA DO CRIME', 'Professor*': 'DOCENTE TESTE' })] },
    ]);
    expect(parsed.alocacoes?.problems).toEqual([]);
    expect(parsed.alocacoes?.inputs).toHaveLength(1);
    expect(parsed.alocacoes?.inputs[0].disciplineCode).toBe('');
  });

  it('identidade continua exigida: aluno e histórico sem matrícula, alocação sem professor são problema', () => {
    const parsed = parsePlanilhaSheets([
      { name: '2_Alunos', rows: [mk('2_Alunos', {
        'Nome completo*': 'A', 'Curso*': 'DIREITO',
        'Status (Matriculado/Trancado/Cancelado/Formado)*': 'Matriculado' })] },
      { name: '3_Historicos', rows: [mk('3_Historicos', {
        'Código da disciplina cursada*': 'X1', 'Nome da disciplina*': 'D',
        'CH cursada*': '80', 'Ano/semestre cursado*': '2026/1',
        'Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)': 'AP' })] },
      { name: '6_Alocacoes', rows: [mk('6_Alocacoes', {
        'Curso*': 'DIREITO', 'Ano/semestre*': '2026/2', 'Código da disciplina*': 'DIR15',
        'Disciplina*': 'TEORIA DO CRIME' })] },
    ]);
    expect(parsed.alunos?.inputs).toHaveLength(0);
    expect(parsed.alunos?.problems[0]).toContain('matrícula');
    expect(parsed.historicos?.inputs).toHaveLength(0);
    expect(parsed.historicos?.problems[0]).toContain('matrícula');
    expect(parsed.alocacoes?.inputs).toHaveLength(0);
    expect(parsed.alocacoes?.problems[0]).toContain('professor');
  });
});

describe('abas vazias e falhas de leitura', () => {
  it('aba só com o cabeçalho é conjunto VAZIO (0 linhas), não aba quebrada', () => {
    const parsed = parsePlanilhaSheets([
      { name: '7_Frequencia', rows: [], header: MODEL_SHEETS['7_Frequencia'] },
    ]);
    expect(parsed.brokenSheets).toEqual([]);
    expect(parsed.frequencia).toBeDefined();
    expect(parsed.frequencia?.inputs).toEqual([]);
    expect(parsed.frequencia?.problems).toEqual([]);
  });

  it('aba só com o cabeçalho mas com colunas fora do modelo é recusada', () => {
    const parsed = parsePlanilhaSheets([
      { name: '2_Alunos', rows: [], header: ['Foo', 'Bar'] },
    ]);
    expect(parsed.alunos).toBeUndefined();
    expect(parsed.brokenSheets).toEqual([{ sheet: '2_Alunos', set: 'alunos' }]);
  });

  it('falha de leitura carrega o motivo real (teto de linhas), nunca "faltam colunas"', () => {
    const parsed = parsePlanilhaSheets([
      { name: '3_Historicos', rows: null,
        error: 'XLSX contém mais de 200.000 registros; gere um recorte menor.' },
    ]);
    expect(parsed.historicos).toBeUndefined();
    expect(parsed.brokenSheets).toEqual([{
      sheet: '3_Historicos', set: 'historicos',
      reason: expect.stringContaining('200.000'),
    }]);
  });
});

describe('fatiamento (migração 20261228120000)', () => {
  it('gatilhos: volume fatia prévia e aplicação; alocações/frequência fatiam a aplicação por custo', () => {
    expect(planilhaChunkSize('historicos', 'preview')).toBe(2000);
    expect(planilhaChunkSize('historicos', 'apply')).toBe(2000);
    expect(planilhaChunkSize('alocacoes', 'preview')).toBe(2000);
    expect(planilhaChunkSize('alocacoes', 'apply')).toBe(200);
    expect(planilhaChunkSize('frequencia', 'apply')).toBe(200);
    expect(planilhaChunkSize('professores', 'apply')).toBe(2000);
    expect(planilhaNeedsChunks('historicos', 2000, 'preview')).toBe(false);
    expect(planilhaNeedsChunks('historicos', 2001, 'preview')).toBe(true);
    expect(planilhaNeedsChunks('alocacoes', 634, 'preview')).toBe(false);
    expect(planilhaNeedsChunks('alocacoes', 634, 'apply')).toBe(true);
    expect(planilhaNeedsChunks('alocacoes', 200, 'apply')).toBe(false);
    expect(planilhaNeedsChunks('professores', 775, 'apply')).toBe(false);
  });

  it('conjuntos sem grupo: fatias simples de até o tamanho, ordem preservada', () => {
    const rows = Array.from({ length: 4500 }, (_, n) => ({ enrollment: String(n) }));
    const slices = slicePlanilhaRows('historicos', rows, 2000);
    expect(slices.map(s => s.length)).toEqual([2000, 2000, 500]);
    expect(slices.flat()).toEqual(rows);
    expect(slicePlanilhaRows('historicos', [], 2000)).toEqual([]);
  });

  it('matrizes: a fatia nunca divide um grupo (curso + grade)', () => {
    const mkRow = (grade: string, code: string) => ({
      courseName: 'Direito', grade, code, name: code, period: 1, hours: 40, kind: 'obrigatoria',
    });
    const rows = [
      ...Array.from({ length: 1500 }, (_, n) => mkRow('G02', `A${n}`)),
      ...Array.from({ length: 700 }, (_, n) => mkRow('G03', `B${n}`)),
    ];
    const slices = slicePlanilhaRows('matrizes', rows, 2000);
    // 2.200 linhas caberiam em [2000, 200], mas o grupo G02 fecha
    // a primeira fatia com 1.500 e a G03 vai inteira na segunda.
    expect(slices.map(s => s.length)).toEqual([1500, 700]);
    expect(slices.flat()).toEqual(rows);
  });

  it('matrizes: grupo maior que a fatia vai sozinho numa fatia maior', () => {
    const rows = Array.from({ length: 2500 }, (_, n) => ({
      courseName: 'Direito', grade: 'G02', code: `A${n}`, name: `A${n}`,
      period: 1, hours: 40, kind: 'obrigatoria',
    }));
    const slices = slicePlanilhaRows('matrizes', rows, 2000);
    expect(slices.map(s => s.length)).toEqual([2500]);
  });

  it('frequência: grupos por disciplina/turma/professor não se dividem', () => {
    const mkRow = (disciplineCode: string, enrollment: string) => ({
      enrollment, courseName: 'Direito', disciplineCode, disciplineName: disciplineCode,
      classCode: 'DIR-1A', teacherName: 'Docente', semester: '2026/2', absences: 0,
      lessonsTotal: 40, av1: null, av2: null, ef: null, mf: null, situation: 'AP',
    });
    const rows = [
      ...Array.from({ length: 150 }, (_, n) => mkRow('DIR1', `E${n}`)),
      ...Array.from({ length: 150 }, (_, n) => mkRow('DIR2', `F${n}`)),
    ];
    const slices = slicePlanilhaRows('frequencia', rows, 200);
    expect(slices.map(s => s.length)).toEqual([150, 150]);
    expect(planilhaGroupKey('frequencia', rows[0])).not.toBe(planilhaGroupKey('frequencia', rows[150]));
    expect(planilhaGroupKey('historicos', rows[0])).toBeNull();
  });

  it('alocações: grupo é curso + semestre', () => {
    const a = { courseName: 'Direito', semester: '2026/2' };
    const b = { courseName: 'Direito', semester: '2026/1' };
    expect(planilhaGroupKey('alocacoes', a)).toBe(planilhaGroupKey('alocacoes', { ...a }));
    expect(planilhaGroupKey('alocacoes', a)).not.toBe(planilhaGroupKey('alocacoes', b));
  });
});

describe('amostra real do arquivo (UNITOP, 2026-12-27)', () => {
  // A forma que escondeu o defeito da corretiva 20261228180000:
  // TODAS as linhas sintéticas dos testes antigos traziam
  // semestre preenchido; o arquivo real o traz vazio em 100%
  // das linhas de históricos (o hisd não declara semestre por
  // disciplina e projetar é proibido). Estes testes prendem a
  // forma real: a leitura a encaminha inteira, e os payloads
  // montados pelo cliente são EXATAMENTE os do fixture que a
  // suíte SQL consome (supabase/tests/fixtures/
  // planilha_ies_payload_real.json, gerado por
  // scripts/gerar-fixture-planilha-ies-real.test.ts).
  const parsed = parsePlanilhaSheets(REAL_SAMPLE_SHEETS);

  it('históricos reais: semestre vazio em 100% das linhas, e todas entram', () => {
    expect(parsed.historicos?.problems).toEqual([]);
    expect(parsed.historicos?.inputs).toHaveLength(73);
    expect(parsed.historicos?.inputs.every(h => h.semester === '')).toBe(true);
    expect(parsed.historicos?.inputs.some(h => h.situation === 'OU')).toBe(true);
  });

  it('demais conjuntos reais leem sem problemas', () => {
    expect(parsed.cursos?.problems).toEqual([]);
    expect(parsed.alunos?.problems).toEqual([]);
    expect(parsed.matrizes?.problems).toEqual([]);
    expect(parsed.alocacoes?.problems).toEqual([]);
    expect(parsed.alocacoes?.inputs.every(a => a.disciplineCode === '')).toBe(true);
  });

  it('payloads do cliente conferem com o fixture da suíte SQL', () => {
    const fixture = JSON.parse(readFileSync(
      new URL('../../../../supabase/tests/fixtures/planilha_ies_payload_real.json',
        import.meta.url), 'utf8')) as {
      sessions: Record<string, string>;
      whole: Record<string, Record<string, unknown>>;
      chunks: Record<string, Record<string, unknown>[]>;
    };
    const file = { filename: 'amostra-real-unitop.xlsx', sha256: 'a'.repeat(64) };
    const sizes: Partial<Record<PlanilhaSetKey, { preview?: number; apply?: number }>> = {
      historicos: { preview: 30, apply: 30 },
      alunos: { preview: 2, apply: 2 },
      matrizes: { preview: 40, apply: 40 },
      alocacoes: { apply: 5 },
    };
    for (const [set, whole] of Object.entries(fixture.whole)) {
      const payload = buildSetPayload(set as PlanilhaSetKey, parsed, file);
      expect(payload, `payload inteiro de ${set}`).toEqual(whole);
      for (const phase of ['preview', 'apply'] as const) {
        const size = sizes[set as PlanilhaSetKey]?.[phase];
        const expected = fixture.chunks[`${set}:${phase}`];
        if (!size || !expected) continue;
        const rows = (payload.rows as unknown[]) ?? [];
        const slices = slicePlanilhaRows(set as PlanilhaSetKey, rows, size);
        const built = slices.map((slice, index) => chunkPayload(
          payload, slice, fixture.sessions[`${set}:${phase}`], index, slices.length));
        expect(built, `fatias de ${set}:${phase}`).toEqual(expected);
      }
    }
  });
});
