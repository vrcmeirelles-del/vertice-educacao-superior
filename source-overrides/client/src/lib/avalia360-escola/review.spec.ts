import {describe, expect, it} from 'vitest';
import type {ChecklistResult} from '../avalia360/item-checklist';
import {checklistSummary, ESCOLA_RETURN_REASONS, escolaReturnReasonLabel} from './review';

const result: ChecklistResult = {
  blocking: 2, warnings: 1, answerKey: {A: 1}, canSubmit: false,
  issues: [
    {code: 'SEM_GABARITO', severity: 'bloqueio', message: 'Questão 1 sem gabarito.', questionIndex: 0},
    {code: 'SEM_GABARITO', severity: 'bloqueio', message: 'Questão 2 sem gabarito.', questionIndex: 1},
    {code: 'TEXTO_CURTO', severity: 'alerta', message: 'Enunciado curto.', questionIndex: 0},
  ],
};

describe('checklistSummary', () => {
  it('resume contagens e códigos únicos ordenados', () => {
    expect(checklistSummary(result)).toEqual({blocking: 2, warnings: 1, codes: ['SEM_GABARITO', 'TEXTO_CURTO']});
  });
  it('checklist limpo resume zerado', () => {
    expect(checklistSummary({blocking: 0, warnings: 0, answerKey: {}, issues: [], canSubmit: true}))
      .toEqual({blocking: 0, warnings: 0, codes: []});
  });
});

describe('motivos de devolução', () => {
  it('rótulos cobrem os códigos aceitos pelo servidor', () => {
    expect(ESCOLA_RETURN_REASONS.map(r => r.code)).toEqual([
      'enunciado', 'alternativas', 'gabarito', 'rubrica', 'alinhamento_curricular',
      'nivel_dificuldade', 'acessibilidade', 'direitos_imagem', 'outro',
    ]);
    expect(escolaReturnReasonLabel('gabarito')).toBe('Gabarito');
    expect(escolaReturnReasonLabel('desconhecido')).toBe('desconhecido');
  });
});
