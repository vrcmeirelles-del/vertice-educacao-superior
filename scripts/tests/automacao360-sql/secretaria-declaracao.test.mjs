// Vértice Gestão · Secretaria: declaração de matrícula (migração 20270101230000) em PGlite. Dados sintéticos.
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
  status text DEFAULT 'emitido', revoked_at timestamptz);`;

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
const issue = (db, who, req, over = {}) => one(db, who, `select public.vertice_gestao_sec_declaration_issue($1,$2,$3,$4,$5,$6,$7)`,
  [IES, req, over.period ?? '2027.1', over.purpose ?? 'estágio', over.signer ?? 'Maria Secretária', over.role ?? 'Secretária acadêmica', over.checked ?? true]);

async function openReq(db, student, type = 'declaracao_matricula') {
  return (await svc(db, `select public.vertice_student_portal_request_open($1,$2,$3,'Preciso da declaração para o estágio')`, [IES, student, type])).id;
}

test('emite a declaração: dados do cadastro, código único, protocolo atendido, aluno baixa e verificação pública', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'consulta')`, [IES, CONS]);
  const req = await openReq(db, A1);
  await assert.rejects(issue(db, CONS, req), /Sem permissão/);
  await assert.rejects(issue(db, GESTOR_B, req), /Sem permissão/);
  await assert.rejects(issue(db, OPER, req, { checked: false }), /sistema oficial/); // modo apoio exige conferência
  await assert.rejects(issue(db, OPER, req, { period: '2027' }), /Período letivo/);
  await assert.rejects(issue(db, OPER, req, { signer: 'X' }), /Signatário/);

  const d = await issue(db, OPER, req);
  assert.match(d.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.deepEqual([d.holderName, d.enrollmentCode, d.courseName, d.semester, d.academicPeriod, d.purpose, d.status, d.institution],
    ['Aluna Sintética Um', 'D001', 'Direito', 5, '2027.1', 'estágio', 'emitido', 'IES sintética']);
  const det = await one(db, OPER, `select public.vertice_gestao_sec_request($1,$2)`, [IES, req]);
  assert.equal(det.status, 'atendido');
  assert.match(det.events.at(-1).noteStudent, new RegExp(d.code));
  await assert.rejects(issue(db, OPER, req), /não permite emissão/); // um por protocolo

  const portal = await svc(db, `select public.vertice_student_portal_requests($1,$2)`, [IES, A1]);
  assert.equal(portal.requests[0].document.code, d.code);
  assert.equal(portal.requests[0].document.enrollmentCode, 'D001');

  const v = await anon(db, d.code.toLowerCase());
  assert.equal(v.found, true); assert.equal(v.kind, 'declaracao_matricula'); assert.equal(v.academicPeriod, '2027.1');
  assert.ok(!JSON.stringify(v).includes('D001'), 'verificação pública não expõe matrícula');
  // Certificados continuam verificáveis como antes.
  const c = await anon(db, 'ABCD-EFGH-JKLM');
  assert.deepEqual([c.found, c.kind, c.minutes, c.activityTitle], [true, 'extensao', 840, 'Projeto Cidadania']);
  assert.deepEqual(await anon(db, 'ZZZZ-ZZZZ-ZZZZ'), { found: false });

  // Conteúdo imutável e sem exclusão.
  await assert.rejects(db.query(`update vertice_secretaria.documents set holder_name='Outra' where code=$1`, [d.code]), /imutável/);
  await assert.rejects(db.query(`delete from vertice_secretaria.documents where code=$1`, [d.code]), /revogue/);
  // Revogação: só gestão, com justificativa; a verificação mostra revogado.
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_sec_declaration_revoke($1,$2,'Emitida com período errado')`, [IES, d.id]), /Sem permissão/);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_sec_declaration_revoke($1,$2,'curta')`, [IES, d.id]), /Justificativa/);
  await as(db, GESTOR, `select public.vertice_gestao_sec_declaration_revoke($1,$2,'Emitida com período errado')`, [IES, d.id]);
  assert.equal((await anon(db, d.code)).status, 'revogado');
  const list = await one(db, CONS, `select public.vertice_gestao_sec_declarations($1,$2)`, [IES, req]);
  assert.equal(list.length, 1); assert.equal(list[0].revokedReason, 'Emitida com período errado');
  await assert.rejects(db.query(`update vertice_secretaria.documents set status='emitido', revoked_at=null where code=$1`, [d.code]), /revogado é imutável/);
});

test('recusas: matrícula não ativa, outro tipo, protocolo encerrado; modo oficial dispensa conferência; semestre ausente não é inventado', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  const locked = await openReq(db, A2);
  await assert.rejects(issue(db, OPER, locked), /Situação no cadastro: "locked"/);
  const other = await openReq(db, A1, 'historico_parcial');
  await assert.rejects(issue(db, OPER, other), /não é de declaração/);
  const cancelled = await openReq(db, A1);
  await svc(db, `select public.vertice_student_portal_request_action($1,$2,$3,'cancelar','Não preciso mais')`, [IES, A1, cancelled]);
  await assert.rejects(issue(db, OPER, cancelled), /não permite emissão/);

  await db.exec(`update public.vertice_institutions set operating_mode='oficial' where id='${IES}'`);
  const req = await openReq(db, A3);
  const d = await issue(db, OPER, req, { checked: false, purpose: '' });
  assert.equal(d.semester, null); assert.equal(d.purpose, null);
  assert.equal((await db.query(`select official_checked, operating_mode from vertice_secretaria.documents where id=$1`, [d.id])).rows[0].operating_mode, 'oficial');
  // Tabela fechada ao cliente; funções da equipe negadas a anônimo.
  await assert.rejects(as(db, GESTOR, `select * from vertice_secretaria.documents`), /permission denied/);
  const acl = (await db.query(`select proacl::text a from pg_proc where proname='vertice_gestao_sec_declaration_issue'`)).rows[0].a;
  assert.ok(!/anon=/.test(acl), acl);
});
