/**
 * Avalia 360° Escolar — Banco de Questões: contrato independente do caderno.
 * Registros imutáveis no conteúdo; a curadoria muda apenas a situação.
 * Reutilizar sempre cria nova ID na avaliação e preserva a origem.
 */
import {normalizeSkillPart, skillKeyOf, type EscolaQuestion, type EscolaSkill} from './question';

export type EscolaBankStatus = 'rascunho' | 'em_curadoria' | 'validada';
export const ESCOLA_BANK_STATUS_LABELS: Record<EscolaBankStatus, string> = {
  rascunho: 'rascunho', em_curadoria: 'em curadoria', validada: 'validada',
};
export interface EscolaBankQuestion {
  bankId: string; revision: number; status: EscolaBankStatus;
  institutionId: string; segmentId: string; discipline: string; createdAt: string;
  indexLabels?: string[];
  /** Habilidade BNCC da questão (opcional) e sua chave estável hab:. */
  skill?: EscolaSkill; skillKey?: string;
  sourceAssessmentId?: string;
  question: Omit<EscolaQuestion, 'images'> & {images: []};
}
const normalized = (v: string) => v.normalize('NFKC').trim().toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ');
/** Prepara o registro do banco a partir de uma questão do estúdio. */
export function prepareEscolaBankQuestion(args: {
  institutionId: string; segmentId: string; discipline: string;
  question: EscolaQuestion; createdAt: string; bankId: string; indexLabels?: string[];
}): EscolaBankQuestion {
  const {question: q} = args;
  if (!args.institutionId || !args.segmentId || !args.discipline.trim()) throw Error('Selecione instituição, etapa e disciplina.');
  if (!args.bankId.trim() || !Number.isFinite(Date.parse(args.createdAt))) throw Error('Identificador do banco inválido.');
  if (q.images.length) throw Error('Questões com imagens exigem armazenamento privado de mídia; não podem ser arquivadas no banco.');
  if (q.statement.trim().length < 10) throw Error('Complete o enunciado da questão.');
  if (!Number.isFinite(q.points) || q.points <= 0) throw Error('Informe pontuação positiva.');
  if (q.kind === 'objetiva') {
    if (q.options.length < 2 || q.options.some(o => !o.text.trim())) throw Error('Complete todas as alternativas.');
    if (!q.options.some(o => o.id === q.correctOptionId)) throw Error('Selecione o gabarito.');
    if (!q.answerJustification?.trim()) throw Error('Justifique a resposta correta antes de arquivar a objetiva.');
    if (new Set(q.options.map(o => normalized(o.text))).size !== q.options.length) throw Error('Há alternativas duplicadas.');
  } else {
    if (!Number.isInteger(q.answerLines ?? 8) || (q.answerLines ?? 8) < 3 || (q.answerLines ?? 8) > 60) throw Error('Informe de 3 a 60 linhas na discursiva.');
    if (!q.rubric.trim() && !q.rubricCriteria?.length) throw Error('Defina a rubrica da questão discursiva.');
    if (!q.expectedAnswer?.trim()) throw Error('Informe o padrão de resposta esperado antes de arquivar a discursiva.');
  }
  let skill: EscolaSkill | undefined, skillKey: string | undefined;
  if (q.skill) {
    const code = normalizeSkillPart(q.skill.code), title = normalizeSkillPart(q.skill.title);
    if (!code || !title) throw Error('Informe código e título da habilidade BNCC, ou deixe os dois em branco.');
    skill = {code, title};
    skillKey = skillKeyOf(skill);
  }
  return {bankId: args.bankId, revision: 1, institutionId: args.institutionId, segmentId: args.segmentId,
    discipline: args.discipline.trim(), createdAt: args.createdAt, status: 'rascunho',
    ...(skill ? {skill, skillKey} : {}),
    indexLabels: [...new Set([
      ...(args.indexLabels ?? []), q.spreadsheetMetadata?.topic ?? '',
      ...(q.spreadsheetMetadata?.keywords.split(',') ?? []),
    ].map(label => label.trim()).filter(Boolean))],
    question: {...q, spreadsheetMetadata: q.spreadsheetMetadata ? {...q.spreadsheetMetadata} : undefined,
      id: args.bankId, sourceBankId: undefined, disciplineId: args.discipline.trim(),
      options: q.options.map(o => ({...o})), purpose: [...q.purpose], images: []}};
}
export function filterEscolaBankQuestions(list: EscolaBankQuestion[], args: {
  institutionId: string; segmentId: string; discipline?: string; query?: string; status?: EscolaBankStatus | '';
}): EscolaBankQuestion[] {
  const normalizeSearch = (value: string) => normalized(value).normalize('NFD').replace(/\p{M}/gu, '');
  const disc = normalized(args.discipline || ''), search = normalizeSearch(args.query || '');
  return list.filter(q => q.institutionId === args.institutionId && q.segmentId === args.segmentId
    && (!disc || normalized(q.discipline) === disc)
    && (!args.status || q.status === args.status)
    && (!search || normalizeSearch([q.question.statement, q.discipline, ...(q.indexLabels ?? []),
        q.skill?.code ?? '', q.skill?.title ?? '', q.skillKey ?? ''].join(' ')).includes(search)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
export function reuseEscolaBankQuestion(record: EscolaBankQuestion, newId: string, discipline: string): EscolaQuestion {
  if (!newId.trim() || newId === record.bankId) throw Error('A questão reutilizada exige novo identificador.');
  if (normalized(discipline) !== normalized(record.discipline)) throw Error('Disciplina incompatível com o item do banco.');
  return {...record.question, spreadsheetMetadata: record.question.spreadsheetMetadata ? {...record.question.spreadsheetMetadata} : undefined,
    id: newId, disciplineId: discipline, sourceBankId: record.bankId,
    ...(record.skill ? {skill: {...record.skill}, skillKey: record.skillKey ?? skillKeyOf(record.skill)} : {}),
    options: record.question.options.map(o => ({...o})),
    purpose: [...record.question.purpose], images: []};
}
