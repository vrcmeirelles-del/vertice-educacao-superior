// Vértice Gestão · Secretaria: histórico escolar parcial (migração 20270102100000) em PGlite. Dados sintéticos.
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
  student_name text NOT NULL, absences int);
-- Históricos importados e matriz: só as colunas lidas (as tabelas reais estão em 20261217220000 e seguintes).
CREATE TABLE vertice_private.vertice_curricular_matrices(id uuid PRIMARY KEY, label text);
CREATE TABLE vertice_private.vertice_student_transcripts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, course_id uuid, matrix_id uuid,
  enrollment text, entry_semester text, entry_mode text, declared_completed_hours int, overall_average numeric, failure_count int, source_sha256 text,
  created_at timestamptz DEFAULT now(), updated_at timestamptz);
CREATE TABLE vertice_private.vertice_student_transcript_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transcript_id uuid NOT NULL, period smallint,
  semester text, code text, name text, hours int, grade numeric, absences int, situation text, match_status text DEFAULT 'automatico');`;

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
  await db.exec(body(await readMigration('20270102100000_secretaria_historico_parcial.sql')));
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
const issue = (db, who, req, over = {}) => one(db, who, `select public.vertice_gestao_sec_transcript_issue($1,$2,$3,$4,$5,$6)`,
  [IES, req, over.purpose ?? 'transferência', over.signer ?? 'Maria Secretária', over.role ?? 'Secretária acadêmica', over.checked ?? true]);
const preview = (db, who, req) => one(db, who, `select public.vertice_gestao_sec_transcript_preview($1,$2)`, [IES, req]);
async function importTranscript(db, enrollment, rows, created = '2026-12-20T12:00:00Z', extra = {}) {
  await db.query(`insert into vertice_private.vertice_curricular_matrices values ($1,'Matriz 2024') on conflict do nothing`, [id(900)]);
  const t = (await db.query(`insert into vertice_private.vertice_student_transcripts(institution_id,course_id,matrix_id,enrollment,entry_semester,entry_mode,
    declared_completed_hours,overall_average,failure_count,source_sha256,created_at) values ($1,$2,$3,$4,'2024/1','Vestibular',$5,$6,$7,$8,$9) returning id`,
    [extra.ies ?? IES, DIR, id(900), enrollment, extra.hours ?? 1200, extra.avg ?? 8.1, extra.fails ?? 1, 'c'.repeat(64), created])).rows[0].id;
  for (const r of rows) await db.query(`insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,hours,grade,absences,situation,match_status)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [t, ...r]);
  return t;
}
async function openReq(db, student, type = 'historico_parcial') {
  return (await svc(db, `select public.vertice_student_portal_request_open($1,$2,$3,'Preciso da declaração para o estágio')`, [IES, student, type])).id;
}


const LINHAS = [
  [2, '2024/2', 'DIR10', 'Direito Civil II', 80, 7.5, 4, 'AD', 'automatico'],
  [1, '2024/1', 'DIR01', 'Introdução ao Direito', 80, 9, 2, 'AD', 'pendencia'],
  [1, null, 'FIL01', 'Filosofia (aproveitada)', 40, null, null, 'AC', 'automatico'],
  [2, '2024/2', 'DIR11', 'Direito Penal I', 80, 3.5, 10, 'RN', 'automatico'],
];

test('emite cópia fiel do histórico importado mais recente; protocolo atendido; aluno baixa; verificação sem matrícula e sem notas', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'consulta')`, [IES, CONS]);
  await importTranscript(db, 'D001', [[1, '2023/2', 'OLD', 'Antiga', 60, 5, 0, 'AD', 'automatico']], '2026-06-01T12:00:00Z'); // versão antiga
  await importTranscript(db, 'd001 ', LINHAS);
  await importTranscript(db, 'D001', [[1, '2024/1', 'X', 'Outra IES', 60, 5, 0, 'AD', 'automatico']], '2026-12-30T12:00:00Z', { ies: IES_B });
  const req = await openReq(db, A1);
  const p = await preview(db, CONS, req);
  assert.deepEqual([p.state, p.disciplines, p.declaredCompletedHours, p.entries, p.transcriptId], ['ok', 4, 1200, undefined, undefined]);
  await assert.rejects(issue(db, CONS, req), /Sem permissão/);
  await assert.rejects(issue(db, GESTOR_B, req), /Sem permissão/);
  await assert.rejects(issue(db, OPER, req, { checked: false }), /conferiu o histórico no sistema oficial/);
  await assert.rejects(issue(db, OPER, req, { signer: 'X' }), /Signatário/);
  const d = await issue(db, OPER, req);
  assert.equal(d.kind, 'historico_parcial');
  assert.match(d.academicPeriod, /^\d{4}\.[12]$/);
  const tr = d.transcript;
  assert.deepEqual([tr.disciplines, tr.declaredCompletedHours, Number(tr.overallAverage), tr.failureCount, tr.matrixLabel, tr.entrySemester, tr.rulesVersion],
    [4, 1200, 8.1, 1, 'Matriz 2024', '2024/1', 'sec-historico-v1']);
  // Ordem: semestre (ausente por último), período, código; linhas copiadas como estão; casamento interno fora do documento.
  assert.deepEqual(tr.entries.map((e) => e.code), ['DIR01', 'DIR10', 'DIR11', 'FIL01']);
  assert.deepEqual(tr.entries[3], { semester: null, period: 1, code: 'FIL01', name: 'Filosofia (aproveitada)', hours: 40, grade: null, absences: null, situation: 'AC' });
  assert.ok(!JSON.stringify(tr).includes('pendencia') && !JSON.stringify(tr).includes('Antiga') && !JSON.stringify(tr).includes('Outra IES'));
  const det = await one(db, OPER, `select public.vertice_gestao_sec_request($1,$2)`, [IES, req]);
  assert.equal(det.status, 'atendido');
  assert.match(det.events.at(-1).noteInternal, /importado em 20\/12\/2026/);
  const portal = await svc(db, `select public.vertice_student_portal_requests($1,$2)`, [IES, A1]);
  assert.equal(portal.requests[0].document.transcript.entries.length, 4);
  const v = await anon(db, d.code);
  assert.deepEqual([v.found, v.kind, v.transcriptSummary.disciplines, v.transcriptSummary.declaredCompletedHours], [true, 'historico_parcial', 4, 1200]);
  const pub = JSON.stringify(v);
  assert.ok(!pub.includes('D001') && !pub.includes('Direito Penal') && !pub.includes('entries'), 'verificação pública sem matrícula e sem notas');
  // Declarações e certificados respondem como antes.
  const c = await anon(db, 'ABCD-EFGH-JKLM');
  assert.deepEqual([c.kind, 'transcriptSummary' in c], ['extensao', false]);
  // Reimportar o histórico depois não altera o documento emitido.
  await db.query(`update vertice_private.vertice_student_transcript_entries set grade = 10`);
  const again = await one(db, CONS, `select public.vertice_gestao_sec_declarations($1,$2)`, [IES, req]);
  assert.equal(Number(again[0].transcript.entries[0].grade), 9);
  await assert.rejects(db.query(`update vertice_secretaria.documents set transcript_snapshot='{"entries":[{}]}' where code=$1`, [d.code]), /imutável/);
  await as(db, GESTOR, `select public.vertice_gestao_sec_declaration_revoke($1,$2,'Emitido antes da reimportação')`, [IES, d.id]);
  assert.equal((await anon(db, d.code)).status, 'revogado');
});

test('recusas: sem histórico, histórico sem linhas, outro tipo, protocolo encerrado; situação não ativa pode pedir; forma do documento', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  const none = await openReq(db, A1);
  assert.equal((await preview(db, OPER, none)).state, 'sem_historico');
  await assert.rejects(issue(db, OPER, none), /Não há histórico importado/);
  await importTranscript(db, 'D003', []);
  const empty = await openReq(db, A3);
  assert.equal((await preview(db, OPER, empty)).state, 'sem_linhas');
  await assert.rejects(issue(db, OPER, empty), /Não há histórico importado/);
  const decl = await openReq(db, A1, 'declaracao_matricula');
  await assert.rejects(issue(db, OPER, decl), /não é de histórico escolar parcial/);
  await svc(db, `select public.vertice_student_portal_request_action($1,$2,$3,'cancelar','Não preciso mais')`, [IES, A1, none]);
  await assert.rejects(issue(db, OPER, none), /não permite emissão/);
  // Aluno trancado pode pedir o histórico do que cursou.
  await importTranscript(db, 'D002', LINHAS.slice(0, 1));
  const locked = await openReq(db, A2);
  const d = await issue(db, OPER, locked);
  assert.equal(d.transcript.disciplines, 1);
  // Histórico exige linhas; declaração de matrícula não aceita histórico.
  await assert.rejects(db.query(`insert into vertice_secretaria.documents(institution_id,request_id,student_id,kind,holder_name,academic_period,operating_mode,official_checked,code,content_sha256,signer_name,signer_role,issued_by,transcript_snapshot)
    values ($1,$2,$3,'declaracao_matricula','X Y','2027.1','oficial',false,'QQQQ-QQQQ-QQQQ',$4,'Sig','Cargo',$5,'{"entries":[{}]}')`, [IES, decl, A1, 'b'.repeat(64), OPER]), /documents_attendance_shape/);
  const acl = (await db.query(`select string_agg(proacl::text,' ') a from pg_proc where proname like 'vertice_gestao_sec_transcript%'`)).rows[0].a;
  assert.ok(!/anon=/.test(acl), acl);
});
