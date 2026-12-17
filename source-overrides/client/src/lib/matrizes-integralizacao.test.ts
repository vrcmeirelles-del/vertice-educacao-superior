import { describe, expect, it } from 'vitest';
import {
  inferComponentKind,
  matrixHoursSum,
  normalizeName,
  parseGradesDocxXml,
  parseHours,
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
});
