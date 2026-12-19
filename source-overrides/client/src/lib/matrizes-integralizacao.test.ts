import { describe, expect, it } from 'vitest';
import {
  inferComponentKind,
  matrixHoursSum,
  normalizeName,
  parseGradesDocxXml,
  parseHours,
  planComplementaryAdjustment,
  validateMatrixDraft,
  type MatrixComponentInput,
} from './matrizes-integralizacao';

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}
function p(text: string, style?: string): string {
  const styleXml = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${styleXml}<w:r><w:t>${esc(text)}</w:t></w:r></w:p>`;
}
function table(rows: string[][]): string {
  return `<w:tbl>${rows
    .map(cells => `<w:tr>${cells.map(c => `<w:tc>${p(c)}</w:tc>`).join('')}</w:tr>`)
    .join('')}</w:tbl>`;
}
function docx(body: string): string {
  return `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
}

describe('normalização e CH', () => {
  it('normaliza acento, caixa e pontuação', () => {
    expect(normalizeName('  Ciências Politica — I ')).toBe('ciencias politica i');
  });
  it('lê CH nas variantes da fonte', () => {
    expect(parseHours('68')).toBe(68);
    expect(parseHours('68 h')).toBe(68);
    expect(parseHours('4.200')).toBe(4200);
    expect(parseHours('')).toBeUndefined();
    expect(parseHours('-')).toBeUndefined();
  });
  it('infere tipo do componente', () => {
    expect(inferComponentKind('Optativa I')).toBe('optativa');
    expect(inferComponentKind('Atividades Complementares I')).toBe('atividades_complementares');
    expect(inferComponentKind('Estágio Supervisionado V')).toBe('estagio');
    expect(inferComponentKind('Trabalho de Curso I')).toBe('tcc');
    expect(inferComponentKind('Projeto Resoc', 'E')).toBe('extensao');
    expect(inferComponentKind('Direito Civil I')).toBe('obrigatoria');
  });
});

describe('parser de grades em Word', () => {
  it('lê curso com classe, pré-requisito, totais e síntese de formação (padrão Direito)', () => {
    const xml = docx(
      p('Grades curriculares') +
        table([['Nº', 'Curso'], ['06', 'Direito']]) +
        p('Direito', 'Heading1') +
        p('1º período') +
        table([
          ['Componente curricular', 'Classe', 'Pré-requisito', 'CH'],
          ['Introdução ao Estudo do Direito', 'FG', '', '60'],
          ['Atividades Complementares I', 'FP', '', '20'],
          ['Projeto Resoc', 'E', '', '40'],
          ['Total Semestre', '', '', '120'],
        ]) +
        p('2º período') +
        table([
          ['Componente curricular', 'Classe', 'Pré-requisito', 'CH'],
          ['Direito Civil I', 'FT', 'Introdução ao Estudo do Direito', '60'],
          ['Optativa I', 'FT', '', '30'],
          ['Total Semestre', '', '', '90'],
          ['Carga horaria total', '', '', '210'],
        ]) +
        table([
          ['Área', 'CH', '%'],
          ['Formação Geral', '60', '28%'],
          ['Carga Horária Total', '210', '100%'],
        ]),
    );
    const [grid] = parseGradesDocxXml(xml);
    expect(grid.courseName).toBe('Direito');
    expect(grid.components).toHaveLength(5);
    expect(matrixHoursSum(grid.components)).toBe(210);
    expect(grid.totalHoursDeclared).toBe(210);
    expect(grid.periodTotalsDeclared).toEqual({ 1: 120, 2: 90 });
    expect(grid.components[0].code).toBe('CMP-001');
    expect(grid.components[1].repeatable).toBe(true);
    expect(grid.components[3].prerequisites).toEqual([
      { rawText: 'Introdução ao Estudo do Direito', kind: 'pre' },
    ]);
    expect(grid.groups).toContainEqual({ kind: 'optativas', minComponents: 1, minHours: 30 });
    expect(grid.groups).toContainEqual({ kind: 'atividades_complementares', minHours: 20 });
    expect(validateMatrixDraft(grid.components, grid.totalHoursDeclared, grid.periodTotalsDeclared)).toEqual([]);
  });

  it('tolera Teor./Prát./Ext., CH com "h" e tabela de coluna única', () => {
    const xml = docx(
      p('Administração', 'Heading1') +
        p('1º período') +
        table([
          ['Componente curricular', 'Pré-requisito', 'Teor.', 'Prát.', 'Ext.', 'CH'],
          ['Comunicação e Expressão', '', '34', '', '', '34'],
          ['Atividade extensionista 1', '', '', '', '34', '34'],
          ['Total', '', '', '', '', '68'],
        ]) +
        p('Gestão de Recursos Humanos', 'Heading1') +
        p('1º período') +
        table([
          ['Componente curricular', 'CH'],
          ['Comunicação e expressão', '68 h'],
          ['TOTAL', '68 h'],
        ]),
    );
    const grids = parseGradesDocxXml(xml);
    expect(grids).toHaveLength(2);
    expect(grids[0].components[0].hoursTheory).toBe(34);
    expect(grids[0].components[1].kind).toBe('extensao');
    expect(grids[0].components[1].hoursExtension).toBe(34);
    expect(grids[1].components[0].hoursTotal).toBe(68);
    expect(grids[1].periodTotalsDeclared).toEqual({ 1: 68 });
  });

  it('reproduz a fila de curadoria da etapa 0 sem corrigir a fonte', () => {
    // Fixture derivada da validação da grade do Direito: AC I repetida no 1º e
    // no 10º, disciplina duplicada, pré-requisito de estágio que não resolve.
    const xml = docx(
      p('Direito', 'Heading1') +
        p('1º período') +
        table([
          ['Componente curricular', 'Classe', 'Pré-requisito', 'CH'],
          ['Atividades Complementares I', 'FP', '', '20'],
          ['Total Semestre', '', '', '20'],
        ]) +
        p('5º período') +
        table([
          ['Componente curricular', 'Classe', 'Pré-requisito', 'CH'],
          ['Cumprimento de Sentença e Execução de Título Extrajudicial', 'FT', '', '60'],
          ['Total Semestre', '', '', '60'],
        ]) +
        p('7º período') +
        table([
          ['Componente curricular', 'Classe', 'Pré-requisito', 'CH'],
          ['Cumprimento de Sentença e Execução de Título Extrajudicial', 'FT', '', '60'],
          ['Total Semestre', '', '', '60'],
        ]) +
        p('10º período') +
        table([
          ['Componente curricular', 'Classe', 'Pré-requisito', 'CH'],
          ['Estágio Supervisionado V – Prática Tributárias', 'FP', 'Estágio Supervisionado II – Prática Civil I', '100'],
          ['Atividades Complementares I', 'FP', '', '20'],
          ['Total Semestre', '', '', '120'],
        ]),
    );
    const [grid] = parseGradesDocxXml(xml);
    const issues = validateMatrixDraft(grid.components, 4200, grid.periodTotalsDeclared);
    const codes = issues.map(i => i.code);
    expect(codes).toContain('ch-total-divergente');
    expect(codes).toContain('prerequisito-nao-resolvido');
    expect(codes).toContain('periodo-vazio');
    // Repetível detectado não vira duplicidade; duplicidade real é sinalizada
    // apenas quando o curador desmarca o repetível.
    expect(issues.filter(i => i.code === 'duplicidade')).toEqual([]);
    const unmarked = grid.components.map(c =>
      c.name.startsWith('Cumprimento') ? { ...c, repeatable: false } : c);
    expect(validateMatrixDraft(unmarked).some(i => i.code === 'duplicidade')).toBe(true);
  });

  it('não conta tabela-síntese como componentes e aproveita o total declarado', () => {
    const xml = docx(
      p('Administração', 'Heading1') +
        p('1º período') +
        table([
          ['Componente curricular', 'Pré-requisito', 'Ext.', 'CH'],
          ['Comunicação e Expressão', '', '', '34'],
          ['Total', '', '', '34'],
        ]) +
        p('Síntese') +
        table([
          ['Natureza', 'CH'],
          ['Disciplinas obrigatórias', '2.850h'],
          ['Carga horária total do curso', '3.000h'],
        ]),
    );
    const [grid] = parseGradesDocxXml(xml);
    expect(grid.components).toHaveLength(1);
    expect(grid.totalHoursDeclared).toBe(3000);
  });

  it('recusa XML com entidades externas', () => {
    expect(() => parseGradesDocxXml('<!DOCTYPE x [<!ENTITY e "x">]><w:document/>')).toThrow(/entidades externas/);
  });
});

describe('validações de curadoria', () => {
  const base: MatrixComponentInput = {
    code: 'CMP-001', name: 'Direito Civil I', period: 2, kind: 'obrigatoria',
    hoursTotal: 60, repeatable: false, sortOrder: 1, prerequisites: [],
  };
  it('soma de 87 componentes fecha em 4.200h sem erro (escala da etapa 0)', () => {
    const components: MatrixComponentInput[] = Array.from({ length: 87 }, (_, i) => ({
      ...base,
      code: `CMP-${String(i + 1).padStart(3, '0')}`,
      name: `Componente ${i + 1}`,
      period: (i % 10) + 1,
      hoursTotal: i === 0 ? 4200 - 86 * 48 : 48,
      sortOrder: i + 1,
    }));
    expect(matrixHoursSum(components)).toBe(4200);
    expect(validateMatrixDraft(components, 4200).filter(i => i.level === 'error')).toEqual([]);
  });
  it('aponta código repetido, sem CH e divergência por período', () => {
    const issues = validateMatrixDraft(
      [base, { ...base, name: 'Outra', hoursTotal: 0, sortOrder: 2 }],
      120,
      { 2: 120 },
    );
    const codes = issues.map(i => i.code);
    expect(codes).toContain('codigo-repetido');
    expect(codes).toContain('sem-ch');
    expect(codes).toContain('ch-total-divergente');
    expect(codes).toContain('ch-periodo-divergente');
  });

  // Decisão de Virgilio (2026-12-18): na matriz OFICIAL do e-ORBIT, o
  // código repetido é dado da fonte e publica como pendência; nas demais
  // origens (manual/Word), segue impeditivo de publicação.
  const comRepetido: MatrixComponentInput[] = [
    { ...base, code: 'A131', name: 'Ciências Política', period: 3, hoursTotal: 68, sortOrder: 1 },
    { ...base, code: 'A131', name: 'Pesquisa Operacional', period: 7, hoursTotal: 68, sortOrder: 2 },
    { ...base, code: 'A101', name: 'Comunicação e Expressão', period: 1, hoursTotal: 68, sortOrder: 3 },
  ];
  it('matriz manual (sem origem oficial): código repetido é ERRO que impede publicar', () => {
    const issues = validateMatrixDraft(comRepetido, 204);
    const dup = issues.filter(i => i.code === 'codigo-repetido');
    expect(dup).toHaveLength(1);
    expect(dup[0].level).toBe('error');
  });
  it('matriz oficial do e-ORBIT: código repetido é PENDÊNCIA (warning), sem erro', () => {
    const issues = validateMatrixDraft(comRepetido, 204, {}, { officialSource: true });
    const dup = issues.filter(i => i.code === 'codigo-repetido');
    expect(dup).toHaveLength(1);
    expect(dup[0].level).toBe('warning');
    expect(issues.filter(i => i.level === 'error')).toEqual([]);
  });
  it('matriz oficial do e-ORBIT sem repetidos: nenhuma pendência de código', () => {
    const issues = validateMatrixDraft(
      comRepetido.filter((_, i) => i !== 1), 136, {}, { officialSource: true });
    expect(issues.filter(i => i.code === 'codigo-repetido')).toEqual([]);
  });

  // Decisão de Virgilio (2026-12-18): na matriz OFICIAL do e-ORBIT, a
  // divergência de CH que excede o teto das AC é pendência (warning);
  // na manual/Word, a mesma divergência segue erro impeditivo.
  const grade01Parcial: MatrixComponentInput[] = [
    { ...base, code: 'DIR01', name: 'Ciência Política', period: 1, hoursTotal: 1820, sortOrder: 1 },
    {
      ...base, code: 'DIR09', name: 'Atividades Complementares I', period: 1,
      kind: 'atividades_complementares', hoursTotal: 60, repeatable: true, sortOrder: 2,
    },
  ];
  it('matriz oficial do e-ORBIT: divergência de CH acima do teto é PENDÊNCIA (warning)', () => {
    const issues = validateMatrixDraft(grade01Parcial, 4200, {}, { officialSource: true });
    const div = issues.filter(i => i.code === 'ch-total-divergente');
    expect(div).toHaveLength(1);
    expect(div[0].level).toBe('warning');
  });
  it('matriz manual: a mesma divergência de CH acima do teto segue ERRO', () => {
    const issues = validateMatrixDraft(grade01Parcial, 4200);
    const div = issues.filter(i => i.code === 'ch-total-divergente');
    expect(div).toHaveLength(1);
    expect(div[0].level).toBe('error');
  });
});

describe('validação da divergência nas Atividades Complementares', () => {
  const comp = (name: string, kind: MatrixComponentInput['kind'], hoursTotal: number, i: number): MatrixComponentInput => ({
    code: `CMP-${String(i).padStart(3, '0')}`, name, period: 1, kind, hoursTotal,
    repeatable: kind === 'atividades_complementares', sortOrder: i, prerequisites: [],
  });
  it('sem divergência publica sem ajuste', () => {
    const plan = planComplementaryAdjustment(
      [comp('Civil', 'obrigatoria', 4020, 1), comp('AC', 'atividades_complementares', 180, 2)], 4200);
    expect(plan.status).toBe('sem-divergencia');
    expect(plan.adjustment).toBe(0);
  });
  it('ajusta AC existente e cria AC ausente para fechar a declarada', () => {
    const existing = planComplementaryAdjustment(
      [comp('Gestão', 'obrigatoria', 2820, 1), comp('AC', 'atividades_complementares', 120, 2)], 3000);
    expect(existing).toMatchObject({ status: 'ajustavel', adjustment: 60, newAcHours: 180 });
    const created = planComplementaryAdjustment([comp('Gestão', 'obrigatoria', 1500, 1)], 1600);
    expect(created).toMatchObject({ status: 'ajustavel', adjustment: 100, acComponentCount: 0, newAcHours: 100 });
    const reduced = planComplementaryAdjustment(
      [comp('Gestão', 'obrigatoria', 1500, 1), comp('AC', 'atividades_complementares', 160, 2)], 1600);
    expect(reduced).toMatchObject({ status: 'ajustavel', adjustment: -60, newAcHours: 100 });
  });
  it('bloqueia Estética e Cosmética, Terapia Ocupacional e AC negativa', () => {
    const estetica = planComplementaryAdjustment(
      [comp('Prática', 'obrigatoria', 2244, 1), comp('AC', 'atividades_complementares', 102, 2)], 2992);
    expect(estetica.status).toBe('bloqueado');
    expect(estetica.reason).toContain('teto de plausibilidade');
    const terapia = planComplementaryAdjustment(
      [comp('Anatomia', 'obrigatoria', 0, 1), comp('Fisiologia', 'obrigatoria', 0, 2)], 3254);
    expect(terapia.status).toBe('bloqueado');
    expect(terapia.reason).toContain('sem carga horária');
    const negativa = planComplementaryAdjustment(
      [comp('Gestão', 'obrigatoria', 3050, 1), comp('AC', 'atividades_complementares', 50, 2)], 3000);
    expect(negativa.status).toBe('bloqueado');
    expect(negativa.newAcHours).toBe(-50);
  });
  it('sem CH declarada pede a declarada antes de publicar', () => {
    const plan = planComplementaryAdjustment([comp('Gestão', 'obrigatoria', 1500, 1)], null);
    expect(plan.status).toBe('sem-declarada');
  });
  it('matriz oficial com divergência acima do teto vira pendência da fonte, sem ajuste nas AC (Direito grade 01)', () => {
    const components = [
      comp('Direito Civil', 'obrigatoria', 1820, 1),
      comp('Atividades Complementares', 'atividades_complementares', 60, 2),
    ];
    const official = planComplementaryAdjustment(components, 4200, { officialSource: true });
    expect(official.status).toBe('pendencia-fonte');
    expect(official).toMatchObject({ hoursSum: 1880, totalHoursDeclared: 4200, divergence: -2320 });
    expect(official.reason).toContain('Pendência da fonte oficial (e-ORBIT)');
    expect(official.reason).toContain('1.880h');
    expect(official.reason).toContain('4.200h');
    expect(official.reason).toContain('-2.320h');
    expect(official.reason).toContain('sem ajuste nas Atividades Complementares');
    // A mesma divergência, sem a origem oficial, segue bloqueada.
    const manual = planComplementaryAdjustment(components, 4200);
    expect(manual.status).toBe('bloqueado');
    expect(manual.reason).toContain('teto de plausibilidade');
  });
  it('matriz oficial com divergência dentro do teto mantém o fluxo de ajuste nas AC (Administração grade 06)', () => {
    const plan = planComplementaryAdjustment(
      [comp('Gestão', 'obrigatoria', 2918, 1)], 3000, { officialSource: true });
    expect(plan).toMatchObject({ status: 'ajustavel', adjustment: 82, newAcHours: 82 });
  });
});
