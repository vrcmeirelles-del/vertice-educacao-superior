import { describe, expect, it } from 'vitest';
import { CAUTELAR_BANDS, PENALTY_BANDS, findBand, isMedicineCourse, simulateEnamed } from './enamed-pcp-rules';

const base = { conceito: 2, pcpUltimo: null, pcpCiclo: [], vagasAnuais: 100 };

describe('faixas de PCP do Enamed (Portaria SERES 644/2026, fonte secundária)', () => {
  it('cobre 0 a 100 sem lacunas nem sobreposição', () => {
    for (const bands of [CAUTELAR_BANDS, PENALTY_BANDS]) {
      for (let p = 0; p <= 100; p += 0.5) expect(bands.filter(b => p >= b.min && (b.max === null || p < b.max))).toHaveLength(1);
    }
  });
  it('limite inferior inclusivo, superior exclusivo', () => {
    expect(findBand(CAUTELAR_BANDS, 29.99).min).toBe(0);
    expect(findBand(CAUTELAR_BANDS, 30).min).toBe(30);
    expect(findBand(CAUTELAR_BANDS, 60).severity).toBe('nenhuma');
  });
});

describe('simulateEnamed', () => {
  it('cautelar de 50% para PCP 35%', () => {
    const r = simulateEnamed({ ...base, pcpUltimo: 35 });
    expect(r.cautelar?.vacancyCut).toBe(0.5);
    expect(r.cautelarVagas).toMatchObject({ before: 100, after: 50 });
  });
  it('PCP abaixo de 30% suspende ingresso, sem cálculo de vagas', () => {
    const r = simulateEnamed({ ...base, pcpUltimo: 20 });
    expect(r.cautelar?.measures[0]).toMatch(/Suspensão temporária de novos ingressos/);
    expect(r.cautelarVagas).toBeNull();
  });
  it('faixa 50-60 fica explicitamente não informada', () => {
    expect(simulateEnamed({ ...base, pcpUltimo: 55 }).cautelar?.severity).toBe('nao_informado');
  });
  it('penalidade-base pela média do ciclo e alerta de curso pequeno', () => {
    const r = simulateEnamed({ ...base, vagasAnuais: 40, pcpCiclo: [42, 46, 47] });
    expect(r.cicloMedia).toBe(45);
    expect(r.penalidade?.vacancyCut).toBe(0.3);
    expect(r.penalidadeVagas?.after).toBe(28);
    const small = simulateEnamed({ ...base, vagasAnuais: 40, pcpCiclo: [35, 35, 35] });
    expect(small.penalidadeVagas?.after).toBe(20);
    expect(small.alerts.some(a => a.includes('viabilidade econômico-financeira'))).toBe(true);
  });
  it('média abaixo de 30% leva à desativação', () => {
    const r = simulateEnamed({ ...base, pcpCiclo: [25, 28, 31] });
    expect(r.penalidade?.deactivation).toBe(true);
    expect(r.penalidadeVagas).toBeNull();
  });
  it('ciclo incompleto marca a penalidade como provisória', () => {
    expect(simulateEnamed({ ...base, pcpCiclo: [45, null, null] }).alerts.join(' ')).toMatch(/1 de 3 anos/);
  });
  it('conceito 3+ não instaura supervisão', () => {
    const r = simulateEnamed({ ...base, conceito: 3, pcpUltimo: 35 });
    expect(r.inSupervision).toBe(false);
    expect(r.cautelar).toBeNull();
  });
  it('rejeita valores fora da escala', () => {
    expect(simulateEnamed({ ...base, pcpUltimo: 120 }).errors).toHaveLength(1);
  });
  it('identifica curso de Medicina com ou sem acento', () => {
    expect(isMedicineCourse('MEDICINA')).toBe(true);
    expect(isMedicineCourse('Medicina Veterinária')).toBe(false);
    expect(isMedicineCourse('Direito')).toBe(false);
  });
});
