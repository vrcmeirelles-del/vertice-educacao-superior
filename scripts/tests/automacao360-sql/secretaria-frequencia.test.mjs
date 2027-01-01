// Vértice Gestão · Secretaria: declaração de frequência híbrida (migração 20270101240000) em PGlite. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), DIR = id(201), DIR_B = id(203);
const MASTER = id(1), GESTOR = id(2), OPER = id(3), CONS = id(4), GESTOR_B = id(7);
const A1 = id(301), A2 = id(302), A3 = id(303), B1 = id(304);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));
const body = (m) => m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('notify pgrst'));

const NATIVE = `
CREATE SCHEMA IF NOT EXISTS extensions; CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions;
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.vertice_institutions ADD COLUMN operating_mode text NOT NULL DEFAULT 'apoio';
CREATE TABLE public.vertice_institution_security(institution_id uuid PRIMARY KEY, mfa_required boolean NOT NULL DEFAULT false);
CREATE OR REPLACE FUNCTION vertice_private.aal_efetivo() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select case when coalesce(auth.jwt()->>'aal','') = 'aal2' then 'aal2' when auth.uid() is null then coalesce(auth.jwt()->>'aal','') when exists (select 1 from public.vertice_admins a where a.user_id = auth.uid()) then coalesce(auth.jwt()->>'aal','') when exists (select 1 from public.vertice_memberships m join public.vertice_institution_security s on s.institution_id = m.institution_id where m.user_id = auth.uid() and s.mfa_required) then coalesce(auth.jwt()->>'aal','') else 'aal2' end $function$;
CREATE OR REPLACE FUNCTION vertice_private.member_role(target uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select case when not coalesce((select vertice_private.aal_efetivo()) = 'aal2', false) then null when vertice_private.is_master() then 'master' else (select m.role from public.vertice_memberships m where m.user_id = (select auth.uid()) and m.institution_id = target) end; $function$;
CREATE TABLE public.vertice_student_registry(id uuid PRIMARY KEY, institution_id uuid NOT NULL, course_id uuid, enrollment_code text, full_name text, academic_status text, current_semester int);
-- Certificados: só as colunas lidas pela verificação pública (a tabela real está em 20261125230000).
CREATE TABLE public.vertice_certificates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid, kind text, holder_name text, activity_title text,
  minutes int, period_start date, period_end date, code text UNIQUE, content_sha256 text, signer_name text, signer_role text, issued_at timestamptz DEFAULT now(),
  status text DEFAULT 'emitido', revoked_at timestamptz);
-- Resumo final de frequência: só as colunas lidas (as tabelas reais estão em 20261223120000).
CREATE TABLE vertice_private.vertice_student_attendance_imports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, course_id uuid,
  semester text NOT NULL, discipline_code text, discipline_name_raw text, lessons_total int);
CREATE TABLE vertice_private.vertice_student_attendance_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), import_id uuid NOT NULL, enrollment text NOT NULL,
  student_name text NOT NULL, absences int);`;

async function setup(t) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  await db.exec(NATIVE);
  const cert = await readMigration('20261125230000_certificados.sql');
  const fn = cert.match(/create function vertice_private\.certificate_code\(\)[\s\S]*?end \$\$;/)[0];
  await db.exec(fn);
  await db.exec(body(await readMigration('20270101220000_gestao_secretaria_protocolo.sql')));
  await db.exec(body(await readMigration('20270101230000_secretaria_declaracao_matricula.sql')));
  await db.exec(body(await readMigration('20270101240000_secretaria_declaracao_frequencia.sql')));
  await db.exec(`
    GRANT USAGE ON SCHEMA public, vertice_private TO authenticated, anon;
    INSERT INTO public.vertice_institutions(id,name,tier) VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR}','${IES}','Direito','DIR'),('${DIR_B}','${IES_B}','Direito B','DIRB');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO auth.users(id,email) VALUES ('${OPER}','operador@exemplo.edu.br'),('${CONS}','consulta@exemplo.edu.br');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${OPER}','${IES}','equipe'),('${CONS}','${IES}','leitor'),('${GESTOR_B}','${IES_B}','gestor');
    INSERT INTO public.vertice_student_registry VALUES ('${A1}','${IES}','${DIR}','D001','Aluna Sintética Um','active',5),
      ('${A2}','${IES}','${DIR}','D002','Aluno Trancado','locked',3),('${A3}','${IES}','${DIR}','D003','Aluno Sem Semestre','active',null),
      ('${B1}','${IES_B}','${DIR_B}','B001','Aluno da IES B','active',2);
    INSERT INTO public.vertice_certificates(institution_id,kind,holder_name,activity_title,minutes,code,content_sha256,signer_name,signer_role)
      VALUES ('${IES}','extensao','Aluna Sintética Um','Projeto Cidadania',840,'ABCD-EFGH-JKLM','${'a'.repeat(64)}','Coordenação','Coordenadora');`);
  return db;
}
async function as(db, sub, sql, params = [], aal = 'aal2') {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role','authenticated',false)`, [sub ?? '', aal]);
  await db.exec('SET ROLE authenticated');
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const one = async (db, sub, sql, params) => Object.values((await as(db, sub, sql, params)).rows[0])[0];
const svc = async (db, sql, params) => {
  await db.query(`select set_config('request.jwt.claim.role','service_role',false), set_config('request.jwt.claim.sub','',false)`);
  return Object.values((await db.query(sql, params)).rows[0])[0];
};
const anon = async (db, code) => {
  await db.query(`select set_config('request.jwt.claim.role','anon',false), set_config('request.jwt.claim.sub','',false)`);
  await db.exec('SET ROLE anon');
  try { return (await db.query(`select public.vertice_certificate_verify($1) r`, [code])).rows[0].r; } finally { await db.exec('RESET ROLE'); }
};
const issue = (db, who, req, over = {}) => one(db, who, `select public.vertice_gestao_sec_attendance_declaration_issue($1,$2,$3,$4,$5,$6,$7,$8)`,
  [IES, req, over.period ?? '2027.1', over.purpose ?? 'estágio', over.signer ?? 'Maria Secretária', over.role ?? 'Secretária acadêmica', over.checked ?? true, over.attest ?? false]);
const preview = (db, who, req, period = '2027.1') => one(db, who, `select public.vertice_gestao_sec_attendance_preview($1,$2,$3)`, [IES, req, period]);
async function importAtt(db, semester, discipline, lessons, rows) {
  const imp = (await db.query(`insert into vertice_private.vertice_student_attendance_imports(institution_id,course_id,semester,discipline_name_raw,lessons_total)
    values ($1,$2,$3,$4,$5) returning id`, [IES, DIR, semester, discipline, lessons])).rows[0].id;
  for (const [enr, abs] of rows) await db.query(`insert into vertice_private.vertice_student_attendance_entries(import_id,enrollment,student_name,absences) values ($1,$2,'Sintético',$3)`, [imp, enr, abs]);
}

async function openReq(db, student, type = 'declaracao_frequencia') {
  return (await svc(db, `select public.vertice_student_portal_request_open($1,$2,$3,'Preciso da declaração para o estágio')`, [IES, student, type])).id;
}


test('base importada: percentual calculado do resumo; prévia; verificação pública com o percentual e sem matrícula', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'consulta')`, [IES, CONS]);
  await importAtt(db, '2027/1', 'Direito Civil I', 80, [['D001', 6], ['D003', 2]]);
  await importAtt(db, '2027/1', 'Direito Penal I', 40, [['d001 ', 3]]);
  await importAtt(db, '2026/2', 'Direito Constitucional', 80, [['D001', 40]]); // outro período não entra
  const req = await openReq(db, A1);
  const p = await preview(db, CONS, req);
  assert.deepEqual([p.state, p.semester, p.disciplines, p.absences, p.lessons, p.pct, p.detail, p.rulesVersion],
    ['ok', '2027/1', 2, 9, 120, 92.5, undefined, 'sec-frequencia-v1']); // 100 − 9/120×100
  await assert.rejects(issue(db, CONS, req), /Sem permissão/);
  const d = await issue(db, OPER, req);
  assert.deepEqual([d.kind, d.attendanceBasis, d.attendancePct, d.attendanceDisciplines, d.academicPeriod], ['declaracao_frequencia', 'importada', 92.5, 2, '2027.1']);
  assert.equal((await one(db, OPER, `select public.vertice_gestao_sec_request($1,$2)`, [IES, req])).status, 'atendido');
  const portal = await svc(db, `select public.vertice_student_portal_requests($1,$2)`, [IES, A1]);
  assert.equal(portal.requests[0].document.attendancePct, 92.5);
  const v = await anon(db, d.code);
  assert.deepEqual([v.found, v.kind, v.attendanceBasis, v.attendancePct], [true, 'declaracao_frequencia', 'importada', 92.5]);
  assert.ok(!JSON.stringify(v).includes('D001'), 'verificação pública não expõe matrícula');
  // Certificado e declaração de matrícula seguem como antes.
  const c = await anon(db, 'ABCD-EFGH-JKLM');
  assert.deepEqual([c.found, c.kind, c.minutes, 'attendancePct' in c], [true, 'extensao', 840, false]);
  const rm = await openReq(db, A1, 'declaracao_matricula');
  const dm = await one(db, OPER, `select public.vertice_gestao_sec_declaration_issue($1,$2,'2027.1',null,'Maria Secretária','Secretária acadêmica',true)`, [IES, rm]);
  const vm = await anon(db, dm.code);
  assert.deepEqual([vm.kind, 'attendancePct' in vm, dm.attendanceBasis], ['declaracao_matricula', false, null]);
  await assert.rejects(db.query(`update vertice_secretaria.documents set attendance_pct=100 where code=$1`, [d.code]), /imutável/);
});

test('sem resumo completo: exige atestação, nunca imprime percentual parcial; recusas herdadas', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  // D003 tem uma disciplina sem faltas declaradas; outra sem aulas dadas: incompleto.
  await importAtt(db, '2027/1', 'Direito Civil I', 80, [['D003', null]]);
  await importAtt(db, '2027/1', 'Teoria Geral', null, [['D003', 1]]);
  const inc = await openReq(db, A3);
  const p = await preview(db, OPER, inc);
  assert.deepEqual([p.state, p.disciplines, p.missing, 'pct' in p], ['incompleto', 2, 2, false]);
  await assert.rejects(issue(db, OPER, inc), /atestar a frequência regular/);
  const d = await issue(db, OPER, inc, { attest: true });
  assert.deepEqual([d.attendanceBasis, d.attendancePct, d.attendanceDisciplines], ['atestada', null, null]);
  const det = await one(db, OPER, `select public.vertice_gestao_sec_request($1,$2)`, [IES, inc]);
  assert.match(det.events.at(-1).noteInternal ?? '', /atestada pela secretaria/);

  const none = await openReq(db, A1);
  assert.equal((await preview(db, OPER, none)).state, 'sem_dados');
  await assert.rejects(issue(db, OPER, none, { checked: false, attest: true }), /sistema oficial/);
  await assert.rejects(issue(db, OPER, none, { period: '2027', attest: true }), /Período letivo/);
  const locked = await openReq(db, A2);
  await assert.rejects(issue(db, OPER, locked, { attest: true }), /Situação no cadastro: "locked"/);
  const mat = await openReq(db, A1, 'declaracao_matricula');
  await assert.rejects(issue(db, OPER, mat, { attest: true }), /não é de declaração de frequência/);
  await assert.rejects(as(db, GESTOR_B, `select public.vertice_gestao_sec_attendance_preview($1,$2,'2027.1')`, [IES, none]), /Sem permissão/);
  // Forma do documento garantida pelo banco: atestada não aceita percentual.
  await assert.rejects(db.query(`insert into vertice_secretaria.documents(institution_id,request_id,student_id,kind,holder_name,academic_period,operating_mode,official_checked,code,content_sha256,signer_name,signer_role,issued_by,attendance_basis,attendance_pct)
    values ($1,$2,$3,'declaracao_frequencia','X Y','2027.1','oficial',false,'QQQQ-QQQQ-QQQQ',$4,'Sig','Cargo',$5,'atestada',90)`, [IES, none, A1, 'b'.repeat(64), OPER]), /documents_attendance_shape/);
  const acl = (await db.query(`select string_agg(proacl::text,' ') a from pg_proc where proname like 'vertice_gestao_sec_attendance%'`)).rows[0].a;
  assert.ok(!/anon=/.test(acl), acl);
});
