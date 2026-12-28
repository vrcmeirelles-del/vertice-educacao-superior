/**
 * Avalia 360° Escolar — checklist técnico do caderno.
 * Reaproveita as regras puras e determinísticas de lib/avalia360/item-checklist
 * (mesmos códigos e limiares versionados), adaptando o vocabulário ao tier
 * escolas: o vínculo curricular da questão é a habilidade BNCC (chave hab:),
 * e nenhum recorte de curso/semestre/exame do superior é aplicado — por isso
 * o período do superior não é passado às regras de Bloom.
 */
import {checkAssessment, type ChecklistQuestion, type ChecklistResult} from '../avalia360/item-checklist';
import {skillKeyOf, type EscolaPurpose, type EscolaQuestion} from './question';

/** Mensagens reescritas para o vocabulário escolar, por código estável da regra. */
const SCHOOL_MESSAGES: Record<string, string> = {
  SEM_VINCULO_CURRICULAR: 'Questão sem habilidade BNCC vinculada.',
  SOMATIVA_SEM_COMPETENCIA: 'Avaliação somativa: vincule a questão a ao menos uma habilidade BNCC.',
};

export function escolaChecklistQuestions(questions: EscolaQuestion[]): ChecklistQuestion[] {
  return questions.map(q => ({
    kind: q.kind, statement: q.statement, options: q.options, correctOptionId: q.correctOptionId,
    answerJustification: q.answerJustification, rubric: q.rubric, expectedAnswer: q.expectedAnswer,
    points: q.points,
    competencyIds: q.skill ? [q.skillKey ?? skillKeyOf(q.skill)] : [],
    topicIds: [],
    images: q.images.map(im => ({altText: im.altText, rightsStatus: im.rightsStatus})),
    ...(q.bloomLevel ? {bloomLevel: q.bloomLevel} : {}),
    ...(q.rubricCriteria?.length ? {rubricCriteria: q.rubricCriteria} : {}),
  }));
}

export function checkEscolaAssessment(questions: EscolaQuestion[], purpose: EscolaPurpose): ChecklistResult {
  const result = checkAssessment(escolaChecklistQuestions(questions), undefined, {purpose});
  return {
    ...result,
    issues: result.issues.map(issue =>
      SCHOOL_MESSAGES[issue.code] ? {...issue, message: SCHOOL_MESSAGES[issue.code]} : issue),
  };
}
