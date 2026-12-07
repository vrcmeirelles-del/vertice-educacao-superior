import { describe, it, expect } from 'vitest';
import { createM360AlunosHandler, sanitizePage, sha256, validCpf, welcomeRequestId } from '../shared/m360/alunos-handler';
import { groupByCourse, normalizeCourse } from '../shared/roster/course-match';

// Dados fictícios. CPF de teste com dígitos verificadores válidos, sem titular real conhecido.
const uid = '91000000-0000-4000-8000-000000000001', inst = '92000000-0000-4000-8000-000000000001', course = '93000000-0000-4000-8000-000000000001';
const KEY = 'm360_' + 'ab'.repeat(32), CRON = 'c'.repeat(40), CPF = '52998224725';
const aluno = (o: Record<string, unknown> = {}) => ({ id_m360: 501, situacao: 'efetivada', nome: 'Aluna Fictícia', cpf: CPF, email: 'aluna@exemplo.invalid', celular: '+5511900000000',
  aceita_whatsapp: true, aceita_email: true, menor_de_idade: false, curso: { id_m360: 7, nome: 'Direito', turno: 'noturno', modalidade: 'presencial', nivel: 'graduacao', campus: 'Centro', codigo_vertice: 'DIR' },
  coorte: '2027.1', numero_matricula: '2027001', efetivada_em: '2026-12-01T10:00:00Z', ...o });
const page = (o: Record<string, unknown> = {}) => ({ itens: [
  { evento_id: 11, tipo: 'efetivada', campos: null, criado_em: '2026-12-01T10:00:00Z', aluno: aluno() },
  { evento_id: 12, tipo: 'cancelada', campos: null, criado_em: '2026-12-02T10:00:00Z', aluno: { id_m360: 400 }, cancelada_em: '2026-12-02T10:00:00Z' }],
  ultimo_id: 12, ha_mais: false, ...o });

function fixture(opt: { allowed?: boolean; claim?: any; m360?: (fn: string, body: any) => [number, any]; apply?: any[]; mail?: { ok: boolean; code?: string }; cronOk?: boolean; foStatus?: number; bridgeKey?: string } = {}) {
  const calls: any[] = [];
  const user = { auth: { getUser: async () => ({ data: { user: { id: uid, is_anonymous: false } }, error: null }) },
    rpc: async (name: string, args: any) => { calls.push(['user-rpc', name, args]); return { data: opt.allowed ?? true, error: null }; } };
  const applied = opt.apply ?? [
    { evento_id: 11, m360_id: 501, resultado: 'acolhido', vertice_ref: '94000000-0000-4000-8000-000000000001', course_id: course, welcome: 'enviar', fato_ordem: 'convidar' },
    { evento_id: 12, m360_id: 400, resultado: 'ignorado', detalhe: 'Acesso desativado na Vértice.' }];
  const admin = {
    rpc: async (name: string, args: any) => {
      calls.push(['admin-rpc', name, args]);
      if (name === 'vertice_m360_alunos_claim') return { data: opt.claim ?? { claimed: true, endpoint: 'https://abcdefghijklmnopqrst.supabase.co', publishable_key: 'sb_publishable_ficticia_0123456789', key: KEY, cursor: 10, welcome_email: true, fato_ordem_invite: true }, error: null };
      if (name === 'vertice_m360_alunos_apply') return { data: applied, error: null };
      if (name === 'vertice_espelho_cron_ok') return { data: opt.cronOk ?? (args.p_secret === CRON), error: null };
      if (name === 'vertice_m360_alunos_due') return { data: [inst], error: null };
      return { data: 1, error: null };
    },
    from: (table: string) => {
      const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { name: 'IES Fictícia' }, error: null }),
        insert: async (row: any) => { calls.push(['insert', table, row]); return { error: null }; } };
      return q;
    },
  };
  const fetchImpl = (async (url: URL, init: any) => {
    const u = String(url); calls.push(['fetch', u, init]);
    if (u.includes('fatoeordem')) return new Response('{"result":{"linked":1}}', { status: opt.foStatus ?? 200 });
    const fn = u.split('/').pop()!, body = JSON.parse(init.body);
    const [status, res] = opt.m360?.(fn, body) ?? (fn === 'rpc_api_vertice_alunos' ? [200, page()] : [200, { registrados: 2, ignorados: 0 }]);
    return new Response(JSON.stringify(res), { status });
  }) as unknown as typeof fetch;
  const env = (k: string) => ({ SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'server-only', VERTICE_BRIDGE_API_KEY: opt.bridgeKey ?? 'k'.repeat(40) } as Record<string, string>)[k];
  const handler = createM360AlunosHandler({ createClient: (_u: string, key: string) => (key === 'anon' ? user : admin), env, fetchImpl, now: () => Date.parse('2026-12-07T12:00:00Z'),
    sendMail: async (m) => { calls.push(['mail', m]); return opt.mail ?? { ok: true }; } });
  const run = (body: any = { institutionId: inst }, headers: Record<string, string> = { authorization: 'Bearer fixture' }) =>
    handler(new Request('https://example.invalid/functions/v1/vertice-m360-alunos', { method: 'POST', headers, body: JSON.stringify(body) }));
  return { run, calls, rpc: (name: string) => calls.filter((c) => c[0] === 'admin-rpc' && c[1] === name), fetches: (part: string) => calls.filter((c) => c[0] === 'fetch' && c[1].includes(part)) };
}

describe('Matrícula 360° → Vértice: acolhida dos alunos', () => {
  it('exige sessão, papel e MFA (ou o segredo da rotina) antes de usar a credencial', async () => {
    let f = fixture(); expect((await f.run(undefined, {})).status).toBe(401);
    f = fixture({ allowed: false }); expect((await f.run()).status).toBe(403); expect(f.rpc('vertice_m360_alunos_claim')).toEqual([]);
    f = fixture(); expect((await f.run(undefined, { authorization: 'Bearer fixture', origin: 'https://attacker.invalid' })).status).toBe(403);
    expect((await f.run({ institutionId: 'x' })).status).toBe(400);
    expect((await f.run({ institutionId: inst, extra: 1 })).status).toBe(400);
    f = fixture(); expect((await f.run({}, { 'x-cron-secret': 'curto' })).status).toBe(403);
    f = fixture(); expect((await f.run({}, { 'x-cron-secret': 'd'.repeat(40) })).status).toBe(403); expect(f.rpc('vertice_m360_alunos_claim')).toEqual([]);
  });

  it('lê com a chave no cabeçalho, grava só o hash do CPF, devolve o resultado sem dado pessoal e só então avança o cursor', async () => {
    const f = fixture(); const r = await f.run(); expect(r.status).toBe(200);
    const body = await r.json(); expect(body.counts).toMatchObject({ lidos: 2, acolhidos: 1, ignorados: 1, boas_vindas: 1, convites_fo: 1 });
    const read = f.fetches('rpc_api_vertice_alunos')[0];
    expect(read[1]).toBe('https://abcdefghijklmnopqrst.supabase.co/rest/v1/rpc/rpc_api_vertice_alunos');
    expect(read[2].headers['x-m360-chave']).toBe(KEY); expect(read[2].redirect).toBe('error'); expect(JSON.parse(read[2].body)).toEqual({ p_chave: null, p_apos: 10, p_limite: 200 });
    const apply = f.rpc('vertice_m360_alunos_apply')[0][2];
    expect(apply.p_events[0]).toMatchObject({ evento_id: 11, m360_id: 501, cpf_hash: await sha256(CPF), codigo_vertice: 'DIR', numero_matricula: '2027001', aceita_email: true });
    expect(apply.p_events[1]).toEqual({ evento_id: 12, tipo: 'cancelada', m360_id: 400 });
    // Nenhuma chamada ao banco da Vértice leva o CPF em claro nem a chave.
    const db = JSON.stringify(f.calls.filter((c) => c[0] === 'admin-rpc' || c[0] === 'insert'));
    expect(db).not.toContain(CPF); expect(db).not.toContain(KEY);
    // O resultado devolvido ao Matrícula 360° não tem dado pessoal.
    const result = f.fetches('rpc_api_vertice_alunos_resultado')[0];
    const sent = JSON.parse(result[2].body);
    expect(sent.p_itens).toEqual([
      { evento_id: 11, resultado: 'acolhido', vertice_ref: '94000000-0000-4000-8000-000000000001', convite_fato_ordem: 'enviado' },
      { evento_id: 12, resultado: 'ignorado', detalhe: 'Acesso desativado na Vértice.' }]);
    expect(result[2].body).not.toContain(CPF); expect(result[2].body).not.toContain('aluna@exemplo.invalid');
    // Ordem: resultado devolvido antes do cursor; cursor = ultimo_id; execução liberada no fim.
    const order = f.calls.map((c) => (c[0] === 'fetch' ? c[1].split('/').pop() : c[1]));
    expect(order.indexOf('rpc_api_vertice_alunos_resultado')).toBeLessThan(order.indexOf('vertice_m360_alunos_commit'));
    expect(f.rpc('vertice_m360_alunos_commit')[0][2]).toEqual({ target: inst, p_cursor: 12 });
    expect(f.rpc('vertice_m360_alunos_finish')[0][2]).toMatchObject({ target: inst, p_status: 'ok' });
    expect(f.calls.some((c) => c[0] === 'insert' && c[1] === 'vertice_audit')).toBe(true);
  });

  it('boas-vindas idempotentes e convite ao Fato & Ordem por curso, registrados no banco', async () => {
    const f = fixture(); await f.run();
    const mail = f.calls.find((c) => c[0] === 'mail')[1];
    expect(mail.recipient).toBe('aluna@exemplo.invalid'); expect(mail.requestId).toBe(await welcomeRequestId(inst, 501)); expect(mail.courseId).toBe(course);
    expect(mail.text).toContain('Direito'); expect(mail.text).toContain('2027001'); expect(mail.text).not.toContain(CPF);
    const fo = f.fetches('fatoeordem')[0];
    expect(fo[1]).toBe('https://www.fatoeordem.com.br/api/internal/vertice/batch-link');
    expect(JSON.parse(fo[2].body)).toEqual({ institutionId: inst, courseId: course, students: [{ cpf: CPF, name: 'Aluna Fictícia', email: 'aluna@exemplo.invalid', institution: 'Direito' }] });
    expect(f.rpc('vertice_m360_alunos_mark')[0][2].p_items).toEqual([{ m360_id: 501, welcome: 'enviado' }, { m360_id: 501, fato_ordem: 'enviado' }]);
  });

  it('sem central de e-mail ou sem chave da ponte: não marca, avisa e conclui como parcial', async () => {
    const f = fixture({ mail: { ok: false, code: 'email_configuration' }, bridgeKey: '' });
    const body = await (await f.run()).json();
    expect(body.status).toBe('parcial'); expect(body.message).toContain('central de e-mail'); expect(body.message).toContain('Fato & Ordem');
    expect(f.rpc('vertice_m360_alunos_mark')).toEqual([]); expect(f.fetches('fatoeordem')).toEqual([]);
    expect(JSON.parse(f.fetches('rpc_api_vertice_alunos_resultado')[0][2].body).p_itens[0].convite_fato_ordem).toBeUndefined();
  });

  it('falha ao devolver o resultado: não avança o cursor e libera a execução com erro', async () => {
    const f = fixture({ m360: (fn) => (fn === 'rpc_api_vertice_alunos' ? [200, page()] : [500, {}]) });
    expect((await f.run()).status).toBe(502);
    expect(f.rpc('vertice_m360_alunos_commit')).toEqual([]);
    expect(f.rpc('vertice_m360_alunos_finish')[0][2]).toMatchObject({ p_status: 'erro' });
  });

  it('chave recusada, ponte desligada, contrato violado e execução concorrente viram mensagens claras', async () => {
    expect((await (await fixture({ m360: () => [401, {}] }).run()).json()).code).toBe('m360_key_rejected');
    expect((await (await fixture({ m360: () => [503, {}] }).run()).json()).code).toBe('m360_bridge_off');
    const f = fixture({ m360: () => [200, page({ itens: [page().itens[1], page().itens[0]] })] });
    expect((await (await f.run()).json()).code).toBe('invalid_remote_response'); expect(f.rpc('vertice_m360_alunos_apply')).toEqual([]);
    const g = fixture({ claim: { claimed: false, reason: 'running' } });
    const r = await g.run(); expect(r.status).toBe(409); expect(g.fetches('supabase.co')).toEqual([]);
    const h = fixture({ claim: { claimed: true, endpoint: 'https://evil.example.com', publishable_key: 'x', key: KEY, cursor: 0 } });
    expect((await h.run()).status).toBe(503); expect(h.fetches('evil')).toEqual([]);
  });

  it('rotina agendada percorre as instituições com leitura ligada', async () => {
    const f = fixture(); const r = await f.run({}, { 'x-cron-secret': CRON });
    expect(r.status).toBe(200); const body = await r.json(); expect(body.institutions).toBe(1); expect(body.results[0].status).toBe('ok');
    expect(f.calls.some((c) => c[0] === 'user-rpc')).toBe(false);
  });

  it('higienização: CPF inválido não vira hash; nada além do contrato passa', async () => {
    const p = await sanitizePage(page({ itens: [{ ...page().itens[0], aluno: aluno({ cpf: '11111111111', extra: 'x', celular: '+5511999999999' }) }], ultimo_id: 11 }), 10);
    expect(p.events[0].cpf_hash).toBeNull(); expect(JSON.stringify(p.events)).not.toContain('extra'); expect(JSON.stringify(p.events)).not.toContain('+5511');
    await expect(sanitizePage(page({ ultimo_id: 9 }), 10)).rejects.toThrow();
    await expect(sanitizePage({ itens: 'x' }, 0)).rejects.toThrow();
    expect(validCpf(CPF)).toBe(true); expect(validCpf('52998224724')).toBe(false);
    expect(await welcomeRequestId(inst, 501)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('Sincronização de matrículas: curso certo para cada aluno', () => {
  const courses = [{ id: 'c-dir', name: 'Direito', code: 'DIR' }, { id: 'c-adm', name: 'Administração', code: 'ADM-01' }, { id: 'c-x1', name: 'Pedagogia', code: null }, { id: 'c-x2', name: 'Pedagogia', code: null }];
  it('casa por código ou nome, sem acento nem maiúsculas; ambíguo e ausente não são vinculados', () => {
    const rows = [{ curso: 'dir' }, { curso: 'ADMINISTRACAO' }, { curso: 'adm 01' }, { curso: 'Pedagogia' }, { curso: 'Medicina' }, { curso: '' }];
    const { groups, unmatched, ambiguous } = groupByCourse(rows, courses);
    expect(groups.get('c-dir')).toEqual([{ curso: 'dir' }]);
    expect(groups.get('c-adm')).toEqual([{ curso: 'ADMINISTRACAO' }, { curso: 'adm 01' }]);
    expect(ambiguous).toBe(1); expect(unmatched).toBe(2);
    expect(groups.has(courses[0].id) && !groups.has('c-x1')).toBe(true);
  });
  it('instituição com um curso mantém o comportamento anterior', () => {
    const { groups, unmatched } = groupByCourse([{ curso: 'qualquer' }, { curso: '' }], [courses[0]]);
    expect(groups.get('c-dir')?.length).toBe(2); expect(unmatched).toBe(0);
    expect(normalizeCourse('  Ciências  Contábeis ')).toBe('ciencias contabeis');
  });
});
