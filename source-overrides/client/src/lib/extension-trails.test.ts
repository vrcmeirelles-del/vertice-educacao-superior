import { describe, expect, it } from 'vitest';
import { ALL_FIELDS, CRITERIA, TRAIL_STAGES, fieldState, preEvaluate, trailProgress } from './extension-trails';

const full = Object.fromEntries(ALL_FIELDS.map(f => [f.key, 'x'.repeat(f.min)]));

describe('trilhas de extensão', () => {
  it('tem 5 etapas e 4 critérios que somam 10 pontos', () => {
    expect(TRAIL_STAGES).toHaveLength(5);
    expect(CRITERIA.reduce((s, c) => s + c.max, 0)).toBe(10);
  });

  it('todo campo de critério existe na trilha', () => {
    const keys = new Set(ALL_FIELDS.map(f => f.key));
    for (const c of CRITERIA) for (const k of c.fields) expect(keys.has(k)).toBe(true);
  });

  it('classifica o desenvolvimento do campo', () => {
    const field = ALL_FIELDS[0];
    expect(fieldState(field, '')).toBe('vazio');
    expect(fieldState(field, 'curto')).toBe('inicial');
    expect(fieldState(field, 'x'.repeat(field.min))).toBe('desenvolvido');
  });

  it('trilha vazia recebe 0 e orientação em todos os critérios', () => {
    const result = preEvaluate({});
    expect(result.grade).toBe(0);
    expect(result.criteria.every(c => c.excellence.length > 0)).toBe(true);
    expect(trailProgress({}).pct).toBe(0);
  });

  it('trilha completa recebe 10 e progresso 100%', () => {
    const result = preEvaluate(full);
    expect(result.grade).toBe(10);
    expect(trailProgress(full).pct).toBe(100);
  });

  it('sem registro de execução, implementação e reflexão ficam baixas', () => {
    const planned = { ...full };
    for (const k of ['activity_log', 'evidences', 'results', 'impact', 'self_assessment']) delete planned[k];
    const result = preEvaluate(planned);
    const byKey = Object.fromEntries(result.criteria.map(c => [c.key, c.score]));
    expect(byKey.problema).toBe(2.5);
    expect(byKey.planejamento).toBe(2.5);
    expect(byKey.reflexao).toBe(0);
    expect(result.grade).toBeLessThan(7);
    expect(result.comment).toContain('Caminho para a excelência');
  });
});
