// Matrícula 360° → Vértice: lê os indicadores agregados (contrato m360.indicadores.v1) e grava um instantâneo.
// Duas entradas: o botão (JWT + papel Gestor/Master, conferidos no banco) e a rotina diária (x-cron-secret conferido no banco).
// A chave de integração fica no cofre do Supabase e só é lida aqui, com a credencial de serviço.
// Cópia idêntica em supabase/functions/vertice-m360-indicadores/handler.ts (conferida no CI).
type Env = (key: string) => string | undefined;
type Json = Record<string, any>;
const ORIGINS = new Set(['https://www.verticesuperior.com.br', 'https://verticesuperior.com.br', 'https://vertice-educacao-superior-jlri.onrender.com']);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const COORTE = /^\d{4}\.[12]$/;
const HOST = /^[a-z0-9]{20}\.supabase\.co$/;
const MIN_NPS = 5;
const COOLDOWN_MS = 60_000;
const MAX_BYTES = 512 * 1024;

class Invalid extends Error {}
const bad = (field: string): never => { throw new Invalid(field); };
const count = (v: unknown, f: string) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : bad(f));
const countOrNull = (v: unknown, f: string) => (v === null || v === undefined ? null : count(v, f));
const ratio = (v: unknown, f: string) => (v === null || v === undefined ? null : typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000 ? Math.round(v * 10000) / 10000 : bad(f));
const text = (v: unknown, f: string, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : bad(f));
const nps = (v: any, f: string) => {
  if (!v || typeof v !== 'object') bad(f);
  const respostas = count(v.respostas, f);
  const value = v.nps === null || v.nps === undefined ? null : Number.isSafeInteger(v.nps) && v.nps >= -100 && v.nps <= 100 ? v.nps : bad(f);
  // Defesa em profundidade: abaixo do mínimo, a Vértice também não guarda o valor.
  return respostas < MIN_NPS ? { respostas, nps: null, suprimido: true } : { respostas, nps: value, suprimido: value === null };
};

// Reconstrói a resposta só com os campos conhecidos. Qualquer outro campo é descartado.
const POLITICA = /^captacao-sla-v1-(?:[1-9]|10)du$/;
const CODIGO = /^[A-Za-z0-9._-]{1,40}$/;
const instante = (v: unknown, f: string) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString().replace(/\.\d{3}Z$/, 'Z') : bad(f));
const contagens = (x: any, f: string) => {
  if (!x || typeof x !== 'object') bad(f);
  const r = { sem_atendimento: count(x.sem_atendimento, f), prazos_vencidos: count(x.prazos_vencidos, f), no_prazo: count(x.no_prazo, f),
    fora_do_prazo: count(x.fora_do_prazo, f), sem_registro: count(x.sem_registro, f) };
  if (r.no_prazo + r.fora_do_prazo + r.sem_registro > r.prazos_vencidos) bad(f);
  return r;
};
// Prazo de atendimento da captação (migração 49 do Matrícula 360°). Opcional: ausente, a Vértice não inventa zero.
export function sanitizeAtendimento(a: any) {
  if (a === undefined || a === null) return null;
  const p = a.politica;
  if (!p || typeof p !== 'object' || !POLITICA.test(String(p.versao)) || !Number.isSafeInteger(p.dias_uteis) || String(p.versao) !== `captacao-sla-v1-${p.dias_uteis}du`
    || p.janela_dias !== 30 || p.fuso !== 'America/Sao_Paulo' || typeof p.feriados_descontados !== 'boolean' || !Array.isArray(a.cursos) || a.cursos.length > 500) bad('atendimento');
  return {
    politica: { versao: String(p.versao), dias_uteis: p.dias_uteis, janela_dias: 30, fuso: 'America/Sao_Paulo', feriados_descontados: p.feriados_descontados },
    gerado_em: instante(a.gerado_em, 'atendimento'),
    totais: contagens(a.totais, 'atendimento'),
    cursos: a.cursos.map((c: any) => ({ curso_id: count(c?.curso_id, 'atendimento'),
      codigo_vertice: c?.codigo_vertice === null || c?.codigo_vertice === undefined ? null : CODIGO.test(String(c.codigo_vertice)) ? String(c.codigo_vertice) : bad('atendimento'),
      ...contagens(c, 'atendimento') })),
  };
}

export function sanitizeIndicadores(raw: any) {
  if (!raw || typeof raw !== 'object' || raw.contrato !== 'm360.indicadores.v1' || !Array.isArray(raw.coortes) || raw.coortes.length > 6) bad('contrato');
  const atendimento = sanitizeAtendimento(raw.atendimento);
  return {
    ...(atendimento ? { atendimento } : {}),
    contrato: 'm360.indicadores.v1',
    instituicao: text(raw.instituicao, 'instituicao', 120),
    gerado_em: Number.isFinite(Date.parse(raw.gerado_em)) ? new Date(raw.gerado_em).toISOString() : bad('gerado_em'),
    coortes: raw.coortes.map((c: any) => {
      if (!c || !COORTE.test(String(c.coorte)) || !c.totais || !c.custos || !Array.isArray(c.cursos) || c.cursos.length > 500) bad('coorte');
      const t = c.totais, k = c.custos;
      return {
        coorte: String(c.coorte),
        totais: {
          leads: count(t.leads, 'leads'), inscritos: count(t.inscritos, 'inscritos'), matriculas: count(t.matriculas, 'matriculas'),
          ingressantes: count(t.ingressantes, 'ingressantes'), perdidos: count(t.perdidos, 'perdidos'), cancelados: count(t.cancelados, 'cancelados'),
          meta: countOrNull(t.meta, 'meta'), conversao: ratio(t.conversao, 'conversao'), nps: nps(t.nps, 'nps'),
        },
        custos: {
          investimento_centavos: countOrNull(k.investimento_centavos, 'investimento'),
          custo_por_lead_centavos: countOrNull(k.custo_por_lead_centavos, 'cpl'),
          custo_por_matricula_centavos: countOrNull(k.custo_por_matricula_centavos, 'cpm'),
        },
        cursos: c.cursos.map((x: any) => ({
          curso_id: count(x.curso_id, 'curso_id'), curso: text(x.curso, 'curso', 160), turno: text(x.turno, 'turno', 20),
          modalidade: text(x.modalidade, 'modalidade', 20), campus: text(x.campus, 'campus', 120),
          leads: count(x.leads, 'leads'), inscritos: count(x.inscritos, 'inscritos'), matriculas: count(x.matriculas, 'matriculas'),
          ingressantes: count(x.ingressantes, 'ingressantes'), perdidos: count(x.perdidos, 'perdidos'), meta: countOrNull(x.meta, 'meta'),
          atingimento_meta: ratio(x.atingimento_meta, 'atingimento'), conversao: ratio(x.conversao, 'conversao'), nps: nps(x.nps, 'nps'),
        })),
      };
    }),
  };
}

const MAX_INSTITUTIONS = 100;
type Outcome = { status: number; data: Json };

// Lê o Matrícula 360° de uma instituição e grava o instantâneo. Usada pelo botão e pela rotina diária.
async function refresh(admin: any, institutionId: string, actor: string | null, fetchImpl: typeof fetch, now: () => number): Promise<Outcome> {
  const { data: last } = await admin.from('vertice_m360_snapshots').select('id,fetched_at,payload').eq('institution_id', institutionId).order('fetched_at', { ascending: false }).limit(1).maybeSingle();
  // Uma leitura por minuto por instituição: dentro do intervalo, devolve o último instantâneo.
  if (last && now() - Date.parse(last.fetched_at) < COOLDOWN_MS) return { status: 200, data: { ...last, cached: true } };
  const { data: cred, error: credError } = await admin.rpc('vertice_m360_credentials', { target: institutionId });
  if (credError) return { status: 503, data: { error: 'Integração temporariamente indisponível.' } };
  if (!cred?.key) return { status: 409, data: { error: 'Instituição ainda não vinculada ao Matrícula 360°. O Master faz o vínculo com a chave de indicadores.', code: 'not_configured' } };
  const endpoint = new URL('/rest/v1/rpc/rpc_api_indicadores', cred.endpoint);
  if (endpoint.protocol !== 'https:' || !HOST.test(endpoint.hostname) || endpoint.port || endpoint.username || endpoint.password) return { status: 503, data: { error: 'Endereço do Matrícula 360° inválido. Refaça o vínculo.' } };
  let response: Response;
  try {
    response = await fetchImpl(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { apikey: cred.publishable_key, 'Content-Type': 'application/json', 'x-m360-chave': cred.key },
      body: JSON.stringify({ p_chave: null, p_coorte: null }) });
  } catch { return { status: 502, data: { error: 'O Matrícula 360° não respondeu. Tente de novo em instantes.', code: 'm360_unreachable' } }; }
  if (response.status === 401 || response.status === 403) return { status: 502, data: { error: 'O Matrícula 360° recusou a chave (revogada ou sem o escopo de indicadores). Peça uma nova chave ao gestor.', code: 'm360_key_rejected' } };
  if (response.status === 429) return { status: 429, data: { error: 'Limite de leituras do Matrícula 360° atingido. Tente em um minuto.', code: 'm360_rate_limited' } };
  if (!response.ok) return { status: 502, data: { error: 'O Matrícula 360° não pôde responder agora.', code: 'm360_http_' + response.status } };
  const body = await response.text();
  if (body.length > MAX_BYTES) return { status: 502, data: { error: 'Resposta do Matrícula 360° fora do contrato.', code: 'invalid_remote_response' } };
  let clean;
  try { clean = sanitizeIndicadores(JSON.parse(body)); } catch { return { status: 502, data: { error: 'Resposta do Matrícula 360° fora do contrato.', code: 'invalid_remote_response' } }; }
  const { data: saved, error: saveError } = await admin.from('vertice_m360_snapshots').insert({ institution_id: institutionId, fetched_by: actor, payload: clean }).select('id,fetched_at,payload').single();
  if (saveError || !saved) return { status: 503, data: { error: 'Não foi possível registrar a leitura.' } };
  await admin.from('vertice_audit').insert({ actor, table_name: 'vertice_m360_snapshots', action: actor ? 'refresh' : 'refresh_cron', record_id: saved.id });
  return { status: 200, data: { ...saved, cached: false } };
}

export function createM360Handler(createClient: any, env: Env, fetchImpl: typeof fetch = fetch, now: () => number = Date.now) {
  return async (req: Request) => {
    const origin = req.headers.get('origin');
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS', Vary: 'Origin' };
    if (origin && ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers });
    if (origin && !ORIGINS.has(origin)) return reply(403, { error: 'Origem não autorizada.' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return reply(405, { error: 'Método não permitido.' });
    const cron = req.headers.get('x-cron-secret');
    const auth = req.headers.get('authorization') || '';
    if (cron === null && !auth.startsWith('Bearer ')) return reply(401, { error: 'Entre na área reservada.' });
    try {
      const url = env('SUPABASE_URL')!;
      const secret = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
      if (cron !== null) {
        // Rotina diária: segredo conferido no banco (o mesmo da Automação 360°). Lê todas as instituições vinculadas, sem usuário.
        if (cron.length < 32 || !secret) return reply(403, { error: 'access_denied' });
        const admin = createClient(url, secret, { auth: { persistSession: false } });
        const { data: okCron, error: cronError } = await admin.rpc('vertice_espelho_cron_ok', { p_secret: cron });
        if (cronError || okCron !== true) return reply(403, { error: 'access_denied' });
        const { data: linked, error: linkedError } = await admin.rpc('vertice_m360_linked_institutions');
        if (linkedError || !Array.isArray(linked)) return reply(503, { error: 'backend_unavailable' });
        const results = [];
        for (const id of linked.filter((x: unknown) => typeof x === 'string' && UUID.test(x)).slice(0, MAX_INSTITUTIONS)) {
          try { const r = await refresh(admin, id, null, fetchImpl, now); results.push({ institutionId: id, status: r.status, code: r.status === 200 ? (r.data.cached ? 'cached' : 'saved') : r.data.code ?? 'failed' }); }
          catch { results.push({ institutionId: id, status: 500, code: 'failed' }); }
        }
        return reply(200, { ok: true, institutions: results.length, results });
      }
      const client = createClient(url, env('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
      const { data: { user }, error: authError } = await client.auth.getUser(auth.slice(7));
      if (authError || !user || user.is_anonymous) return reply(401, { error: 'Sessão inválida. Entre novamente.' });
      const raw = await req.text();
      if (raw.length > 2048) return reply(413, { error: 'Solicitação grande demais.' });
      const payload = JSON.parse(raw || '{}');
      const institutionId = payload.institutionId;
      if (!UUID.test(institutionId || '') || Object.keys(payload).some((k) => k !== 'institutionId')) return reply(400, { error: 'Instituição inválida.' });
      // Papel e segundo fator conferidos pelo banco, com a sessão do próprio usuário.
      const { data: allowed, error: accessError } = await client.rpc('vertice_m360_access', { target: institutionId });
      if (accessError || allowed !== true) return reply(403, { error: 'Indicadores reservados ao Gestor da instituição e ao Master, com segundo fator.' });
      if (!secret) return reply(503, { error: 'Integração temporariamente indisponível.' });
      const admin = createClient(url, secret, { auth: { persistSession: false } });
      const r = await refresh(admin, institutionId, user.id, fetchImpl, now);
      return reply(r.status, r.data);
    } catch {
      return reply(400, { error: 'Não foi possível processar a solicitação.' });
    }
  };
}
