import { describe, expect, it } from 'vitest';
import { currentPeriod, dueAt, emptyPlan, finMessage, installmentDates, money, parseOverview, parseSetup, pct, riskBand, validatePlan } from './gestao-financeiro';

describe('Financeiro do aluno: regras puras', () => {
  it('valor devido espelha o banco: pontualidade até o vencimento; multa e juros simples pro rata depois', () => {
    expect(dueAt(1000, 50, '2026-10-10', 2, 1, '2026-10-10')).toBe(950);
    expect(dueAt(1000, 50, '2026-10-10', 2, 1, '2026-11-09')).toBe(1030);
    expect(dueAt(1000, 50, '2026-10-10', 2, 1, '2026-12-20')).toBe(1043.67);
    expect(dueAt(400, 0, '2027-02-10', 0, 0, '2027-05-10')).toBe(400);
  });
  it('parcelas mensais preservam o dia e ajustam o fim do mês', () => {
    expect(installmentDates('2027-02-10', 3)).toEqual(['2027-02-10', '2027-03-10', '2027-04-10']);
    expect(installmentDates('2027-01-31', 2)).toEqual(['2027-01-31', '2027-02-28']);
  });
  it('validação do plano: multa até 2%, juros até 1% a.m., valores em formato brasileiro', () => {
    const base = { ...emptyPlan('2027.1'), name: 'Direito', monthlyAmount: '1.250,50', firstDueDate: '2027-02-10' };
    const ok = validatePlan(base);
    expect('payload' in ok && ok.payload.monthlyAmount).toBe(1250.5);
    expect('payload' in ok && ok.payload.courseId).toBe(null);
    expect(validatePlan({ ...base, lateFeePct: '2,5' })).toEqual({ error: 'Multa entre 0% e 2% (CDC, art. 52, § 1º).' });
    expect(validatePlan({ ...base, interestMonthPct: '2' })).toMatchObject({ error: expect.stringContaining('Juros') });
    expect(validatePlan({ ...base, referencePeriod: '2027/1' })).toMatchObject({ error: expect.stringContaining('Período') });
    expect(validatePlan({ ...base, monthlyAmount: '' })).toMatchObject({ error: expect.stringContaining('valor') });
  });
  it('sem base não vira zero; contratos inesperados são recusados', () => {
    expect(pct(null)).toBe('Sem base');
    expect(money(null)).toBe('—');
    expect(money(1234.5).replace(/\s/g, ' ')).toBe('R$ 1.234,50');
    expect(() => parseSetup({ level: 'x', plans: [], discounts: [] })).toThrow();
    expect(() => parseOverview({ state: 'ok' })).toThrow();
    expect(parseOverview({ state: 'sem_lancamentos', asOf: '2027-01-01' }).state).toBe('sem_lancamentos');
    expect(currentPeriod('2027-01-01')).toBe('2027.1');
    expect(currentPeriod('2027-08-01')).toBe('2027.2');
    expect(finMessage({ message: 'new row violates check constraint' })).toContain('até 2%');
  });
});

describe('riskBand', () => {
  it('sem valor com vencimento não vira zero', () => expect(riskBand({ arrearsPct: null, withAcademicRisk: 3 })).toBe('sem_dado'));
  it('acima de 10% com risco acadêmico é crítico', () => expect(riskBand({ arrearsPct: 10.1, withAcademicRisk: 1 })).toBe('critico'));
  it('só um dos dois é atenção', () => { expect(riskBand({ arrearsPct: 12, withAcademicRisk: 0 })).toBe('atencao'); expect(riskBand({ arrearsPct: 4, withAcademicRisk: 2 })).toBe('atencao'); });
  it('10% exatos sem risco é estável', () => expect(riskBand({ arrearsPct: 10, withAcademicRisk: 0 })).toBe('estavel'));
});
