import { describe, it, expect, vi, beforeEach } from 'vitest';

const db: Record<string, Record<string, unknown>[]> = {};
const calls: { table: string; eq: [string, unknown][] }[] = [];
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: 'eorbit-1', error: null })),
    from: (table: string) => {
      const c = { table, eq: [] as [string, unknown][] };
      calls.push(c);
      const q = {
        select: () => q, order: () => q,
        eq: (k: string, v: unknown) => { c.eq.push([k, v]); return q; },
        range: async () => ({ data: (db[table] ?? []).filter(r => c.eq.every(([k, v]) => r[k] === v)), error: null }),
      };
      return q;
    },
  },
}));

import { getSemestres, getResumoQuantitativo, getResumoCompliance, getVestibularEditais, getQuantitativo, getFrequenciaConteudo, resolveEorbitInstituicao } from './queries';

beforeEach(() => { calls.length = 0; for (const key of Object.keys(db)) delete db[key]; });

describe('consultas e-ORBIT', () => {
  it('troca o id da instituição Vértice pelo id e-ORBIT e lê a coluna semestre', async () => {
    db.vertice_eorbit_semestres = [{ id: 46, semestre: '2025/02', instituicao_id: 'eorbit-1' }];
    const s = await getSemestres('vertice-1');
    expect(calls[0].eq).toContainEqual(['instituicao_id', 'eorbit-1']);
    expect(s).toEqual([{ id: 46, codigo: '2025/02', descricao: '2025/02', instituicao_id: 'eorbit-1' }]);
  });

  it('soma por código de semestre e lê troca_curso quando troca_de_curso falta', async () => {
    db.vertice_eorbit_quantitativo = [
      { id: 1, semestre_id: 46, curso_id: 1, total_matriculados: 10, total_vinculos: 12, trancado: 1, instituicao_id: 'eorbit-1' },
      { id: 2, semestre_id: 99, curso_id: 2, total_matriculados: 5, total_vinculos: 5, troca_curso: 2, instituicao_id: 'eorbit-1' },
    ];
    const r = await getResumoQuantitativo('vertice-1', [
      { id: 46, codigo: '2025/02', descricao: '', instituicao_id: 'eorbit-1' },
      { id: 99, codigo: '2025/02', descricao: '', instituicao_id: 'eorbit-1' },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ semestre: '2025/02', totalMatriculados: 15, totalVinculos: 17, trancado: 1 });
  });

  it('lê plano_postado/plano_enviado e notas_postadas do banco', async () => {
    db.vertice_eorbit_compliance_plano = [{ id: 1, semestre_id: 46, curso_id: 1, total_disciplinas: 10, plano_postado: 6, plano_enviado: 2, plano_nao_enviado: 2, instituicao_id: 'eorbit-1' }];
    db.vertice_eorbit_compliance_notas = [{ id: 1, semestre_id: 46, curso_id: 1, total_disciplinas: 10, notas_postadas: 7, notas_nao_postadas: 3, instituicao_id: 'eorbit-1' }];
    const r = await getResumoCompliance('vertice-1', [{ id: 46, codigo: '2025/02', descricao: '', instituicao_id: 'eorbit-1' }]);
    expect(r.find(x => x.tipo === 'plano')).toMatchObject({ conformes: 8, naoConformes: 2, percentual: 80 });
    expect(r.find(x => x.tipo === 'notas')).toMatchObject({ conformes: 7, naoConformes: 3, percentual: 70 });
  });

  it('usa edital_id e edital_nome dos editais', async () => {
    db.vertice_eorbit_vestibular_editais = [{ id: 1, edital_id: '57', edital_nome: 'Vestibular 2026/1', total_vagas: 100, total_inscritos: 300, total_aprovados: 120, instituicao_id: 'eorbit-1' }];
    const [e] = await getVestibularEditais('vertice-1');
    expect(e).toMatchObject({ codigo: '57', descricao: 'Vestibular 2026/1' });
    expect(e.situacao).toContain('300 inscritos');
  });
});

describe('regressões da auditoria PR 327', () => {
  it('preserva a coluna histórica e exclui dados explicitamente demonstrativos', async () => {
    db.vertice_eorbit_quantitativo = [
      { id: 1, instituicao_id: 'eorbit-1', fonte: 'eorbit_json_structured', troca_de_curso: 3, troca_curso: 0 },
      { id: 2, instituicao_id: 'eorbit-1', fonte: 'eorbit_rel2', troca_de_curso: 0, troca_curso: 7 },
      { id: 3, instituicao_id: 'eorbit-1', fonte: 'DEMO20261112 — cenário sintético', troca_de_curso: 99 },
      { id: 4, instituicao_id: 'eorbit-1', troca_curso: 2 },
    ];
    const rows = await getQuantitativo({ instituicaoId: 'vertice-1' });
    expect(rows.map(r => r.troca_de_curso)).toEqual([3, 0, 2]);
  });
  it('filtra frequência pelo código real do semestre', async () => {
    db.vertice_eorbit_semestres = [{ id: 46, semestre: '2025/02', instituicao_id: 'eorbit-1' }];
    db.vertice_eorbit_frequencia_conteudo = [
      { id: 1, semestre: '2025/02', instituicao_id: 'eorbit-1' },
      { id: 2, semestre: '2026/01', instituicao_id: 'eorbit-1' },
    ];
    expect(await getFrequenciaConteudo({ instituicaoId: 'vertice-1', semestreId: 46 })).toHaveLength(1);
    expect(await getFrequenciaConteudo({ instituicaoId: 'vertice-1', semestreId: 999 })).toEqual([]);
  });
  it('rejeita instituição vazia sem consultar dados', async () => {
    await expect(resolveEorbitInstituicao('')).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});
