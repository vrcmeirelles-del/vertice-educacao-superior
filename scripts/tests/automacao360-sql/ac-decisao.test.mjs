// Atividades Complementares (migração 20270102140000) em PGlite: decisão e lançamento de horas pelo servidor.
// Reproduz as políticas de escrita anteriores e a regra de MFA de produção (aal_efetivo). Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), DIR = id(201), ADM = id(202);
const GESTOR = id(2), EQUIPE = id(3), COORD = id(5), COORD_ADM = id(6), GESTOR_B = id(7);
const ANA = id(501), RULE = id(601), CAT = id(611), CAT2 = id(612);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));

const NATIVE = `
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $f$SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb, jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true)))$f$;
CREATE TABLE public.vertice_institution_security(institution_id uuid PRIMARY KEY, mfa_required boolean NOT NULL DEFAULT false);
CREATE OR REPLACE FUNCTION vertice_private.aal_efetivo() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  select case
    when coalesce(auth.jwt()->>'aal','') = 'aal2' then 'aal2'
    when auth.uid() is null then coalesce(auth.jwt()->>'aal','')
    when exists (select 1 from public.vertice_admins a where a.user_id = auth.uid()) then coalesce(auth.jwt()->>'aal','')
    when exists (select 1 from public.vertice_memberships m join public.vertice_institution_security s on s.institution_id = m.institution_id
                 where m.user_id = auth.uid() and s.mfa_required) then coalesce(auth.jwt()->>'aal','')
    else 'aal2' end
$f$;
CREATE OR REPLACE FUNCTION vertice_private.member_role(target uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
 select case
  when not coalesce((select vertice_private.aal_efetivo()) = 'aal2', false) then null
  when vertice_private.is_master() then 'master'
  else (select m.role from public.vertice_memberships m where m.user_id = (select auth.uid()) and m.institution_id = target)
 end;
$f$;
CREATE OR REPLACE FUNCTION vertice_private.can_read_institution(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT vertice_private.is_master() OR exists(SELECT 1 FROM public.vertice_memberships WHERE user_id = (SELECT auth.uid()) AND institution_id = target);
$f$;
GRANT EXECUTE ON FUNCTION vertice_private.can_read_institution(uuid), vertice_private.member_role(uuid) TO authenticated;
CREATE TABLE public.vertice_student_registry(id uuid PRIMARY KEY, institution_id uuid NOT NULL, course_id uuid, enrollment_code text, full_name text);
CREATE TABLE public.vertice_ac_rules(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, course_id uuid NOT NULL,
  curriculum_version text NOT NULL DEFAULT '2024', rule_version text NOT NULL DEFAULT 'v1', total_required_minutes int NOT NULL,
  is_active boolean NOT NULL DEFAULT true, active boolean NOT NULL DEFAULT true, regulation_file_path text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.vertice_ac_categories(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, rule_id uuid NOT NULL REFERENCES public.vertice_ac_rules(id),
  code text NOT NULL, label text NOT NULL, max_per_item_minutes int, max_category_minutes int, conversion_numerator int NOT NULL DEFAULT 1,
  conversion_denominator int NOT NULL DEFAULT 1, requires_pertinence boolean NOT NULL DEFAULT false, sort_order int NOT NULL DEFAULT 0);
CREATE TABLE public.vertice_ac_submissions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, student_id uuid NOT NULL REFERENCES public.vertice_student_registry(id),
  rule_id uuid NOT NULL REFERENCES public.vertice_ac_rules(id), category_id uuid REFERENCES public.vertice_ac_categories(id), title text NOT NULL,
  documentary_minutes int, status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft','submitted','extracting','suggestion_ready','under_review',
  'adjustments_requested','approved','partially_approved','denied','credited','report_sent','posting_confirmed')),
  teaching_activity_id uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.vertice_ac_decisions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, submission_id uuid NOT NULL REFERENCES public.vertice_ac_submissions(id),
  decision text NOT NULL CHECK (decision IN ('approved','partially_approved','denied','adjustments_requested')), awarded_minutes int,
  reviewer_name text NOT NULL, reviewer_role text, reason text, supersedes_decision_id uuid, decided_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.vertice_ac_ledger_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, student_id uuid NOT NULL,
  submission_id uuid NOT NULL REFERENCES public.vertice_ac_submissions(id), decision_id uuid NOT NULL REFERENCES public.vertice_ac_decisions(id),
  category_id uuid NOT NULL, entry_type text NOT NULL CHECK (entry_type IN ('credit','reversal')), signed_minutes int NOT NULL, reverses_entry_id uuid,
  validator_name text NOT NULL, reason text, idempotency_key text NOT NULL, posted_at timestamptz NOT NULL DEFAULT now(), UNIQUE (institution_id, idempotency_key));
CREATE TABLE public.vertice_ac_calculations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, submission_id uuid NOT NULL, category_id uuid NOT NULL,
  documentary_minutes int NOT NULL, converted_minutes int NOT NULL, max_per_item_applied boolean NOT NULL, category_remaining_minutes int NOT NULL,
  total_remaining_minutes int NOT NULL, awarded_minutes int NOT NULL, capped boolean NOT NULL, applied_limits text[], rule_version text NOT NULL,
  calculation_memo jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.vertice_ac_audit(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid, event_type text, aggregate_type text, aggregate_id uuid, actor_name text, actor_role text, payload jsonb);
CREATE OR REPLACE FUNCTION vertice_private.audit_ac_ledger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
declare c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  insert into vertice_ac_audit (institution_id, event_type, aggregate_type, aggregate_id, actor_name, actor_role, payload)
  values (new.institution_id, 'LEDGER_ENTRY', 'ledger', new.id, coalesce(c->>'email', 'servico:' || coalesce(c->>'role', current_user)),
    case when c->>'email' is null then 'service' else 'system' end,
    jsonb_build_object('delta_minutes', new.delta_minutes, 'entry_type', new.entry_type, 'student_id', new.student_id, 'submission_id', new.submission_id));
  return new;
end; $f$;
CREATE TRIGGER trg_audit_ac_ledger AFTER INSERT ON public.vertice_ac_ledger_entries FOR EACH ROW EXECUTE FUNCTION vertice_private.audit_ac_ledger();
DO $d$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['vertice_ac_rules','vertice_ac_categories','vertice_ac_submissions','vertice_ac_decisions','vertice_ac_ledger_entries','vertice_ac_calculations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (vertice_private.can_read_institution(institution_id))', t || '_read', t);
  END LOOP; END $d$;
CREATE POLICY ac_rules_write ON public.vertice_ac_rules FOR ALL USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY ac_categories_write ON public.vertice_ac_categories FOR ALL USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY ac_submissions_write ON public.vertice_ac_submissions FOR ALL USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY ac_decisions_write ON public.vertice_ac_decisions FOR ALL USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY ac_calculations_write ON public.vertice_ac_calculations FOR ALL USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY ac_ledger_insert ON public.vertice_ac_ledger_entries FOR INSERT WITH CHECK (vertice_private.can_read_institution(institution_id));`;

async function setup(t, { migrate = true } = {}) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  const staff = await read('../../../supabase/migrations/20261122170000_course_staff_functions.sql');
  const s = staff.indexOf('create function vertice_private.course_function(');
  await db.exec(staff.slice(s, staff.indexOf('$$;', s) + 3));
  await db.exec(NATIVE);
  await db.exec(`
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR}','${IES}','Direito','DIR'),('${ADM}','${IES}','Administração','ADM');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${EQUIPE}','${IES}','equipe'),('${COORD}','${IES}','equipe'),
      ('${COORD_ADM}','${IES}','equipe'),('${GESTOR_B}','${IES_B}','gestor');
    INSERT INTO public.vertice_course_staff_functions VALUES ('${IES}','${DIR}','${COORD}','coordenador',true),('${IES}','${ADM}','${COORD_ADM}','coordenador',true);
    INSERT INTO public.vertice_student_registry VALUES ('${ANA}','${IES}','${DIR}','20240001','Ana Souza');
    INSERT INTO public.vertice_ac_rules(id,institution_id,course_id,total_required_minutes) VALUES ('${RULE}','${IES}','${DIR}',600);
    INSERT INTO public.vertice_ac_categories(id,institution_id,rule_id,code,label,max_per_item_minutes,max_category_minutes,conversion_numerator,conversion_denominator)
      VALUES ('${CAT}','${IES}','${RULE}','EV','Eventos',240,300,1,2),('${CAT2}','${IES}','${RULE}','CU','Cursos',null,null,1,1);`);
  if (migrate) {
    const m = await readMigration('20270102140000_ac_decisao_servidor.sql');
    await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('commit;')));
  }
  return db;
}
async function as(db, sub, sql, params = [], { aal = 'aal1', role = 'authenticated', email = 'pessoa@ies.example' } = {}) {
  const claims = JSON.stringify({ sub, role, aal, email, user_metadata: { full_name: 'Pessoa Sintética' } });
  await db.query(`select set_config('request.jwt.claims',$1,false), set_config('request.jwt.claim.sub',$2,false), set_config('request.jwt.claim.aal',$3,false), set_config('request.jwt.claim.role',$4,false)`,
    [claims, sub ?? '', aal ?? '', role]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const sub = async (db, minutes, category = CAT) => (await db.query(`insert into public.vertice_ac_submissions(institution_id,student_id,rule_id,category_id,title,documentary_minutes)
  values ($1,$2,$3,$4,'Certificado sintético',$5) returning id`, [IES, ANA, RULE, category, minutes])).rows[0].id;
const decide = (db, user, s, decision = 'approved', reason = null, opts) =>
  as(db, user, 'select public.vertice_ac_decide($1,$2,$3,$4) r', [IES, s, decision, reason], opts).then((x) => x.rows[0].r);

test('linha de base: com as políticas anteriores, a escrita direta no livro é aceita', async (t) => {
  const db = await setup(t, { migrate: false });
  const s = await sub(db, 60);
  const d = (await as(db, EQUIPE, `insert into public.vertice_ac_decisions(institution_id,submission_id,decision,reviewer_name) values ($1,$2,'approved','qualquer um') returning id`, [IES, s])).rows[0].id;
  const lanc = `insert into public.vertice_ac_ledger_entries(institution_id,student_id,submission_id,decision_id,category_id,entry_type,signed_minutes,validator_name,idempotency_key)
    values ($1,$2,$3,$4,$5,'credit',99999,'qualquer um','x')`;
  await assert.rejects(as(db, EQUIPE, lanc, [IES, ANA, s, d, CAT]), /delta_minutes/, 'gatilho de auditoria anterior impede qualquer lançamento');
  await db.exec('ALTER TABLE public.vertice_ac_ledger_entries DISABLE TRIGGER trg_audit_ac_ledger');
  await as(db, EQUIPE, lanc, [IES, ANA, s, d, CAT]);
  assert.equal((await db.query('select sum(signed_minutes)::int n from public.vertice_ac_ledger_entries')).rows[0].n, 99999, 'sem o gatilho, a escrita direta é aceita');
});

test('deferimento: cálculo no servidor com conversão e tetos; decisão, cálculo e lançamento com quem decidiu', async (t) => {
  const db = await setup(t);
  const s1 = await sub(db, 600);                       // 600 min x 1/2 = 300, teto por item 240
  const r1 = await decide(db, GESTOR, s1);
  assert.deepEqual([r1.convertedMinutes, r1.awardedMinutes, r1.capped, r1.limits, r1.decision, r1.status], [300, 240, true, ['item'], 'partially_approved', 'credited']);
  const s2 = await sub(db, 400);                       // 200 convertidos, restam 60 na categoria (teto 300)
  const r2 = await decide(db, COORD, s2);
  assert.deepEqual([r2.awardedMinutes, r2.limits], [60, ['category']]);
  const s3 = await sub(db, 500, CAT2);                 // restam 300 no total (600 - 300)
  const r3 = await decide(db, COORD, s3);
  assert.deepEqual([r3.convertedMinutes, r3.awardedMinutes, r3.limits], [500, 300, ['total']]);
  const s4 = await sub(db, 100, CAT2);                 // total esgotado: deferida sem crédito
  const r4 = await decide(db, GESTOR, s4);
  assert.deepEqual([r4.awardedMinutes, r4.status], [0, 'partially_approved']);
  const led = (await db.query('select sum(signed_minutes)::int n, count(*)::int c, bool_and(idempotency_key like $1) k, bool_and(validator_name = $2) v from public.vertice_ac_ledger_entries', ['decision:%', 'Pessoa Sintética'])).rows[0];
  assert.deepEqual(led, { n: 600, c: 3, k: true, v: true });
  const dec = (await db.query('select decided_by, reviewer_role from public.vertice_ac_decisions where submission_id = $1', [s2])).rows[0];
  assert.deepEqual(dec, { decided_by: COORD, reviewer_role: 'coordenador' });
  assert.equal((await db.query('select count(*)::int n from public.vertice_ac_calculations')).rows[0].n, 4);
  const aud = (await db.query(`select count(*)::int n, min((payload->>'signed_minutes')::int) m from public.vertice_ac_audit where event_type = 'LEDGER_ENTRY'`)).rows[0];
  assert.deepEqual(aud, { n: 3, m: 60 }, 'auditoria do livro registra os lançamentos');
  await assert.rejects(decide(db, GESTOR, s1), /submissao_nao_pendente/, 'não decide duas vezes');
});

test('quem decide: gestor e coordenador do curso, sem exigir MFA; equipe, coordenador de outro curso e outra IES não', async (t) => {
  const db = await setup(t);
  for (const [user, nome] of [[EQUIPE, 'equipe'], [COORD_ADM, 'coordenação de outro curso'], [GESTOR_B, 'gestor de outra IES']]) {
    await assert.rejects(decide(db, user, await sub(db, 60)), /sem_permissao/, nome);
  }
  assert.equal((await decide(db, GESTOR, await sub(db, 60), 'approved', null, { aal: 'aal1' })).status, 'credited', 'gestor sem MFA decide');
  await db.exec(`insert into public.vertice_institution_security values ('${IES}', true)`);
  await assert.rejects(decide(db, GESTOR, await sub(db, 60), 'approved', null, { aal: 'aal1' }), /sem_permissao/, 'IES que exige MFA');
  await assert.rejects(as(db, null, 'select public.vertice_ac_decide($1,$2,$3,$4)', [IES, id(999), 'approved', null], { role: 'anon', aal: null }), /permission denied/);
});

test('indeferimento e ajustes exigem justificativa e não lançam horas; carga não comprovada vai para revisão manual', async (t) => {
  const db = await setup(t);
  const s = await sub(db, 60);
  await assert.rejects(decide(db, COORD, s, 'denied', 'curta'), /justificativa_obrigatoria/);
  const r = await decide(db, COORD, s, 'denied', 'Certificado sem carga horária legível.');
  assert.deepEqual([r.decision, r.status, r.awardedMinutes], ['denied', 'denied', 0]);
  assert.equal((await decide(db, COORD, await sub(db, 60), 'adjustments_requested', 'Envie o certificado completo, frente e verso.')).status, 'adjustments_requested');
  await assert.rejects(decide(db, COORD, await sub(db, null)), /revisao_manual/);
  assert.equal((await db.query('select count(*)::int n from public.vertice_ac_ledger_entries')).rows[0].n, 0);
});

test('depois da migração: sem escrita direta em decisões, lançamentos e cálculos; status de decisão só pela função', async (t) => {
  const db = await setup(t);
  const s = await sub(db, 60);
  await assert.rejects(as(db, GESTOR, `insert into public.vertice_ac_decisions(institution_id,submission_id,decision,reviewer_name) values ($1,$2,'approved','x')`, [IES, s]), /permission denied/);
  await assert.rejects(as(db, GESTOR, 'delete from public.vertice_ac_ledger_entries'), /permission denied/);
  await assert.rejects(as(db, GESTOR, 'update public.vertice_ac_calculations set awarded_minutes = 1'), /permission denied/);
  await assert.rejects(as(db, GESTOR, `update public.vertice_ac_submissions set status = 'credited' where id = $1`, [s]), /status_de_decisao_so_pela_funcao/);
  await as(db, EQUIPE, `update public.vertice_ac_submissions set status = 'under_review' where id = $1`, [s]);
  await as(db, EQUIPE, `insert into public.vertice_ac_submissions(institution_id,student_id,rule_id,category_id,title,documentary_minutes) values ($1,$2,$3,$4,'Balcão',30)`, [IES, ANA, RULE, CAT]);
  await as(db, null, `update public.vertice_ac_submissions set status = 'denied' where id = $1`, [s], { role: 'service_role', aal: null });
  const leitura = await as(db, EQUIPE, 'select count(*)::int n from public.vertice_ac_submissions');
  assert.equal(leitura.rows[0].n, 2, 'a equipe continua lendo e registrando');
});

test('regras e categorias: só gestor ou coordenação do curso da regra alteram', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, EQUIPE, `insert into public.vertice_ac_rules(institution_id,course_id,total_required_minutes) values ($1,$2,100)`, [IES, DIR]), /row-level security/);
  await as(db, COORD, `insert into public.vertice_ac_rules(institution_id,course_id,total_required_minutes) values ($1,$2,100)`, [IES, DIR]);
  const up = await as(db, COORD_ADM, `update public.vertice_ac_rules set total_required_minutes = 1 where id = $1 returning id`, [RULE]);
  assert.equal(up.rows.length, 0, 'coordenação de outro curso não altera');
  assert.equal((await as(db, GESTOR, `update public.vertice_ac_rules set regulation_file_path = 'r.pdf' where id = $1 returning id`, [RULE])).rows.length, 1);
  await assert.rejects(as(db, EQUIPE, `insert into public.vertice_ac_categories(institution_id,rule_id,code,label) values ($1,$2,'X','X')`, [IES, RULE]), /row-level security/);
  await as(db, COORD, `insert into public.vertice_ac_categories(institution_id,rule_id,code,label) values ($1,$2,'X','X')`, [IES, RULE]);
  assert.equal((await as(db, EQUIPE, 'delete from public.vertice_ac_categories where code = $1 returning id', ['X'])).rows.length, 0);
});
