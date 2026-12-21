/**
 * Ensalamento — demanda e dimensionamento (Etapa 1).
 * Funções puras sobre a leitura 'course_demand' da RPC
 * vertice_student_transcripts (migração 20261221100000): o servidor
 * agrega, por matriz publicada do curso, quantos alunos ainda devem
 * cada componente; esta lib guarda o PARÂMETRO ÚNICO do tamanho ideal
 * de turma e a fórmula de turmas necessárias, para a tela recalcular
 * na hora quando o gestor ajusta o parâmetro — sem nova chamada e sem
 * nenhum outro "35" espalhado pelo código.
 *
 * Decisão do usuário (2026-12-20): ensalamento ideal = 35 alunos por
 * turma. É o padrão documentado no servidor também: sem parâmetro, a
 * RPC aplica este mesmo valor.
 */
import type { CourseDemand, CourseDemandMatrix } from '@/lib/historicos-aluno-api';

/** Tamanho ideal de turma padrão (alunos por turma). Parâmetro único
 * desta frente: servidor (default da RPC) e cliente leem daqui a
 * regra — 1 a 500, como validado no servidor. */
export const IDEAL_CLASS_SIZE_PADRAO = 35;

/** Normaliza um valor qualquer para um tamanho ideal válido (1–500);
 * fora da faixa ou inválido, cai no padrão. */
export function normalizeIdealClassSize(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return IDEAL_CLASS_SIZE_PADRAO;
  const i = Math.trunc(n);
  return i >= 1 && i <= 500 ? i : IDEAL_CLASS_SIZE_PADRAO;
}

/** Turmas necessárias para uma demanda ao tamanho ideal:
 * teto(demanda ÷ ideal); demanda zero ou inválida não pede turma. */
export function classesNeeded(demand: number, idealClassSize: number): number {
  if (!Number.isFinite(demand) || demand <= 0) return 0;
  return Math.ceil(demand / normalizeIdealClassSize(idealClassSize));
}

export interface DemandTotals {
  students: number; approved: number; failed: number; notTaken: number;
  demand: number; classesNeeded: number;
}

const ZERO: DemandTotals = { students: 0, approved: 0, failed: 0, notTaken: 0, demand: 0, classesNeeded: 0 };

/** Totais de uma matriz recalculados ao tamanho ideal informado
 * (aprovaram/reprovaram/não cursaram/demanda somam dos componentes;
 * turmas somam o teto por componente — turma é por disciplina). */
export function matrixTotals(matrix: CourseDemandMatrix, idealClassSize: number): DemandTotals {
  const acc = { ...ZERO, students: matrix.students };
  for (const c of matrix.components) {
    acc.approved += c.approved;
    acc.failed += c.failed;
    acc.notTaken += c.notTaken;
    acc.demand += c.demand;
    acc.classesNeeded += classesNeeded(c.demand, idealClassSize);
  }
  return acc;
}

/** Totais do curso: soma das matrizes publicadas com históricos
 * (um aluno pertence a uma única matriz, então alunos somam). */
export function courseTotals(demand: CourseDemand, idealClassSize: number): DemandTotals {
  const acc = { ...ZERO };
  for (const m of demand.matrices) {
    const t = matrixTotals(m, idealClassSize);
    acc.students += t.students;
    acc.approved += t.approved;
    acc.failed += t.failed;
    acc.notTaken += t.notTaken;
    acc.demand += t.demand;
    acc.classesNeeded += t.classesNeeded;
  }
  return acc;
}

/** O curso tem alguma matriz com históricos para dimensionar? */
export function hasDemandData(demand: CourseDemand | null | undefined): demand is CourseDemand {
  return !!demand && demand.matrices.length > 0;
}
