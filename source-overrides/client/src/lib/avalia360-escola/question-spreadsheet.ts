/**
 * Avalia 360° Escolar — leitura da aba Questões da planilha-modelo.
 * Sem catálogo curricular do superior: o tema é texto livre de organização e
 * a habilidade BNCC entra por código + título (os dois juntos, ou nenhum).
 */
import {normalizeSkillPart, skillKeyOf, type EscolaPurpose, type EscolaQuestion} from './question';

const letters = ['A', 'B', 'C', 'D', 'E'];
const normalize = (value: string) => value.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export interface EscolaParseResult { questions: EscolaQuestion[]; errors: string[]; warnings: string[]; }

export function parseEscolaQuestionRows(rows: unknown[][], disciplineId: string): EscolaParseResult {
  const [header, ...data] = rows;
  if (!header) throw Error('A aba Questões está vazia.');
  const positions = new Map(header.map((cell, index) => [normalize(String(cell ?? '')), index]));
  if (!['Tipo', 'Enunciado', 'Pontuação', 'Dificuldade', 'Finalidade'].every(key => positions.has(normalize(key))))
    throw Error('Confira os cabeçalhos da aba Questões no modelo do Avalia 360° Escolar.');
  const questions: EscolaQuestion[] = [];
  const errors: string[] = [], warnings: string[] = [];
  data.forEach((cells, index) => {
    if (cells.every(cell => cell == null || String(cell).trim() === '')) return;
    const row = index + 2;
    const value = (key: string) => String(cells[positions.get(normalize(key)) ?? -1] ?? '').trim();
    const error = (key: string, message: string) => errors.push(`Linha ${row} · ${key}: ${message}`);
    const warning = (key: string, message: string) => warnings.push(`Linha ${row} · ${key}: ${message}`);
    const kind = normalize(value('Tipo'));
    const purpose = normalize(value('Finalidade'));
    const statement = value('Enunciado');
    const points = Number(value('Pontuação').replace(',', '.'));
    const difficulty = Number(value('Dificuldade'));
    const invalidBefore = errors.length;
    if (kind !== 'objetiva' && kind !== 'discursiva') error('Tipo', 'use Objetiva ou Discursiva.');
    if (purpose !== 'diagnostica' && purpose !== 'formativa' && purpose !== 'somativa') error('Finalidade', 'use Diagnóstica, Formativa ou Somativa.');
    if (statement.length < 10) error('Enunciado', 'informe pelo menos 10 caracteres.');
    if (!Number.isFinite(points) || points <= 0) error('Pontuação', 'informe um número positivo.');
    if (![1, 2, 3, 4, 5].includes(difficulty)) error('Dificuldade', 'informe um inteiro de 1 a 5.');
    const options = kind === 'objetiva' ? letters.map(id => ({id, text: value('Alternativa ' + id)})).filter(option => option.text) : [];
    const correctOptionId = kind === 'objetiva' ? value('Gabarito').toUpperCase() : '';
    const answerJustification = kind === 'objetiva' ? value('Justificativa do gabarito') : '';
    const expectedAnswer = kind === 'discursiva' ? value('Resposta esperada') : '';
    const rubric = kind === 'discursiva' ? value('Rubrica de correção') : '';
    const answerLines = Number(value('Linhas de resposta') || 8);
    if (kind === 'objetiva') {
      if (options.length < 2) error('Alternativas', 'preencha pelo menos duas opções.');
      if (new Set(options.map(option => normalize(option.text))).size !== options.length) error('Alternativas', 'remova opções duplicadas.');
      if (!options.some(option => option.id === correctOptionId)) error('Gabarito', 'escolha uma alternativa preenchida.');
      if (!answerJustification) error('Justificativa do gabarito', 'preencha a justificativa.');
    }
    if (kind === 'discursiva') {
      if (!expectedAnswer) error('Resposta esperada', 'preencha o padrão de resposta.');
      if (!rubric) error('Rubrica de correção', 'preencha os critérios.');
      if (!Number.isInteger(answerLines) || answerLines < 3 || answerLines > 60) error('Linhas de resposta', 'informe um inteiro de 3 a 60.');
    }
    const skillCode = normalizeSkillPart(value('Habilidade (código)'));
    const skillTitle = normalizeSkillPart(value('Habilidade (título)'));
    if ((skillCode && !skillTitle) || (!skillCode && skillTitle))
      error('Habilidade BNCC', 'informe código e título da habilidade, ou deixe os dois em branco.');
    if (skillCode.length > 40) error('Habilidade (código)', 'código com no máximo 40 caracteres.');
    if (skillTitle.length > 200) error('Habilidade (título)', 'título com no máximo 200 caracteres.');
    if (errors.length !== invalidBefore) return;
    const fileName = value('Arquivo de imagem');
    if (fileName) warning('Arquivo de imagem', `anexe “${fileName}” na revisão da questão.`);
    const skill = skillCode && skillTitle ? {code: skillCode, title: skillTitle} : undefined;
    questions.push({
      id: crypto.randomUUID(), disciplineId, kind: kind as EscolaQuestion['kind'], statement, points,
      estimatedDifficulty: difficulty as EscolaQuestion['estimatedDifficulty'],
      purpose: [purpose as EscolaPurpose],
      options: kind === 'discursiva' ? letters.map(id => ({id, text: ''})) : options, correctOptionId,
      answerJustification, expectedAnswer, rubric, answerLines: kind === 'discursiva' ? answerLines : 8,
      ...(skill ? {skill, skillKey: skillKeyOf(skill)} : {}),
      images: [],
      spreadsheetMetadata: {topic: value('Tema'), keywords: value('Palavras-chave'),
        fileName, imagePosition: value('Posição da imagem'), caption: value('Legenda'), altText: value('Descrição acessível')},
    });
  });
  if (!questions.length && !errors.length) errors.push('Preencha ao menos uma questão na aba Questões.');
  return {questions, errors, warnings};
}
