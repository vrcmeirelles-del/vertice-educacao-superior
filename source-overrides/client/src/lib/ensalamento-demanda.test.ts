import { describe, expect, it } from 'vitest';
import {
  IDEAL_CLASS_SIZE_PADRAO, classesNeeded, courseTotals, hasDemandData,
  matrixTotals, normalizeIdealClassSize,
} from '@/lib/ensalamento-demanda';
import type { CourseDemand, CourseDemandMatrix } from '@/lib/historicos-aluno-api';

/**
 * Ensalamento — demanda e dimensionamento (Etapa 1): parâmetro único
 * (35, decisão do usuário de 2026-12-20) e a fórmula de turmas
 * (teto da demanda ÷ ideal), espelho puro do cálculo do servidor
 * (ação 'course_demand', migração 20261221100000).
 */
const comp = (demand: number, over: Record<string, unknown> = {}) => ({
  componentId: `c-${demand}-${Math.random()}`, code: 'D01', name: 'Disciplina', period: 1,
  kind: 'obrigatoria', hoursTotal: 60, approved: 0, failed: 0, notTaken: 0,
  demand, classesNeeded: 0, ...over,
});
const matrix = (students: number, components: ReturnType<typeof comp>[]): CourseDemandMatrix => ({
  matrixId: 'm1', matrixLabel: 'Grade 02', matrixVersion: 1, students,
  components, complementary: [],
  totals: { approved: 0, failed: 0, notTaken: 0, demand: 0, classesNeeded: 0 },
});
const demand = (matrices: CourseDemandMatrix[]): CourseDemand => ({
  courseId: 'c1', courseName: 'Direito', idealClassSize: IDEAL_CLASS_SIZE_PADRAO,
  matrices, totals: { students: 0, demand: 0, classesNeeded: 0 },
});

describe('parâmetro único do ensalamento ideal', () => {
  it('o padrão é 35 alunos por turma (decisão do usuário)', () => {
    expect(IDEAL_CLASS_SIZE_PADRAO).toBe(35);
  });
  it('normaliza valores válidos e cai no padrão fora da faixa 1–500', () => {
    expect(normalizeIdealClassSize(40)).toBe(40);
    expect(normalizeIdealClassSize('50')).toBe(50);
    expect(normalizeIdealClassSize(35.9)).toBe(35);
    expect(normalizeIdealClassSize(0)).toBe(IDEAL_CLASS_SIZE_PADRAO);
    expect(normalizeIdealClassSize(501)).toBe(IDEAL_CLASS_SIZE_PADRAO);
    expect(normalizeIdealClassSize(-3)).toBe(IDEAL_CLASS_SIZE_PADRAO);
    expect(normalizeIdealClassSize('abc')).toBe(IDEAL_CLASS_SIZE_PADRAO);
    expect(normalizeIdealClassSize(undefined)).toBe(IDEAL_CLASS_SIZE_PADRAO);
  });
});

describe('classesNeeded — teto(demanda ÷ ideal)', () => {
  it('demanda zero ou negativa não pede turma', () => {
    expect(classesNeeded(0, 35)).toBe(0);
    expect(classesNeeded(-5, 35)).toBe(0);
  });
  it('múltiplo exato não abre turma extra', () => {
    expect(classesNeeded(35, 35)).toBe(1);
    expect(classesNeeded(70, 35)).toBe(2);
  });
  it('resto abre mais uma turma', () => {
    expect(classesNeeded(36, 35)).toBe(2);
    expect(classesNeeded(1, 35)).toBe(1);
    expect(classesNeeded(166, 35)).toBe(5);
  });
  it('ideal inválido usa o padrão', () => {
    expect(classesNeeded(70, 0)).toBe(2);
  });
});

describe('totais recalculados ao ideal exibido', () => {
  const m = matrix(100, [
    comp(80, { approved: 20, failed: 10, notTaken: 70 }),
    comp(30, { approved: 70, failed: 5, notTaken: 25 }),
  ]);
  it('matrixTotals soma contagens e soma o teto por componente', () => {
    const t = matrixTotals(m, 35);
    expect(t.students).toBe(100);
    expect(t.approved).toBe(90);
    expect(t.failed).toBe(15);
    expect(t.notTaken).toBe(95);
    expect(t.demand).toBe(110);
    expect(t.classesNeeded).toBe(3 + 1); // teto(80/35)=3, teto(30/35)=1
  });
  it('mudar o ideal muda as turmas sem mudar a demanda', () => {
    expect(matrixTotals(m, 20).classesNeeded).toBe(4 + 2);
    expect(matrixTotals(m, 20).demand).toBe(110);
  });
  it('courseTotals soma as matrizes (aluno pertence a uma só matriz)', () => {
    const d = demand([m, matrix(50, [comp(50, { approved: 0, failed: 0, notTaken: 50 })])]);
    const t = courseTotals(d, 35);
    expect(t.students).toBe(150);
    expect(t.demand).toBe(160);
    expect(t.classesNeeded).toBe(4 + 2); // 4 da 1ª matriz + teto(50/35)=2
  });
  it('hasDemandData exige ao menos uma matriz', () => {
    expect(hasDemandData(demand([]))).toBe(false);
    expect(hasDemandData(demand([m]))).toBe(true);
    expect(hasDemandData(null)).toBe(false);
  });
});
