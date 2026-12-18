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

/**
 * Fixture anonimizada da matriz oficial do e-ORBIT (Administração, grade
 * 06): códigos, nomes, períodos e CH conferem com a impressão real
 * (50 componentes, 2.918h). A fonte repete códigos entre disciplinas
 * distintas (A126, A131, A132, A133, ADM08) — cada linha é um componente.
 * A linha 50 não tem período numérico: a célula diz "Optativa".
 */
const ADM_ROWS: [number, string, string, number | 'Optativa', number, string?][] = [
  [1, 'ADM01', 'ATIVIDADES EXTENSIONISTAS I', 1, 34],
  [2, 'A101', 'COMUNICAÇÃO E EXPRESSÃO', 1, 34],
  [3, 'ADM02', 'FILOSOFIA E ÉTICA', 1, 34],
  [4, 'A102', 'METODOLOGIA CIENTÍFICA', 1, 68],
  [5, 'A105', 'SOCIOLOGIA E ANTROPOLOGIA', 1, 34],
  [6, 'A104', 'TEORIA E GESTÃO DAS ORGANIZAÇÕES', 1, 68],
  [7, 'A103', 'TEORIA GERAL DA ADMINISTRAÇÃO I', 1, 68],
  [8, 'ADM03', 'ATIVIDADES EXTENSIONISTAS II', 2, 34],
  [9, 'A110', 'CONTABILIDADE BÁSICA', 2, 68],
  [10, 'A109', 'ECONOMIA E MERCADOS GLOBALIZADOS', 2, 68],
  [11, 'A111', 'INSTITUIÇÕES DE DIREITO PÚBLICO E PRIVADO', 2, 68],
  [12, 'A108', 'MATEMÁTICA APLICADA', 2, 34],
  [13, 'A107', 'TEORIA GERAL DA ADMINISTRAÇÃO II', 2, 68],
  [14, 'ADM04', 'ATIVIDADES EXTENSIONISTAS III', 3, 34],
  [15, 'A131', 'CIÊNCIAS POLÍTICA', 3, 68],
  [16, 'C115', 'ESTATÍSTICA E MÉTODOS QUANTITATIVOS', 3, 34],
  [17, 'A132', 'GESTÃO DE PESSOAS', 3, 68],
  [18, 'A133', 'MERCADO E MARKETING', 3, 68],
  [19, 'A130', 'TECNOLOGIA DA INFORMAÇÃO E DA COMUNICAÇÃO', 3, 68],
  [20, 'ADM05', 'ATIVIDADES EXTENSIONISTAS IV', 4, 34],
  [21, 'A117', 'GESTÃO DA PRODUÇÃO', 4, 68],
  [22, 'A119', 'GESTÃO DE SISTEMAS DE INFORMAÇÃO', 4, 34],
  [23, 'A121', 'LOGÍSTICA E RECURSOS MATERIAIS', 4, 68],
  [24, 'A120', 'MATEMÁTICA FINANCEIRA', 4, 68],
  [25, 'A118', 'PSICOLOGIA ORGANIZACIONAL', 4, 68],
  [26, 'ADM06', 'ATIVIDADES EXTENSIONISTAS V', 5, 34],
  [27, 'A123', 'COMPORTAMENTO ORGANIZACIONAL', 5, 68],
  [28, 'A125', 'ESTÁGIO SUPERVISIONADO I', 5, 136],
  [29, 'A122', 'GESTÃO FINANCEIRA E ORÇAMENTÁRIA', 5, 34],
  [30, 'AD100', 'MARKETING DE RELACIONAMENTO', 5, 34],
  [31, 'A124', 'PLANEJAMENTO ESTRATÉGICO', 5, 68],
  [32, 'ADM07', 'ATIVIDADES EXTENSIONISTAS VI', 6, 34],
  [33, 'A126', 'DIREITO TRABALHISTA E PREVIDENCIÁRIO', 6, 34],
  [34, 'A126', 'EMPREENDEDORISMO', 6, 34],
  [35, 'A129', 'ESTÁGIO SUPERVISIONADO II', 6, 136, '(A125)'],
  [36, 'A128', 'GESTÃO DE SERVIÇOS', 6, 68],
  [37, 'A127', 'ORGANIZAÇÃO, SISTEMAS E MÉTODOS', 6, 68],
  [38, 'ADM08', 'ATIVIDADES EXTENSIONISTAS VII', 7, 48],
  [39, 'A133', 'ESTÁGIO SUPERVISIONADO III', 7, 136, '(A129)'],
  [40, 'A132', 'PESQUISA E ANÁLISE MERCADOLÓGICA', 7, 68],
  [41, 'A131', 'PESQUISA OPERACIONAL', 7, 68],
  [42, 'AD101', 'RESPONSABILIDADE SÓCIO-AMBIENTAL', 7, 34],
  [43, 'A131', 'TEORIA DOS JOGOS', 7, 34],
  [44, 'ADM08', 'ATIVIDADES EXTENSIONISTAS VIII', 8, 48],
  [45, 'A136', 'CONTABILIDADE GERENCIAL', 8, 34],
  [46, 'A138', 'GESTÃO PÚBLICA', 8, 68],
  [47, 'A137', 'MERCADO DE CAPITAIS', 8, 68],
  [48, 'A135', 'PLANO DE NEGÓCIOS', 8, 68],
  [49, 'A139', 'TRABALHO DE CONCLUSÃO DE CURSO – ARTIGO', 8, 68],
  [50, 'A141', 'LINGUAGEM BRASILEIRA DE SINAIS', 'Optativa', 68],
];

function admLineText(): string {
  const lines = ['GRADE CURRICULAR VERSÃO 06 DO CURSO DE ADMINISTRAÇÃO', 'Nº Código Disciplina Período C.H. Pré-requisitos'];
  for (const [num, code, name, period, ch, pre] of ADM_ROWS) {
    const periodText = period === 'Optativa' ? 'Optativa' : `${period}º Per.`;
    lines.push(`${String(num).padStart(2, '0')} (${code}) ${name} ${periodText} ${ch}${pre ? ` ${pre}` : ''}`);
  }
  return lines.join('\n');
}

describe('matriz de Administração do e-ORBIT (grade 06)', () => {
  it('lê os 50 componentes e soma 2.918h, sem deduplicar códigos repetidos', () => {
    const grid = parseEorbitMatrixText(admLineText());
    expect(grid).not.toBeNull();
    expect(grid!.courseName).toBe('ADMINISTRAÇÃO');
    expect(grid!.components).toHaveLength(50);
    expect(matrixHoursSum(grid!.components)).toBe(2918);
    const countByCode = new Map<string, number>();
    for (const c of grid!.components) countByCode.set(c.code, (countByCode.get(c.code) ?? 0) + 1);
    // Códigos repetidos na fonte sobrevivem como componentes distintos.
    expect(countByCode.get('A126')).toBe(2);
    expect(countByCode.get('A131')).toBe(3);
    expect(countByCode.get('A132')).toBe(2);
    expect(countByCode.get('A133')).toBe(2);
    expect(countByCode.get('ADM08')).toBe(2);
    expect(grid!.components.filter(c => c.code === 'A126').map(c => c.name)).toEqual([
      'DIREITO TRABALHISTA E PREVIDENCIÁRIO', 'EMPREENDEDORISMO',
    ]);
    // A validação de rascunho aponta os códigos repetidos como erro de
    // curadoria ("impede publicar") — 6 ocorrências além da primeira de
    // cada código. É o comportamento vigente do painel: a importação
    // mantém as linhas distintas e a decisão sobre os códigos repetidos
    // da fonte é da curadoria, não do importador.
    const errors = validateMatrixDraft(grid!.components).filter(i => i.level === 'error');
    expect(errors).toHaveLength(6);
    expect(errors.every(i => i.code === 'codigo-repetido')).toBe(true);
  });

  it('pré-requisitos vêm da coluna da fonte', () => {
    const grid = parseEorbitMatrixText(admLineText());
    expect(grid!.components.find(c => c.sortOrder === 35)?.prerequisites[0]?.rawText).toBe('(A125)');
    expect(grid!.components.find(c => c.sortOrder === 39)?.prerequisites[0]?.rawText).toBe('(A129)');
  });

  it('linha "Optativa" entra como optativa no último período da grade', () => {
    const grid = parseEorbitMatrixText(admLineText());
    const a141 = grid!.components.find(c => c.code === 'A141');
    expect(a141).toMatchObject({ kind: 'optativa', period: 8, hoursTotal: 68, sortOrder: 50 });
    expect(grid!.groups).toContainEqual({ kind: 'optativas', minComponents: 1, minHours: 68 });
  });

  it('aceita a célula "Optativa" e o título colado também no fluxo de fragmentos', () => {
    const fragments = [
      'GRADE CURRICULARVERS', 'ÃO 06 DO CURSO DEADMINISTRA', 'ÇÃO',
      'Nº', 'Código', 'Disciplina', 'Período', 'C.H.', 'Pré-', 'requisitos',
      '01', '(A101)', 'COMUNICAÇÃO E EXPRESSÃO', '1º Per.', '34',
      '02', '(A141)', 'LINGUAGEM BRASILEIRA DE SINAIS', 'Optativa', '68',
    ].join('\n');
    const grid = parseEorbitMatrixText(fragments);
    expect(grid).not.toBeNull();
    expect(grid!.courseName).toBe('ADMINISTRAÇÃO');
    expect(grid!.components).toHaveLength(2);
    // Sem nenhum período numérico maior na grade, a optativa cai no único.
    expect(grid!.components[1]).toMatchObject({ code: 'A141', kind: 'optativa', period: 1, hoursTotal: 68 });
  });
});
