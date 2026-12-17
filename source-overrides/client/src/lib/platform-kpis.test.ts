import { describe, it, expect } from 'vitest';
import {
  countContracts,
  mrrByTier,
  avgTicket,
  institutionDocHealth,
  platformDocTotals,
} from './platform-kpis';
import type { Row } from './area';

const row = (value: Record<string, unknown>): Row =>
  value as unknown as Row;

describe('contratos: trial e ativos com a mesma contagem nas três telas', () => {
  it('conta o contrato trial da UNITOP (regressão: Master mostrava 0)', () => {
    const contracts = [
      { institution_id: 'unitop', status: 'trial', student_count: 800 },
    ];
    expect(countContracts(contracts)).toEqual({
      active: 0,
      trials: 1,
      students: 800,
    });
  });

  it('aceita active/ativo, ignora caixa e não conta outros status', () => {
    const contracts = [
      { institution_id: 'a', status: 'active', student_count: 100 },
      { institution_id: 'a', status: ' Ativo ', student_count: 50 },
      { institution_id: 'b', status: 'TRIAL', student_count: 10 },
      { institution_id: 'b', status: 'cancelled', student_count: 999 },
      { institution_id: 'b', status: 'suspended', student_count: 999 },
      { institution_id: 'b', status: 'draft', student_count: 999 },
    ];
    expect(countContracts(contracts)).toEqual({
      active: 2,
      trials: 1,
      students: 160,
    });
    expect(countContracts(contracts, new Set(['a']))).toEqual({
      active: 2,
      trials: 0,
      students: 150,
    });
  });
});

describe('MRR e ticket a partir da visão financeira', () => {
  it('mapeia v_mrr_by_tier por tier, com zero explícito', () => {
    expect(
      mrrByTier([
        { tier: 'superior', mrr: 0 },
        { tier: 'escolas', mrr: '1500.50' },
      ]),
    ).toEqual({ superior: 0, escolas: 1500.5 });
    expect(mrrByTier([])).toEqual({ superior: 0, escolas: 0 });
    expect(mrrByTier(null)).toEqual({ superior: 0, escolas: 0 });
  });

  it('ticket médio só com contrato ativo', () => {
    expect(avgTicket(12000, 0)).toBeNull();
    expect(avgTicket(12000, 4)).toBe(3000);
    expect(avgTicket(0, 2)).toBe(0);
  });
});

describe('documentos e achados com a definição da página da instituição', () => {
  const requests = [
    row({ id: 'r1', institution_id: 'fv-demo', repository_section: 'instrumento', due_date: '2026-01-10' }),
    row({ id: 'r2', institution_id: 'fv-demo', repository_section: null, due_date: '2026-01-10' }),
    row({ id: 'r3', institution_id: 'fv-demo', repository_section: 'instrumento', due_date: '2027-01-10' }),
    // Seção de reconhecimento: fora do KPI, como no Workspace.
    row({ id: 'r4', institution_id: 'fv-demo', repository_section: 'novo_instrumento_2026_curso', due_date: '2026-01-10' }),
    row({ id: 'r5', institution_id: 'escola', repository_section: 'instrumento', due_date: '2027-01-10' }),
  ];
  const files = [
    row({ id: 'f1', request_id: 'r1', status: 'validado', created_at: '2026-02-01T00:00:00Z' }),
    row({ id: 'f2', request_id: 'r4', status: 'validado', created_at: '2026-02-01T00:00:00Z' }),
  ];
  const diagnosis = [
    row({ id: 'd1', institution_id: 'fv-demo', status: 'aberto' }),
    row({ id: 'd2', institution_id: 'fv-demo', status: 'em_andamento' }),
    row({ id: 'd3', institution_id: 'fv-demo', status: 'resolvido' }),
    row({ id: 'd4', institution_id: 'escola', status: 'aberto' }),
  ];

  it('conta exigências validadas/em atraso e achados abertos por instituição', () => {
    expect(
      institutionDocHealth('fv-demo', requests, files, diagnosis, '2026-12-17'),
    ).toEqual({ total: 3, validated: 1, late: 1, returned: 0, openFindings: 2 });
    expect(
      institutionDocHealth('escola', requests, files, diagnosis, '2026-12-17'),
    ).toEqual({ total: 1, validated: 0, late: 0, returned: 0, openFindings: 1 });
  });

  it('soma a plataforma sem vazar entre instituições', () => {
    const totals = platformDocTotals([
      institutionDocHealth('fv-demo', requests, files, diagnosis, '2026-12-17'),
      institutionDocHealth('escola', requests, files, diagnosis, '2026-12-17'),
    ]);
    expect(totals).toEqual({
      total: 4,
      validated: 1,
      late: 1,
      returned: 0,
      openFindings: 3,
    });
  });
});
