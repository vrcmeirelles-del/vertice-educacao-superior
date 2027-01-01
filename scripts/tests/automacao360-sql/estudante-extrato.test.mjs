// Área do Estudante · extrato financeiro (migração 20270101210000) em PGlite. Dados sintéticos.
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
  const m2 = await readMigration('20270101210000_estudante_extrato_financeiro.sql');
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


const svc = async (db, inst, student, asOf) => {
  await db.query(`select set_config('request.jwt.claim.role','service_role',false), set_config('request.jwt.claim.sub','',false)`);
  return (await db.query(`select public.vertice_student_portal_finance($1,$2,$3::date) r`, [inst, student, asOf])).rows[0].r;
};

test('extrato do aluno: só os próprios títulos ativos, pagamentos válidos e regras do plano', async (t) => {
  const db = await setup(t);
  assert.equal((await svc(db, IES, A1, '2026-12-20')).state, 'sem_lancamentos');
  await as(db, GESTOR, `select public.vertice_gestao_fin_staff_set($1,$2,'operador')`, [IES, OPER]);
  const p = await one(db, GESTOR, `select public.vertice_gestao_fin_plan_save($1,$2::jsonb)`, [IES, plan({ installments: 3, firstDueDate: '2026-10-10' })]);
  await as(db, OPER, `select public.vertice_gestao_fin_carne_generate($1,$2,null,false)`, [IES, p]);
  const ch = (await db.query(`select id, student_id, installment_no from vertice_finance.charges order by student_id, installment_no`)).rows;
  const [a1p1, a1p2, a1p3, a2p1] = ch.map((r) => r.id);
  await one(db, OPER, `select public.vertice_gestao_fin_payment_register($1,$2,'2026-10-10',950,'pix','REF-INTERNA')`, [IES, a1p1]);
  const bad = await one(db, OPER, `select public.vertice_gestao_fin_payment_register($1,$2,'2026-11-10',100,'boleto',null)`, [IES, a1p2]);
  await as(db, GESTOR, `select public.vertice_gestao_fin_payment_reverse($1,$2,'Lançado no aluno errado')`, [IES, bad.paymentId ?? bad.id]);
  await as(db, GESTOR, `select public.vertice_gestao_fin_charge_cancel($1,$2,'Motivo sigiloso do cancelamento')`, [IES, a1p3]);

  const r = await svc(db, IES, A1, '2026-12-10');
  assert.equal(r.state, 'ok'); assert.equal(r.rulesVersion, 'fin-aluno-extrato-v1');
  assert.equal(r.charges.length, 2); // cancelado fica de fora
  const [c1, c2] = r.charges;
  assert.equal(c1.status, 'pago'); assert.equal(c1.payments.length, 1); assert.deepEqual(Object.keys(c1.payments[0]).sort(), ['amount', 'method', 'paidOn']);
  assert.equal(c2.status, 'aberto'); assert.equal(c2.payments.length, 0); // estornado fica de fora
  // 30 dias de atraso sobre 1000: multa 2% + juros 1% = 1030.
  assert.equal(Number(c2.dueToday), 1030); assert.equal(c2.daysLate, 30);
  assert.equal(Number(r.summary.overdueToday), 1030); assert.equal(r.summary.overdueCount, 1);
  assert.equal(Number(r.summary.paidTotal), 950); assert.equal(r.summary.next, null);
  assert.deepEqual(r.plans.map((x) => [x.referencePeriod, Number(x.lateFeePct), Number(x.interestMonthPct)]), [['2027.1', 2, 1]]);
  const txt = JSON.stringify(r);
  for (const hidden of ['REF-INTERNA', 'Lançado no aluno errado', 'Motivo sigiloso', 'Aluno Sintético Dois', a2p1, OPER]) assert.ok(!txt.includes(hidden), hidden);

  // Próximo vencimento antes da data: valor com pontualidade.
  const early = await svc(db, IES, A1, '2026-11-01');
  assert.equal(early.summary.next.dueDate, '2026-11-10'); assert.equal(Number(early.summary.next.amountUntilDue), 950);
  // Outra instituição e aluno sem título não veem nada.
  assert.equal((await svc(db, IES_B, A1, '2026-12-10')).state, 'sem_lancamentos');
  assert.equal((await svc(db, IES, A3, '2026-12-10')).state, 'sem_lancamentos');
});

test('extrato do aluno: só a função de borda (service_role) chama', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, GESTOR, `select public.vertice_student_portal_finance($1,$2)`, [IES, A1]), /permission denied/);
  const acl = (await db.query(`select proacl::text a from pg_proc where proname = 'vertice_student_portal_finance'`)).rows[0].a;
  assert.ok(!/authenticated|anon|=X\//.test(acl.replace(/(postgres|service_role)=X\//g, '')), acl);
});
