import {describe, expect, it} from 'vitest';
import {checkEscolaAssessment} from './checklist';
import {newEscolaQuestion, type EscolaQuestion} from './question';

const objetiva = (part: Partial<EscolaQuestion> = {}): EscolaQuestion => ({
  ...newEscolaQuestion('Matemática'),
  statement: 'Quanto é seis vezes oito?',
  options: [{id: 'A', text: '40'}, {id: 'B', text: '48'}, {id: 'C', text: '42'}],
  correctOptionId: 'B', answerJustification: '6 × 8 = 48.',
  ...part,
});

describe('checklist técnico escolar (regras puras do Avalia)', () => {
  it('somativa sem habilidade BNCC bloqueia, com mensagem escolar', () => {
    const result = checkEscolaAssessment([objetiva()], 'somativa');
    const issue = result.issues.find(i => i.code === 'SOMATIVA_SEM_COMPETENCIA');
    expect(issue?.severity).toBe('bloqueio');
    expect(issue?.message).toContain('habilidade BNCC');
    expect(issue?.message).not.toContain('competência');
    expect(result.canSubmit).toBe(false);
  });
  it('somativa com habilidade BNCC passa sem bloqueios', () => {
    const result = checkEscolaAssessment(
      [objetiva({skill: {code: 'EF05MA01', title: 'Resolver problemas de multiplicação'}})], 'somativa');
    expect(result.blocking).toBe(0);
    expect(result.canSubmit).toBe(true);
    expect(result.answerKey).toEqual({B: 1});
  });
  it('formativa sem habilidade gera alerta com vocabulário escolar, sem bloquear', () => {
    const result = checkEscolaAssessment([objetiva()], 'formativa');
    const issue = result.issues.find(i => i.code === 'SEM_VINCULO_CURRICULAR');
    expect(issue?.severity).toBe('alerta');
    expect(issue?.message).toBe('Questão sem habilidade BNCC vinculada.');
    expect(result.canSubmit).toBe(true);
  });
  it('nenhuma mensagem do checklist cita curso, semestre ou exames do superior', () => {
    const all = [
      ...checkEscolaAssessment([objetiva()], 'somativa').issues,
      ...checkEscolaAssessment([objetiva({statement: 'curto'})], 'formativa').issues,
    ];
    for (const issue of all) {
      expect(issue.message).not.toMatch(/curso|semestre|período|ENADE|OAB|colegiado/i);
    }
  });
});
