// Vértice Gestão · Financeiro do aluno (migração 20270101180000) em PGlite. Dados sintéticos.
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

test('acesso: gestão, operador e consulta autorizados; cargo ou vínculo simples não bastam; outra IES bloqueada', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_fin_setup($1)`, [IES]), /Sem permissão/);
  await as(db, GESTOR, `select public.vertice_gestao_fin_staff_set($1,$2,'operador')`, [IES, OPER]);
  await as(db, GESTOR, `select public.vertice_gestao_fin_staff_set($1,$2,'consulta')`, [IES, CONS]);
  assert.equal((await one(db, OPER, `select public.vertice_gestao_fin_setup($1)`, [IES])).level, 'operador');
  assert.equal((await one(db, CONS, `select public.vertice_gestao_fin_setup($1)`, [IES])).staff, null);
  assert.equal((await one(db, GESTOR, `select public.vertice_gestao_fin_setup($1)`, [IES])).staff.length, 2);
  await assert.rejects(as(db, DOC, `select public.vertice_gestao_fin_overview($1)`, [IES]), /Sem permissão/);
  await assert.rejects(as(db, GESTOR_B, `select public.vertice_gestao_fin_overview($1)`, [IES]), /Sem permissão/);
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan()]), /Sem permissão/);
  await assert.rejects(as(db, CONS, `select public.vertice_gestao_fin_staff_set($1,$2,'operador')`, [IES, DOC]), /Sem permissão/);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_staff_set($1,$2,'operador')`, [IES, GESTOR_B]), /precisa ter acesso/);
  await assert.rejects(as(db, OPER, `select count(*) from vertice_finance.charges`), /permission denied/);
  // MFA opcional: sem segundo fator, o operador acessa; se a instituição exigir MFA, não.
  assert.equal((await one(db, OPER, `select public.vertice_gestao_fin_setup($1)`, [IES], 'aal1')).level, 'operador');
  await db.exec(`INSERT INTO public.vertice_institution_security VALUES ('${IES}', true)`);
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_fin_setup($1)`, [IES], 'aal1'), /Sem permissão/);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_setup($1)`, [IES], 'aal1'), /Sem permissão/);
  // Sem lançamentos é estado próprio, não zero.
  assert.deepEqual((await one(db, MASTER, `select public.vertice_gestao_fin_overview($1,'2027-03-01')`, [IES])).state, 'sem_lancamentos');
});

test('plano: multa acima de 2% é recusada; curso de outra IES é recusado', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan({ lateFeePct: 2.5 })]), /check/);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan({ courseId: DIR_B })]), /não pertence/);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan({ referencePeriod: '2027/1' })]), /check/);
});

test('carnê: ensaio não grava; emissão aplica bolsas com teto, ignora trancado e é idempotente', async (t) => {
  const db = await setup(t);
  const p = await one(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan()]);
  await as(db, GESTOR, `select public.vertice_gestao_fin_discount_save($1,$2,'2027.1','prouni',50,null)`, [IES, A1]);
  await as(db, GESTOR, `select public.vertice_gestao_fin_discount_save($1,$2,'2027.1','merito',10,'Mérito acadêmico')`, [IES, A1]);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_discount_save($1,$2,'2027.1','prouni',50,null)`, [IES, B1]), /não pertence/);
  const dry = await one(db, GESTOR, `select public.vertice_gestao_fin_carne_generate($1,$2,null,true)`, [IES, p]);
  assert.equal(dry.students, 2); assert.equal(dry.newInstallments, 12); assert.equal(Number(dry.total), 6 * 400 + 6 * 1000);
  assert.equal((await db.query(`select count(*)::int n from vertice_finance.charges`)).rows[0].n, 0);
  await as(db, GESTOR, `select public.vertice_gestao_fin_carne_generate($1,$2,null,false)`, [IES, p]);
  const a1 = (await db.query(`select gross_amount::float g, discount_amount::float d, net_amount::float n, punctuality_amount::float pu, due_date::text due from vertice_finance.charges where student_id=$1 order by installment_no`, [A1])).rows;
  assert.equal(a1.length, 6); assert.deepEqual([a1[0].g, a1[0].d, a1[0].n, a1[0].pu], [1000, 600, 400, 20]);
  assert.deepEqual(a1.map((r) => r.due), ['2027-02-10', '2027-03-10', '2027-04-10', '2027-05-10', '2027-06-10', '2027-07-10']);
  const again = await one(db, GESTOR, `select public.vertice_gestao_fin_carne_generate($1,$2,null,false)`, [IES, p]);
  assert.equal(again.newInstallments, 0); assert.equal(again.skipped, 12);
  // Com carnê emitido o valor do plano não é reescrito.
  await as(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan({ id: p, name: 'Direito 2027.1 (revisto)', monthlyAmount: 5000 })]);
  assert.equal((await db.query(`select monthly_amount::float m, name from vertice_finance.tuition_plans`)).rows[0].m, 1000);
});

test('baixa, juros, estorno, cancelamento e visão geral com inadimplência e faixas de atraso', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_fin_staff_set($1,$2,'operador')`, [IES, OPER]);
  const p = await one(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan({ installments: 2, firstDueDate: '2026-10-10' })]);
  await as(db, OPER, `select public.vertice_gestao_fin_carne_generate($1,$2,null,false)`, [IES, p]);
  const ch = (await db.query(`select id, student_id, installment_no from vertice_finance.charges order by student_id, installment_no`)).rows;
  const [a1p1, a1p2, a2p1, a2p2] = ch.map((r) => r.id);
  // Pontual com desconto de pontualidade: 1000 − 5% = 950 quita.
  const r1 = await one(db, OPER, `select public.vertice_gestao_fin_payment_register($1,$2,'2026-10-10',950,'pix',null)`, [IES, a1p1]);
  assert.equal(r1.settled, true); assert.equal(Number(r1.dueAtPayment), 950);
  // 30 dias de atraso: 1000 + 2% + 1% = 1030; pagar 1000 não quita.
  const r2 = await one(db, OPER, `select public.vertice_gestao_fin_payment_register($1,$2,'2026-12-10',1000,'boleto','NN 123')`, [IES, a1p2]);
  assert.equal(Number(r2.dueAtPayment), 1020 + 10); assert.equal(r2.settled, false);
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_fin_payment_register($1,$2,'2999-01-01',10,'pix',null)`, [IES, a2p1]), /futuro/);
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_fin_charge_cancel($1,$2,'Motivo suficiente')`, [IES, a2p2]), /Sem permissão/);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_charge_cancel($1,$2,'Motivo suficiente')`, [IES, a1p1]), /Estorne/);
  await as(db, GESTOR, `select public.vertice_gestao_fin_charge_cancel($1,$2,'Transferência para outra IES')`, [IES, a2p2]);
  const ov = await one(db, GESTOR, `select public.vertice_gestao_fin_overview($1,'2026-12-20')`, [IES]);
  assert.equal(ov.state, 'ok');
  assert.equal(Number(ov.totals.issued), 3000); assert.equal(Number(ov.totals.received), 1950);
  // Em aberto: a1p2 (1000 − 1000 pagos → 0 líquido pendente) e a2p1 (1000, 71 dias de atraso).
  assert.equal(Number(ov.totals.overdue), 1000); assert.equal(ov.totals.overdueStudents, 1);
  assert.equal(Number(ov.aging.d61_90), 1000); assert.equal(Number(ov.delinquencyPct), 33.3);
  assert.equal(ov.topOverdue[0].enrollmentCode, 'D002');
  // Estorno reabre o título; justificativa obrigatória.
  const pay = (await db.query(`select id from vertice_finance.payments where charge_id=$1`, [a1p1])).rows[0].id;
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_fin_payment_reverse($1,$2,'curto')`, [IES, pay]), /Justificativa/);
  await as(db, GESTOR, `select public.vertice_gestao_fin_payment_reverse($1,$2,'Pix devolvido pelo banco')`, [IES, pay]);
  const st = await one(db, GESTOR, `select public.vertice_gestao_fin_student_statement($1,$2,'2026-12-20')`, [IES, ch[0].student_id]);
  assert.equal(st.charges[0].status, 'aberto'); assert.equal(st.charges[0].payments[0].reversed, true);
  assert.equal(Number(st.charges[0].dueToday), 1000 + 20 + Math.round(1000 * 0.01 * 71 / 30 * 100) / 100);
  assert.equal((await db.query(`select count(*)::int n from vertice_finance.ledger_audit`)).rows[0].n, 7);
});
