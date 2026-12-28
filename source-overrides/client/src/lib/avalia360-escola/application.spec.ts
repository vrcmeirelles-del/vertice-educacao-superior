import {describe, expect, it} from 'vitest';
import type {EscolaQuestion} from './question';
import type {EscolaApplicationDetail} from './application-api';
import {
  buildEscolaRoster, escolaMatchingShuffleMode, escolaPrintQuestions, escolaResultsDetail,
  escolaStudentKey, escolaVariantMap,
} from './application';

const base = {
  disciplineId: 'Geografia', answerJustification: 'Justificativa.', rubric: '', purpose: [] as never[],
  estimatedDifficulty: 3 as const, images: [],
};
const questions: EscolaQuestion[] = [
  {...base, id: 'q1', kind: 'objetiva', statement: 'Em que continente fica o Brasil?', points: 2,
   options: [{id: 'A', text: 'América do Sul'}, {id: 'B', text: 'África'}, {id: 'C', text: 'Europa'}, {id: 'D', text: 'Ásia'}],
   correctOptionId: 'A'},
  {...base, id: 'q2', kind: 'objetiva', statement: 'Qual é a capital do Brasil?', points: 2,
   options: [{id: 'A', text: 'São Paulo'}, {id: 'B', text: 'Brasília'}, {id: 'C', text: 'Salvador'}, {id: 'D', text: 'Recife'}],
   correctOptionId: 'B'},
  {...base, id: 'q3', kind: 'discursiva', statement: 'Explique o que é uma bacia hidrográfica.', points: 6,
   options: [], correctOptionId: '', rubric: 'Conceito (3) e exemplo (3).', skillKey: 'hab:EF06GE04|Bacias'},
];

describe('escolaVariantMap', () => {
  it('é determinístico e cada versão é permutação exata das questões e alternativas', () => {
    const a = escolaVariantMap(questions, 2);
    expect(a).toEqual(escolaVariantMap(questions, 2));
    expect(Object.keys(a).sort()).toEqual(['A', 'B']);
    for (const items of Object.values(a)) {
      expect(items.map(i => i.q).sort()).toEqual(['q1', 'q2', 'q3']);
      for (const item of items) {
        const source = questions.find(q => q.id === item.q)!;
        expect([...item.o].sort()).toEqual(source.options.map(o => o.id).sort());
      }
    }
  });
  it('o modo de embaralhamento é recuperável a partir do mapa gravado', () => {
    expect(escolaMatchingShuffleMode(questions, 2, escolaVariantMap(questions, 2))).toBe('ambos');
  });
});

describe('escolaStudentKey', () => {
  it('prioriza a matrícula e normaliza caixa e espaços', () => {
    expect(escolaStudentKey('Ana Souza', ' 2029001 ')).toBe('matricula:2029001');
    expect(escolaStudentKey(' Bruno Lima ', null)).toBe('label:bruno lima');
    expect(escolaStudentKey('Bruno Lima', '')).toBe('label:bruno lima');
  });
});

describe('buildEscolaRoster', () => {
  const detail = {
    variantMap: escolaVariantMap(questions, 2),
    sheets: [{
      id: 's1', label: 'Ana Souza', registration: '2029001', variant: 'B', total: 6.5, max: 10,
      updatedAt: '2029-03-01T00:00:00Z',
      items: [{q: 'q3', n: 3, kind: 'discursiva' as const, mark: null, outcome: 'pending' as const, score: null, max: 6}],
    }],
  } as unknown as Pick<EscolaApplicationDetail, 'sheets' | 'variantMap'>;
  it('mantém folhas lançadas e distribui versões aos novos da lista da turma', () => {
    const roster = buildEscolaRoster([
      {name: 'Ana Souza', registration: '2029001'},
      {name: 'Bruno Lima'},
      {name: 'Carla Dias', registration: '2029002'},
      {name: 'Bruno Lima'},
    ], detail);
    expect(roster.map(r => r.label)).toEqual(['Ana Souza', 'Bruno Lima', 'Carla Dias']);
    expect(roster[0]).toMatchObject({variant: 'B', sheetId: 's1', total: 6.5, pendingDiscursive: 1});
    expect(roster[1]!.variant).toBe('A');
    expect(roster[2]!.variant).toBe('B');
  });
});

describe('adaptadores de impressão e resultados', () => {
  it('habilidade BNCC vira competência no motor de impressão', () => {
    const printed = escolaPrintQuestions(questions);
    expect(printed[2]!.competencyIds).toEqual(['hab:EF06GE04|Bacias']);
    expect(printed[0]!.competencyIds).toEqual([]);
    expect(printed[0]!.topicIds).toEqual([]);
  });
  it('o detalhe de resultados preserva notas do servidor e usa o enunciado completo', () => {
    const full = {
      id: 'a1', draftId: 'd1', revision: 3, title: 'Prova', segmentId: 's1', discipline: 'Geografia',
      classId: 'c1', classLabel: 'Turma 601', appliedOn: '2029-03-10', variantCount: 2,
      variantMap: escolaVariantMap(questions, 2), status: 'open' as const,
      questions: questions.map(q => ({id: q.id, kind: q.kind, points: q.points, statement: q.statement.slice(0, 5)})),
      sheets: [{
        id: 's1', label: 'Ana Souza', registration: '2029001', variant: 'A', total: 6.5, max: 10,
        updatedAt: '2029-03-10T00:00:00Z',
        items: [{q: 'q1', n: 1, kind: 'objetiva' as const, mark: 'A', outcome: 'correct' as const, score: 2, max: 2}],
      }],
    };
    const out = escolaResultsDetail(full, questions);
    expect(out.sheets[0]).toMatchObject({label: 'Ana Souza', enrollment: '2029001', total: 6.5});
    expect(out.questions[0]!.statement).toBe(questions[0]!.statement);
    expect(out.sheets[0]!.items?.[0]).toMatchObject({q: 'q1', mark: 'A', outcome: 'correct'});
  });
});
