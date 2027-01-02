// Área do Estudante (migração 20270101140000) em PGlite com pgcrypto: código de acesso da coordenação,
// resgate com sessão e leitura do próprio histórico. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), DIR = id(201), ADM = id(202), DIR_B = id(203);
const MASTER = id(1), GESTOR = id(2), EQUIPE = id(3), COORD = id(5), COORD_ADM = id(6), GESTOR_B = id(7), COORD_PERFIL = id(8);
const ANA = id(501), BIA = id(502), INATIVO = id(503), SEM_MAT = id(504);
const MAT = id(701), TX_OLD = id(801), TX = id(802), K1 = id(901), K2 = id(902), K3 = id(903);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));
const SESSION = 'a'.repeat(64), SESSION2 = 'b'.repeat(64);

const NATIVE = `
CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE TABLE public.vertice_learning_staff_scope(institution_id uuid, course_id uuid, subject_code text, user_id uuid, active boolean);
CREATE TABLE public.vertice_student_registry(id uuid PRIMARY KEY, institution_id uuid NOT NULL, course_id uuid, enrollment_code text,
  cpf_hash text, full_name text, email text, curriculum_version text, academic_status text NOT NULL DEFAULT 'active', current_semester int);
CREATE TABLE public.vertice_student_access_tokens(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.vertice_student_registry(id), token_hash text NOT NULL UNIQUE,
  purpose text NOT NULL DEFAULT 'session' CONSTRAINT vertice_student_access_tokens_purpose_check CHECK (purpose IN ('session','email_change','recovery')),
  expires_at timestamptz NOT NULL, consumed_at timestamptz, consumed_ip text, created_at timestamptz NOT NULL DEFAULT now(),
  access_scope text NOT NULL DEFAULT 'academic' CHECK (access_scope IN ('academic','conecta')), revoked_at timestamptz, last_used_at timestamptz,
  delivery_email_digest text, requested_ip text, delivery_differs boolean);
CREATE TABLE public.vertice_student_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL,
  student_id uuid NOT NULL REFERENCES public.vertice_student_registry(id), token_id uuid, session_key_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  access_scope text NOT NULL DEFAULT 'academic' CHECK (access_scope IN ('academic','conecta')));
CREATE TABLE vertice_private.vertice_curricular_matrices(id uuid PRIMARY KEY, institution_id uuid, course_id uuid, label text, status text);
CREATE TABLE vertice_private.vertice_curricular_components(id uuid PRIMARY KEY, matrix_id uuid, code text, name text, period int, kind text,
  hours_total int, repeatable boolean DEFAULT false, sort_order int);
CREATE TABLE vertice_private.vertice_curricular_prerequisites(component_id uuid, prerequisite_component_id uuid, raw_text text);
CREATE TABLE vertice_private.vertice_student_transcripts(id uuid PRIMARY KEY, institution_id uuid, course_id uuid, matrix_id uuid,
  matrix_version int, student_name text, enrollment text, entry_semester text, entry_mode text, declared_completed_hours int,
  source_filename text, created_at timestamptz, updated_at timestamptz, class_group text, overall_average numeric, failure_count int,
  enrollment_semesters int);
CREATE TABLE vertice_private.vertice_student_transcript_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transcript_id uuid, period smallint,
  semester text, code text, name text, hours int, grade numeric, situation text, raw_line text, match_status text, component_id uuid,
  match_rule text, evidence text, decided_by uuid, absences int);`;

async function setup(t) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  const staff = await read('../../../supabase/migrations/20261122170000_course_staff_functions.sql');
  const s = staff.indexOf('create function vertice_private.course_function(');
  await db.exec(staff.slice(s, staff.indexOf('$$;', s) + 3));
  await db.exec(NATIVE);
  const m = await readMigration('20270101140000_estudante_porta_unica.sql');
  await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('commit;')));
  await db.exec(`
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR}','${IES}','Direito','DIR'),('${ADM}','${IES}','Administração','ADM'),('${DIR_B}','${IES_B}','Direito B','DIRB');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${EQUIPE}','${IES}','equipe'),('${COORD}','${IES}','equipe'),
      ('${COORD_ADM}','${IES}','equipe'),('${GESTOR_B}','${IES_B}','gestor'),('${COORD_PERFIL}','${IES}','coordenador');
    INSERT INTO public.vertice_course_staff_functions VALUES ('${IES}','${DIR}','${COORD}','coordenador',true),('${IES}','${ADM}','${COORD_ADM}','coordenador',true);
    INSERT INTO public.vertice_learning_staff_scope VALUES ('${IES}','${DIR}',null,'${COORD_PERFIL}',true);
    INSERT INTO public.vertice_student_registry(id,institution_id,course_id,enrollment_code,full_name,academic_status) VALUES
      ('${ANA}','${IES}','${DIR}','20240001','Ana Souza','active'),('${BIA}','${IES}','${DIR}','20240002','Bia Lima','active'),
      ('${INATIVO}','${IES}','${DIR}','20190009','Caio Reis','graduated'),('${SEM_MAT}','${IES}','${DIR}','  ','Sem Matrícula','active');
    INSERT INTO vertice_private.vertice_curricular_matrices VALUES ('${MAT}','${IES}','${DIR}','Direito 2024','published');
    INSERT INTO vertice_private.vertice_curricular_components VALUES ('${K1}','${MAT}','D1','Teoria do Estado',1,'obrigatoria',60,false,1),
      ('${K2}','${MAT}','D2','Direito Constitucional I',2,'obrigatoria',80,false,2),('${K3}','${MAT}','D3','Direito Civil I',2,'obrigatoria',80,false,3);
    INSERT INTO vertice_private.vertice_curricular_prerequisites VALUES ('${K2}','${K1}','Teoria do Estado');
    INSERT INTO vertice_private.vertice_student_transcripts(id,institution_id,course_id,matrix_id,student_name,enrollment,entry_semester,entry_mode,created_at,overall_average,failure_count,enrollment_semesters) VALUES
      ('${TX_OLD}','${IES}','${DIR}','${MAT}','Ana Souza','20240001','2024/1','Vestibular','2026-11-01',5,0,5),
      ('${TX}','${IES}','${DIR}','${MAT}','Ana Souza','20240001','2024/1','Vestibular','2026-12-01',7.5,1,6);
    INSERT INTO vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,hours,grade,situation,raw_line,match_status,component_id,evidence,decided_by,absences) VALUES
      ('${TX}',1,'2024/1','D1','TEORIA DO ESTADO',60,8.5,'AD','linha bruta 1','automatico','${K1}','regra x','${GESTOR}',2),
      ('${TX}',2,'2024/2','D3','DIREITO CIVIL I',80,3,'RN','linha bruta 2','automatico','${K3}','regra y',null,null),
      ('${TX}',2,'2024/2','X9','OPTATIVA EXTERNA',40,7,'AD','linha bruta 3','pendencia',null,'sem casamento',null,null),
      ('${TX_OLD}',1,'2024/1','D1','TEORIA DO ESTADO',60,5,'AD','antigo','automatico','${K1}','x',null,null);`);
  return db;
}
async function as(db, sub, sql, params = [], { aal = 'aal2', role = 'authenticated' } = {}) {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role',$3,false)`, [sub ?? '', aal ?? '', role]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const issue = (db, user, student, note = null, opts) => as(db, user, 'select public.vertice_student_access_code_issue($1,$2,$3) r', [IES, student, note], opts);
const redeem = (db, enrollment, code, session = SESSION, ies = IES) =>
  as(db, null, 'select public.vertice_student_access_code_redeem($1,$2,$3,$4,$5) r', [ies, enrollment, code, session, '203.0.113.9'], { role: 'service_role', aal: null });
const history = (db, student, ies = IES) => as(db, null, 'select public.vertice_student_portal_history($1,$2) r', [ies, student], { role: 'service_role', aal: null });

test('código: gestão emite; guarda só o hash, quem emitiu e a observação; formato XXXX-XXXX', async (t) => {
  const db = await setup(t);
  const r = (await issue(db, GESTOR, ANA, 'Sem acesso ao e-mail')).rows[0].r;
  assert.match(r.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.deepEqual([r.studentName, r.enrollment, r.revokedPrevious], ['Ana Souza', '20240001', 0]);
  const row = (await db.query("select token_hash, purpose, access_scope, issued_by, issue_note, expires_at > now() + interval '47 hours' as ttl from public.vertice_student_access_tokens")).rows[0];
  assert.deepEqual([row.purpose, row.access_scope, row.issued_by, row.issue_note, row.ttl], ['staff_code', 'academic', GESTOR, 'Sem acesso ao e-mail', true]);
  assert.match(row.token_hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(row).includes(r.code.replace('-', '')), 'o código em claro não é gravado');
});

test('código: coordenação só do curso do aluno; equipe, outra IES, sem MFA e anônimo são recusados', async (t) => {
  const db = await setup(t);
  assert.ok((await issue(db, COORD, ANA)).rows[0].r.code, 'coordenador do curso (função de curso)');
  assert.ok((await issue(db, COORD_PERFIL, ANA)).rows[0].r.code, 'perfil coordenador com escopo no curso');
  assert.ok((await issue(db, MASTER, ANA)).rows[0].r.code, 'master');
  await assert.rejects(issue(db, COORD_ADM, ANA), /gestão ou pela coordenação do curso/);
  await assert.rejects(issue(db, EQUIPE, ANA), /gestão ou pela coordenação do curso/);
  await assert.rejects(issue(db, GESTOR_B, ANA), /MFA pendente|não encontrado/);
  await assert.rejects(issue(db, GESTOR, ANA, null, { aal: 'aal1' }), /MFA pendente/);
  await assert.rejects(issue(db, null, ANA, null, { role: 'anon', aal: null }), /permission denied|Autenticação/);
});

test('código: aluno inativo ou sem matrícula não recebe; observação longa e limite diário barram', async (t) => {
  const db = await setup(t);
  await assert.rejects(issue(db, GESTOR, INATIVO), /não está ativo/);
  await assert.rejects(issue(db, GESTOR, SEM_MAT), /não tem matrícula/);
  await assert.rejects(issue(db, GESTOR, ANA, 'x'.repeat(201)), /200 caracteres/);
  for (let i = 0; i < 10; i++) await issue(db, GESTOR, BIA);
  await assert.rejects(issue(db, GESTOR, BIA), /Limite de 10 códigos/);
});

test('resgate: código + matrícula abre sessão acadêmica de 8 h, uso único, registra IP', async (t) => {
  const db = await setup(t);
  const { code } = (await issue(db, GESTOR, ANA)).rows[0].r;
  const ok = (await redeem(db, '20240001', code.toLowerCase())).rows[0].r;
  assert.equal(ok.ok, true);
  assert.equal(ok.studentId, ANA);
  const ses = (await db.query(`select student_id, access_scope, expires_at < now() + interval '8 hours 1 minute' and expires_at > now() + interval '7 hours' as ttl, token_id is not null as tok from public.vertice_student_sessions`)).rows;
  assert.deepEqual(ses, [{ student_id: ANA, access_scope: 'academic', ttl: true, tok: true }]);
  assert.equal((await db.query("select consumed_ip from public.vertice_student_access_tokens")).rows[0].consumed_ip, '203.0.113.9');
  assert.deepEqual((await redeem(db, '20240001', code, SESSION2)).rows[0].r, { ok: false, error: 'code_invalid' }, 'uso único');
});

test('resgate: matrícula errada, outra IES, código revogado, expirado ou aluno desligado falham com erro genérico', async (t) => {
  const db = await setup(t);
  const first = (await issue(db, GESTOR, ANA)).rows[0].r.code;
  const second = (await issue(db, GESTOR, ANA)).rows[0].r;
  assert.equal(second.revokedPrevious, 1, 'novo código revoga o anterior');
  const bad = { ok: false, error: 'code_invalid' };
  assert.deepEqual((await redeem(db, '20240001', first)).rows[0].r, bad, 'revogado');
  assert.deepEqual((await redeem(db, '20240002', second.code)).rows[0].r, bad, 'matrícula de outro aluno');
  assert.deepEqual((await redeem(db, '20240001', second.code, SESSION, IES_B)).rows[0].r, bad, 'outra IES');
  assert.deepEqual((await redeem(db, '20240001', 'IIII-OOOO')).rows[0].r, bad, 'fora do alfabeto');
  assert.deepEqual((await redeem(db, '20240001', second.code, 'curto')).rows[0].r, { ok: false, error: 'invalid_request' });
  await db.exec(`update public.vertice_student_access_tokens set expires_at = now() - interval '1 minute' where revoked_at is null`);
  assert.deepEqual((await redeem(db, '20240001', second.code)).rows[0].r, bad, 'expirado');
  const third = (await issue(db, GESTOR, ANA)).rows[0].r.code;
  await db.exec(`update public.vertice_student_registry set academic_status = 'locked' where id = '${ANA}'`);
  assert.deepEqual((await redeem(db, '20240001', third)).rows[0].r, bad, 'aluno desligado depois da emissão');
  assert.equal((await db.query('select count(*)::int n from public.vertice_student_sessions')).rows[0].n, 0);
});

test('resgate e histórico: só service_role executa; o aluno não lê tokens pelo navegador', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, GESTOR, 'select public.vertice_student_access_code_redeem($1,$2,$3,$4,$5)', [IES, '20240001', 'AAAA-AAAA', SESSION, null]), /permission denied/);
  await assert.rejects(as(db, null, 'select public.vertice_student_portal_history($1,$2)', [IES, ANA], { role: 'anon', aal: null }), /permission denied/);
  await assert.rejects(as(db, GESTOR, 'select public.vertice_student_portal_history($1,$2)', [IES, ANA]), /permission denied/);
});

test('histórico: último histórico da matrícula, com matriz; sem linha bruta, evidência ou quem decidiu', async (t) => {
  const db = await setup(t);
  const h = (await history(db, ANA)).rows[0].r;
  assert.equal(h.transcript.courseName, 'Direito');
  assert.equal(h.transcript.matrixLabel, 'Direito 2024');
  assert.equal(Number(h.transcript.overallAverage), 7.5, 'o histórico mais recente');
  assert.equal(h.entries.length, 3);
  assert.deepEqual(h.entries.map((e) => [e.code, e.situation, e.matchStatus, e.componentCode]),
    [['D1', 'AD', 'automatico', 'D1'], ['D3', 'RN', 'automatico', 'D3'], ['X9', 'AD', 'pendencia', null]]);
  assert.equal(h.entries[0].absences, 2);
  const text = JSON.stringify(h);
  for (const hidden of ['linha bruta', 'regra x', 'sem casamento', GESTOR]) assert.ok(!text.includes(hidden), `não expõe ${hidden}`);
  assert.deepEqual(h.components.map((c) => c.code), ['D1', 'D2', 'D3']);
  assert.deepEqual(h.components[1].prerequisites, [{ rawText: 'Teoria do Estado', prerequisiteCode: 'D1' }]);
  assert.deepEqual((await history(db, BIA)).rows[0].r, { transcript: null }, 'sem histórico importado');
  assert.deepEqual((await history(db, ANA, IES_B)).rows[0].r, { transcript: null }, 'aluno de outra IES');
});

// Migração 20270102120000: reproduz as permissões e políticas de produção (vínculo basta, sem papel nem MFA),
// mostra a personificação e confere que, depois da migração, só o servidor acessa sessões e códigos.
const PROD_ACL = `
CREATE OR REPLACE FUNCTION vertice_private.can_read_institution(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT vertice_private.is_master() OR exists(SELECT 1 FROM public.vertice_memberships WHERE user_id = (SELECT auth.uid()) AND institution_id = target);
$f$;
GRANT EXECUTE ON FUNCTION vertice_private.can_read_institution(uuid) TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.vertice_student_sessions, public.vertice_student_access_tokens TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vertice_student_sessions, public.vertice_student_access_tokens TO service_role;
ALTER TABLE public.vertice_student_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vertice_student_access_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY student_sessions_service ON public.vertice_student_sessions FOR ALL USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY student_tokens_service ON public.vertice_student_access_tokens FOR ALL USING (vertice_private.can_read_institution(institution_id));`;
const forge = (db, user, opts) => as(db, user, `insert into public.vertice_student_sessions(institution_id, student_id, session_key_hash, expires_at, access_scope)
  values ($1, $2, $3, now() + interval '1 hour', 'academic')`, [IES, ANA, 'f'.repeat(64)], opts);

test('sessões: antes da migração a equipe sem MFA forja sessão de aluno; depois, só o servidor acessa', async (t) => {
  const db = await setup(t);
  await db.exec(PROD_ACL);
  await forge(db, EQUIPE, { aal: 'aal1' });
  assert.equal((await db.query('select count(*)::int n from public.vertice_student_sessions')).rows[0].n, 1, 'falha reproduzida');
  await db.exec('delete from public.vertice_student_sessions');

  const m = await readMigration('20270102120000_estudante_sessoes_somente_servico.sql');
  await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('commit;')));

  for (const [user, aal] of [[EQUIPE, 'aal1'], [GESTOR, 'aal2'], [MASTER, 'aal2']]) {
    await assert.rejects(forge(db, user, { aal }), /permission denied/, `insere sessão: ${user}`);
    await assert.rejects(as(db, user, 'select 1 from public.vertice_student_sessions', [], { aal }), /permission denied/);
    await assert.rejects(as(db, user, 'select token_hash from public.vertice_student_access_tokens', [], { aal }), /permission denied/);
    await assert.rejects(as(db, user, 'update public.vertice_student_access_tokens set revoked_at = null', [], { aal }), /permission denied/);
    await assert.rejects(as(db, user, 'delete from public.vertice_student_sessions', [], { aal }), /permission denied/);
  }
  await assert.rejects(as(db, null, 'select 1 from public.vertice_student_sessions', [], { role: 'anon', aal: null }), /permission denied/);
  assert.equal((await db.query("select count(*)::int n from pg_policies where tablename in ('vertice_student_sessions','vertice_student_access_tokens')")).rows[0].n, 0);

  const { code } = (await issue(db, GESTOR, ANA)).rows[0].r;
  assert.equal((await redeem(db, '20240001', code)).rows[0].r.ok, true, 'emissão e resgate seguem pelas funções do servidor');
  const viaServidor = await as(db, null, 'select student_id from public.vertice_student_sessions', [], { role: 'service_role', aal: null });
  assert.deepEqual(viaServidor.rows, [{ student_id: ANA }], 'a função do portal lê a sessão com service_role');
  await as(db, null, 'update public.vertice_student_sessions set revoked_at = now()', [], { role: 'service_role', aal: null });
});
