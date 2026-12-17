import { describe, expect, it } from 'vitest';
import {
  batchSample,
  exactBatch,
  generateCandidates,
  hoursOutcome,
  simulateEquivalence,
  type EqComponent,
} from '@/lib/equivalencias-matrizes';

const comp = (partial: Partial<EqComponent> & Pick<EqComponent, 'code' | 'name'>): EqComponent => ({
  period: 1,
  kind: 'obrigatoria',
  hoursTotal: 60,
  repeatable: false,
  ...partial,
});

describe('equivalências entre matrizes — motor de candidatos (etapa 3a)', () => {
  it('matriz idêntica casa 100% exato e o lote cobre todos os destinos', () => {
    const matrix = [
      comp({ code: 'CMP-001', name: 'Introdução ao Estudo do Direito', period: 1 }),
      comp({ code: 'CMP-002', name: 'Direito Civil I', period: 2 }),
      comp({ code: 'CMP-003', name: 'Estágio Supervisionado I', period: 8, kind: 'estagio', hoursTotal: 100 }),
    ];
    const { candidates, conflicts } = generateCandidates(matrix, matrix);
    expect(conflicts).toEqual([]);
    const batch = exactBatch(candidates);
    expect(batch).toHaveLength(3);
    expect(batch.every(c => c.exact && c.confidence >= 0.98)).toBe(true);
  });

  it('código gerado igual com nome diferente não vira casamento exato', () => {
    const source = [comp({ code: 'CMP-001', name: 'Teoria Geral do Estado' })];
    const target = [comp({ code: 'CMP-001', name: 'Direito Tributário' })];
    const { candidates } = generateCandidates(source, target);
    expect(candidates.filter(c => c.exact)).toEqual([]);
  });

  it('nome e CH divergentes geram candidata com confiança menor que a exata', () => {
    const source = [comp({ code: 'D09', name: 'Direito Penal I (Teoria do Crime)', hoursTotal: 60, period: 2 })];
    const target = [comp({ code: 'CMP-010', name: 'Teoria do Crime', hoursTotal: 60, period: 3 })];
    const { candidates } = generateCandidates(source, target);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].exact).toBe(false);
    expect(candidates[0].needsReview).toBe(true);
    expect(candidates[0].confidence).toBeLessThan(0.98);
    expect(candidates[0].evidence.length).toBeGreaterThan(1);
  });

  it('sequência divergente nunca é proposta (Civil I × Civil II)', () => {
    const source = [comp({ code: 'D06', name: 'Direito Civil I' })];
    const target = [comp({ code: 'CMP-020', name: 'Direito Civil II' })];
    expect(generateCandidates(source, target).candidates).toEqual([]);
  });

  it('tipo incompatível nunca é proposto (estágio × teórica, AC × obrigatória)', () => {
    const source = [
      comp({ code: 'E1', name: 'Estágio Supervisionado', kind: 'estagio', hoursTotal: 100 }),
      comp({ code: 'A1', name: 'Atividades Complementares', kind: 'atividades_complementares', hoursTotal: 20, repeatable: true }),
    ];
    const target = [
      comp({ code: 'T1', name: 'Estágio Supervisionado', kind: 'obrigatoria', hoursTotal: 100 }),
      comp({ code: 'T2', name: 'Atividades Complementares', kind: 'obrigatoria', hoursTotal: 20 }),
    ];
    expect(generateCandidates(source, target).candidates).toEqual([]);
  });

  it('régua de CH nos limiares 100/75/50', () => {
    expect(hoursOutcome(1)).toBe('integral');
    expect(hoursOutcome(0.75)).toBe('integral');
    expect(hoursOutcome(0.74)).toBe('parcial_complementacao');
    expect(hoursOutcome(0.5)).toBe('parcial_complementacao');
    expect(hoursOutcome(0.49)).toBeNull();
  });

  it('CH abaixo de 50% em 1→1 não é proposta sozinha', () => {
    const source = [comp({ code: 'D01', name: 'Ciência Política', hoursTotal: 30 })];
    const target = [comp({ code: 'CMP-001', name: 'Ciência Política', hoursTotal: 80 })];
    expect(generateCandidates(source, target).candidates).toEqual([]);
  });

  it('origem consumida e destino coberto viram conflito, não proposta', () => {
    const source = [comp({ code: 'D01', name: 'Introdução ao Estudo do Direito' })];
    const target = [
      comp({ code: 'CMP-001', name: 'Introdução ao Estudo do Direito' }),
      comp({ code: 'CMP-002', name: 'Introdução ao Estudo do Direito', period: 2 }),
    ];
    const existing = [{ targetCode: 'CMP-001', sourceCodes: ['D01'], state: 'homologada' as const }];
    const { candidates, conflicts } = generateCandidates(source, target, [], undefined, existing);
    expect(candidates).toEqual([]);
    expect(conflicts.length).toBeGreaterThanOrEqual(2);
  });

  it('N→1 é proposto só para revisão, nunca para lote', () => {
    const source = [
      comp({ code: 'D01', name: 'Filosofia Jurídica', hoursTotal: 30 }),
      comp({ code: 'D02', name: 'Sociologia Jurídica', hoursTotal: 30 }),
    ];
    const target = [comp({ code: 'CMP-001', name: 'Filosofia e Sociologia Jurídica', hoursTotal: 60 })];
    const { candidates } = generateCandidates(source, target);
    const conjunto = candidates.find(c => c.matchKind === 'conjunto');
    expect(conjunto).toBeDefined();
    expect(conjunto!.needsReview).toBe(true);
    expect(conjunto!.exact).toBe(false);
    expect(exactBatch(candidates)).toEqual([]);
  });

  it('amostra do lote é determinística e limitada', () => {
    const items = Array.from({ length: 87 }, (_, i) => i);
    const sample = batchSample(items, 10);
    expect(sample).toHaveLength(10);
    expect(sample).toEqual(batchSample(items, 10));
    expect(batchSample([1, 2], 10)).toEqual([1, 2]);
  });

  it('simulação soma aproveitado, pendente e residual sem contar destino duas vezes', () => {
    const source = [
      comp({ code: 'D01', name: 'Introdução ao Estudo do Direito', hoursTotal: 60 }),
      comp({ code: 'D02', name: 'Projeto Integrador I', hoursTotal: 60 }),
    ];
    const target = [
      comp({ code: 'CMP-001', name: 'Introdução ao Estudo do Direito', hoursTotal: 60 }),
      comp({ code: 'CMP-002', name: 'Direito Civil I', hoursTotal: 60 }),
    ];
    const sim = simulateEquivalence(source, target, [
      { targetCode: 'CMP-001', sourceCodes: ['D01'], outcome: 'integral', state: 'homologada' },
      { targetCode: 'CMP-001', sourceCodes: ['D02'], outcome: 'integral', state: 'homologada' },
      { targetCode: 'CMP-002', sourceCodes: [], outcome: 'integral', state: 'candidata' },
    ]);
    expect(sim.coveredTargets).toBe(1);
    expect(sim.hoursRecognized).toBe(60);
    expect(sim.hoursPending).toBe(60);
    expect(sim.coveragePercent).toBe(50);
  });
});
