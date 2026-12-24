import { describe, expect, it } from 'vitest';
import { analyzeGhosts, type GhostRecordInput } from './historicos-fantasmas';
import {
  describeGhostEvidence, readGhostEvidence, withGhostSituations,
  type GhostEvidenceRecord, type SummaryEvidence, type TranscriptEvidence,
} from './historicos-fantasmas-evidencia';

const ev = (t: Partial<TranscriptEvidence> = {}, s: Partial<SummaryEvidence> | null = null, id = 'a'): GhostEvidenceRecord => ({
  id,
  transcript: { total: 5, approved: 0, inProgress: 0, rf: 0, graded: 0, declared: 0, absences: 0, overLimit: 0, ...t },
  summary: s && { total: 5, approved: 0, rf: 0, graded: 0, declared: 0, absences: 0, ...s },
});
const rec = (id: string, overallAverage: number | null): GhostRecordInput => ({
  id, enrollment: '90000001', studentName: 'Aluno Sintético', courseId: 'c', courseName: 'Curso',
  matrixId: 'm', matrixLabel: 'Grade', matrixVersion: 1, entryCount: 5, overallAverage, failureCount: null,
});

describe('readGhostEvidence', () => {
  it('atividade prevalece sobre reprovação por falta', () => {
    expect(readGhostEvidence(ev({ rf: 3, graded: 1, declared: 5, absences: 90 }))).toBe('atividade');
    expect(readGhostEvidence(ev({ rf: 3 }, { approved: 1 }))).toBe('atividade');
  });
  it('RF de qualquer uma das fontes reforça o candidato', () => {
    expect(readGhostEvidence(ev({ rf: 5, declared: 5, absences: 150 }))).toBe('reprovado_por_falta');
    expect(readGhostEvidence(ev({}, { rf: 2 }))).toBe('reprovado_por_falta');
  });
  it('distingue faltas, zero declarado e ausência de declaração', () => {
    expect(readGhostEvidence(ev({ declared: 5, absences: 8 }))).toBe('faltas_sem_rf');
    expect(readGhostEvidence(ev({ declared: 5 }))).toBe('faltas_zeradas');
    expect(readGhostEvidence(ev())).toBe('sem_frequencia');
  });
});

describe('withGhostSituations', () => {
  it('completa as categorias que hoje aparecem como não calculadas', () => {
    const list = [rec('a', null), rec('b', null)];
    expect(analyzeGhosts(list).unavailableCategories).toEqual(['todas_rf', 'sinal_fraco']);
    const map = new Map([ev({ rf: 5 }, null, 'a'), ev({ inProgress: 5 }, null, 'b')].map(e => [e.id, e]));
    const r = analyzeGhosts(withGhostSituations(list, map));
    expect(r.unavailableCategories).toEqual([]);
    expect(r.partialCategories).toEqual([]);
    expect(r.counts).toMatchObject({ sinal_forte: 1, todas_rf: 1, sinal_fraco: 1 });
  });
  it('registro sem evidência continua sem contagens (cobertura parcial)', () => {
    const r = analyzeGhosts(withGhostSituations([rec('a', null), rec('b', 0)], new Map([['a', ev({ rf: 5 })]])));
    expect(r.partialCategories).toContain('todas_rf');
  });
});

describe('describeGhostEvidence', () => {
  it('mantém as fontes separadas e não troca ausência por zero', () => {
    expect(describeGhostEvidence(ev())).toBe(
      'Histórico: faltas não declaradas em 5 disciplina(s), 0 em curso · Resumo final: não importado');
    expect(describeGhostEvidence(ev({ declared: 4, absences: 40, overLimit: 2, rf: 2 }, { total: 3 })))
      .toContain('Resumo final: faltas não declaradas em 3 disciplina(s)');
  });
});
