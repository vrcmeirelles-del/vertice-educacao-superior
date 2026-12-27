import { describe, expect, it } from 'vitest';
import {
  detectSetByHeaders, detectSetBySheetName, normalizeHeader, parsePlanilhaSheets,
  parseSemester, studentNamesByEnrollment, teachersForAllocations,
} from './planilha-ies';
import { MODEL_SHEETS } from './planilha-ies.fixture';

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

  it('linha incompleta, duplicidade e valor fora do domínio viram problema — nada some', () => {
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
    expect(parsed.alunos?.inputs).toHaveLength(1);
    expect(parsed.alunos?.problems).toEqual([
      'Linha 3: matrícula 1 repetida.',
      'Linha 4: falta nome, status válido (veio "Evadido").',
    ]);
    expect(parsed.historicos?.inputs).toHaveLength(0);
    expect(parsed.historicos?.problems[0]).toContain('ano/semestre cursado');
    expect(parsed.historicos?.problems[0]).toContain('situação válida');
    expect(parsed.matrizes?.inputs).toHaveLength(1);
    expect(parsed.matrizes?.problems).toEqual([
      'Linha 3: componente DIR15 repetido na grade G01 de DIREITO.']);
  });

  it('aba com nome de conjunto mas sem as colunas obrigatórias é recusada, não lida pela metade', () => {
    const parsed = parsePlanilhaSheets([
      { name: '2_Alunos', rows: [{ Nome: 'A', Curso: 'DIREITO' }] },
    ]);
    expect(parsed.alunos).toBeUndefined();
    expect(parsed.brokenSheets).toEqual([{ sheet: '2_Alunos', set: 'alunos' }]);
  });
});
