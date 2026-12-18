import { describe, expect, it } from 'vitest';
import { isEorbitMatrixText, parseEorbitMatrixText } from '@/lib/eorbit-matriz';
import { matrixHoursSum, validateMatrixDraft } from '@/lib/matrizes-integralizacao';

/**
 * Fixture anonimizada da matriz oficial do e-ORBIT (Direito, grade 02):
 * códigos, nomes, períodos e CH são dados institucionais da grade — nenhum
 * dado de aluno. Os valores conferem com a impressão real (62 componentes,
 * 3.690h; D61 inexistente; na numeração da fonte, D50 vem antes de D49).
 */
const ROWS: [number, string, string, number, number][] = [
  [1, 'D01', 'CIÊNCIA POLÍTICA E TEORIA GERAL DO ESTADO', 1, 60],
  [2, 'D02', 'FUNDAMENTOS DA FILOSOFIA, SOCIOLOGIA E ANTROPOLOGIA JURÍDICA', 1, 60],
  [3, 'D03', 'INTRODUÇÃO AO ESTUDO DO DIREITO', 1, 60],
  [4, 'D04', 'LINGUAGEM JURÍDICA E ASPECTOS METODOLÓGICOS DA PESQUISA CIENTÍFICA', 1, 60],
  [5, 'D05', 'PROJETO INTEGRADOR I (CE)', 1, 60],
  [6, 'D06', 'DIREITO CIVIL I (PARTE GERAL)', 2, 60],
  [7, 'D07', 'DIREITO CONSTITUCIONAL I', 2, 60],
  [8, 'D08', 'DIREITO DIGITAL E TECONOLOGIAS EMERGENTES', 2, 60],
  [9, 'D09', 'DIREITO PENAL I (TEORIA DO CRIME)', 2, 60],
  [10, 'D10', 'PROJETO INTEGRADOR II (CE)', 2, 60],
  [11, 'D11', 'DIREITO CIVIL II (OBRIGAÇÕES E RESPONSABILIDADE CIVIL)', 3, 60],
  [12, 'D12', 'DIREITO CONSTITUCIONAL II', 3, 60],
  [13, 'D13', 'DIREITO PENAL II (TEORIA DA PENA)', 3, 60],
  [14, 'D14', 'ESTADO, MERCADO E TERCEIRO SETOR', 3, 60],
  [15, 'D15', 'INTELIGÊNCIA ARTIFICIAL APLICADA AO DIREITO', 3, 60],
  [16, 'D16', 'DIREITO CIVIL III (CONTRATOS)', 4, 60],
  [17, 'D17', 'DIREITO CONSTITUCIONAL III', 4, 60],
  [18, 'D18', 'DIREITO DO TRABALHO I', 4, 60],
  [19, 'D19', 'DIREITO PENAL III (PARTE ESPECIAL I)', 4, 60],
  [20, 'D20', 'DIREITO PROCESSUAL CIVIL I (TEORIA GERAL DO PROCESSO E PARTE GERAL)', 4, 60],
  [21, 'D21', 'FORMAS CONSENSUAIS DE RESOLUÇÃO DE CONFLITOS', 4, 30],
  [22, 'D22', 'PSICOLOGIA JURÍDICA', 4, 30],
  [23, 'D23', 'DIREITO CIVIL IV (DIREITOS REAIS)', 5, 60],
  [24, 'D24', 'DIREITO DA INTEGRAÇÃO', 5, 60],
  [25, 'D25', 'DIREITO DA SEGURIDADE SOCIAL', 5, 30],
  [26, 'D26', 'DIREITO DO CONSUMIDOR (CE)', 5, 90],
  [27, 'D27', 'DIREITO DO TRABALHO II', 5, 30],
  [28, 'D28', 'DIREITO PENAL IV (CRIMES EM ESPÉCIE II E LEGISLAÇÃO PENAL ESPECIAL)', 5, 60],
  [29, 'D29', 'DIREITO PROCESSUAL CIVIL II (PROCESSO DE CONHECIMENTO)', 5, 60],
  [30, 'D30', 'DIREITO CIVIL V (FAMÍLIAS)', 6, 60],
  [31, 'D31', 'DIREITO PROCESSUAL CIVIL III (MEIOS DE IMPUGNAÇÃO DAS DECISÕES JUDICIAIS E PROCEDIMENTOS ESPECIAIS)', 6, 60],
  [32, 'D32', 'DIREITO PROCESSUAL DO TRABALHO', 6, 60],
  [33, 'D33', 'DIREITO PROCESSUAL PENAL I', 6, 60],
  [34, 'D34', 'DIREITOS HUMANOS, CIDADANIA E DIVERSIDADE (CE)', 6, 90],
  [35, 'D35', 'PRÁTICA JURÍDICA - SIMULADA I (CÍVEL)', 6, 60],
  [36, 'D36', 'DIREITO AMBIENTAL, URBANISTICO E SUSTENTABILIDADE (CE)', 7, 90],
  [37, 'D37', 'DIREITO CIVIL VI (SUCESSÕES)', 7, 60],
  [38, 'D38', 'DIREITO EMPRESARIAL I', 7, 60],
  [39, 'D39', 'DIREITO PROCESSUAL CIVIL IV (CUMPRIMENTO DE SENTENÇA E EXECUÇÃO)', 7, 60],
  [40, 'D40', 'DIREITO PROCESSUAL PENAL II', 7, 60],
  [41, 'D41', 'PRÁTICA JURÍDICA - SIMULADA II (TRABALHO E SEGURIDADE SOCIAL)', 7, 60],
  [42, 'D42', 'DIREITO ADMINISTRATIVO I', 8, 60],
  [43, 'D43', 'DIREITO EMPRESARIAL II', 8, 60],
  [44, 'D44', 'DIREITO PROCESSUAL PENAL III', 8, 60],
  [45, 'D45', 'DIREITO TRIBUTÁRIO I', 8, 60],
  [46, 'D46', 'PRÁTICA JURÍDICA - SIMULADA III (PENAL)', 8, 60],
  [47, 'D47', 'PRÁTICA JURÍDICA – REAL I', 8, 90],
  [48, 'D48', 'DIREITO ADMINISTRATIVO II', 9, 60],
  [49, 'D50', 'DIREITO E GESTAO MUNICIPALISTA', 9, 60],
  [50, 'D49', 'DIREITO ECONÔMICO E FINANCEIRO', 9, 60],
  [51, 'D51', 'DIREITO TRIBUTARIO II', 9, 60],
  [52, 'D52', 'PRATICA JURIDICA - SIMULADA IV (CONSTITUCIONAL, ADMINISTRATIVO E TRIBUTARIO)', 9, 60],
  [53, 'D53', 'PRATICA JURIDICA – REAL II', 9, 90],
  [54, 'D54', 'TRABALHO DE CURSO I – PROJETO DE PESQUISA', 9, 60],
  [55, 'D55', 'DIREITO DO AGRONEGOCIO E DA MINERACAO', 10, 60],
  [56, 'D56', 'DIREITO ELEITORAL', 10, 60],
  [57, 'D57', 'DIREITO INTERNACIONAL', 10, 60],
  [58, 'D58', 'ETICA GERAL E PROFISSIONAL', 10, 60],
  [59, 'D59', 'OPTATIVA I', 10, 30],
  [60, 'D60', 'OPTATIVA II', 10, 30],
  [61, 'D62', 'PRATICA JURIDICA – REAL III', 10, 90],
  [62, 'D63', 'TRABALHO DE CURSO II', 10, 30]
];

/** Fluxo de fragmentos da impressão (Skia): nomes quebram no meio da palavra. */
function fragmentText(): string {
  const lines = [
    'Usuário logado: 00000 - COORDENADOR EXEMPLO', 'Data/hora: 18/12/2026 08:20:50',
    'GRADE CURRICULAR VERS', 'Ã', 'O 02 DO CURSO DE DIREIT', 'O',
    'Nº', 'Código', 'Disciplina', 'Período', 'C.H.', 'Pré-', 'requisitos',
  ];
  for (const [num, code, name, period, ch] of ROWS) {
    lines.push(String(num).padStart(2, '0'), `(${code})`);
    const cut1 = Math.max(4, Math.floor(name.length / 3));
    const cut2 = Math.max(cut1 + 4, Math.floor((2 * name.length) / 3));
    lines.push(name.slice(0, cut1), name.slice(cut1, cut2), name.slice(cut2));
    lines.push(`${period}º Per.`, String(ch));
  }
  lines.push('CENTRO UNIVERSITÁRIO ITOP - UNITOP');
  return lines.join('\n');
}

/** Mesma impressão já montada em linhas únicas (uma linha por disciplina). */
function lineText(): string {
  const lines = ['GRADE CURRICULAR VERSÃO 02 DO CURSO DE DIREITO', 'Nº Código Disciplina Período C.H. Pré-requisitos'];
  for (const [num, code, name, period, ch] of ROWS) {
    lines.push(`${String(num).padStart(2, '0')} (${code}) ${name} ${period}º Per. ${ch}`);
  }
  return lines.join('\n');
}

describe('matriz oficial do e-ORBIT', () => {
  it('reconhece o cabeçalho da impressão', () => {
    expect(isEorbitMatrixText(fragmentText())).toBe(true);
    expect(isEorbitMatrixText('Grade publicada no site da UNITOP')).toBe(false);
    expect(parseEorbitMatrixText('texto qualquer sem a grade')).toBeNull();
  });

  it('lê os 62 componentes com código próprio e soma 3.690h (fragmentos)', () => {
    const grid = parseEorbitMatrixText(fragmentText());
    expect(grid).not.toBeNull();
    expect(grid!.courseName).toBe('DIREITO');
    expect(grid!.components).toHaveLength(62);
    expect(matrixHoursSum(grid!.components)).toBe(3690);
    const codes = grid!.components.map(c => c.code);
    expect(new Set(codes).size).toBe(62);
    expect(codes).not.toContain('D61');
    expect(codes).toContain('D62');
    expect(codes).toContain('D63');
    // Código é campo próprio, não embutido no nome.
    expect(grid!.components[0]).toMatchObject({ code: 'D01', period: 1, hoursTotal: 60 });
    expect(grid!.components[0].name).toBe('CIÊNCIA POLÍTICA E TEORIA GERAL DO ESTADO');
    expect(grid!.components[0].name).not.toContain('(D01)');
    for (const c of grid!.components) {
      expect(c.code).toMatch(/^D\d{2}$/);
      expect(c.name).not.toMatch(/^\([A-Za-z]{1,4}\d{1,4}\)/);
      expect(c.name).not.toContain(`(${c.code})`);
    }
    // Numeração da fonte invertida: nº 49 é D50 e nº 50 é D49.
    expect(grid!.components.find(c => c.sortOrder === 49)?.code).toBe('D50');
    expect(grid!.components.find(c => c.sortOrder === 50)?.code).toBe('D49');
    expect(validateMatrixDraft(grid!.components).filter(i => i.level === 'error')).toEqual([]);
  });

  it('lê a mesma grade na forma de linha única', () => {
    const grid = parseEorbitMatrixText(lineText());
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(62);
    expect(matrixHoursSum(grid!.components)).toBe(3690);
    expect(grid!.components[20]).toMatchObject({ code: 'D21', hoursTotal: 30, period: 4 });
  });

  it('infere optativas e monta o grupo de exigência', () => {
    const grid = parseEorbitMatrixText(lineText());
    const optativas = grid!.components.filter(c => c.kind === 'optativa');
    expect(optativas.map(c => c.code)).toEqual(['D59', 'D60']);
    expect(grid!.groups).toContainEqual({ kind: 'optativas', minComponents: 2, minHours: 60 });
  });
});
