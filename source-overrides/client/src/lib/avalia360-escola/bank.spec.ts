import {describe, expect, it} from 'vitest';
import {filterEscolaBankQuestions, prepareEscolaBankQuestion, reuseEscolaBankQuestion, type EscolaBankQuestion} from './bank';
import {newEscolaQuestion, type EscolaQuestion} from './question';

const base = (part: Partial<EscolaQuestion> = {}): EscolaQuestion => ({
  ...newEscolaQuestion('Matemática'),
  statement: 'Quanto é seis vezes oito?',
  options: [{id: 'A', text: '40'}, {id: 'B', text: '48'}],
  correctOptionId: 'B', answerJustification: '6 × 8 = 48.',
  ...part,
});
const prepare = (question: EscolaQuestion, bankId = 'b1') => prepareEscolaBankQuestion({
  institutionId: 'inst', segmentId: 'seg', discipline: 'Matemática',
  question, bankId, createdAt: '2026-12-28T12:00:00.000Z',
});

describe('Banco de Questões Escolar — preparação', () => {
  it('arquiva como rascunho, com a questão assumindo o ID do banco', () => {
    const item = prepare(base({skill: {code: 'EF05MA01', title: 'Resolver problemas de multiplicação'}}));
    expect(item.status).toBe('rascunho');
    expect(item.question.id).toBe('b1');
    expect(item.question.images).toEqual([]);
    expect(item.skillKey).toBe('hab:EF05MA01|Resolver problemas de multiplicação');
  });
  it('recusa questão com imagem e objetiva sem justificativa', () => {
    const file = new File(['x'], 'f.png', {type: 'image/png'});
    expect(() => prepare(base({images: [{localId: 'l', file, altText: 'a', caption: '', placement: 'enunciado', rightsStatus: 'autoral'}]})))
      .toThrow(/armazenamento privado/);
    expect(() => prepare(base({answerJustification: ''}))).toThrow(/Justifique/);
  });
});

describe('Banco de Questões Escolar — filtro e reutilização', () => {
  const items: EscolaBankQuestion[] = [
    prepare(base(), 'b1'),
    {...prepare(base({statement: 'Leia o texto e responda sobre o personagem principal.'}), 'b2'), status: 'validada'},
    {...prepare(base({statement: 'Quanto é nove vezes sete, afinal?'}), 'b3'), status: 'em_curadoria'},
  ];
  it('filtra por situação de curadoria e por busca com habilidade', () => {
    const scope = {institutionId: 'inst', segmentId: 'seg', discipline: 'Matemática'};
    expect(filterEscolaBankQuestions(items, {...scope, status: 'validada'}).map(i => i.bankId)).toEqual(['b2']);
    expect(filterEscolaBankQuestions(items, {...scope, query: 'personagem'}).map(i => i.bankId)).toEqual(['b2']);
    expect(filterEscolaBankQuestions(items, {...scope, segmentId: 'outra'})).toEqual([]);
  });
  it('reutilizar cria cópia com novo ID, origem preservada e habilidade junto', () => {
    const record = prepare(base({skill: {code: 'EF05MA01', title: 'Resolver problemas de multiplicação'}}), 'b9');
    const copy = reuseEscolaBankQuestion(record, 'nova-id', 'Matemática');
    expect(copy.id).toBe('nova-id');
    expect(copy.sourceBankId).toBe('b9');
    expect(copy.skillKey).toBe('hab:EF05MA01|Resolver problemas de multiplicação');
    expect(() => reuseEscolaBankQuestion(record, 'x', 'História')).toThrow(/incompatível/);
    expect(() => reuseEscolaBankQuestion(record, 'b9', 'Matemática')).toThrow(/novo identificador/);
  });
});
