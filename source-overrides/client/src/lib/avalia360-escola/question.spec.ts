import {describe, expect, it} from 'vitest';
import {
  escolaQuestionsFromSnapshot, newEscolaQuestion, sanitizeEscolaQuestion, skillKeyOf,
  validateEscolaQuestion, type EscolaQuestion,
} from './question';

const objetiva = (part: Partial<EscolaQuestion> = {}): EscolaQuestion => ({
  ...newEscolaQuestion('Matemática'),
  statement: 'Quanto é seis vezes oito?',
  options: [{id: 'A', text: '40'}, {id: 'B', text: '48'}, {id: 'C', text: '42'}],
  correctOptionId: 'B', answerJustification: '6 × 8 = 48.',
  ...part,
});
const discursiva = (part: Partial<EscolaQuestion> = {}): EscolaQuestion => ({
  ...newEscolaQuestion('Língua Portuguesa'), kind: 'discursiva',
  statement: 'Explique com suas palavras o motivo da volta do personagem.',
  options: [], correctOptionId: '', rubric: 'Identificação do motivo (1,0).',
  expectedAnswer: 'O personagem volta porque sente falta da família.',
  ...part,
});

describe('habilidade BNCC escolar', () => {
  it('gera a chave hab: com o mesmo algoritmo do servidor', () => {
    expect(skillKeyOf({code: ' EF05MA01 ', title: 'Resolver  problemas   de adição'}))
      .toBe('hab:EF05MA01|Resolver problemas de adição');
  });
  it('habilidade é opcional, mas código e título andam juntos', () => {
    expect(validateEscolaQuestion(objetiva()).filter(i => i.code === 'INCOMPLETE_SKILL')).toHaveLength(0);
    const issues = validateEscolaQuestion(objetiva({skill: {code: 'EF05MA01', title: ''}}));
    expect(issues.map(i => i.code)).toContain('INCOMPLETE_SKILL');
  });
});

describe('validação da questão escolar', () => {
  it('aceita objetiva completa e discursiva completa', () => {
    expect(validateEscolaQuestion(objetiva())).toEqual([]);
    expect(validateEscolaQuestion(discursiva())).toEqual([]);
  });
  it('reprova objetiva sem gabarito e sem justificativa', () => {
    const codes = validateEscolaQuestion(objetiva({correctOptionId: '', answerJustification: ''})).map(i => i.code);
    expect(codes).toContain('INVALID_KEY');
    expect(codes).toContain('MISSING_JUSTIFICATION');
  });
  it('reprova discursiva sem padrão de resposta', () => {
    expect(validateEscolaQuestion(discursiva({expectedAnswer: ''})).map(i => i.code)).toContain('MISSING_EXPECTED_ANSWER');
  });
  it('rubrica estruturada precisa somar a pontuação da questão', () => {
    const q = discursiva({points: 2, rubricCriteria: [{id: 'c1', label: 'Motivo', points: 1}]});
    expect(validateEscolaQuestion(q).map(i => i.code)).toContain('RUBRIC_SUM_MISMATCH');
    const ok = discursiva({points: 2, rubricCriteria: [{id: 'c1', label: 'Motivo', points: 2}]});
    expect(validateEscolaQuestion(ok)).toEqual([]);
  });
});

describe('sanitização para o snapshot', () => {
  it('grava habilidade e chave hab:, e limpa o mapa de erros da alternativa correta', () => {
    const q = objetiva({skill: {code: 'EF05MA01', title: 'Resolver problemas de multiplicação'},
      distractorNotes: {A: 'Somou em vez de multiplicar.', B: 'não deveria ficar', C: '  '}});
    const saved = sanitizeEscolaQuestion(q, {});
    expect(saved.skillKey).toBe('hab:EF05MA01|Resolver problemas de multiplicação');
    expect(saved.distractorNotes).toEqual({A: 'Somou em vez de multiplicar.'});
    expect(saved.images).toEqual([]);
    expect(saved.pendingImageCount).toBe(0);
  });
  it('exige comprovante de upload para cada imagem', () => {
    const file = new File(['x'], 'figura.png', {type: 'image/png'});
    const q = objetiva({images: [{localId: 'l1', file, altText: 'Figura', caption: '', placement: 'enunciado', rightsStatus: 'autoral'}]});
    expect(() => sanitizeEscolaQuestion(q, {})).toThrow('IMAGE_UPLOAD_REQUIRED');
    const saved = sanitizeEscolaQuestion(q, { [q.id]: [{localId: 'l1', receipt: {
      imageId: '11111111-1111-1111-1111-111111111111', path: 'e/s/11111111-1111-1111-1111-111111111111.png',
      sha256: 'a'.repeat(64), mime: 'image/png', sizeBytes: 1}}]});
    expect(saved.images[0].imageId).toBe('11111111-1111-1111-1111-111111111111');
  });
});

describe('reconstrução do snapshot', () => {
  it('reabre questões salvas preservando habilidade, mapa de erros e rubrica', () => {
    const original = [
      objetiva({skill: {code: 'EF05MA01', title: 'Resolver problemas de multiplicação'}, distractorNotes: {A: 'Somou.'}}),
      discursiva({rubricCriteria: [{id: 'c1', label: 'Motivo', points: 1}]}),
    ];
    const snapshot = {questions: original.map(q => sanitizeEscolaQuestion(q, {}) as unknown as Record<string, unknown>)};
    const rebuilt = escolaQuestionsFromSnapshot(snapshot);
    expect(rebuilt).not.toBeNull();
    expect(rebuilt!.questions).toHaveLength(2);
    expect(rebuilt!.questions[0].skillKey).toBe('hab:EF05MA01|Resolver problemas de multiplicação');
    expect(rebuilt!.questions[0].distractorNotes).toEqual({A: 'Somou.'});
    expect(rebuilt!.questions[1].rubricCriteria).toEqual([{id: 'c1', label: 'Motivo', points: 1}]);
  });
  it('retorna null quando uma imagem citada não foi recuperada', () => {
    const snapshot = {questions: [{id: 'q1', disciplineId: 'Matemática', kind: 'objetiva',
      statement: 'Enunciado com figura anexada.', images: [{imageId: 'x', path: 'p', sha256: 's'}]}]};
    expect(escolaQuestionsFromSnapshot(snapshot)).toBeNull();
  });
});
