// Matrícula 360° → Vértice: lê os indicadores agregados (contrato m360.indicadores.v1) e grava um instantâneo.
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
export function sanitizeIndicadores(raw: any) {
  if (!raw || typeof raw !== 'object' || raw.contrato !== 'm360.indicadores.v1' || !Array.isArray(raw.coortes) || raw.coortes.length > 6) bad('contrato');
  return {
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

export function createM360Handler(createClient: any, env: Env, fetchImpl: typeof fetch = fetch, now: () => number = Date.now) {
  return async (req: Request) => {
    const origin = req.headers.get('origin');
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS', Vary: 'Origin' };
    if (origin && ORIGINS.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
    const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers });
    if (origin && !ORIGINS.has(origin)) return reply(403, { error: 'Origem não autorizada.' });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return reply(405, { error: 'Método não permitido.' });
    const auth = req.headers.get('authorization') || '';
    if (!auth.startsWith('Bearer ')) return reply(401, { error: 'Entre na área reservada.' });
    try {
      const url = env('SUPABASE_URL')!;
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
      const secret = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
      if (!secret) return reply(503, { error: 'Integração temporariamente indisponível.' });
      const admin = createClient(url, secret, { auth: { persistSession: false } });
      const { data: last } = await admin.from('vertice_m360_snapshots').select('id,fetched_at,payload').eq('institution_id', institutionId).order('fetched_at', { ascending: false }).limit(1).maybeSingle();
      // Uma leitura por minuto por instituição: dentro do intervalo, devolve o último instantâneo.
      if (last && now() - Date.parse(last.fetched_at) < COOLDOWN_MS) return reply(200, { ...last, cached: true });
      const { data: cred, error: credError } = await admin.rpc('vertice_m360_credentials', { target: institutionId });
      if (credError) return reply(503, { error: 'Integração temporariamente indisponível.' });
      if (!cred?.key) return reply(409, { error: 'Instituição ainda não vinculada ao Matrícula 360°. O Master faz o vínculo com a chave de indicadores.', code: 'not_configured' });
      const endpoint = new URL('/rest/v1/rpc/rpc_api_indicadores', cred.endpoint);
      if (endpoint.protocol !== 'https:' || !HOST.test(endpoint.hostname) || endpoint.port || endpoint.username || endpoint.password) return reply(503, { error: 'Endereço do Matrícula 360° inválido. Refaça o vínculo.' });
      let response: Response;
      try {
        response = await fetchImpl(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
          headers: { apikey: cred.publishable_key, 'Content-Type': 'application/json', 'x-m360-chave': cred.key },
          body: JSON.stringify({ p_chave: null, p_coorte: null }) });
      } catch { return reply(502, { error: 'O Matrícula 360° não respondeu. Tente de novo em instantes.', code: 'm360_unreachable' }); }
      if (response.status === 401 || response.status === 403) return reply(502, { error: 'O Matrícula 360° recusou a chave (revogada ou sem o escopo de indicadores). Peça uma nova chave ao gestor.', code: 'm360_key_rejected' });
      if (response.status === 429) return reply(429, { error: 'Limite de leituras do Matrícula 360° atingido. Tente em um minuto.', code: 'm360_rate_limited' });
      if (!response.ok) return reply(502, { error: 'O Matrícula 360° não pôde responder agora.', code: 'm360_http_' + response.status });
      const body = await response.text();
      if (body.length > MAX_BYTES) return reply(502, { error: 'Resposta do Matrícula 360° fora do contrato.', code: 'invalid_remote_response' });
      let clean;
      try { clean = sanitizeIndicadores(JSON.parse(body)); } catch { return reply(502, { error: 'Resposta do Matrícula 360° fora do contrato.', code: 'invalid_remote_response' }); }
      const { data: saved, error: saveError } = await admin.from('vertice_m360_snapshots').insert({ institution_id: institutionId, fetched_by: user.id, payload: clean }).select('id,fetched_at,payload').single();
      if (saveError || !saved) return reply(503, { error: 'Não foi possível registrar a leitura.' });
      await admin.from('vertice_audit').insert({ actor: user.id, table_name: 'vertice_m360_snapshots', action: 'refresh', record_id: saved.id });
      return reply(200, { ...saved, cached: false });
    } catch {
      return reply(400, { error: 'Não foi possível processar a solicitação.' });
    }
  };
}
