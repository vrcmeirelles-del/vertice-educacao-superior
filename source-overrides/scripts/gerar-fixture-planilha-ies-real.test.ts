/**
 * GERADOR (não é teste de regressão): monta os payloads da AMOSTRA
 * REAL (client/src/lib/planilha-ies-real.fixture.ts) com o código
 * do cliente — parsePlanilhaSheets, buildSetPayload,
 * slicePlanilhaRows e chunkPayload, os mesmos que a tela usa — e
 * (re)escreve os fixtures que a suíte SQL consome:
 *   supabase/tests/fixtures/planilha_ies_payload_real.json
 *   supabase/tests/fixtures/planilha_ies_payload_real.sql
 *
 * Por que gerar em vez de escrever à mão: a regressão que este
 * fixture sustenta é a do CONTRATO cliente × servidor. Um payload
 * escrito à mão no formato que o servidor espera foi exatamente o
 * ponto cego da suíte sintética (semestre preenchido em todas as
 * linhas, quando o arquivo real o traz vazio em 100%).
 *
 * As fatias do fixture usam tamanhos reduzidos (30/40/5/2) só para
 * exercitar a mecânica de sessão/chaves vistas com a amostra; em
 * produção o tamanho é o de planilhaChunkSize (2.000 por volume;
 * 200 na aplicação de alocações/frequência). A sessão é fixa para
 * o fixture ser determinístico; a da tela é um UUID aleatório por
 * execução — a FORMA é o contrato, não o valor.
 *
 * Uso: npx vitest run --config scripts/fixture-planilha-ies-real.vitest.config.ts
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { parsePlanilhaSheets, slicePlanilhaRows, type PlanilhaSetKey } from '../client/src/lib/planilha-ies';
import { buildSetPayload, chunkPayload } from '../client/src/lib/planilha-ies-api';
import { REAL_SAMPLE_SHEETS } from '../client/src/lib/planilha-ies-real.fixture';

/** Uma sessão por execução (conjunto × fase), como a tela faz
 * (UUID novo a cada prévia/aplicação): a RPC amarra a sessão à
 * fase, então prévia e aplicação do mesmo conjunto NÃO podem
 * partilhar a sessão no fixture. */
const SESSIONS: Record<string, string> = {
  'historicos:preview': '80000000-0000-0000-0000-000000000001',
  'historicos:apply': '80000000-0000-0000-0000-000000000002',
  'alunos:preview': '80000000-0000-0000-0000-000000000003',
  'alunos:apply': '80000000-0000-0000-0000-000000000004',
  'matrizes:preview': '80000000-0000-0000-0000-000000000005',
  'matrizes:apply': '80000000-0000-0000-0000-000000000006',
  'alocacoes:apply': '80000000-0000-0000-0000-000000000007',
};
const FILE = { filename: 'amostra-real-unitop.xlsx', sha256: 'a'.repeat(64) };
const CHUNK_SIZES: Partial<Record<PlanilhaSetKey, { preview: number; apply: number }>> = {
  historicos: { preview: 30, apply: 30 },
  alunos: { preview: 2, apply: 2 },
  matrizes: { preview: 40, apply: 40 },
  alocacoes: { apply: 5 },
};

describe('gerador de fixture — amostra real', () => {
  it('escreve planilha_ies_payload_real.{json,sql}', () => {
    const parsed = parsePlanilhaSheets(REAL_SAMPLE_SHEETS);
    const whole: Record<string, unknown> = {};
    const chunks: Record<string, unknown[]> = {};
    for (const set of Object.keys(CHUNK_SIZES) as PlanilhaSetKey[]) {
      const payload = buildSetPayload(set, parsed, FILE);
      whole[set] = payload;
      const rows = (payload.rows as unknown[]) ?? [];
      for (const phase of ['preview', 'apply'] as const) {
        const size = CHUNK_SIZES[set]?.[phase];
        if (!size) continue;
        const slices = slicePlanilhaRows(set, rows, size);
        chunks[`${set}:${phase}`] = slices.map((slice, index) =>
          chunkPayload(payload, slice, SESSIONS[`${set}:${phase}`], index, slices.length));
      }
    }
    // Conjuntos sem fatiamento no fixture entram só com o payload
    // inteiro (a suíte os exercita em chamada única).
    for (const set of ['cursos', 'professores'] as PlanilhaSetKey[]) {
      whole[set] = buildSetPayload(set, parsed, FILE);
    }
    const fixture = { sessions: SESSIONS, whole, chunks };
    const outDir = path.resolve(import.meta.dirname, '../../supabase/tests/fixtures');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, 'planilha_ies_payload_real.json'),
      JSON.stringify(fixture, null, 1) + '\n');
    const entries: [string, unknown][] = [];
    for (const [set, payload] of Object.entries(whole)) entries.push([`${set}:whole`, payload]);
    for (const [name, payloads] of Object.entries(chunks)) {
      payloads.forEach((p, i) => entries.push([`${name}:${i}`, p]));
    }
    const sql = [
      '-- GERADO por source-overrides/scripts/gerar-fixture-planilha-ies-real.test.ts',
      '-- a partir da amostra real (client/src/lib/planilha-ies-real.fixture.ts),',
      '-- montado pelo código do cliente (buildSetPayload/slicePlanilhaRows/',
      '-- chunkPayload). NÃO editar à mão: regerar pelo script.',
      '-- Uso: \\i supabase/tests/fixtures/planilha_ies_payload_real.sql',
      '-- (tabela temporária pies_real_fixture: nome -> payload).',
      'create temp table if not exists pies_real_fixture (',
      '  nome text primary key, payload jsonb not null);',
      'truncate pies_real_fixture;',
      ...entries.map(([nome, payload]) =>
        `insert into pies_real_fixture values ('${nome}', $pies$${JSON.stringify(payload)}$pies$::jsonb);`),
      '',
    ].join('\n');
    writeFileSync(path.join(outDir, 'planilha_ies_payload_real.sql'), sql);
    console.log(`fixture: ${entries.length} payloads (${Object.entries(whole).map(([s, p]) => `${s}=${(p as { rows: unknown[] }).rows.length}`).join(', ')})`);
  });
});
