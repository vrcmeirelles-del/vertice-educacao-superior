// Matrícula 360° → Vértice: acolhida automática dos alunos efetivados (contrato rpc_api_vertice_alunos).
// Lê os eventos com a chave de escopo "vertice_alunos" (cofre), cria ou atualiza o aluno no curso cujo código bate com
// codigo_vertice, envia as boas-vindas e o convite ao Fato & Ordem quando a instituição liga essas opções, e devolve o
// resultado ao Matrícula 360°. O CPF só existe em memória: o banco da Vértice recebe o hash SHA-256.
// Cópia idêntica em supabase/functions/vertice-m360-alunos/handler.ts (conferida no CI).
type Env = (key: string) => string | undefined;
type Json = Record<string, any>;
export type WelcomeMail = { institutionId: string; courseId: string | null; recipient: string; requestId: string; fingerprint: string; subject: string; text: string };
export type SendMail = (mail: WelcomeMail) => Promise<{ ok: boolean; code?: string }>;
export type Deps = { createClient: any; env: Env; fetchImpl?: typeof fetch; now?: () => number; sendMail?: SendMail };

const ORIGINS = new Set(['https://www.verticesuperior.com.br', 'https://verticesuperior.com.br', 'https://vertice-educacao-superior-jlri.onrender.com']);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const HOST = /^[a-z0-9]{20}\.supabase\.co$/;
const FO_HOSTS = new Set(['www.fatoeordem.com.br', 'fatoeordem.com.br', 'fato-e-ordem-lab.onrender.com']);
const TIPOS = new Set(['efetivada', 'atualizada', 'cancelada', 'removida']);
const PAGE = 200;
const MAX_PAGES = 5;
const MAX_INSTITUTIONS = 10;
const BUDGET_MS = 100_000;
const MAX_BYTES = 2 * 1024 * 1024;

class Fail extends Error { constructor(readonly status: number, message: string, readonly code: string) { super(message); } }
const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const posInt = (v: unknown) => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : null);

export function validCpf(input: unknown) {
  const cpf = String(input ?? '').replace(/\D/g, '');
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const check = (size: number) => { let sum = 0; for (let i = 0; i < size; i++) sum += Number(cpf[i]) * (size + 1 - i); const r = (sum * 10) % 11; return r === 10 ? 0 : r; };
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]);
}

// Identificador estável (formato UUID) para o envio de boas-vindas: repetir a leitura não duplica o e-mail.
export async function welcomeRequestId(institutionId: string, m360Id: number) {
  const h = await sha256('m360-boas-vindas:' + institutionId + ':' + m360Id);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${'89ab'[parseInt(h[16], 16) % 4]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export type Pessoal = { cpf: string | null; nome: string; email: string; curso: string; numero_matricula: string };
// Valida a página do Matrícula 360° e separa o que vai ao banco (sem CPF) do que fica só em memória.
export async function sanitizePage(raw: any, cursor: number) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.itens) || raw.itens.length > PAGE || typeof raw.ha_mais !== 'boolean') throw new Error('pagina');
  const ultimo = raw.itens.length ? posInt(raw.ultimo_id) : (Number.isSafeInteger(raw.ultimo_id) ? raw.ultimo_id : cursor);
  if (ultimo === null || ultimo < cursor) throw new Error('cursor');
  const events: Json[] = []; const pessoal = new Map<number, Pessoal>();
  let anterior = cursor;
  for (const it of raw.itens) {
    const evento_id = posInt(it?.evento_id), m360_id = posInt(it?.aluno?.id_m360);
    if (!evento_id || !m360_id || !TIPOS.has(it.tipo) || evento_id <= anterior || evento_id > ultimo) throw new Error('evento');
    anterior = evento_id;
    if (it.tipo === 'cancelada' || it.tipo === 'removida') { events.push({ evento_id, tipo: it.tipo, m360_id }); continue; }
    const a = it.aluno, digits = String(a.cpf ?? '').replace(/\D/g, ''), cpf = validCpf(digits) ? digits : null;
    const email = clean(a.email, 250).toLowerCase(), nome = clean(a.nome, 200), mat = clean(a.numero_matricula, 60);
    const codigo = a.curso && typeof a.curso === 'object' ? clean(a.curso.codigo_vertice, 60) : '';
    events.push({ evento_id, tipo: it.tipo, m360_id, situacao: a.situacao === 'nao_efetivada' ? 'nao_efetivada' : 'efetivada',
      nome: nome || null, email: email || null, cpf_hash: cpf ? await sha256(cpf) : null, numero_matricula: mat || null,
      codigo_vertice: codigo || null, aceita_email: a.aceita_email === true });
    pessoal.set(m360_id, { cpf, nome, email, curso: a.curso && typeof a.curso === 'object' ? clean(a.curso.nome, 160) : '', numero_matricula: mat });
  }
  return { events, pessoal, ultimo, haMais: raw.ha_mais === true && raw.itens.length > 0 };
}

const welcomeText = (inst: string, p: Pessoal, portal: string) =>
  `Olá, ${p.nome.split(' ')[0] || 'estudante'}.\n\nSua matrícula em ${p.curso || 'seu curso'} na ${inst} está confirmada` +
  `${p.numero_matricula ? ` (matrícula ${p.numero_matricula})` : ''}. Seja bem-vindo(a)!\n\n` +
  `Os serviços acadêmicos da instituição ficam no portal do aluno:\n${portal}\n\n` +
  `Para entrar, use o número de matrícula, o CPF e este e-mail. Se não reconhecer esta mensagem, ignore-a e procure a secretaria da instituição.`;

export function createM360AlunosHandler({ createClient, env, fetchImpl = fetch, now = Date.now, sendMail }: Deps) {
  const secret = () => { try { return env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default; } catch { return ''; } };

  async function m360(cred: Json, fn: string, body: Json) {
    const endpoint = new URL('/rest/v1/rpc/' + fn, cred.endpoint);
    if (endpoint.protocol !== 'https:' || !HOST.test(endpoint.hostname) || endpoint.port || endpoint.username || endpoint.password)
      throw new Fail(503, 'Endereço do Matrícula 360° inválido. Refaça o vínculo.', 'invalid_endpoint');
    let r: Response;
    try {
      r = await fetchImpl(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { apikey: cred.publishable_key, 'Content-Type': 'application/json', 'x-m360-chave': cred.key }, body: JSON.stringify({ p_chave: null, ...body }) });
    } catch { throw new Fail(502, 'O Matrícula 360° não respondeu. Tente de novo em instantes.', 'm360_unreachable'); }
    if (r.status === 401 || r.status === 403) throw new Fail(502, 'O Matrícula 360° recusou a chave (revogada ou sem o escopo "vertice_alunos"). Peça uma nova chave ao gestor.', 'm360_key_rejected');
    if (r.status === 503) throw new Fail(409, 'A ponte de alunos está desligada no Matrícula 360°. O gestor liga em Alunos na Vértice.', 'm360_bridge_off');
    if (r.status === 429) throw new Fail(429, 'Limite de leituras do Matrícula 360° atingido. Tente em um minuto.', 'm360_rate_limited');
    if (!r.ok) throw new Fail(502, 'O Matrícula 360° não pôde responder agora.', 'm360_http_' + r.status);
    const text = await r.text();
    if (text.length > MAX_BYTES) throw new Fail(502, 'Resposta do Matrícula 360° fora do contrato.', 'invalid_remote_response');
    try { return JSON.parse(text); } catch { throw new Fail(502, 'Resposta do Matrícula 360° fora do contrato.', 'invalid_remote_response'); }
  }

  // Convite ao Fato & Ordem: mesmo canal do vínculo em lote já usado pela Vértice (CPF só no corpo da chamada servidor a servidor).
  async function fatoOrdem(institutionId: string, courseId: string, alunos: Pessoal[]) {
    const key = env('VERTICE_BRIDGE_API_KEY') || '';
    if (key.length < 32) return 'sem_chave' as const;
    const url = new URL('/api/internal/vertice/batch-link', env('FATO_ORDEM_BRIDGE_URL') || 'https://www.fatoeordem.com.br');
    if (url.protocol !== 'https:' || !FO_HOSTS.has(url.hostname)) return 'sem_chave' as const;
    try {
      const r = await fetchImpl(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { 'x-vertice-bridge-key': key, 'x-requested-with': 'fato-e-ordem', 'content-type': 'application/json' },
        body: JSON.stringify({ institutionId, courseId, students: alunos.map((a) => ({ cpf: a.cpf, name: a.nome, email: a.email, institution: a.curso })) }) });
      await r.body?.cancel();
      return r.ok ? ('enviado' as const) : ('falhou' as const);
    } catch { return 'falhou' as const; }
  }

  async function runInstitution(admin: any, institutionId: string, deadline: number) {
    const counts: Record<string, number> = { lidos: 0, acolhidos: 0, pendentes: 0, erros: 0, ignorados: 0, boas_vindas: 0, convites_fo: 0, avisos: 0 };
    const { data: claim, error: claimError } = await admin.rpc('vertice_m360_alunos_claim', { target: institutionId });
    if (claimError) throw new Fail(503, 'Integração temporariamente indisponível.', 'claim_failed');
    if (!claim?.claimed) return { institutionId, status: 'skipped', reason: claim?.reason || 'not_configured', counts };
    const avisos = new Set<string>();
    let status: 'ok' | 'parcial' | 'erro' = 'ok', message = '', more = false;
    try {
      const { data: inst } = await admin.from('vertice_institutions').select('name').eq('id', institutionId).maybeSingle();
      const instName = clean(inst?.name, 200) || 'instituição';
      const portal = new URL('/ac-aluno', env('STUDENT_PORTAL_URL') || 'https://www.verticesuperior.com.br').href;
      let cursor = Number(claim.cursor) || 0;
      for (let page = 0; page < MAX_PAGES; page++) {
        const raw = await m360(claim, 'rpc_api_vertice_alunos', { p_apos: cursor, p_limite: PAGE });
        let parsed;
        try { parsed = await sanitizePage(raw, cursor); } catch { throw new Fail(502, 'Resposta do Matrícula 360° fora do contrato.', 'invalid_remote_response'); }
        if (!parsed.events.length) { more = false; break; }
        counts.lidos += parsed.events.length;
        const { data: applied, error: applyError } = await admin.rpc('vertice_m360_alunos_apply', { target: institutionId, p_events: parsed.events });
        if (applyError || !Array.isArray(applied)) throw new Fail(503, 'Não foi possível gravar os alunos na Vértice.', 'apply_failed');
        const marks: Json[] = [], fo = new Map<string, { ids: number[]; alunos: Pessoal[] }>(), foResult = new Map<number, string>();
        for (const x of applied) {
          const p = parsed.pessoal.get(x.m360_id);
          if (x.resultado === 'acolhido') counts.acolhidos++; else if (x.resultado === 'pendente_curso') counts.pendentes++;
          else if (x.resultado === 'erro') counts.erros++; else counts.ignorados++;
          if (x.welcome === 'sem_consentimento') marks.push({ m360_id: x.m360_id, welcome: 'sem_consentimento' });
          if (x.welcome === 'enviar' && p) {
            if (!sendMail) { avisos.add('boas-vindas sem serviço de e-mail'); }
            else {
              const r = await sendMail({ institutionId, courseId: x.course_id ?? null, recipient: p.email,
                requestId: await welcomeRequestId(institutionId, x.m360_id), fingerprint: 'm360-boas-vindas:' + institutionId + ':' + x.m360_id,
                subject: 'Boas-vindas — ' + instName, text: welcomeText(instName, p, portal) });
              // Sem chave de e-mail configurada: não marca, para enviar depois que a central de e-mail for configurada.
              if (r.ok) { marks.push({ m360_id: x.m360_id, welcome: 'enviado' }); counts.boas_vindas++; }
              else if (r.code === 'email_configuration') avisos.add('boas-vindas aguardando a configuração da central de e-mail');
              else { marks.push({ m360_id: x.m360_id, welcome: 'falhou' }); avisos.add('falha em boas-vindas'); }
            }
          }
          if (x.fato_ordem === 'convidar' && x.course_id && p?.cpf) {
            const g = fo.get(x.course_id) ?? { ids: [], alunos: [] }; g.ids.push(x.m360_id); g.alunos.push(p); fo.set(x.course_id, g);
          }
        }
        for (const [courseId, g] of fo) {
          const r = await fatoOrdem(institutionId, courseId, g.alunos);
          if (r === 'sem_chave') { avisos.add('convite ao Fato & Ordem sem chave da ponte'); continue; }
          for (const id of g.ids) { marks.push({ m360_id: id, fato_ordem: r }); if (r === 'enviado') { foResult.set(id, 'enviado'); counts.convites_fo++; } }
          if (r === 'falhou') avisos.add('falha no convite ao Fato & Ordem');
        }
        if (marks.length) {
          const { error: markError } = await admin.rpc('vertice_m360_alunos_mark', { target: institutionId, p_items: marks });
          if (markError) throw new Fail(503, 'Não foi possível registrar os envios.', 'mark_failed');
        }
        // Devolve o resultado (sem dado pessoal) antes de avançar o cursor: se falhar, a próxima leitura repete com segurança.
        const itens = applied.map((x: Json) => ({ evento_id: x.evento_id, resultado: x.resultado, ...(x.detalhe ? { detalhe: String(x.detalhe).slice(0, 300) } : {}),
          ...(x.vertice_ref ? { vertice_ref: String(x.vertice_ref).slice(0, 80) } : {}), ...(foResult.has(x.m360_id) ? { convite_fato_ordem: 'enviado' } : {}) }));
        await m360(claim, 'rpc_api_vertice_alunos_resultado', { p_itens: itens });
        const { error: commitError } = await admin.rpc('vertice_m360_alunos_commit', { target: institutionId, p_cursor: parsed.ultimo });
        if (commitError) throw new Fail(503, 'Não foi possível gravar o ponto de leitura.', 'commit_failed');
        cursor = parsed.ultimo; more = parsed.haMais;
        if (!more || now() > deadline) break;
      }
      counts.avisos = avisos.size;
      if (more || avisos.size) status = 'parcial';
      message = [`${counts.lidos} eventos lidos, ${counts.acolhidos} acolhidos, ${counts.pendentes} sem curso correspondente, ${counts.erros} com erro`,
        ...[...avisos], ...(more ? ['há mais eventos: a próxima execução continua'] : [])].join('; ');
      return { institutionId, status, counts, message };
    } catch (e) {
      status = 'erro'; message = e instanceof Fail ? e.message : 'Falha inesperada na leitura.';
      if (e instanceof Fail) throw e;
      throw new Fail(500, message, 'run_failed');
    } finally {
      await admin.rpc('vertice_m360_alunos_finish', { target: institutionId, p_status: status, p_message: message.slice(0, 300), p_counts: counts });
    }
  }

  return async (req: Request) => {
    const origin = req.headers.get('origin');
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS', Vary: 'Origin' };
    if (origin && ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers });
    if (origin && !ORIGINS.has(origin)) return reply(403, { error: 'Origem não autorizada.' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return reply(405, { error: 'Método não permitido.' });
    const url = env('SUPABASE_URL'), key = secret();
    if (!url || !key) return reply(503, { error: 'Integração temporariamente indisponível.' });
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const deadline = now() + BUDGET_MS;
    try {
      const raw = await req.text();
      if (raw.length > 2048) return reply(413, { error: 'Solicitação grande demais.' });
      let payload: Json;
      try { payload = JSON.parse(raw || '{}'); } catch { return reply(400, { error: 'Solicitação inválida.' }); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return reply(400, { error: 'Solicitação inválida.' });
      const cron = req.headers.get('x-cron-secret');
      if (cron !== null) {
        // Rotina agendada: segredo conferido no banco (o mesmo da Automação 360°). Percorre as instituições com leitura ligada.
        if (cron.length < 32) return reply(403, { error: 'access_denied' });
        const { data: okCron, error: cronError } = await admin.rpc('vertice_espelho_cron_ok', { p_secret: cron });
        if (cronError || okCron !== true) return reply(403, { error: 'access_denied' });
        const { data: due, error: dueError } = await admin.rpc('vertice_m360_alunos_due');
        if (dueError || !Array.isArray(due)) return reply(503, { error: 'backend_unavailable' });
        const results = [];
        for (const id of due.slice(0, MAX_INSTITUTIONS)) {
          if (now() > deadline) break;
          try { results.push(await runInstitution(admin, id, deadline)); }
          catch (e) { results.push({ institutionId: id, status: 'erro', code: e instanceof Fail ? e.code : 'run_failed' }); }
        }
        return reply(200, { ok: true, institutions: results.length, results });
      }
      const auth = req.headers.get('authorization') || '';
      if (!auth.startsWith('Bearer ')) return reply(401, { error: 'Entre na área reservada.' });
      const client = createClient(url, env('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
      const { data: { user }, error: authError } = await client.auth.getUser(auth.slice(7));
      if (authError || !user || user.is_anonymous) return reply(401, { error: 'Sessão inválida. Entre novamente.' });
      const institutionId = payload.institutionId;
      if (!UUID.test(institutionId || '') || Object.keys(payload).some((k) => k !== 'institutionId')) return reply(400, { error: 'Instituição inválida.' });
      const { data: allowed, error: accessError } = await client.rpc('vertice_m360_access', { target: institutionId });
      if (accessError || allowed !== true) return reply(403, { error: 'Reservado ao Gestor da instituição e ao Master, com segundo fator.' });
      const result = await runInstitution(admin, institutionId, deadline);
      if (result.status === 'skipped') {
        const msg: Record<string, [number, string]> = {
          not_configured: [409, 'Instituição ainda não vinculada à ponte de alunos. O Master faz o vínculo com a chave "vertice_alunos".'],
          disabled: [409, 'A leitura de alunos está desligada nesta instituição.'],
          running: [409, 'Já há uma leitura em andamento. Tente em alguns minutos.'],
        };
        const [st, error] = msg[result.reason as string] ?? [409, 'Leitura indisponível.'];
        return reply(st, { error, code: result.reason });
      }
      await admin.from('vertice_audit').insert({ actor: user.id, table_name: 'vertice_m360_alunos_links', action: 'sync', record_id: institutionId });
      return reply(200, { ok: true, ...result });
    } catch (e) {
      if (e instanceof Fail) return reply(e.status, { error: e.message, code: e.code });
      return reply(500, { error: 'Não foi possível concluir a leitura.' });
    }
  };
}
