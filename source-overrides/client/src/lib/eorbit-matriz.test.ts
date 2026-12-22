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
    // A validação de rascunho aponta os códigos repetidos — 6 ocorrências
    // além da primeira de cada código. Sem a origem oficial, são erro de
    // curadoria ("impede publicar"); com a origem oficial do e-ORBIT
    // (decisão de Virgilio, 2026-12-18), viram pendência de conferência
    // (warning) e a publicação é admitida com a pendência registrada.
    // Nos dois casos a importação mantém as linhas distintas.
    const errors = validateMatrixDraft(grid!.components).filter(i => i.level === 'error');
    expect(errors).toHaveLength(6);
    expect(errors.every(i => i.code === 'codigo-repetido')).toBe(true);
    const official = validateMatrixDraft(grid!.components, undefined, {}, { officialSource: true });
    expect(official.filter(i => i.level === 'error' && i.code === 'codigo-repetido')).toEqual([]);
    expect(official.filter(i => i.code === 'codigo-repetido')).toHaveLength(6);
    expect(official.filter(i => i.code === 'codigo-repetido').every(i => i.level === 'warning')).toBe(true);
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

/**
 * Fixture da matriz oficial do e-ORBIT (Direito, grade 01): códigos, nomes,
 * períodos e CH conferem com a impressão real (41 componentes, 1.880h).
 * O portal imprime esta grade com o cabeçalho EM BRANCO — "GRADE
 * CURRICULAR VERSÃO DO CURSO DE" sem versão e sem nome do curso. A fonte
 * repete códigos (DIR26, DIR27) e nomes (PROJETO RESOC) entre disciplinas
 * distintas: cada linha é um componente.
 */
const G01_ROWS: [number, string, string, number, number][] = [
  [1, 'DIR09', 'ATIVIDADES COMPLEMENTARES I', 1, 20],
  [2, 'DIR01', 'CIÊNCIAS POLÍTICA', 1, 30],
  [3, 'DIR07', 'ECONOMIA APLICADA AO DIREITO', 1, 30],
  [4, 'DIR05', 'ESTADO, MERCADO E TERCEIRO SETOR', 1, 30],
  [5, 'DIR03', 'FILOSOFIA GERAL E JURÍDICA', 1, 30],
  [6, 'DIR02', 'FUNDAMENTOS DA LÍNGUA PORTUGUESA E REDAÇÃO OFICIAL', 1, 30],
  [7, 'DIR06', 'FUNDAMENTOS DA SOCIOLOGIA E PENSAMENTO SOCIAL BRASILEIRO', 1, 30],
  [8, 'DIR08', 'HISTÓRIA DO DIREITO E DAS INSTITUIÇÕES JURÍDICAS', 1, 30],
  [9, 'DIR04', 'INTRODUÇÃO AO ESTUDO DO DIREITO', 1, 60],
  [10, 'DIR10', 'PROJETO RESOC', 1, 40],
  [11, 'DIR17', 'ATIVIDADES COMPLEMENTARES II', 2, 20],
  [12, 'DIR11', 'DIREITO DO TERCEIRO SETOR: FILANTROPIA E RESPONSABILIDADE SOCIAL', 2, 30],
  [13, 'DIR12', 'FUNDAMENTOS DO CONSTITUCIONALISMO E DA CONSTITUIÇÃO', 2, 60],
  [14, 'DIR18', 'PROJETO RESOC', 2, 40],
  [15, 'DIR16', 'TEORIA DA EMPRESA', 2, 60],
  [16, 'DIR15', 'TEORIA DO CRIME', 2, 60],
  [17, 'DIR13', 'TEORIA GERAL DO DIREITO CIVIL', 2, 60],
  [18, 'DIR14', 'TEORIA GERAL DO PROCESSO', 2, 60],
  [19, 'DIR26', 'ATIVIDADES COMPLEMENTARES III', 3, 20],
  [20, 'DIR19', 'CIÊNCIA, MÉTODO E PESQUISA CIENTÍFICA SOCIAL', 3, 30],
  [21, 'DIR21', 'DIREITO DAS OBRIGAÇÕES', 3, 60],
  [22, 'DIR20', 'ENTES FEDERATIVOS E OS PODERES CONSTITUCIONAIS', 3, 60],
  [23, 'DIR22', 'PROCESSO DE CONHECIMENTO', 3, 60],
  [24, 'DIR26', 'PROJETO RESOC', 3, 40],
  [25, 'DIR23', 'SOCIEDADES EMPRESARIAIS', 3, 60],
  [26, 'DIR24', 'TEORIA DA PENA', 3, 60],
  [27, 'DIR25', 'TEORIA GERAL DO DIREITO', 3, 30],
  [28, 'DIR29', 'CRIMES EM ESPÉCIE I', 4, 60],
  [29, 'DIR27', 'INSTITUIÇÕES DEMOCRÁTICAS E ORDENS CONSTITUCIONAIS', 4, 60],
  [30, 'DIR32', 'PROJETO RESOC', 4, 40],
  [31, 'DIR30', 'RESPONSABILIDADE CIVIL', 4, 60],
  [32, 'DIR27', 'TEORIA GERAL DOS CONTRATOS', 4, 60],
  [33, 'DIR31', 'TÍTULO DE CRÉDITO', 4, 30],
  [34, 'DIR28', 'TUTELAS PROVISÓRIAS E PROCEDIMENTOS ESPECIAIS', 4, 60],
  [35, 'DIR33', 'CONTRATOS EM ESPÉCIE', 5, 60],
  [36, 'DIR36', 'CRIMES EM ESPÉCIE II', 5, 60],
  [37, 'DIR39', 'CUMPRIMENTO DE SENTENÇA E EXECUÇÃO DE TÍTULO EXTRAJUDICIAL', 5, 60],
  [38, 'DIR38', 'ÉTICA PROFISSIONAL E ESTATUTO DA OAB', 5, 60],
  [39, 'DIR35', 'PROJETO RESOC', 5, 40],
  [40, 'DIR37', 'PSICOLOGIA', 5, 60],
  [41, 'DIR34', 'RECUPERAÇÃO DE EMPRESAS E FALÊNCIA', 5, 30],
];

/** Impressão de cabeçalho em branco já montada em linhas únicas. */
function grade01LineText(): string {
  const lines = ['GRADE CURRICULAR VERSÃO DO CURSO DE', 'Nº Código Disciplina Período C.H. Pré-requisitos'];
  for (const [num, code, name, period, ch] of G01_ROWS) {
    lines.push(`${String(num).padStart(2, '0')} (${code}) ${name} ${period}º Per. ${ch}`);
  }
  return lines.join('\n');
}

/** Mesma impressão no fluxo de fragmentos (Skia), cabeçalho em branco. */
function grade01FragmentText(): string {
  const lines = [
    'Usuário logado: 00000 - COORDENADOR EXEMPLO', 'Data/hora: 18/12/2026 20:04:43',
    'GRADE CURRICULAR VERS', 'Ã', 'O DO CURSO DE',
    'Nº', 'Código', 'Disciplina', 'Período', 'C.H.', 'Pré-', 'requisitos',
  ];
  for (const [num, code, name, period, ch] of G01_ROWS) {
    lines.push(String(num).padStart(2, '0'), `(${code})`);
    const cut1 = Math.max(4, Math.floor(name.length / 3));
    const cut2 = Math.max(cut1 + 4, Math.floor((2 * name.length) / 3));
    lines.push(name.slice(0, cut1), name.slice(cut1, cut2), name.slice(cut2));
    lines.push(`${period}º Per.`, String(ch));
  }
  lines.push('CENTRO UNIVERSITÁRIO ITOP - UNITOP');
  return lines.join('\n');
}

describe('matriz de Direito do e-ORBIT com cabeçalho em branco (grade 01)', () => {
  it('reconhece a impressão mesmo sem versão e sem nome do curso no cabeçalho', () => {
    expect(isEorbitMatrixText(grade01LineText())).toBe(true);
    expect(isEorbitMatrixText(grade01FragmentText())).toBe(true);
    expect(parseEorbitMatrixText(grade01LineText())).not.toBeNull();
    expect(parseEorbitMatrixText(grade01FragmentText())).not.toBeNull();
  });

  it('lê os 41 componentes e soma 1.880h; curso NÃO vem do arquivo', () => {
    for (const text of [grade01LineText(), grade01FragmentText()]) {
      const grid = parseEorbitMatrixText(text);
      expect(grid).not.toBeNull();
      // O nome do curso não é inventado: vem vazio e marcado como
      // não-lido do arquivo — vale a seleção do usuário na importação.
      expect(grid!.courseName).toBe('');
      expect(grid!.courseNameFromFile).toBe(false);
      expect(grid!.components).toHaveLength(41);
      expect(matrixHoursSum(grid!.components)).toBe(1880);
      const codes = grid!.components.map(c => c.code);
      expect(new Set(codes).size).toBe(39);
      // Códigos repetidos da fonte sobrevivem como componentes distintos.
      expect(codes.filter(c => c === 'DIR26')).toHaveLength(2);
      expect(codes.filter(c => c === 'DIR27')).toHaveLength(2);
      expect(grid!.components.filter(c => c.code === 'DIR27').map(c => c.name)).toEqual([
        'INSTITUIÇÕES DEMOCRÁTICAS E ORDENS CONSTITUCIONAIS', 'TEORIA GERAL DOS CONTRATOS',
      ]);
      // Nome de célula multilinha chega íntegro.
      expect(grid!.components.find(c => c.code === 'DIR02')?.name)
        .toBe('FUNDAMENTOS DA LÍNGUA PORTUGUESA E REDAÇÃO OFICIAL');
      // Publicação segue bloqueada pelos códigos repetidos (curadoria),
      // como nas demais matrizes oficiais — o rascunho é que é liberado.
      const errors = validateMatrixDraft(grid!.components).filter(i => i.level === 'error');
      expect(errors).toHaveLength(2);
      expect(errors.every(i => i.code === 'codigo-repetido')).toBe(true);
    }
  });

  it('matriz com nome no cabeçalho segue marcada como lida do arquivo', () => {
    const grid = parseEorbitMatrixText(lineText());
    expect(grid!.courseName).toBe('DIREITO');
    expect(grid!.courseNameFromFile).toBe(true);
  });

  it('rejeita o que não é matriz do e-ORBIT', () => {
    // Linhas de componente sem a frase do cabeçalho da impressão: não basta
    // a tabela parecer matriz — sem o cabeçalho do e-ORBIT, não reconhece.
    const semCabecalho = G01_ROWS.slice(0, 3)
      .map(([num, code, name, period, ch]) => `${String(num).padStart(2, '0')} (${code}) ${name} ${period}º Per. ${ch}`)
      .join('\n');
    expect(parseEorbitMatrixText(semCabecalho)).toBeNull();
    expect(isEorbitMatrixText(semCabecalho)).toBe(false);
    // Cabeçalho da impressão sem nenhuma linha de componente: também não.
    expect(parseEorbitMatrixText('GRADE CURRICULAR VERSÃO DO CURSO DE\nNº Código Disciplina Período C.H. Pré-requisitos')).toBeNull();
    expect(parseEorbitMatrixText('GRADE CURRICULAR VERSÃO 02 DO CURSO DE DIREITO')).toBeNull();
  });
});

/**
 * Fixture da matriz oficial do e-ORBIT (Agronomia, grade 02): códigos,
 * nomes, períodos e CH conferem com a impressão real (82 componentes,
 * 4.482h). A linha 76 foge do padrão do curso: código LIBRA01 (prefixo
 * de 5 letras), disciplina LIBRAS, célula de período "Optativa". Até a
 * correção deste PR, o padrão de código do parser limitava o prefixo a
 * 4 letras e a linha era descartada em silêncio — a matriz entrava com
 * 81 componentes e 4.414h. A fonte também repete códigos (AGR77 ×3,
 * AGR76 ×2): cada linha é um componente.
 */
const AGRO_ROWS: [number, string, string, number | 'Optativa', number, string?][] = [
  [1, 'AGR04', 'COMUNICAÇÃO E EXPRESSÃO', 1, 34],
  [2, 'AGR08', 'FUNDAMENTOS DE BIOLOGIA CELULAR', 1, 68],
  [3, 'AGR03', 'INTRODUÇÃO À AGRONOMIA', 1, 34],
  [4, 'AGR07', 'INTRODUÇÃO Á INFORMÁTICA', 1, 34],
  [5, 'AGR06', 'MATEMÁTICA NA AGRICULTURA', 1, 68],
  [6, 'AGR05', 'QUÍMICA INORGÂNICA E ORGÂNICA PARA CIÊNCIAS AGRÁRIAS', 1, 68],
  [7, 'AGR01', 'ZOOTECNIA GERAL', 1, 34],
  [8, 'AGR15', 'ECOLOGIA: CULTURA, SOCIEDADE E MEIO AMBIENTE', 2, 34],
  [9, 'AGR10', 'ESTATÍSTICA PARA AGRICULTURA', 2, 68],
  [10, 'AGR12', 'FÍSICA APLICADA À AGRICULTURA', 2, 68],
  [11, 'AGR09', 'GÊNESE E MORFOLOGIA DO SOLO', 2, 68],
  [12, 'AGR14', 'METODOLOGIA CIENTÍFICA (EAD)', 2, 68],
  [13, 'AGR13', 'MICROBIOLOGIA AGRÍCOLA', 2, 34],
  [14, 'AGR11', 'MORFOLOGIA E SISTEMÁTICA VEGETAL', 2, 68],
  [15, 'AGR19', 'AGROMETEOROLOGIA', 3, 68],
  [16, 'AGR16', 'BIOQUÍMICA VEGETAL', 3, 68],
  [17, 'AGR18', 'GENÉTICA BÁSICA E EVOLUÇÃO DAS PLANTAS', 3, 68],
  [18, 'AGR17', 'HIDRAULICA', 3, 68],
  [19, 'AGR02', 'MECÂNICA E MÁQUINAS AGRÍCOLAS', 3, 34],
  [20, 'AGR20', 'NOÇÕES BÁSICAS DE DESENHO TÉCNICO', 3, 34],
  [21, 'AGR21', 'PROPRIEDADES FÍSICAS, QUÍMICAS E CLASSIFICAÇÃO DOS SOLOS', 3, 34],
  [22, 'AGR26', 'ENTOMOLOGIA AGRÍCOLA', 4, 68],
  [23, 'AGR22', 'EXPERIMENTAÇÃO AGRÍCOLA', 4, 68],
  [24, 'AGR25', 'FERTILIDADE DO SOLO E NUTRIÇÃO DE PLANTAS', 4, 68],
  [25, 'AGR24', 'FISIOLOGIA VEGETAL', 4, 68],
  [26, 'AGR23', 'FITOPATOLOGIA AGRÍCOLA', 4, 68],
  [27, 'AGR27', 'ECOFISIOLOGIA DA PRODUÇÃO VEGETAL (EAD)', 5, 34],
  [28, 'AGR77', 'FORRAGICULTURA E CONSERVAÇÃO DE PASTAGENS', 5, 68, '(AGR24)'],
  [29, 'AGR32', 'FORRAGICULTURA E NUTRIÇÃO ANIMAL', 5, 34],
  [30, 'AGR29', 'IRRIGAÇÃO E DRENAGEM', 5, 68],
  [31, 'AGR33', 'MANEJO DE PLANTAS DANINHAS', 5, 68],
  [32, 'AGR31', 'MECANIZAÇÃO AGRÍCOLA', 5, 68],
  [33, 'AGR28', 'TOPOGRAFIA APLICADA AS CIÊNCIAS AGRÁRIAS', 5, 68],
  [34, 'AGR39', 'BIOTECNOLOGIA NA AGRICULTURA', 6, 34],
  [35, 'AGR40', 'ECONOMIA E ADMINISTRAÇÃO DE EMPREENDIMENTOS RURAIS (EAD)', 6, 34],
  [36, 'AGR35', 'FITOTECNIA I – GRÃOS E CEREAIS. MILHO, ARROZ, TRIGO E SORGO.', 6, 68],
  [37, 'AGR36', 'MELHORAMENTO GENÉTICO DE PLANTAS', 6, 68],
  [38, 'AGR34', 'OLERICULTURA I', 6, 68],
  [39, 'AGR38', 'SENSORIAMENTO REMOTO E GEOPROCESSAMENTO', 6, 68],
  [40, 'AGR37', 'SILVICULTURA', 6, 34],
  [41, 'AGR30', 'CONSTRUÇÕES RURAIS', 7, 34],
  [42, 'AGR41', 'FITOTECNIA II - PROTEICAS E OLEAGINOSAS - SOJA, FEIJÃO, CAUPI E AMENDOIM.', 7, 68],
  [43, 'AGR46', 'FLORICULTURA TROPICAL E PAISAGISMO', 7, 68],
  [44, 'AGR45', 'FRUTICULTURA I', 7, 34],
  [45, 'AGR42', 'HIDROLOGIA E MANEJO DE BACIAS HIDROGRÁFICAS', 7, 34],
  [46, 'AGR44', 'OLERICULTURA II', 7, 34],
  [47, 'AGR47', 'OPTATIVA (EAD)', 7, 34],
  [48, 'AGR43', 'SOCIOLOGIA E EXTENSÃO RURAL', 7, 68],
  [49, 'AGR68', 'APICULTURA E MELIPONICULTURA', 8, 34],
  [50, 'AGR48', 'FITOTECNIA III - MATÉRIAS-PRIMAS AGROINDUSTRIAIS - CANA-DE-AÇÚCAR, ALGODÃO, GIRASSOL E DENDÊ', 8, 34],
  [51, 'AGR50', 'FRUTICULTURA II', 8, 68],
  [52, 'AGR49', 'MANEJO E CONSERVAÇÃO DO SOLO E ÁGUA', 8, 34],
  [53, 'AGR54', 'OPTATIVA II', 8, 34],
  [54, 'AGR52', 'PROCESSAMENTO DE PRODUTOS AGROINDUSTRIAIS', 8, 68],
  [55, 'AGR53', 'PRODUÇÃO DE MONOGÁSTRICOS', 8, 34],
  [56, 'AGR51', 'PRODUÇÃO DE RUMINANTES', 8, 68],
  [57, 'AGR77', 'TÓPICOS ESPECIAIS EM INTEGRAÇÃO DE CONHECIMENTOS, COMPETÊNCIAS E ATUAÇÃO PROFISSIONAL EM AGRONOMIA', 8, 34],
  [58, 'AGR61', 'AGROECOLOGIA', 9, 34],
  [59, 'AGR58', 'AVALIAÇÃO E PERÍCIA TÉCNICA AGROPECUÁRIA', 9, 34],
  [60, 'AGR59', 'FISIOLOGIA E TECNOLOGIA DE PÓS-COLHEITA', 9, 68],
  [61, 'AGR60', 'FITOTECNIA IV - RAÍZES E TUBÉRCULOS - MANDIOCA, INHAME E BATATA-DOCE.', 9, 68],
  [62, 'AGR57', 'GESTÃO AMBIENTAL APLICADA À AGRONOMIA', 9, 34],
  [63, 'AGR55', 'PRODUÇÃO E TECNOLOGIA DE SEMENTES', 9, 68],
  [64, 'AGR78', 'SECAGEM E ARMAZENAMENTO DE GRÃOS', 9, 68, '(AGR55)'],
  [65, 'AGR62', 'TCC I (EAD)', 9, 34],
  [66, 'AGR56', 'TÉCNICAS DE PROPAGAÇÃO VEGETATIVA', 9, 34],
  [67, 'AGR63', 'ESTÁGIO CURRICULAR SUPERVISIONADO', 10, 300],
  [68, 'AGR64', 'TCC II', 10, 68],
  [69, 'AGR72', 'CAFEICULTURA - DO PLANTIO A QUALIDADE DE BEBIDA', 'Optativa', 34],
  [70, 'AGR75', 'CULTURAS DE INTERESSE PARA PRODUÇÃO DE BIODIESEL - MAMONA E PINHÃO MANSO', 'Optativa', 34],
  [71, 'AGR71', 'DIREITO AGRÁRIO', 'Optativa', 34],
  [72, 'AGR76', 'ESTATÍSTICA BÁSICA', 'Optativa', 68, '(AGR06)'],
  [73, 'AGR76', 'FÍSICA APLICADA A CIÊNCIAS AGRÁRIAS', 'Optativa', 68, '(AGR06)'],
  [74, 'AGR73', 'HISTÓRIA E CULTURA AFRO-BRASILEIRA E INDÍGENA', 'Optativa', 68],
  [75, 'AGR74', 'INGLÊS INSTRUMENTAL EM AGRONOMIA', 'Optativa', 34],
  [76, 'LIBRA01', 'LIBRAS – LÍNGUA BRASILEIRA DE SINAIS', 'Optativa', 68],
  [77, 'AGR69', 'PLANTAS MEDICINAIS, AROMÁTICAS E CONDIMENTARES', 'Optativa', 34],
  [78, 'AGR66', 'PROJETOS AGROPECUÁRIOS - ELABORAÇÃO, ANÁLISE E CAPTAÇÃO DE RECURSOS', 'Optativa', 34],
  [79, 'AGR65', 'PROJETOS DE EXTENSÃO RURAL', 'Optativa', 34],
  [80, 'AGR77', 'RELAÇÕES ÉTNICOS-RACIAIS', 'Optativa', 68],
  [81, 'AGR70', 'TECNOLOGIA E APLICAÇÃO DE DEFENSIVOS AGRÍCOLAS', 'Optativa', 34],
  [82, 'AGR67', 'TÓPICOS ESPECIAIS EM BOVINOCULTURA DE CORTE E LEITE', 'Optativa', 34],
];

function agroLineText(): string {
  const lines = ['GRADE CURRICULAR VERSÃO 02 DO CURSO DE AGRONOMIA', 'Nº Código Disciplina Período C.H. Pré-requisitos'];
  for (const [num, code, name, period, ch, pre] of AGRO_ROWS) {
    const periodText = period === 'Optativa' ? 'Optativa' : `${period}º Per.`;
    lines.push(`${String(num).padStart(2, '0')} (${code}) ${name} ${periodText} ${ch}${pre ? ` ${pre}` : ''}`);
  }
  return lines.join('\n');
}

describe('matriz de Agronomia do e-ORBIT (grade 02) — código fora do padrão do curso', () => {
  it('lê os 82 componentes e soma 4.482h, sem perder a linha da LIBRAS (LIBRA01)', () => {
    const grid = parseEorbitMatrixText(agroLineText());
    expect(grid).not.toBeNull();
    expect(grid!.courseName).toBe('AGRONOMIA');
    expect(grid!.components).toHaveLength(82);
    expect(matrixHoursSum(grid!.components)).toBe(4482);
    // A linha 76 entra inteira: código próprio, nome limpo, optativa no
    // último período da grade (convenção da célula "Optativa").
    expect(grid!.components.find(c => c.sortOrder === 76)).toMatchObject({
      code: 'LIBRA01', name: 'LIBRAS – LÍNGUA BRASILEIRA DE SINAIS',
      kind: 'optativa', period: 10, hoursTotal: 68,
    });
    // Códigos repetidos da fonte sobrevivem como componentes distintos.
    const countByCode = new Map<string, number>();
    for (const c of grid!.components) countByCode.set(c.code, (countByCode.get(c.code) ?? 0) + 1);
    expect(countByCode.get('AGR77')).toBe(3);
    expect(countByCode.get('AGR76')).toBe(2);
    const repeated = validateMatrixDraft(grid!.components)
      .filter(i => i.level === 'error' && i.code === 'codigo-repetido');
    expect(repeated).toHaveLength(3);
    expect(grid!.groups).toContainEqual({ kind: 'optativas', minComponents: 16, minHours: 714 });
  });

  it('aceita o código LIBRA01 também no fluxo de fragmentos', () => {
    const fragments = [
      'GRADE CURRICULARVERS', 'ÃO 02 DO CURSO DE AGRONOMIA',
      'Nº', 'Código', 'Disciplina', 'Período', 'C.H.', 'Pré-', 'requisitos',
      '01', '(AGR04)', 'COMUNICAÇÃO E EXPRESSÃO', '1º Per.', '34',
      '76', '(LIBRA01)', 'LIBRAS – LÍNGUA BRASILEIRA DE SINAIS', 'Optativa', '68',
    ].join('\n');
    const grid = parseEorbitMatrixText(fragments);
    expect(grid).not.toBeNull();
    expect(grid!.courseName).toBe('AGRONOMIA');
    expect(grid!.components).toHaveLength(2);
    expect(grid!.components[1]).toMatchObject({ code: 'LIBRA01', kind: 'optativa', hoursTotal: 68 });
  });

  it('sigla entre parênteses sem dígito continua fora: não vira código nem quebra a linha', () => {
    // "(CE)" e "(EAD)" fazem parte do nome em várias grades; o código
    // exige ao menos um dígito — a ampliação do prefixo não muda isso.
    const text = [
      'GRADE CURRICULAR VERSÃO 02 DO CURSO DE AGRONOMIA',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '01 (AGR47) OPTATIVA (EAD) 7º Per. 34',
      '02 (AGR14) METODOLOGIA CIENTÍFICA (EAD) 2º Per. 68',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(2);
    expect(grid!.components.map(c => c.code)).toEqual(['AGR47', 'AGR14']);
    expect(grid!.components[0].name).toBe('OPTATIVA (EAD)');
  });
});

describe('matriz de Enfermagem do e-ORBIT — código puramente numérico', () => {
  // A fonte cadastra parte das disciplinas da Enfermagem com código só de
  // dígitos, sempre entre parênteses na coluna de código: (06) FISIOLOGIA
  // e (07) IMUNOLOGIA na grade 01 (o importador lia 58 componentes/3.702h
  // em vez de 60/3.804h — perdia exatamente essas duas linhas), (06) nas
  // grades 03 e 04 e, na grade 10, (06) e (62)–(66) PROJETOS INTEGRADORES
  // I–V como optativas. O formato da fonte é sempre 2 dígitos com zero à
  // esquerda; é só esse formato que o parser aceita como código numérico.
  const ENF_LINES = [
    'GRADE CURRICULAR VERSÃO 01 DO CURSO DE ENFERMAGEM',
    'Nº Código Disciplina Período C.H. Pré-requisitos',
    '01 (E01) ANATOMIA I 1º Per. 108',
    '09 (06) FISIOLOGIA 2º Per. 68',
    '10 (07) IMUNOLOGIA 2º Per. 34',
  ].join('\n');

  it('linha única: lê (06) e (07) como códigos, sem confundi-los com nº da linha ou CH', () => {
    const grid = parseEorbitMatrixText(ENF_LINES);
    expect(grid).not.toBeNull();
    expect(grid!.courseName).toBe('ENFERMAGEM');
    expect(grid!.components).toHaveLength(3);
    expect(grid!.components.map(c => c.code)).toEqual(['E01', '06', '07']);
    expect(grid!.components[1]).toMatchObject({ code: '06', name: 'FISIOLOGIA', period: 2, hoursTotal: 68 });
    expect(grid!.components[2]).toMatchObject({ code: '07', name: 'IMUNOLOGIA', period: 2, hoursTotal: 34 });
    expect(matrixHoursSum(grid!.components)).toBe(210);
  });

  it('linha única: optativa com código numérico — (62) PROJETOS INTEGRADORES I (grade 10)', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 10 DO CURSO DE ENFERMAGEM',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '11 (06) FISIOLOGIA 2º Per. 68',
      '66 (62) PROJETOS INTEGRADORES I Optativa 40',
      '67 (63) PROJETOS INTEGRADORES II Optativa 60',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(3);
    expect(grid!.components[1]).toMatchObject({ code: '62', name: 'PROJETOS INTEGRADORES I', kind: 'optativa', hoursTotal: 40 });
    expect(grid!.components[2]).toMatchObject({ code: '63', name: 'PROJETOS INTEGRADORES II', kind: 'optativa', hoursTotal: 60 });
    expect(grid!.groups).toContainEqual({ kind: 'optativas', minComponents: 2, minHours: 100 });
  });

  it('fluxo de fragmentos: o token (06) entre parênteses vira código', () => {
    const fragments = [
      'GRADE CURRICULARVERS', 'ÃO 01 DO CURSO DE ENFERMAGEM',
      'Nº', 'Código', 'Disciplina', 'Período', 'C.H.', 'Pré-', 'requisitos',
      '01', '(E01)', 'ANATOMIA I', '1º Per.', '108',
      '09', '(06)', 'FISIOLOGIA', '2º Per.', '68',
      '10', '(07)', 'IMUNOLOGIA', '2º Per.', '34',
    ].join('\n');
    const grid = parseEorbitMatrixText(fragments);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(3);
    expect(grid!.components.map(c => c.code)).toEqual(['E01', '06', '07']);
    expect(grid!.components[1]).toMatchObject({ name: 'FISIOLOGIA', period: 2, hoursTotal: 68 });
  });

  it('guarda: (6) com um dígito só não é o formato da fonte — a linha não vira componente', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE ENFERMAGEM',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '01 (E01) ANATOMIA I 1º Per. 108',
      '09 (6) FISIOLOGIA 2º Per. 68',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components.map(c => c.code)).toEqual(['E01']);
  });

  it('guarda: parêntese com dígitos dentro do NOME não vira código; (06) como pré-requisito não vira componente', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE ENFERMAGEM',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '03 (E04) BIOLOGIA (06) CELULAR 1º Per. 68',
      '11 (E12) PARASITOLOGIA 2º Per. 34 (06)',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(2);
    expect(grid!.components[0]).toMatchObject({ code: 'E04', name: 'BIOLOGIA (06) CELULAR' });
    expect(grid!.components[1]).toMatchObject({ code: 'E12', name: 'PARASITOLOGIA' });
    expect(grid!.components[1].prerequisites).toEqual([{ rawText: '(06)', kind: 'pre' }]);
  });
});

describe('matriz de Gestão Comercial EAD desativado do e-ORBIT — código com ponto e hífen', () => {
  // A fonte cadastra os códigos desta grade com ponto E hífen entre os
  // grupos: (G.C-03), (G.C-02), (G.C-01)… Com o padrão antigo (só
  // letras+dígitos) NENHUMA linha casava e a importação era recusada por
  // inteiro: "Nenhuma matriz do e-ORBIT reconhecida no PDF" (produção,
  // 21/12/2026). Na leitura por posição, a célula estreita do código
  // quebra no meio — "(G.C-" numa sub-linha, "03)" na seguinte — e a
  // montagem da faixa entrega a linha com um espaço dentro do código:
  // "(G.C- 03)". As linhas abaixo são exatamente as que a leitura por
  // posição do PDF real entrega (13 componentes, 1.640h).
  const GC_LINES = [
    'GRADE CURRICULAR VERSÃO 01 DO CURSO DE TECNOLOGIA EM GESTÃO COMERCIAL - EAD - DESATIVADO',
    'Nº Código Disciplina Período C.H. Pré-requisitos',
    '01 (G.C- 03) CONTABILIDADE GERAL 1º Per. 140',
    '02 (G.C- 02) EMPREENDEDORISMO 1º Per. 140',
    '03 (G.C- 01) TEORIA GERAL DA ADMINISTRAÇÃO 1º Per. 120',
    '04 (G.C- 05) ECONOMIA 2º Per. 120',
    '05 (G.C- 04) GESTÃO POR COMPETÊNCIA 2º Per. 140',
    '06 (G.C- 06) MATEMÁTICA FINANCEIRA 2º Per. 140',
    '07 (G.C- 08) GESTÃO DE EQUIPES 3º Per. 140',
    '08 (G.C- 07) NEGOCIAÇÃO 3º Per. 120',
    '09 (G.C- 09) RELACIONAMENTO 3º Per. 140',
    '10 (G.C- 10) COMPORTAMENTO DO CONSUMIDOR 4º Per. 120',
    '11 (G.C- 12) CRESCIMENTO E EXPANSÃO 4º Per. 140',
    '12 (G.C- 11) MARKETING 4º Per. 140',
    '13 (G.C- 00) LIBRAS Optativa 40',
  ].join('\n');

  it('lê os 13 componentes e soma 1.640h; o espaço da quebra da célula sai do código', () => {
    const grid = parseEorbitMatrixText(GC_LINES);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(13);
    expect(matrixHoursSum(grid!.components)).toBe(1640);
    expect(grid!.components.map(c => c.code)).toEqual([
      'G.C-03', 'G.C-02', 'G.C-01', 'G.C-05', 'G.C-04', 'G.C-06', 'G.C-08',
      'G.C-07', 'G.C-09', 'G.C-10', 'G.C-12', 'G.C-11', 'G.C-00',
    ]);
    expect(grid!.components[0]).toMatchObject({ code: 'G.C-03', name: 'CONTABILIDADE GERAL', period: 1, hoursTotal: 140 });
    expect(grid!.components[12]).toMatchObject({ code: 'G.C-00', name: 'LIBRAS', kind: 'optativa', hoursTotal: 40 });
  });

  it('aceita o código com ponto e hífen também sem o espaço da quebra', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE TECNOLOGIA EM GESTÃO COMERCIAL - EAD - DESATIVADO',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '01 (G.C-03) CONTABILIDADE GERAL 1º Per. 140',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toEqual([
      expect.objectContaining({ code: 'G.C-03', name: 'CONTABILIDADE GERAL', hoursTotal: 140 }),
    ]);
  });

  it('código só com hífen (F-50, Fisioterapia) entra na forma de linha', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 02 DO CURSO DE FISIOTERAPIA',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '01 (F-50) ESTÁGIO SUPERVISIONADO I 9º Per. 200',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components[0]).toMatchObject({ code: 'F-50', name: 'ESTÁGIO SUPERVISIONADO I', period: 9, hoursTotal: 200 });
  });

  it('código com ponto entre todos os grupos e ponto final (LD.GE.164.) entra no fluxo de fragmentos', () => {
    // Pedagogia Semipresencial e os cursos LD.*: o código é
    // "(LD.GE.164.)" — grupos separados por ponto, com ponto final.
    const fragments = [
      'GRADE CURRICULARVERS', 'ÃO 01 DO CURSO DE PEDAGOGIA',
      'Nº', 'Código', 'Disciplina', 'Período', 'C.H.', 'Pré-', 'requisitos',
      '01', '(LD.GE.164.)', 'LIBRAS', 'Optativa', '100',
      '02', '(LD.GN.004)', 'METODOLOGIA CIENTÍFICA', '1º Per.', '100',
    ].join('\n');
    const grid = parseEorbitMatrixText(fragments);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(2);
    expect(grid!.components[0]).toMatchObject({ code: 'LD.GE.164.', name: 'LIBRAS', kind: 'optativa', hoursTotal: 100 });
    expect(grid!.components[1]).toMatchObject({ code: 'LD.GN.004', name: 'METODOLOGIA CIENTÍFICA', period: 1, hoursTotal: 100 });
  });

  it('guarda: sigla com ponto e sem dígito (E.A.D) continua fora — não vira código', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE TECNOLOGIA EM GESTÃO COMERCIAL - EAD - DESATIVADO',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '01 (G.C-03) CONTABILIDADE GERAL (E.A.D) 1º Per. 140',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(1);
    expect(grid!.components[0]).toMatchObject({ code: 'G.C-03', name: 'CONTABILIDADE GERAL (E.A.D)' });
  });
});

describe('matrizes do e-ORBIT — componentes perdidos recuperados (inventário 2026-12-21)', () => {
  it('código sem dígito com separador (LD.GN, Tec. Gestão Pública EAD grade 01, nº 11)', () => {
    // Linhas exatamente como a leitura por posição entrega: o nº 11 é
    // "(LD.GN)" — código de verdade na fonte (cf. LD.GN.004), mas sem o
    // sufixo numérico; o lookahead de dígito descartava a linha.
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE TECNOLOGIA EM GESTÃO PÚBLICA - EAD',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '10 (GESPUBEAD2) DIREITO PÚBLICO 4º Per. 120',
      '11 (LD.GN) FORMAÇÃO DE LÍDERES E GESTÃO DE EQUIPES 4º Per. 120',
      '12 (GP10) LICITAÇÕES E CONTRATOS 4º Per. 120',
      '14 (GP00) LIBRAS Optativa 40',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(4);
    expect(grid!.components[1]).toMatchObject({
      code: 'LD.GN', name: 'FORMAÇÃO DE LÍDERES E GESTÃO DE EQUIPES', period: 4, hoursTotal: 120,
    });
  });

  it('guarda: sigla sem dígito e sem separador na coluna de código (EAD) não vira componente', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE EXEMPLO',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '01 (EAD) DISCIPLINA SEM CÓDIGO REAL 1º Per. 60',
      '02 (A01) DISCIPLINA COM CÓDIGO 1º Per. 60',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components.map(c => c.code)).toEqual(['A01']);
  });

  it('código numérico de 3 dígitos (118, GRH presencial grade 01, nº 16)', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE TECNOLOGIA EM GESTÃO DE RECURSOS HUMANOS',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '15 (16) RECRUTAMENTO E SELEÇÃO DE PESSOAL 3º Per. 68',
      '16 (118) RESPONSABILIDADE SÓCIO-AMBIENTAL 3º Per. 68',
      '17 (22) DIREITO TRABALHISTA E PREVIDENCIÁRIO 4º Per. 68',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(3);
    expect(grid!.components[1]).toMatchObject({
      code: '118', name: 'RESPONSABILIDADE SÓCIO-AMBIENTAL', period: 3, hoursTotal: 68,
    });
  });

  it('código com espaço entre grupos (PED EAD13, Pedagogia EAD grade 03, nº 15–18)', () => {
    // O nº 15 é o caso entremeado: a célula do código quebra em
    // "PED"/"EAD11" e a leitura por posição intercala a 1ª linha do
    // nome dentro dos parênteses. Nos nº 16–18 o código sai inteiro,
    // com um espaço simples entre os grupos. O código entra sem
    // espaços (PEDEAD11), mesma normalização do espaço intra-código.
    const text = [
      'GRADE CURRICULAR VERSÃO 03 DO CURSO DE PEDAGOGIA - EAD',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '14 (08) CURRÍCULO 5º Per. 100',
      '15 (PED ENSINO DE CIÊNCIAS E MEIO  EAD11) AMBIENTE 5º Per. 100',
      '16 (PED EAD13) ENSINO DE MATEMÁTICA 5º Per. 100',
      '17 (PED EAD14) ESTÁGIO SUPERVISIONADO EM GESTÃO ESCOLAR 5º Per. 100',
      '18 (PED EAD14) GESTÃO EDUCACIONAL E ESCOLAR 5º Per. 100',
      '19 (PED10) EDUCAÇÃO EM ESPAÇOS NÃO ESCOLARES 6º Per. 100',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(6);
    expect(grid!.components[1]).toMatchObject({
      code: 'PEDEAD11', name: 'ENSINO DE CIÊNCIAS E MEIO AMBIENTE', period: 5, hoursTotal: 100,
    });
    expect(grid!.components[2]).toMatchObject({ code: 'PEDEAD13', name: 'ENSINO DE MATEMÁTICA' });
    expect(grid!.components[3]).toMatchObject({ code: 'PEDEAD14', name: 'ESTÁGIO SUPERVISIONADO EM GESTÃO ESCOLAR' });
    expect(grid!.components[4]).toMatchObject({ code: 'PEDEAD14', name: 'GESTÃO EDUCACIONAL E ESCOLAR' });
  });

  it('nome quebrado ao redor da linha (Farmácia grade 03, nº 49)', () => {
    // A leitura por posição entrega a 1ª linha do nome ACIMA da linha
    // do componente e a continuação ("SUS") ABAIXO; a linha do
    // componente sai sem nome. As linhas "(E53) (FAR19)" e "(FARM09)"
    // são derramamento de pré-requisitos e não podem virar nome.
    const text = [
      'GRADE CURRICULAR VERSÃO 03 DO CURSO DE FARMACIA',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '48 (E42) CITOLOGIA CLINICA 8º Per. 68',
      '(E53) (FAR19)',
      'ESTÁGIO FARMACÊUTICO IV – FARMÁCIA PÚBLICA DO',
      '49 (12) 8º Per. 90 (E61) (E39)',
      'SUS',
      '(FARM09)',
      '50 (FARM04) FITOTERAPIA 8º Per. 68',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components).toHaveLength(3);
    expect(grid!.components[1]).toMatchObject({
      code: '12', name: 'ESTÁGIO FARMACÊUTICO IV – FARMÁCIA PÚBLICA DO SUS', period: 8, hoursTotal: 90,
    });
  });

  it('guarda: linha sem nome e sem linha órfã vizinha continua descartada', () => {
    const text = [
      'GRADE CURRICULAR VERSÃO 01 DO CURSO DE EXEMPLO',
      'Nº Código Disciplina Período C.H. Pré-requisitos',
      '01 (A01) DISCIPLINA UM 1º Per. 60',
      '02 (A02) 1º Per. 60',
      '03 (A03) DISCIPLINA TRÊS 1º Per. 60',
    ].join('\n');
    const grid = parseEorbitMatrixText(text);
    expect(grid).not.toBeNull();
    expect(grid!.components.map(c => c.code)).toEqual(['A01', 'A03']);
  });
});
