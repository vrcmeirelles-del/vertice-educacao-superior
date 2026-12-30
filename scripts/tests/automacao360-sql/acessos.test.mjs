// Acessos da gestão (20261230100000) e MFA opcional (20261230100001) em PGlite. Funções nativas de
// produção quando a regra depende delas; as demais funções da lista de troca entram como réplicas mínimas
// com a mesma assinatura e a mesma leitura do token. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), DIR = id(201);
const MASTER = id(1), GESTOR = id(2), GESTOR2 = id(3), EQUIPE = id(4), LEITOR = id(5), NOVO = id(6), SEMMFA = id(7), NAOCONF = id(8), GESTOR_B = id(9);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));

const STUBS = [
  ['public.alumni_find_or_create_profile(p_cpf_hash text, p_full_name text, p_email text, p_phone text, p_source text)'],
  ['public.vertice_ai_crosschecks(p_institution uuid)'], ['public.vertice_cnpj_academic_context(p_institution uuid)'],
  ['public.vertice_connection_authorize(p_institution uuid)'], ['public.vertice_cpa_unitop_ac_list()'],
  ['public.vertice_enade360_audit_history(target_record uuid)'], ['public.vertice_evidence_can_manage(p_institution_id uuid)'],
  ['public.vertice_form_vocabulary(p_institution uuid)'], ['public.vertice_portal_email_history(p_institution uuid, p_module text, p_course uuid)'],
  ['public.vertice_portal_email_native(p_kind text, p_id uuid, p_digest text)'], ['public.vertice_sapiens_can_read(inst uuid)'],
  ['public.vertice_source_drive_authorize(p_institution uuid)'], ['vertice_conecta.allowed(inst uuid, course uuid)'],
  ['vertice_conecta.alumni_indicators(inst uuid, kind text)'], ['vertice_discursiva.authorize(inst uuid, course uuid)'],
  ['vertice_market.allowed(i uuid, c uuid, p text)'], ['vertice_market.request(p_institution uuid, p_action text, p_payload jsonb)'],
  ['vertice_private.ai_current_scope(inst uuid, course uuid)'], ['vertice_private.alumni_scope(inst uuid, course uuid)'],
  ['vertice_private.can_manage_captacao(target uuid)'], ['vertice_private.instrumento_can_record(target uuid)'],
  ['vertice_private.instrumento_can_remove(target uuid)'], ['vertice_private.network_role(p_network uuid)'],
  ['vertice_private.pdi_access(inst uuid, edit boolean)'], ['vertice_private.save_document_branding(institution uuid, expected_updated_at timestamp with time zone, branding jsonb)'],
  ['vertice_private.teaching_access(inst uuid, course uuid, mode text)'],
].map(([sig]) => `CREATE FUNCTION ${sig} RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$ select coalesce(auth.jwt()->>'aal','') = 'aal2' $f$;`).join('\n')
  + `\nCREATE FUNCTION vertice_private.preanalysis_allowed(p_institution uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
declare claims jsonb := auth.jwt(); begin return coalesce(claims->>'aal','') = 'aal2'; end $f$;`;

const EXTRA = `
CREATE SCHEMA vertice_conecta; CREATE SCHEMA vertice_discursiva; CREATE SCHEMA vertice_market;
ALTER TABLE auth.users ADD COLUMN email text, ADD COLUMN email_confirmed_at timestamptz, ADD COLUMN last_sign_in_at timestamptz;
DO $x$ BEGIN IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='vertice_course_staff_functions' AND column_name='revoked_by') THEN
  ALTER TABLE public.vertice_course_staff_functions ADD COLUMN revoked_by uuid, ADD COLUMN revoked_at timestamptz; END IF; END $x$;
ALTER TABLE public.vertice_actions ADD COLUMN IF NOT EXISTS when_deadline date; ALTER TABLE public.vertice_goals ADD COLUMN IF NOT EXISTS due_date date;
ALTER TABLE public.vertice_courses ADD COLUMN IF NOT EXISTS status text DEFAULT 'ativo';
CREATE TABLE auth.mfa_factors(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, status text);
ALTER TABLE public.vertice_memberships ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD CONSTRAINT vm_role CHECK (role = ANY (ARRAY['gestor','equipe','leitor'])),
  ADD CONSTRAINT vm_pk UNIQUE (user_id, institution_id);
CREATE TABLE public.vertice_invites(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, email text NOT NULL, role text NOT NULL CHECK (role = ANY (ARRAY['gestor','equipe','leitor'])),
  created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), accepted_at timestamptz, UNIQUE (institution_id, email));
CREATE OR REPLACE FUNCTION vertice_private.has_role(target uuid, roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$
 select coalesce(vertice_private.member_role(target) = 'master' or vertice_private.member_role(target) = any(roles), false);
$function$;
CREATE OR REPLACE FUNCTION vertice_private.can_read_institution(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT vertice_private.is_master() OR exists(SELECT 1 FROM public.vertice_memberships WHERE user_id = (SELECT auth.uid()) AND institution_id = target);
$function$;
CREATE OR REPLACE FUNCTION public.vertice_accept_invites() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
declare uid uuid := auth.uid(); mail text; n integer := 0;
begin
 if uid is null or coalesce(auth.jwt()->>'aal','') <> 'aal2' then return 0; end if;
 select lower(u.email) into mail from auth.users u where u.id = uid and u.email_confirmed_at is not null;
 if mail is null then return 0; end if;
 insert into public.vertice_memberships(user_id, institution_id, role) select uid, i.institution_id, i.role from public.vertice_invites i where i.email = mail and i.accepted_at is null
 on conflict (user_id, institution_id) do nothing;
 update public.vertice_invites set accepted_at = now() where email = mail and accepted_at is null;
 get diagnostics n = row_count; return n;
end; $function$;
CREATE TABLE public.vertice_learning_staff_scope(institution_id uuid, course_id uuid, subject_code text, user_id uuid, active boolean);
CREATE TABLE public.vertice_learning_course_metrics(institution_id uuid, course_id uuid, subject_code text);
ALTER TABLE public.vertice_memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY vertice_membership_read ON public.vertice_memberships FOR SELECT USING ((user_id = (SELECT auth.uid())) OR (((SELECT (auth.jwt() ->> 'aal')) = 'aal2') AND vertice_private.has_role(institution_id, ARRAY['gestor'])));
ALTER TABLE public.vertice_learning_staff_scope ENABLE ROW LEVEL SECURITY;
CREATE POLICY learning_staff_read ON public.vertice_learning_staff_scope FOR SELECT USING (((SELECT auth.uid()) = user_id) AND ((SELECT (auth.jwt() ->> 'aal')) = 'aal2'));
ALTER TABLE public.vertice_learning_course_metrics ENABLE ROW LEVEL SECURITY;
CREATE POLICY learning_metrics_read ON public.vertice_learning_course_metrics FOR SELECT USING ((SELECT (auth.jwt() ->> 'aal')) = 'aal2');
GRANT USAGE ON SCHEMA public, vertice_private TO authenticated; GRANT SELECT ON public.vertice_memberships TO authenticated;
${STUBS}`;

async function setup(t, { apply = true } = {}) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  await db.exec(EXTRA);
  if (apply) { await db.exec(await readMigration('20261230100000_acessos_gestao.sql')); await db.exec(await readMigration('20261230100001_mfa_opcional.sql')); }
  await db.exec(`
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR}','${IES}','Direito','DIR');
    INSERT INTO auth.users(id,email,email_confirmed_at,last_sign_in_at) VALUES
      ('${MASTER}','master@v.br',now(),now()),('${GESTOR}','gestor@ies.br',now(),now()),('${GESTOR2}','gestor2@ies.br',now(),null),
      ('${EQUIPE}','equipe@ies.br',now(),now()),('${LEITOR}','leitor@ies.br',now(),null),('${NOVO}','novo@ies.br',now(),now()),
      ('${SEMMFA}','semmfa@ies.br',now(),now()),('${NAOCONF}','naoconf@ies.br',null,null),('${GESTOR_B}','gb@iesb.br',now(),now());
    INSERT INTO auth.mfa_factors(user_id,status) VALUES ('${MASTER}','verified'),('${GESTOR}','verified'),('${NOVO}','verified');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO public.vertice_memberships(user_id,institution_id,role) VALUES ('${GESTOR}','${IES}','gestor'),('${GESTOR2}','${IES}','gestor'),
      ('${EQUIPE}','${IES}','equipe'),('${LEITOR}','${IES}','leitor'),('${GESTOR_B}','${IES_B}','gestor');
    INSERT INTO public.vertice_course_staff_functions VALUES ('${IES}','${DIR}','${EQUIPE}','coordenador',true);
    INSERT INTO public.vertice_invites(institution_id,email,role) VALUES ('${IES}','novo@ies.br','equipe'),('${IES}','semmfa@ies.br','leitor'),
      ('${IES}','naoconf@ies.br','equipe'),('${IES}','ninguem@ies.br','leitor');`);
  return db;
}
async function as(db, sub, sql, params = [], { aal = 'aal1', role = 'authenticated' } = {}) {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role',$3,false)`, [sub ?? '', aal ?? '', role]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const one = async (db, sub, sql, params, opts) => Object.values((await as(db, sub, sql, params, opts)).rows[0])[0];

test('antes da migração: sem segundo fator o gestor não tem papel (o defeito que travava os convites)', async (t) => {
  const db = await setup(t, { apply: false });
  assert.equal(await one(db, GESTOR, 'select vertice_private.member_role($1)', [IES]), null);
  assert.equal(await one(db, NOVO, 'select public.vertice_accept_invites()'), 0);
});

test('MFA opcional: gestor, equipe e leitor entram só com senha; Master continua exigindo MFA', async (t) => {
  const db = await setup(t);
  assert.equal(await one(db, GESTOR, 'select vertice_private.member_role($1)', [IES]), 'gestor');
  assert.equal(await one(db, LEITOR, 'select vertice_private.member_role($1)', [IES]), 'leitor');
  assert.equal(await one(db, MASTER, 'select vertice_private.member_role($1)', [IES]), null, 'Master sem MFA não é Master');
  assert.equal(await one(db, MASTER, 'select vertice_private.member_role($1)', [IES], { aal: 'aal2' }), 'master');
  assert.equal(await one(db, GESTOR_B, 'select vertice_private.member_role($1)', [IES]), null, 'outra IES continua isolada');
  assert.equal(await one(db, GESTOR, 'select vertice_private.teaching_access($1,$2,$3)', [IES, DIR, 'read']), true, 'função institucional trocada');
  assert.equal(await one(db, GESTOR, 'select vertice_private.preanalysis_allowed($1)', [IES]), true);
  assert.equal(await one(db, null, 'select vertice_private.aal_efetivo()', [], { aal: '' }), '', 'sem sessão não há nível');
  const sec = await one(db, GESTOR, 'select public.vertice_session_security()');
  assert.deepEqual(sec, { hasMfa: false, mfaEnrolled: true, mfaRequired: false, isAdmin: false });
  assert.equal((await one(db, MASTER, 'select public.vertice_session_security()')).mfaRequired, true);
  // Toda a lista foi trocada, com cópia da definição anterior.
  assert.equal((await db.query('select count(*)::int n from vertice_private.mfa_opcional_backup')).rows[0].n, 29);
  const restantes = (await db.query(`select b.fn::text from vertice_private.mfa_opcional_backup b join pg_proc p on p.oid = b.fn where p.prosrc ~ '->>\\s*''aal'''`)).rows;
  assert.deepEqual(restantes, []);
});

test('convites travados viram acesso com senha; o cargo acompanha; convidado vê o próprio convite', async (t) => {
  const db = await setup(t);
  const base = (await db.query('select coalesce(max(id),0)::int b from public.vertice_access_audit')).rows[0].b;
  const inv = (await db.query("select id from public.vertice_invites where email='semmfa@ies.br'")).rows[0].id;
  await as(db, GESTOR, 'select public.vertice_invite_update($1,$2,$3)', [inv, 'leitor', 'docente']);
  assert.deepEqual((await one(db, SEMMFA, 'select public.vertice_my_pending_invites()')).map((x) => [x.institution, x.role, x.cargo]), [['IES sintética', 'leitor', 'docente']]);
  assert.deepEqual(await one(db, NAOCONF, 'select public.vertice_my_pending_invites()'), [], 'e-mail não confirmado não vê convite');
  assert.equal(await one(db, SEMMFA, 'select public.vertice_accept_invites()'), 1);
  const m = (await db.query(`select role, cargo from public.vertice_memberships where user_id='${SEMMFA}'`)).rows[0];
  assert.deepEqual(m, { role: 'leitor', cargo: 'docente' });
  const trilha = (await db.query(`select entity, action from public.vertice_access_audit where target_email='semmfa@ies.br' and id > ${base} order by id`)).rows.map((r) => r.entity + ':' + r.action);
  assert.deepEqual(trilha, ['convite:convite_alterado', 'vinculo:concedido', 'convite:convite_aceito']);
});

test('IES pode voltar a exigir MFA: só gestor com o próprio segundo fator muda a regra, e ela vale para a equipe', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, GESTOR, 'select public.vertice_institution_set_mfa($1,true)', [IES]), /segundo fator ativo/);
  await assert.rejects(as(db, EQUIPE, 'select public.vertice_institution_set_mfa($1,true)', [IES], { aal: 'aal2' }), /segundo fator ativo/);
  await as(db, GESTOR, 'select public.vertice_institution_set_mfa($1,true)', [IES], { aal: 'aal2' });
  assert.equal(await one(db, EQUIPE, 'select vertice_private.member_role($1)', [IES]), null);
  assert.equal((await one(db, EQUIPE, 'select public.vertice_session_security()')).mfaRequired, true);
  assert.equal(await one(db, GESTOR_B, 'select vertice_private.member_role($1)', [IES_B]), 'gestor', 'regra de uma IES não alcança a outra');
  // Convite de IES que exige MFA vira vínculo, mas o acesso só abre com o segundo fator.
  assert.equal(await one(db, NOVO, 'select public.vertice_accept_invites()'), 1);
  assert.equal(await one(db, NOVO, 'select vertice_private.member_role($1)', [IES]), null);
  assert.equal(await one(db, NOVO, 'select vertice_private.member_role($1)', [IES], { aal: 'aal2' }), 'equipe');
  assert.equal((await db.query("select action from public.vertice_access_audit where entity='seguranca'")).rows[0].action, 'alterado');
});

test('painel de acessos: situação de cada convite, MFA, último acesso e funções de curso; só gestão', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, EQUIPE, 'select public.vertice_access_panel($1)', [IES]), /acesso negado/);
  await assert.rejects(as(db, GESTOR_B, 'select public.vertice_access_panel($1)', [IES]), /acesso negado/);
  const p = await one(db, GESTOR, 'select public.vertice_access_panel($1)', [IES]);
  const st = Object.fromEntries(p.invites.map((i) => [i.email, i.state]));
  assert.deepEqual(st, { 'novo@ies.br': 'pronto', 'semmfa@ies.br': 'sem_mfa', 'naoconf@ies.br': 'email_nao_confirmado', 'ninguem@ies.br': 'sem_conta' });
  const eq = p.members.find((m) => m.email === 'equipe@ies.br');
  assert.deepEqual(eq.functions.map((f) => [f.course, f.role]), [['Direito', 'coordenador']]);
  assert.equal(eq.mfa, false); assert.equal(eq.manageable, true);
  assert.equal(p.members.find((m) => m.email === 'gestor2@ies.br').manageable, false, 'gestor não gere outro gestor');
  assert.equal(p.members.find((m) => m.email === 'gestor@ies.br').manageable, false, 'nem a si mesmo');
  assert.equal(p.canInviteGestor, false);
  assert.equal((await one(db, MASTER, 'select public.vertice_access_panel($1)', [IES], { aal: 'aal2' })).canInviteGestor, true);
});

test('alterar nível e cargo e retirar acesso: regra de produção, funções de curso saem junto, trilha com antes e depois', async (t) => {
  const db = await setup(t);
  const base = (await db.query('select coalesce(max(id),0)::int b from public.vertice_access_audit')).rows[0].b;
  await assert.rejects(as(db, GESTOR, 'select public.vertice_member_update($1,$2,$3,$4)', [IES, GESTOR2, 'equipe', null]), /sem permissão/);
  await assert.rejects(as(db, GESTOR, 'select public.vertice_member_update($1,$2,$3,$4)', [IES, EQUIPE, 'gestor', null]), /sem permissão/);
  await assert.rejects(as(db, GESTOR, 'select public.vertice_member_update($1,$2,$3,$4)', [IES, EQUIPE, 'equipe', 'imperador']), /inválido/);
  await assert.rejects(as(db, LEITOR, 'select public.vertice_member_update($1,$2,$3,$4)', [IES, EQUIPE, 'leitor', null]), /sem permissão/);
  await as(db, GESTOR, 'select public.vertice_member_update($1,$2,$3,$4)', [IES, EQUIPE, 'equipe', 'coordenador_curso']);
  await as(db, MASTER, 'select public.vertice_member_update($1,$2,$3,$4)', [IES, GESTOR2, 'gestor', 'reitor'], { aal: 'aal2' });
  await as(db, GESTOR, 'select public.vertice_member_remove($1,$2)', [IES, EQUIPE]);
  assert.equal((await db.query(`select active from public.vertice_course_staff_functions where user_id='${EQUIPE}'`)).rows[0].active, false);
  const a = (await db.query(`select target_email, entity, action, role_before, role_after, cargo_before, cargo_after, actor from public.vertice_access_audit where id > ${base} order by id`)).rows;
  assert.deepEqual(a.map((r) => [r.target_email, r.entity, r.action, r.cargo_before, r.cargo_after]), [
    ['equipe@ies.br', 'vinculo', 'alterado', null, 'coordenador_curso'], ['gestor2@ies.br', 'vinculo', 'alterado', null, 'reitor'],
    ['equipe@ies.br', 'funcao_curso', 'retirado', null, null], ['equipe@ies.br', 'vinculo', 'retirado', 'coordenador_curso', null]]);
  assert.equal(a[0].actor, GESTOR);
  await assert.rejects(db.query('update public.vertice_access_audit set action = $1', ['alterado']), /imutável/);
  for (const role of ['anon', 'authenticated']) await assert.rejects(as(db, GESTOR, 'select * from public.vertice_access_audit', [], { role }), /permission denied/);
});

test('painel de controle: pendências e indicadores das tabelas de origem; fonte ausente volta nula', async (t) => {
  const db = await setup(t);
  const R = (n) => id(700 + n);
  await db.exec(`
    INSERT INTO public.vertice_repository_requests(id,institution_id,title,due_date,repository_section) VALUES
      ('${R(1)}','${IES}','A', current_date - 5,'instrumento'),('${R(2)}','${IES}','B', current_date - 5,'instrumento'),
      ('${R(3)}','${IES}','C', current_date + 5,'instrumento'),('${R(4)}','${IES}','D', current_date - 1,'recredenciamento_2017'),('${R(5)}','${IES_B}','E', current_date - 9,'instrumento');
    INSERT INTO public.vertice_repository_files(institution_id,request_id,status) VALUES ('${IES}','${R(2)}','enviado'),('${IES}','${R(3)}','validado'),('${IES_B}','${R(5)}','enviado');
    INSERT INTO public.vertice_actions(institution_id,what,due_date,status) VALUES ('${IES}','vencida', current_date - 2,'em_andamento'),('${IES}','ok', current_date - 2,'concluida');
    INSERT INTO public.vertice_goals(institution_id,title,status,due_date) VALUES ('${IES}','meta vencida','ativa', current_date - 1),('${IES}','meta futura','planejada', current_date + 30);
    INSERT INTO public.vertice_cpa_actions(institution_id,title,status) VALUES ('${IES}','sem evidência','executada');
    INSERT INTO public.vertice_cpa_actions(institution_id,title,status,evidence_url) VALUES ('${IES}','com evidência','executada','http://x');`);
  await assert.rejects(as(db, EQUIPE, 'select public.vertice_management_overview($1)', [IES]), /acesso negado/);
  const o = await one(db, GESTOR, 'select public.vertice_management_overview($1)', [IES]);
  assert.deepEqual(o.pending, { documentsToValidate: 1, overdueRequests: 2, overdueActions: 1, overdueGoals: 1, cpaWithoutEvidence: 1, automationAlerts: null, certificatesToIssue: null });
  assert.deepEqual(o.indicators.courses, { active: 1, phasingOut: 0 });
  assert.deepEqual(o.indicators.goals, { active: 1, planned: 1, done: 0 });
  assert.deepEqual(o.indicators.actions, { total: 2, done: 1, running: 1 });
  assert.deepEqual(o.indicators.documentCoverage, [{ section: 'instrumento', applicable: 3, validated: 1 }, { section: 'recredenciamento_2017', applicable: 1, validated: 0 }]);
});
