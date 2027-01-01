import { describe, it, expect } from 'vitest';
import { createM360Handler, sanitizeIndicadores } from '../shared/m360/handler';
import { pct, reais, int, npsTexto, atingimento } from '../client/src/lib/matricula360';

const uid = '91000000-0000-4000-8000-000000000001', inst = '92000000-0000-4000-8000-000000000001';
const KEY = 'm360_' + 'ab'.repeat(32);
const curso = (o: Record<string, unknown> = {}) => ({ curso_id: 7, curso: 'Direito (fictício)', turno: 'noturno', modalidade: 'presencial', campus: 'Campus Demonstração',
  leads: 27, inscritos: 8, matriculas: 8, ingressantes: 7, perdidos: 19, meta: 18, atingimento_meta: 0.3889, conversao: 0.2593, nps: { respostas: 6, nps: 50, suprimido: false }, ...o });
const remote = (o: Record<string, unknown> = {}) => ({ contrato: 'm360.indicadores.v1', instituicao: 'IES fictícia', gerado_em: '2026-12-03T12:00:00Z',
  coortes: [{ coorte: '2027.1', totais: { leads: 140, inscritos: 56, matriculas: 56, ingressantes: 53, perdidos: 84, cancelados: 3, meta: 98, conversao: 0.3786, nps: { respostas: 18, nps: 44, suprimido: false } },
    custos: { investimento_centavos: 2421000, custo_por_lead_centavos: 40350, custo_por_matricula_centavos: 134500 }, cursos: [curso()] }], ...o });

function fixture(opt: { allowed?: boolean; user?: any; cred?: any; last?: any; remoteStatus?: number; remoteBody?: any; fetchThrows?: boolean } = {}) {
  const calls: any[] = [];
  const user = { auth: { getUser: async () => ({ data: { user: opt.user === undefined ? { id: uid, is_anonymous: false } : opt.user }, error: null }) },
    rpc: async (name: string, args: any) => { calls.push(['user-rpc', name, args]); return { data: opt.allowed ?? true, error: null }; } };
  const admin = {
    rpc: async (name: string, args: any) => { calls.push(['admin-rpc', name, args]); return { data: opt.cred === undefined ? { endpoint: 'https://abcdefghijklmnopqrst.supabase.co', publishable_key: 'sb_publishable_ficticia_0123456789', key: KEY } : opt.cred, error: null }; },
    from: (table: string) => {
      const q: any = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: opt.last ?? null, error: null }),
        insert: (row: any) => { calls.push(['insert', table, row]); return table === 'vertice_audit' ? Promise.resolve({ error: null }) : { select: () => ({ single: async () => ({ data: { id: 's1', fetched_at: '2026-12-03T12:00:01Z', payload: row.payload }, error: null }) }) }; } };
      return q;
    },
  };
  const fetchImpl = (async (url: URL, init: any) => {
    calls.push(['fetch', String(url), init]);
    if (opt.fetchThrows) throw new Error('down');
    return new Response(JSON.stringify(opt.remoteBody ?? remote()), { status: opt.remoteStatus ?? 200 });
  }) as unknown as typeof fetch;
  const handler = createM360Handler((_u: string, key: string) => (key === 'anon' ? user : admin),
    (k: string) => ({ SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'server-only' } as Record<string, string>)[k], fetchImpl, () => Date.parse('2026-12-03T12:10:00Z'));
  const run = (body: any = { institutionId: inst }, headers: Record<string, string> = { authorization: 'Bearer fixture' }, method = 'POST') =>
    handler(new Request('https://example.invalid/functions/v1/vertice-m360-indicadores', { method, headers, body: method === 'POST' ? JSON.stringify(body) : undefined }));
  return { run, calls };
}

describe('Matrícula 360° → Vértice: indicadores agregados', () => {
  it('exige sessão, papel e MFA antes de usar a credencial de serviço', async () => {
    let f = fixture(); expect((await f.run(undefined, {})).status).toBe(401);
    f = fixture({ allowed: false }); expect((await f.run()).status).toBe(403); expect(f.calls.some((c) => c[0] === 'admin-rpc' || c[0] === 'fetch')).toBe(false);
    f = fixture({ user: { id: uid, is_anonymous: true } }); expect((await f.run()).status).toBe(401); expect(f.calls).toEqual([]);
    f = fixture(); expect((await f.run(undefined, { authorization: 'Bearer fixture', origin: 'https://attacker.invalid' })).status).toBe(403);
    expect((await f.run({ institutionId: 'x' })).status).toBe(400);
    expect((await f.run({ institutionId: inst, coorte: '2027.1' })).status).toBe(400);
  });
  it('lê o Matrícula 360° com a chave no cabeçalho, sem redirecionamento, e grava só o que o contrato prevê', async () => {
    const f = fixture({ remoteBody: remote({ extra: 'x', coortes: [{ ...remote().coortes[0], cursos: [curso({ email: 'pessoa@exemplo.invalid', oportunidade_id: 99 })] }] }) });
    const r = await f.run(); expect(r.status).toBe(200);
    const call = f.calls.find((c) => c[0] === 'fetch');
    expect(call[1]).toBe('https://abcdefghijklmnopqrst.supabase.co/rest/v1/rpc/rpc_api_indicadores');
    expect(call[2].headers['x-m360-chave']).toBe(KEY); expect(call[2].redirect).toBe('error'); expect(JSON.parse(call[2].body)).toEqual({ p_chave: null, p_coorte: null });
    const saved = f.calls.find((c) => c[0] === 'insert' && c[1] === 'vertice_m360_snapshots')[2];
    const text = JSON.stringify(saved);
    expect(text).not.toContain('pessoa@exemplo.invalid'); expect(text).not.toContain('oportunidade_id'); expect(text).not.toContain('extra'); expect(text).not.toContain(KEY);
    expect(saved.fetched_by).toBe(uid); expect(f.calls.some((c) => c[1] === 'vertice_audit')).toBe(true);
  });
  it('não devolve a chave ao navegador', async () => { const f = fixture(); const body = await (await f.run()).text(); expect(body).not.toContain(KEY); });
  it('uma leitura por minuto: dentro do intervalo devolve o último instantâneo sem chamar o Matrícula 360°', async () => {
    const f = fixture({ last: { id: 's0', fetched_at: '2026-12-03T12:09:30Z', payload: remote() } });
    const body = await (await f.run()).json(); expect(body.cached).toBe(true); expect(f.calls.some((c) => c[0] === 'fetch')).toBe(false);
  });
  it('sem vínculo, endereço suspeito, chave recusada, limite e falha de rede viram mensagens claras', async () => {
    expect((await fixture({ cred: null }).run()).status).toBe(409);
    let f = fixture({ cred: { endpoint: 'https://evil.example.com', publishable_key: 'x', key: KEY } }); expect((await f.run()).status).toBe(503); expect(f.calls.some((c) => c[0] === 'fetch')).toBe(false);
    f = fixture({ cred: { endpoint: 'http://abcdefghijklmnopqrst.supabase.co', publishable_key: 'x', key: KEY } }); expect((await f.run()).status).toBe(503);
    expect((await (await fixture({ remoteStatus: 401 }).run()).json()).code).toBe('m360_key_rejected');
    expect((await fixture({ remoteStatus: 429 }).run()).status).toBe(429);
    expect((await (await fixture({ fetchThrows: true }).run()).json()).code).toBe('m360_unreachable');
    f = fixture({ remoteBody: { contrato: 'outro' } }); expect((await (await f.run()).json()).code).toBe('invalid_remote_response'); expect(f.calls.some((c) => c[0] === 'insert')).toBe(false);
  });
  it('validação campo a campo: números negativos, coorte inválida e NPS com poucas respostas', () => {
    expect(() => sanitizeIndicadores(remote({ coortes: [{ ...remote().coortes[0], totais: { ...remote().coortes[0].totais, leads: -1 } }] }))).toThrow();
    expect(() => sanitizeIndicadores(remote({ coortes: [{ ...remote().coortes[0], coorte: '2027' }] }))).toThrow();
    const s = sanitizeIndicadores(remote({ coortes: [{ ...remote().coortes[0], cursos: [curso({ nps: { respostas: 3, nps: 100, suprimido: false } })] }] }));
    expect(s.coortes[0].cursos[0].nps).toEqual({ respostas: 3, nps: null, suprimido: true });
    expect(s.coortes[0].custos.custo_por_matricula_centavos).toBe(134500);
  });
  it('formatação: N/D quando falta base', () => {
    expect(pct(null)).toBe('N/D'); expect(pct(0.3786)).toBe('37,9%'); expect(reais(null)).toBe('N/D'); expect(reais(134500)).toContain('1.345');
    expect(int(null)).toBe('N/D'); expect(npsTexto({ respostas: 3, nps: null, suprimido: true })).toBe('N/D (3 resp.)');
    expect(atingimento(sanitizeIndicadores(remote()).coortes[0] as any)).toBeCloseTo(53 / 98);
  });
});

const atendimento = (o: Record<string, unknown> = {}) => ({
  politica: { versao: 'captacao-sla-v1-2du', dias_uteis: 2, fuso: 'America/Sao_Paulo', feriados_descontados: false, janela_dias: 30, conta_como_atendimento: 'texto do Matrícula 360°' },
  gerado_em: '2026-12-03T12:00:00.123456+00:00',
  totais: { sem_atendimento: 5, prazos_vencidos: 8, no_prazo: 2, fora_do_prazo: 5, sem_registro: 1 },
  cursos: [{ curso_id: 7, codigo_vertice: 'DIR-N', sem_atendimento: 4, prazos_vencidos: 7, no_prazo: 2, fora_do_prazo: 4, sem_registro: 1 },
    { curso_id: 8, codigo_vertice: null, sem_atendimento: 1, prazos_vencidos: 1, no_prazo: 0, fora_do_prazo: 1, sem_registro: 0 }], ...o });

describe('Matrícula 360° → Vértice: prazo de atendimento da captação', () => {
  it('guarda a política e as contagens por curso, e descarta qualquer outro campo', () => {
    const s = sanitizeIndicadores(remote({ atendimento: atendimento({ cursos: [{ ...atendimento().cursos[0], nome: 'Pessoa X', email: 'x@exemplo.invalid' }] }) })) as any;
    expect(s.atendimento.politica).toEqual({ versao: 'captacao-sla-v1-2du', dias_uteis: 2, janela_dias: 30, fuso: 'America/Sao_Paulo', feriados_descontados: false });
    expect(s.atendimento.gerado_em).toBe('2026-12-03T12:00:00Z');
    expect(s.atendimento.cursos[0]).toEqual({ curso_id: 7, codigo_vertice: 'DIR-N', sem_atendimento: 4, prazos_vencidos: 7, no_prazo: 2, fora_do_prazo: 4, sem_registro: 1 });
    expect(JSON.stringify(s)).not.toContain('exemplo.invalid');
  });
  it('sem o bloco, nada de atendimento (não vira zero)', () => { expect('atendimento' in sanitizeIndicadores(remote())).toBe(false); });
  it('recusa política fora do padrão, contagem negativa, soma incoerente e código de curso suspeito', () => {
    const p = atendimento().politica;
    expect(() => sanitizeIndicadores(remote({ atendimento: atendimento({ politica: { ...p, versao: 'captacao-sla-v1-3du' } }) }))).toThrow();
    expect(() => sanitizeIndicadores(remote({ atendimento: atendimento({ politica: { ...p, janela_dias: 7 } }) }))).toThrow();
    expect(() => sanitizeIndicadores(remote({ atendimento: atendimento({ totais: { ...atendimento().totais, sem_atendimento: -1 } }) }))).toThrow();
    expect(() => sanitizeIndicadores(remote({ atendimento: atendimento({ totais: { ...atendimento().totais, prazos_vencidos: 3 } }) }))).toThrow();
    expect(() => sanitizeIndicadores(remote({ atendimento: atendimento({ cursos: [{ ...atendimento().cursos[0], codigo_vertice: "x'; drop" }] }) }))).toThrow();
  });
});

function cronFixture(opt: { ok?: boolean; linked?: unknown } = {}) {
  const calls: any[] = [];
  const admin = {
    rpc: async (name: string, args: any) => {
      calls.push(['admin-rpc', name, args]);
      if (name === 'vertice_espelho_cron_ok') return { data: opt.ok ?? true, error: null };
      if (name === 'vertice_m360_linked_institutions') return { data: opt.linked ?? [inst, 'não-uuid'], error: null };
      return { data: { endpoint: 'https://abcdefghijklmnopqrst.supabase.co', publishable_key: 'sb_publishable_ficticia_0123456789', key: KEY }, error: null };
    },
    from: (table: string) => {
      const q: any = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: null, error: null }),
        insert: (row: any) => { calls.push(['insert', table, row]); return table === 'vertice_audit' ? Promise.resolve({ error: null }) : { select: () => ({ single: async () => ({ data: { id: 's1', fetched_at: '2026-12-03T12:00:01Z', payload: row.payload }, error: null }) }) }; } };
      return q;
    },
  };
  const fetchImpl = (async (url: URL) => { calls.push(['fetch', String(url)]); return new Response(JSON.stringify(remote({ atendimento: atendimento() })), { status: 200 }); }) as unknown as typeof fetch;
  const handler = createM360Handler((_u: string, key: string) => { calls.push(['client', key]); return admin; },
    (k: string) => ({ SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'server-only' } as Record<string, string>)[k], fetchImpl, () => Date.parse('2026-12-03T12:10:00Z'));
  const run = (secret: string) => handler(new Request('https://example.invalid/functions/v1/vertice-m360-indicadores', { method: 'POST', headers: { 'x-cron-secret': secret }, body: '{}' }));
  return { run, calls };
}

describe('Matrícula 360° → Vértice: leitura diária agendada', () => {
  const SECRET = 's'.repeat(40);
  it('sem segredo válido não lê nada', async () => {
    let f = cronFixture(); expect((await f.run('curto')).status).toBe(403); expect(f.calls.some((c) => c[0] === 'fetch')).toBe(false);
    f = cronFixture({ ok: false }); expect((await f.run(SECRET)).status).toBe(403); expect(f.calls.some((c) => c[1] === 'vertice_m360_linked_institutions' || c[0] === 'fetch')).toBe(false);
  });
  it('lê as instituições vinculadas, grava sem usuário e audita como rotina', async () => {
    const f = cronFixture(); const r = await f.run(SECRET); expect(r.status).toBe(200);
    const body = await r.json(); expect(body.institutions).toBe(1); expect(body.results[0]).toEqual({ institutionId: inst, status: 200, code: 'saved' });
    const saved = f.calls.find((c) => c[0] === 'insert' && c[1] === 'vertice_m360_snapshots')[2];
    expect(saved.fetched_by).toBeNull(); expect(saved.payload.atendimento.totais.fora_do_prazo).toBe(5);
    expect(f.calls.find((c) => c[0] === 'insert' && c[1] === 'vertice_audit')[2]).toMatchObject({ actor: null, action: 'refresh_cron' });
    expect(f.calls.some((c) => c[0] === 'client' && c[1] === 'anon')).toBe(false);
    expect(JSON.stringify(body)).not.toContain(KEY);
  });
});
