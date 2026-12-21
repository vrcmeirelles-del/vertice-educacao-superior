import { describe, expect, it } from 'vitest';
import type { CourseTranscriptSummary } from '@/lib/historicos-aluno-api';
import {
  coveragePeriodsLabel, DISCIPLINES_PREVIEW_COUNT, disciplineFailureRate,
  disciplineFailures, disciplinesByFailures, failuresTotal,
  hasDisciplineOutcomes, hasImportedTranscripts, jubilamentoAttention,
  jubilamentoCounts, latestImportLabel, matchedEntries, topDisciplines,
} from './raiox-historicos';

const summary = (over: Partial<CourseTranscriptSummary> = {}): CourseTranscriptSummary => ({
  courseId: 'c1', courseName: 'Direito',
  transcripts: 264, totalEntries: 12000,
  automaticEntries: 10000, validatedEntries: 300, rejectedEntries: 12,
  pendingEntries: 1574, studentsWithPending: 103, unmatchedEntries: 1688,
  failuresRf: 210, failuresRn: 145, studentsWithFailures: 180,
  avgOverall: 7.42, studentsWithAverage: 250, studentsNoAverage: 14, studentsZeroAverage: 3,
  jubilamento: { regular: 230, lastYear: 20, exceeded: 5, noData: 9 },
  coverageByPeriod: [
    { period: 1, entries: 900, students: 200 },
    { period: 2, entries: 850, students: 190 },
    { period: 5, entries: 300, students: 90 },
  ],
  disciplines: [
    { code: 'D10', name: 'Direito Civil I', period: 2, entries: 180, graded: 175, avgGrade: 6.9, rf: 30, rn: 12 },
    { code: 'D20', name: 'Direito Penal I', period: 3, entries: 150, graded: 148, avgGrade: 7.4, rf: 10, rn: 8 },
  ],
  latestImportAt: '2026-12-20T13:00:00Z',
  ...over,
});

describe('raiox-historicos — gate do bloco novo', () => {
  it('só considera importado quando há históricos (> 0)', () => {
    expect(hasImportedTranscripts(null)).toBe(false);
    expect(hasImportedTranscripts(undefined)).toBe(false);
    expect(hasImportedTranscripts(summary({ transcripts: 0 }))).toBe(false);
    expect(hasImportedTranscripts(summary())).toBe(true);
  });
});

describe('raiox-historicos — agregados', () => {
  it('soma reprovações RF + RN', () => {
    expect(failuresTotal(summary())).toBe(355);
    expect(failuresTotal(summary({ failuresRf: 0, failuresRn: 0 }))).toBe(0);
  });
  it('casamento total = automático + validado (pendência e rejeição fora)', () => {
    expect(matchedEntries(summary())).toBe(10300);
  });
  it('jubilamento tolera objeto ausente e soma a atenção', () => {
    expect(jubilamentoCounts(summary({ jubilamento: null })))
      .toEqual({ regular: 0, lastYear: 0, exceeded: 0, noData: 0 });
    expect(jubilamentoAttention(summary())).toBe(25);
  });
  it('limita as disciplinas em destaque sem mutar o resumo', () => {
    const s = summary();
    expect(topDisciplines(s, 1)).toHaveLength(1);
    expect(topDisciplines(s, 10)).toHaveLength(2);
    expect(topDisciplines(s, 0)).toHaveLength(0);
    expect(s.disciplines).toHaveLength(2);
  });
  it('rótulo de cobertura ordena períodos e usa singular/plural', () => {
    expect(coveragePeriodsLabel(summary())).toBe('1º, 2º e 5º períodos');
    expect(coveragePeriodsLabel(summary({
      coverageByPeriod: [{ period: 3, entries: 10, students: 4 }],
    }))).toBe('3º período');
    expect(coveragePeriodsLabel(summary({ coverageByPeriod: [] })))
      .toBe('sem disciplinas por período');
  });
  it('data da última importação em pt-BR e nula sem data válida', () => {
    expect(latestImportLabel(summary())).toMatch(/20\/12\/2026|19\/12\/2026/);
    expect(latestImportLabel(summary({ latestImportAt: null }))).toBeNull();
    expect(latestImportLabel(summary({ latestImportAt: 'não-é-data' }))).toBeNull();
  });
});

describe('raiox-historicos — reprovações por disciplina', () => {
  const withOutcomes = (over: Partial<CourseTranscriptSummary> = {}) => summary({
    disciplines: [
      { code: 'D10', name: 'Direito Civil I', period: 2, entries: 180, graded: 175, avgGrade: 6.9, rf: 30, rn: 12, students: 172, approved: 130, failureRate: 23.3 },
      { code: 'D20', name: 'Direito Penal I', period: 3, entries: 150, graded: 148, avgGrade: 7.4, rf: 10, rn: 8, students: 150, approved: 132, failureRate: 12.0 },
    ],
    ...over,
  });

  it('detecta o payload novo (migração 20261221090000) e tolera o antigo', () => {
    expect(hasDisciplineOutcomes(withOutcomes())).toBe(true);
    // fixture base não tem students/approved/failureRate (pré-migração)
    expect(hasDisciplineOutcomes(summary())).toBe(false);
    expect(hasDisciplineOutcomes(withOutcomes({ disciplines: [] }))).toBe(false);
    expect(hasDisciplineOutcomes(null)).toBe(false);
    expect(hasDisciplineOutcomes(undefined)).toBe(false);
  });

  it('taxa de reprovação: prefere o servidor, calcula sem ele, null sem registros', () => {
    const base = { code: 'X', name: 'X', period: 1, graded: 0, avgGrade: null };
    expect(disciplineFailureRate({ ...base, entries: 5, rf: 1, rn: 1, failureRate: 40.0 })).toBe(40.0);
    expect(disciplineFailureRate({ ...base, entries: 5, rf: 1, rn: 1, failureRate: null })).toBe(40);
    expect(disciplineFailureRate({ ...base, entries: 3, rf: 2, rn: 0 })).toBe(66.7);
    expect(disciplineFailureRate({ ...base, entries: 0, rf: 0, rn: 0, failureRate: null })).toBeNull();
    expect(disciplineFailures({ ...base, entries: 9, rf: 4, rn: 5 })).toBe(9);
  });

  it('ordena por reprovações com desempate e sem mutar o resumo', () => {
    const s = withOutcomes({
      disciplines: [
        { code: 'A', name: 'Beta', period: 1, entries: 50, graded: 50, avgGrade: 7, rf: 5, rn: 5, students: 50, approved: 40, failureRate: 20 },
        { code: 'B', name: 'Alfa', period: 1, entries: 90, graded: 90, avgGrade: 7, rf: 6, rn: 4, students: 88, approved: 80, failureRate: 11.1 },
        { code: 'C', name: 'Gama', period: 1, entries: 10, graded: 10, avgGrade: 7, rf: 20, rn: 0, students: 10, approved: 0, failureRate: 200 },
      ],
    });
    const ordered = disciplinesByFailures(s);
    expect(ordered.map(d => d.code)).toEqual(['C', 'B', 'A']);
    expect(s.disciplines.map(d => d.code)).toEqual(['A', 'B', 'C']);
    expect(DISCIPLINES_PREVIEW_COUNT).toBe(15);
  });
});
