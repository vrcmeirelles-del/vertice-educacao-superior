// Vértice Gestão · sinal de risco financeiro (migração 20270101200000) em PGlite. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), DIR = id(201), ADM = id(202), DIR_B = id(203);
const MASTER = id(1), GESTOR = id(2), OPER = id(3), CONS = id(4), DOC = id(5), GESTOR_B = id(7);
const A1 = id(301), A2 = id(302), A3 = id(303), B1 = id(304);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));

const NATIVE = `
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email text;
CREATE TABLE public.vertice_institution_security(institution_id uuid PRIMARY KEY, mfa_required boolean NOT NULL DEFAULT false);
-- aal_efetivo e member_role copiados de produção (01/01/2027): MFA obrigatório só onde a instituição exige.
CREATE OR REPLACE FUNCTION vertice_private.aal_efetivo() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select case when coalesce(auth.jwt()->>'aal','') = 'aal2' then 'aal2' when auth.uid() is null then coalesce(auth.jwt()->>'aal','') when exists (select 1 from public.vertice_admins a where a.user_id = auth.uid()) then coalesce(auth.jwt()->>'aal','') when exists (select 1 from public.vertice_memberships m join public.vertice_institution_security s on s.institution_id = m.institution_id where m.user_id = auth.uid() and s.mfa_required) then coalesce(auth.jwt()->>'aal','') else 'aal2' end $function$;
CREATE OR REPLACE FUNCTION vertice_private.member_role(target uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select case when not coalesce((select vertice_private.aal_efetivo()) = 'aal2', false) then null when vertice_private.is_master() then 'master' else (select m.role from public.vertice_memberships m where m.user_id = (select auth.uid()) and m.institution_id = target) end; $function$;
CREATE TABLE public.vertice_student_registry(id uuid PRIMARY KEY, institution_id uuid NOT NULL, course_id uuid, enrollment_code text, full_name text, academic_status text);`;

async function setup(t) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  await db.exec(NATIVE);
  const m = await readMigration('20270101180000_gestao_financeiro_aluno.sql');
  await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('commit;')));
  // Dependências da fonte estratégica (como em nucleo.test.mjs) e dos históricos importados (20261215).
  await db.exec(`ALTER TABLE public.vertice_institutions ADD COLUMN IF NOT EXISTS status text DEFAULT 'ativa';
    ALTER TABLE public.vertice_alumni_surveys ADD COLUMN IF NOT EXISTS is_synthetic boolean;
    CREATE TABLE vertice_private.m360_links(institution_id uuid PRIMARY KEY);
    CREATE TABLE public.vertice_m360_snapshots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, fetched_at timestamptz NOT NULL DEFAULT now(), payload jsonb NOT NULL);
    CREATE SCHEMA IF NOT EXISTS vertice_automation;
    CREATE TABLE vertice_automation.rules(id text PRIMARY KEY, source_status text);
    INSERT INTO vertice_automation.rules VALUES ('finance.overdue','pendente'),('finance.arrears','pendente'),('finance.cashgap','pendente');
    CREATE TABLE vertice_private.vertice_student_transcripts(id uuid PRIMARY KEY, institution_id uuid, enrollment text, updated_at timestamptz DEFAULT now());
    CREATE TABLE vertice_private.vertice_student_transcript_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transcript_id uuid, semester text, situation text);`);
  const m2 = await readMigration('20270101200000_gestao_financeiro_sapiens.sql');
  await db.exec(m2.slice(m2.indexOf('\nbegin;') + 7, m2.lastIndexOf('notify pgrst')));
  await db.exec(`
    GRANT USAGE ON SCHEMA public, vertice_private TO authenticated;
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR}','${IES}','Direito','DIR'),('${ADM}','${IES}','Administração','ADM'),('${DIR_B}','${IES_B}','Direito B','DIRB');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO auth.users(id,email) VALUES ('${OPER}','operador@exemplo.edu.br'),('${CONS}','consulta@exemplo.edu.br');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${OPER}','${IES}','equipe'),('${CONS}','${IES}','leitor'),
      ('${DOC}','${IES}','equipe'),('${GESTOR_B}','${IES_B}','gestor');
    INSERT INTO public.vertice_student_registry VALUES ('${A1}','${IES}','${DIR}','D001','Aluna Sintética Um','active'),
      ('${A2}','${IES}','${DIR}','D002','Aluno Sintético Dois','active'),('${A3}','${IES}','${DIR}','D003','Aluno Trancado','locked'),
      ('${B1}','${IES_B}','${DIR_B}','B001','Aluno da IES B','active');`);
  return db;
}
async function as(db, sub, sql, params = [], aal = 'aal2') {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role','authenticated',false)`, [sub ?? '', aal]);
  await db.exec('SET ROLE authenticated');
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const one = async (db, sub, sql, params, aal) => Object.values((await as(db, sub, sql, params, aal)).rows[0])[0];
const plan = (extra = {}) => JSON.stringify({ name: 'Direito 2027.1', courseId: DIR, referencePeriod: '2027.1', monthlyAmount: 1000, installments: 6,
  firstDueDate: '2027-02-10', lateFeePct: 2, interestMonthPct: 1, punctualityPct: 5, ...extra });


async function ledger(db) {
  await as(db, GESTOR, `select public.vertice_gestao_fin_staff_set($1,$2,'operador')`, [IES, OPER]);
  // Duas parcelas vencidas há mais de 60 dias (out e nov/2026) e uma recente; referência fixa em 20/01/2027.
  const p = await one(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan({ installments: 3, firstDueDate: '2026-10-10', punctualityPct: 0 })]);
  await as(db, OPER, `select public.vertice_gestao_fin_carne_generate($1,$2,null,false)`, [IES, p]);
  // A1 paga tudo em dia; A2 não paga nada.
  for (const c of (await db.query(`select id, due_date::text d from vertice_finance.charges where student_id=$1`, [A1])).rows)
    await as(db, OPER, `select public.vertice_gestao_fin_payment_register($1,$2,$3::date,1000,'pix',null)`, [IES, c.id, c.d]);
  await db.exec(`INSERT INTO vertice_private.vertice_student_transcripts(id,institution_id,enrollment) VALUES ('${id(901)}','${IES}','D001'),('${id(902)}','${IES}','D002');
    INSERT INTO vertice_private.vertice_student_transcript_entries(transcript_id,semester,situation) VALUES
      ('${id(902)}','2025/2','AD'),('${id(902)}','2026/1','RF'),('${id(902)}','2026/1','AD'),('${id(901)}','2026/1','AD'),('${id(901)}','2025/2','RN');`);
  return p;
}

test('cruzamento: mais de 60 dias vencidos com reprovação no último semestre; nome só na visão da gestão', async (t) => {
  const db = await setup(t);
  await ledger(db);
  const ov = await one(db, GESTOR, `select public.vertice_gestao_fin_overview($1,'2027-01-20')`, [IES]);
  assert.equal(ov.rulesVersion, 'fin-aluno-v2');
  assert.deepEqual(ov.crossing, { rulesVersion: 'fin-aluno-cruzamento-v1', overdue60Students: 1, withAcademicRisk: 1, withoutTranscript: 0 });
  assert.equal(ov.topOverdue[0].enrollmentCode, 'D002'); assert.equal(ov.topOverdue[0].academicRisk, true);
  // Operador vê o agregado, mas não o sinal acadêmico individual.
  const op = await one(db, OPER, `select public.vertice_gestao_fin_overview($1,'2027-01-20')`, [IES]);
  assert.equal(op.crossing.withAcademicRisk, 1); assert.equal(op.topOverdue[0].academicRisk, null);
  // A1 tem reprovação antiga (2025/2), mas o último semestre (2026/1) está aprovado: sem risco.
  const flags = (await db.query(`select student_id, academic_risk, last_semester from vertice_private.fin_academic_flags($1) order by student_id`, [IES])).rows;
  assert.deepEqual(flags.map((f) => [f.academic_risk, f.last_semester]), [[false, '2026/1'], [true, '2026/1'], [null, null]]);
});

test('Sapiens: agregado por curso só para a gestão; sem lançamentos não vira zero', async (t) => {
  const db = await setup(t);
  assert.equal((await one(db, GESTOR, `select public.vertice_sapiens_finance_risk($1,'2027-01-20')`, [IES])).state, 'sem_lancamentos');
  await ledger(db);
  await assert.rejects(as(db, OPER, `select public.vertice_sapiens_finance_risk($1)`, [IES]), /Sem permissão/);
  await assert.rejects(as(db, GESTOR_B, `select public.vertice_sapiens_finance_risk($1)`, [IES]), /Sem permissão/);
  const r = await one(db, GESTOR, `select public.vertice_sapiens_finance_risk($1,'2027-01-20')`, [IES]);
  assert.equal(r.courses.length, 1);
  assert.deepEqual(r.courses[0], { courseId: DIR, course: 'Direito', arrearsPct: 50, overdue60Students: 1, withAcademicRisk: 1, withoutTranscript: 0 });
  assert.ok(!JSON.stringify(r).includes('Sintético'));
});

test('Automação 360°: fonte estratégica entrega finance.overdue e finance.arrears com a regra apontada', async (t) => {
  const db = await setup(t);
  const svc = async (course) => { await db.query(`select set_config('request.jwt.claim.role','service_role',false), set_config('request.jwt.claim.sub','',false)`);
    return (await db.query(`select public.vertice_automation_source_strategic($1,$2) s`, [IES, course])).rows[0].s; };
  assert.equal((await svc(DIR)).entries.filter((e) => e.module === 'finance').length, 0); // sem títulos, sem entrada
  await ledger(db);
  const fin = (await svc(DIR)).entries.filter((e) => e.module === 'finance');
  const o = fin.find((e) => e.ruleId === 'finance.overdue'), a = fin.find((e) => e.ruleId === 'finance.arrears');
  assert.equal(o.status, 'open'); assert.equal(a.status, 'validated'); assert.equal(a.currency, 'BRL'); assert.equal(a.verified, true);
  // Hoje (data real do teste) as 3 parcelas de out/nov/dez-2026 estão vencidas; A2 deve 3 000 de 6 000.
  assert.equal(a.metrics.dueCents, 600000); assert.equal(a.metrics.overdueCents, 300000);
  assert.ok(o.metrics.overdueInvoices >= 1); // out/2026 já passou de 60 dias; as demais dependem da data real
  assert.ok(Date.parse(o.windowStart) < Date.parse(o.windowEnd));
  assert.equal((await svc(ADM)).entries.filter((e) => e.module === 'finance').length, 0); // outro curso
  assert.equal((await svc(null)).entries.filter((e) => e.module === 'finance').length, 2); // escopo da IES
  const st = (await db.query(`select id, source_status from vertice_automation.rules order by id`)).rows;
  assert.deepEqual(st.map((r) => r.source_status), ['identificada', 'pendente', 'identificada']);
});
