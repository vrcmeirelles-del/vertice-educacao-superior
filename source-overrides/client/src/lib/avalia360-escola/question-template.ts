/**
 * Avalia 360° Escolar — modelo de planilha (.xlsx) para elaborar questões.
 * Abas: "Instruções", "Cabeçalho" (dados da avaliação) e "Questões".
 * No lugar de curso/semestre/competências do superior, o modelo escolar usa
 * etapa, ano letivo, período avaliativo e habilidade BNCC (código e título).
 * Gerado no navegador, sem servidor: reaproveita o gerador de xlsx do Avalia.
 */
import {buildXlsx, listValidation} from '../avalia360/xlsx';

export const ESCOLA_HEADER_FIELDS = [
  ['Etapa', 'Etapa (segmento) da avaliação, como aparece no portal. A etapa escolhida na tela prevalece.'],
  ['Disciplina', 'Ex.: Matemática, Língua Portuguesa, Ciências.'],
  ['Ano letivo', 'Ano da avaliação. Ex.: 2027.'],
  ['Período avaliativo', 'Ex.: 1º bimestre, 2º trimestre, Anual.'],
  ['Finalidade predominante', 'Diagnóstica, Formativa ou Somativa.'],
  ['Título da avaliação', 'Ex.: Avaliação de Matemática — 1º bimestre.'],
  ['Nome do professor', 'Nome que aparece no caderno.'],
  ['Instruções da avaliação', 'Texto que aparece no início do caderno.'],
] as const;
export type EscolaHeaderField = typeof ESCOLA_HEADER_FIELDS[number][0];
export type EscolaHeaderValues = Partial<Record<EscolaHeaderField, string>>;

export const ESCOLA_QUESTION_COLUMNS = [
  ['Tipo', 'Obrigatório. Objetiva ou Discursiva.'],
  ['Enunciado', 'Obrigatório. Pelo menos 10 caracteres.'],
  ['Pontuação', 'Obrigatório. Número positivo (ex.: 1 ou 1,5).'],
  ['Dificuldade', 'Obrigatório. Inteiro de 1 (fácil) a 5 (difícil).'],
  ['Finalidade', 'Obrigatório. Diagnóstica, Formativa ou Somativa.'],
  ['Alternativa A', 'Objetiva: preencha pelo menos duas alternativas.'],
  ['Alternativa B', ''], ['Alternativa C', ''], ['Alternativa D', ''], ['Alternativa E', ''],
  ['Gabarito', 'Objetiva: letra de uma alternativa preenchida.'],
  ['Justificativa do gabarito', 'Objetiva: obrigatório.'],
  ['Resposta esperada', 'Discursiva: obrigatório.'],
  ['Rubrica de correção', 'Discursiva: obrigatório (critérios e pontos).'],
  ['Linhas de resposta', 'Discursiva: inteiro de 3 a 60 (padrão 8).'],
  ['Tema', 'Opcional. Assunto da questão, para organização e busca.'],
  ['Habilidade (código)', 'Opcional. Código BNCC da habilidade, ex.: EF05MA01. Preencha junto com o título.'],
  ['Habilidade (título)', 'Opcional. Título da habilidade BNCC. Preencha junto com o código.'],
  ['Palavras-chave', 'Opcional. Separadas por vírgula.'],
  ['Arquivo de imagem', 'Opcional. Nome do arquivo; a imagem é anexada depois, na revisão da questão.'],
  ['Posição da imagem', 'Opcional. Ex.: antes do enunciado.'],
  ['Legenda', 'Opcional.'],
  ['Descrição acessível', 'Opcional. Descrição da imagem para leitores de tela.'],
] as const;

const EXAMPLES: string[][] = [
  ['Objetiva', 'Uma caixa tem 6 pacotes com 8 lápis em cada pacote. Quantos lápis há no total?', '1', '2', 'Formativa',
   '40 lápis', '48 lápis', '42 lápis', '14 lápis', '56 lápis', 'B',
   'Multiplicação: 6 × 8 = 48 lápis.', '', '', '', 'Multiplicação', 'EF05MA01',
   'Resolver e elaborar problemas de multiplicação com números naturais', 'multiplicação, operações', '', '', '', ''],
  ['Discursiva', 'Leia o trecho e explique, com suas palavras, por que o personagem decidiu voltar para casa.', '2', '3', 'Somativa',
   '', '', '', '', '', '', '',
   'Resposta que identifica o motivo do personagem no texto e o explica com palavras próprias, citando um trecho como apoio.',
   'Identificação do motivo (1,0); explicação com palavras próprias (0,5); apoio em trecho do texto (0,5).', '10',
   'Leitura e interpretação', 'EF35LP04', 'Inferir informações implícitas nos textos lidos', 'leitura, interpretação', '', '', '', ''],
];

export interface EscolaTemplateInput { header: EscolaHeaderValues; }

export function buildEscolaQuestionTemplate(input: EscolaTemplateInput): Uint8Array {
  const instructions: string[][] = [
    ['Modelo de questões — Avalia 360° Escolar'],
    [''],
    ['1. Confira a aba Cabeçalho: ela traz os dados da avaliação. O que você preencher lá é aplicado ao importar.'],
    ['2. Escreva uma questão por linha na aba Questões, a partir da linha 2. As duas linhas de exemplo podem ser apagadas ou substituídas.'],
    ['3. Não altere os títulos da linha 1 da aba Questões.'],
    ['4. Linhas com erro são apontadas na importação; nada é salvo até você conferir e salvar o caderno.'],
    ['5. Habilidade BNCC é opcional: preencha código e título juntos, ou deixe os dois em branco.'],
    ['6. Imagens: informe o nome do arquivo e anexe a imagem na revisão da questão, depois de importar.'],
    [''], ['Colunas da aba Questões'],
    ...ESCOLA_QUESTION_COLUMNS.map(([name, help]) => [`• ${name}${help ? ': ' + help : ''}`]),
  ];
  const header: string[][] = [['Campo', 'Valor', 'Orientação'], ...ESCOLA_HEADER_FIELDS.map(([f, help]) => [f, input.header[f] ?? '', help])];
  const purpose = input.header['Finalidade predominante'] || 'Formativa';
  const examples = EXAMPLES.map(r => { const x = [...r]; x[4] = x[4] || purpose; return x; });
  const questions: string[][] = [ESCOLA_QUESTION_COLUMNS.map(([n]) => n), ...examples];
  const validations = `<dataValidations count="4">${listValidation('A2:A500', ['Objetiva', 'Discursiva'])}${listValidation('D2:D500', ['1', '2', '3', '4', '5'])}${listValidation('E2:E500', ['Diagnóstica', 'Formativa', 'Somativa'])}${listValidation('K2:K500', ['A', 'B', 'C', 'D', 'E'])}</dataValidations>`;
  const headerValidation = `<dataValidations count="1">${listValidation('B6', ['Diagnóstica', 'Formativa', 'Somativa'])}</dataValidations>`;
  return buildXlsx([
    {name: 'Instruções', rows: instructions, widths: [120]},
    {name: 'Cabeçalho', rows: header, widths: [28, 60, 48], headerRow: true, validations: headerValidation},
    {name: 'Questões', rows: questions, widths: ESCOLA_QUESTION_COLUMNS.map(([n]) => n === 'Enunciado' ? 60 : /Alternativa|Justificativa|Resposta|Rubrica|Habilidade \(título\)/.test(n) ? 36 : 16), headerRow: true, freeze: true, validations},
  ], 2);
}

/** Lê a aba Cabeçalho (Campo | Valor). Campos desconhecidos são ignorados. */
export function parseEscolaHeaderRows(rows: unknown[][]): EscolaHeaderValues {
  const norm = (v: string) => v.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const known = new Map(ESCOLA_HEADER_FIELDS.map(([f]) => [norm(f), f]));
  const out: EscolaHeaderValues = {};
  for (const r of rows.slice(1)) {
    const field = known.get(norm(String(r?.[0] ?? ''))); const value = String(r?.[1] ?? '').trim();
    if (field && value) out[field] = value;
  }
  return out;
}
