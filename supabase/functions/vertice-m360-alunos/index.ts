import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { sendPortalEmail } from '../_shared/portal-email.ts';
import { createM360AlunosHandler } from './handler.ts';

const env = (key: string) => Deno.env.get(key);
const secret = () => { try { return env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default; } catch { return ''; } };

Deno.serve(createM360AlunosHandler({
  createClient,
  env,
  // Boas-vindas pela central de e-mail da Vértice (mesmo histórico, idempotência e remetente institucional).
  sendMail: async (m) => {
    const db = createClient(env('SUPABASE_URL')!, secret(), { auth: { persistSession: false } });
    const r = await sendPortalEmail(
      { module: 'institucional', institutionId: m.institutionId, courseId: m.courseId, actorId: null, requestId: m.requestId, fingerprint: m.fingerprint, recipient: m.recipient },
      async () => ({ subject: m.subject, text: m.text }),
      { env, db, fetch, log: (x) => console.log(JSON.stringify(x)) },
    );
    return r.ok ? { ok: true } : { ok: false, code: r.code };
  },
}));
