// CPA (migração 20270102160000) em PGlite: respostas imutáveis, questões travadas após respostas,
// gestão por gestor e equipe. Reproduz as políticas anteriores de produção. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), GESTOR = id(2), EQUIPE = id(3), OUTRO = id(7), MASTER = id(9), RESPONDENTE = id(11);
const INSTR = id(301), INSTR_NOVO = id(302), CAMP = id(401), CAMP_NOVO = id(402), Q1 = id(501), Q2 = id(502), RESP = id(601);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));

const NATIVE = `
ALTER TABLE public.vertice_admins ENABLE ROW LEVEL SECURITY; GRANT SELECT ON public.vertice_admins TO authenticated;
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
CREATE OR REPLACE FUNCTION vertice_private.can_read_institution(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT vertice_private.is_master() OR exists(SELECT 1 FROM public.vertice_memberships WHERE user_id = (SELECT auth.uid()) AND institution_id = target);
$f$;
CREATE OR REPLACE FUNCTION vertice_private.instrumento_can_record(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
 select coalesce((select vertice_private.aal_efetivo()) = 'aal2',false) and (vertice_private.is_master() or exists(
   select 1 from public.vertice_memberships where user_id=(select auth.uid()) and institution_id=target and role in ('gestor','equipe')));
$f$;
GRANT EXECUTE ON FUNCTION vertice_private.can_read_institution(uuid), vertice_private.instrumento_can_record(uuid) TO authenticated;
CREATE TABLE public.vertice_cpa_instruments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid, title text NOT NULL, status text NOT NULL DEFAULT 'rascunho', is_template boolean DEFAULT false);
CREATE TABLE public.vertice_cpa_questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), instrument_id uuid NOT NULL REFERENCES public.vertice_cpa_instruments(id) ON DELETE CASCADE,
  stable_code text NOT NULL, question_text text NOT NULL, question_type text NOT NULL DEFAULT 'likert', sort_order smallint DEFAULT 0);
CREATE TABLE public.vertice_cpa_campaigns(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, instrument_id uuid REFERENCES public.vertice_cpa_instruments(id),
  title text NOT NULL, status text NOT NULL DEFAULT 'rascunho');
CREATE TABLE public.vertice_cpa_responses(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL REFERENCES public.vertice_cpa_campaigns(id),
  instrument_id uuid REFERENCES public.vertice_cpa_instruments(id), status text NOT NULL DEFAULT 'concluido');
CREATE TABLE public.vertice_cpa_answers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), response_id uuid NOT NULL REFERENCES public.vertice_cpa_responses(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.vertice_cpa_questions(id), answer_value text, answer_text text);
CREATE FUNCTION public.vertice_cpa_nonstudent_submission_allowed(p_campaign uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$ select true $f$;
GRANT EXECUTE ON FUNCTION public.vertice_cpa_nonstudent_submission_allowed(uuid) TO anon, authenticated;
DO $d$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['vertice_cpa_instruments','vertice_cpa_questions','vertice_cpa_campaigns','vertice_cpa_responses','vertice_cpa_answers'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.%I TO anon, authenticated', t);
    EXECUTE format('CREATE POLICY %I ON public.%I TO authenticated USING (EXISTS (SELECT 1 FROM public.vertice_admins WHERE user_id = auth.uid()))', t || '_master', t);
  END LOOP; END $d$;
CREATE POLICY vertice_cpa_instruments_gestor ON public.vertice_cpa_instruments USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY vertice_cpa_campaigns_gestor ON public.vertice_cpa_campaigns USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY cpa_campaign_respondent_read ON public.vertice_cpa_campaigns FOR SELECT TO authenticated USING (status = 'ativa');
CREATE POLICY cpa_questions_gestor ON public.vertice_cpa_questions USING (EXISTS (SELECT 1 FROM public.vertice_cpa_instruments i
  WHERE i.id = vertice_cpa_questions.instrument_id AND vertice_private.can_read_institution(i.institution_id)));
CREATE POLICY cpa_responses_gestor ON public.vertice_cpa_responses USING (EXISTS (SELECT 1 FROM public.vertice_cpa_campaigns c
  WHERE c.id = vertice_cpa_responses.campaign_id AND vertice_private.can_read_institution(c.institution_id)));
CREATE POLICY cpa_responses_respondent_insert ON public.vertice_cpa_responses FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.vertice_cpa_campaigns c WHERE c.id = vertice_cpa_responses.campaign_id AND c.status = 'ativa'));
CREATE POLICY cpa_student_response_via_service ON public.vertice_cpa_responses AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (public.vertice_cpa_nonstudent_submission_allowed(campaign_id));
CREATE POLICY cpa_answers_gestor ON public.vertice_cpa_answers USING (EXISTS (SELECT 1 FROM public.vertice_cpa_responses r
  JOIN public.vertice_cpa_campaigns c ON c.id = r.campaign_id WHERE r.id = vertice_cpa_answers.response_id AND vertice_private.can_read_institution(c.institution_id)));
CREATE POLICY cpa_answers_respondent_insert ON public.vertice_cpa_answers FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.vertice_cpa_responses r JOIN public.vertice_cpa_campaigns c ON c.id = r.campaign_id
    WHERE r.id = vertice_cpa_answers.response_id AND c.status = 'ativa'));
CREATE POLICY cpa_student_answer_via_service ON public.vertice_cpa_answers AS RESTRICTIVE FOR INSERT TO anon, authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.vertice_cpa_responses r WHERE r.id = vertice_cpa_answers.response_id AND public.vertice_cpa_nonstudent_submission_allowed(r.campaign_id)));`;

async function setup(t, { migrate = true } = {}) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  await db.exec(NATIVE);
  await db.exec(`
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${EQUIPE}','${IES}','equipe'),('${OUTRO}','${IES_B}','gestor');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO public.vertice_cpa_instruments(id,institution_id,title,status) VALUES ('${INSTR}','${IES}','Instrumento respondido','publicado'),('${INSTR_NOVO}','${IES}','Instrumento novo','rascunho');
    INSERT INTO public.vertice_cpa_questions(id,instrument_id,stable_code,question_text) VALUES ('${Q1}','${INSTR}','Q1','Pergunta original'),('${Q2}','${INSTR_NOVO}','Q1','Rascunho');
    INSERT INTO public.vertice_cpa_campaigns(id,institution_id,instrument_id,title,status) VALUES ('${CAMP}','${IES}','${INSTR}','Campanha','ativa'),('${CAMP_NOVO}','${IES}','${INSTR_NOVO}','Nova','rascunho');
    INSERT INTO public.vertice_cpa_responses(id,campaign_id,instrument_id) VALUES ('${RESP}','${CAMP}','${INSTR}');
    INSERT INTO public.vertice_cpa_answers(response_id,question_id,answer_value) VALUES ('${RESP}','${Q1}','5');`);
  if (migrate) {
    const m = await readMigration('20270102160000_cpa_integridade.sql');
    await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('commit;')));
  }
  return db;
}
async function as(db, sub, sql, params = [], { aal = 'aal1', role = 'authenticated' } = {}) {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role',$3,false)`, [sub ?? '', aal ?? '', role]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const answer = (db) => db.query('select answer_value v from public.vertice_cpa_answers').then((r) => r.rows.map((x) => x.v));

test('linha de base: com as políticas anteriores, a equipe altera e apaga respostas e muda questões respondidas', async (t) => {
  const db = await setup(t, { migrate: false });
  await as(db, EQUIPE, `update public.vertice_cpa_answers set answer_value = '1'`);
  assert.deepEqual(await answer(db), ['1']);
  await as(db, EQUIPE, `update public.vertice_cpa_questions set question_text = 'Outra pergunta' where id = $1`, [Q1]);
  await as(db, EQUIPE, `delete from public.vertice_cpa_responses where id = $1`, [RESP]);
  assert.equal((await db.query('select count(*)::int n from public.vertice_cpa_answers')).rows[0].n, 0, 'exclusão em cascata apagou a evidência');
});

test('respostas e itens respondidos: ninguém altera ou apaga pela API; a gestão continua lendo', async (t) => {
  const db = await setup(t);
  for (const [user, opts] of [[GESTOR, {}], [EQUIPE, {}], [MASTER, { aal: 'aal2' }]]) {
    await assert.rejects(as(db, user, `update public.vertice_cpa_answers set answer_value = '1'`, [], opts), /permission denied/);
    await assert.rejects(as(db, user, `delete from public.vertice_cpa_responses`, [], opts), /permission denied/);
    await assert.rejects(as(db, user, `truncate public.vertice_cpa_answers cascade`, [], opts), /permission denied/);
  }
  await assert.rejects(as(db, null, `delete from public.vertice_cpa_answers`, [], { role: 'anon', aal: null }), /permission denied/);
  assert.deepEqual(await answer(db), ['5']);
  assert.equal((await as(db, EQUIPE, 'select count(*)::int n from public.vertice_cpa_answers')).rows[0].n, 1);
  assert.equal((await as(db, OUTRO, 'select count(*)::int n from public.vertice_cpa_answers')).rows[0].n, 0, 'outra IES não lê');
  assert.equal((await as(db, MASTER, 'select count(*)::int n from public.vertice_cpa_responses', [], { aal: 'aal2' })).rows[0].n, 1);
});

for (const migrate of [false, true]) test(`envio dos respondentes igual ${migrate ? 'depois' : 'antes'} da migração: resposta e itens em campanha ativa`, async (t) => {
  const db = await setup(t, { migrate });
  await assert.rejects(as(db, RESPONDENTE, `insert into public.vertice_cpa_responses(campaign_id,instrument_id) values ($1,$2) returning id`, [CAMP, INSTR]), /row-level security/,
    'com retorno, o respondente sem leitura é recusado (comportamento preexistente)');
  await as(db, RESPONDENTE, `insert into public.vertice_cpa_responses(campaign_id,instrument_id) values ($1,$2)`, [CAMP, INSTR]);
  const nova = (await db.query(`select id from public.vertice_cpa_responses where id <> $1`, [RESP])).rows[0].id;
  await assert.rejects(as(db, RESPONDENTE, `insert into public.vertice_cpa_answers(response_id,question_id,answer_value) values ($1,$2,'4')`, [nova, Q1]), /row-level security/,
    'itens de quem não lê respostas são recusados (comportamento preexistente)');
  await as(db, EQUIPE, `insert into public.vertice_cpa_answers(response_id,question_id,answer_value) values ($1,$2,'4')`, [nova, Q1]);
  assert.equal((await db.query('select count(*)::int n from public.vertice_cpa_answers')).rows[0].n, 2, 'membro da IES envia itens como respondente');
  await assert.rejects(as(db, RESPONDENTE, `insert into public.vertice_cpa_responses(campaign_id,instrument_id) values ($1,$2)`, [CAMP_NOVO, INSTR_NOVO]), /row-level security/);
});

test('questões de instrumento com respostas ficam travadas; instrumento sem respostas segue editável', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, GESTOR, `update public.vertice_cpa_questions set question_text = 'Outra' where id = $1`, [Q1]), /instrumento_com_respostas/);
  await assert.rejects(as(db, EQUIPE, `insert into public.vertice_cpa_questions(instrument_id,stable_code,question_text) values ($1,'Q2','Nova')`, [INSTR]), /instrumento_com_respostas/);
  await assert.rejects(as(db, EQUIPE, `update public.vertice_cpa_questions set instrument_id = $1 where id = $2`, [INSTR, Q2]), /instrumento_com_respostas/);
  await as(db, EQUIPE, `update public.vertice_cpa_questions set question_text = 'Rascunho revisto' where id = $1`, [Q2]);
  await as(db, EQUIPE, `insert into public.vertice_cpa_questions(instrument_id,stable_code,question_text) values ($1,'Q2','Nova')`, [INSTR_NOVO]);
  await as(db, GESTOR, `delete from public.vertice_cpa_questions where stable_code = 'Q2' and instrument_id = $1`, [INSTR_NOVO]);
  assert.equal((await db.query(`select question_text q from public.vertice_cpa_questions where id = $1`, [Q1])).rows[0].q, 'Pergunta original');
  await db.exec(`update public.vertice_cpa_questions set sort_order = 2 where id = '${Q1}'`); // servidor (dono) não é travado
});

test('instrumentos e campanhas: gestor e equipe gravam; outra IES, anônimo e IES que exige MFA sem MFA não', async (t) => {
  const db = await setup(t);
  await as(db, EQUIPE, `insert into public.vertice_cpa_instruments(institution_id,title) values ($1,'Da equipe')`, [IES]);
  await as(db, GESTOR, `update public.vertice_cpa_campaigns set status = 'ativa' where id = $1`, [CAMP_NOVO]);
  await assert.rejects(as(db, OUTRO, `insert into public.vertice_cpa_instruments(institution_id,title) values ($1,'Intruso')`, [IES]), /row-level security/);
  assert.equal((await as(db, OUTRO, `update public.vertice_cpa_campaigns set title = 'x' returning id`)).rows.length, 0);
  await assert.rejects(as(db, null, `insert into public.vertice_cpa_campaigns(institution_id,title) values ($1,'x')`, [IES], { role: 'anon', aal: null }), /row-level security/);
  await db.exec(`insert into public.vertice_institution_security values ('${IES}', true)`);
  await assert.rejects(as(db, EQUIPE, `insert into public.vertice_cpa_instruments(institution_id,title) values ($1,'Sem MFA')`, [IES]), /row-level security/);
  await as(db, EQUIPE, `insert into public.vertice_cpa_instruments(institution_id,title) values ($1,'Com MFA')`, [IES], { aal: 'aal2' });
  await assert.rejects(as(db, MASTER, `insert into public.vertice_cpa_instruments(institution_id,title) values ($1,'Master sem MFA')`, [IES]), /row-level security/);
  await as(db, MASTER, `insert into public.vertice_cpa_instruments(institution_id,title,is_template) values (null,'Modelo',true)`, [], { aal: 'aal2' });
});
