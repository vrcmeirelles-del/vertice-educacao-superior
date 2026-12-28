import {describe, expect, it} from 'vitest';
import {parseEscolaQuestionRows} from './question-spreadsheet';
import {ESCOLA_QUESTION_COLUMNS} from './question-template';

const header = ESCOLA_QUESTION_COLUMNS.map(([name]) => name);
const row = (values: Record<string, string>) => header.map(name => values[name] ?? '');

describe('planilha-modelo escolar de questões', () => {
  it('lê objetiva com habilidade BNCC e discursiva sem habilidade', () => {
    const {questions, errors} = parseEscolaQuestionRows([header,
      row({Tipo: 'Objetiva', Enunciado: 'Quanto é seis vezes oito?', Pontuação: '1', Dificuldade: '2', Finalidade: 'Formativa',
        'Alternativa A': '40', 'Alternativa B': '48', Gabarito: 'B', 'Justificativa do gabarito': '6 × 8 = 48.',
        Tema: 'Multiplicação', 'Habilidade (código)': 'EF05MA01', 'Habilidade (título)': 'Resolver problemas de multiplicação'}),
      row({Tipo: 'Discursiva', Enunciado: 'Explique o motivo da volta do personagem.', Pontuação: '2', Dificuldade: '3', Finalidade: 'Somativa',
        'Resposta esperada': 'O personagem volta por saudade.', 'Rubrica de correção': 'Motivo (2,0).', 'Linhas de resposta': '10'}),
    ], 'Matemática');
    expect(errors).toEqual([]);
    expect(questions).toHaveLength(2);
    expect(questions[0].skillKey).toBe('hab:EF05MA01|Resolver problemas de multiplicação');
    expect(questions[0].spreadsheetMetadata?.topic).toBe('Multiplicação');
    expect(questions[1].skill).toBeUndefined();
    expect(questions[1].answerLines).toBe(10);
  });
  it('aponta linha com gabarito vazio e habilidade incompleta, sem importar a questão', () => {
    const {questions, errors} = parseEscolaQuestionRows([header,
      row({Tipo: 'Objetiva', Enunciado: 'Quanto é seis vezes oito?', Pontuação: '1', Dificuldade: '2', Finalidade: 'Formativa',
        'Alternativa A': '40', 'Alternativa B': '48', 'Justificativa do gabarito': '6 × 8 = 48.', 'Habilidade (código)': 'EF05MA01'}),
    ], 'Matemática');
    expect(questions).toHaveLength(0);
    expect(errors.some(e => e.includes('Gabarito'))).toBe(true);
    expect(errors.some(e => e.includes('Habilidade BNCC'))).toBe(true);
  });
  it('rejeita planilha sem os cabeçalhos do modelo escolar', () => {
    expect(() => parseEscolaQuestionRows([['Tipo', 'Texto'], ['Objetiva', 'x']], 'Matemática'))
      .toThrow(/modelo do Avalia 360° Escolar/);
  });
});
