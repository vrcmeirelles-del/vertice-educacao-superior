// Vértice Gestão · Secretaria acadêmica: protocolo de requerimentos (migração 20270101220000) em PGlite. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), DIR = id(201), DIR_B = id(203);
const MASTER = id(1), GESTOR = id(2), OPER = id(3), CONS = id(4), DOC = id(5), GESTOR_B = id(7);
const A1 = id(301), A2 = id(302), B1 = id(304);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));

const NATIVE = `
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email text;
CREATE TABLE public.vertice_institution_security(institution_id uuid PRIMARY KEY, mfa_required boolean NOT NULL DEFAULT false);
CREATE OR REPLACE FUNCTION vertice_private.aal_efetivo() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select case when coalesce(auth.jwt()->>'aal','') = 'aal2' then 'aal2' when auth.uid() is null then coalesce(auth.jwt()->>'aal','') when exists (select 1 from public.vertice_admins a where a.user_id = auth.uid()) then coalesce(auth.jwt()->>'aal','') when exists (select 1 from public.vertice_memberships m join public.vertice_institution_security s on s.institution_id = m.institution_id where m.user_id = auth.uid() and s.mfa_required) then coalesce(auth.jwt()->>'aal','') else 'aal2' end $function$;
CREATE OR REPLACE FUNCTION vertice_private.member_role(target uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select case when not coalesce((select vertice_private.aal_efetivo()) = 'aal2', false) then null when vertice_private.is_master() then 'master' else (select m.role from public.vertice_memberships m where m.user_id = (select auth.uid()) and m.institution_id = target) end; $function$;
CREATE TABLE public.vertice_student_registry(id uuid PRIMARY KEY, institution_id uuid NOT NULL, course_id uuid, enrollment_code text, full_name text, academic_status text);`;

async function setup(t) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  await db.exec(NATIVE);
  const m = await readMigration('20270101220000_gestao_secretaria_protocolo.sql');
  await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('notify pgrst')));
  await db.exec(`
    GRANT USAGE ON SCHEMA public, vertice_private TO authenticated;
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR}','${IES}','Direito','DIR'),('${DIR_B}','${IES_B}','Direito B','DIRB');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO auth.users(id,email) VALUES ('${OPER}','operador@exemplo.edu.br'),('${CONS}','consulta@exemplo.edu.br');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${OPER}','${IES}','equipe'),('${CONS}','${IES}','leitor'),
      ('${DOC}','${IES}','equipe'),('${GESTOR_B}','${IES_B}','gestor');
    INSERT INTO public.vertice_student_registry VALUES ('${A1}','${IES}','${DIR}','D001','Aluna Sintética Um','active'),
      ('${A2}','${IES}','${DIR}','D002','Aluno Sintético Dois','active'),('${B1}','${IES_B}','${DIR_B}','B001','Aluno da IES B','active');`);
  return db;
}
async function as(db, sub, sql, params = [], aal = 'aal2') {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role','authenticated',false)`, [sub ?? '', aal]);
  await db.exec('SET ROLE authenticated');
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const one = async (db, sub, sql, params, aal) => Object.values((await as(db, sub, sql, params, aal)).rows[0])[0];
const svc = async (db, sql, params) => {
  await db.query(`select set_config('request.jwt.claim.role','service_role',false), set_config('request.jwt.claim.sub','',false)`);
  return Object.values((await db.query(sql, params)).rows[0])[0];
};
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d));

test('dias úteis: pula sábado e domingo', async (t) => {
  const db = await setup(t);
  const f = async (d, n) => iso((await db.query(`select vertice_private.sec_add_business_days($1::date,$2) d`, [d, n])).rows[0].d);
  assert.equal(await f('2027-01-01', 2), '2027-01-05'); // sexta + 2 úteis = terça
  assert.equal(await f('2027-01-02', 1), '2027-01-04'); // sábado + 1 = segunda
  assert.equal(await f('2027-01-04', 5), '2027-01-11');
});

test('acesso: gestão, operador e consulta; cargo e outra instituição não entram', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_sec_setup($1)`, [IES]), /Sem permissão/);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'consulta')`, [IES, CONS]);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, GESTOR_B]), /precisa ter acesso/);
  assert.equal((await one(db, OPER, `select public.vertice_gestao_sec_setup($1)`, [IES])).level, 'operador');
  const cs = await one(db, CONS, `select public.vertice_gestao_sec_setup($1)`, [IES]);
  assert.equal(cs.level, 'consulta'); assert.equal(cs.staff, null); assert.equal(cs.types.length, 13);
  assert.equal((await one(db, MASTER, `select public.vertice_gestao_sec_setup($1)`, [IES])).level, 'gestao');
  await assert.rejects(as(db, CONS, `select public.vertice_gestao_sec_request_open($1,$2,'declaracao_matricula','Preciso para estágio')`, [IES, A1]), /Sem permissão/);
  await assert.rejects(as(db, DOC, `select public.vertice_gestao_sec_requests($1)`, [IES]), /Sem permissão/);
  await assert.rejects(as(db, GESTOR_B, `select public.vertice_gestao_sec_requests($1)`, [IES]), /Sem permissão/);
  // MFA exigido pela instituição e sessão sem aal2.
  await db.exec(`insert into public.vertice_institution_security values ('${IES}', true)`);
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_sec_requests($1)`, [IES], 'aal1'), /Sem permissão/);
  // Tabelas fechadas ao cliente.
  await assert.rejects(as(db, GESTOR, `select * from vertice_secretaria.requests`), /permission denied/);
  // Balcão não abre para aluno de outra instituição.
  await assert.rejects(as(db, OPER, `select public.vertice_gestao_sec_request_open($1,$2,'declaracao_matricula','Pedido de balcão')`, [IES, B1]), /não encontrado/);
});

test('fluxo: balcão, análise, complemento, resposta do aluno e decisão com justificativa', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  assert.equal((await one(db, OPER, `select public.vertice_gestao_sec_overview($1)`, [IES])).state, 'sem_protocolos');
  const r1 = await one(db, OPER, `select public.vertice_gestao_sec_request_open($1,$2,'trancamento','Trancamento por mudança de cidade')`, [IES, A1]);
  const year = new Date().getFullYear();
  assert.match(r1.number, new RegExp(`^(${year}|${year + 1}|${year - 1})/000001$`));
  const expectedDue = iso((await db.query(`select vertice_private.sec_add_business_days((now() at time zone 'America/Sao_Paulo')::date, 10) d`)).rows[0].d);
  assert.equal(r1.dueDate, expectedDue); assert.equal(r1.slaDays, 10);
  const r2 = await one(db, OPER, `select public.vertice_gestao_sec_request_open($1,$2,'declaracao_matricula','Declaração para estágio')`, [IES, A2]);
  assert.match(r2.number, /\/000002$/);

  const tr = (req, to, ni, ns) => as(db, OPER, `select public.vertice_gestao_sec_request_transition($1,$2,$3,$4,$5)`, [IES, req, to, ni ?? null, ns ?? null]);
  await assert.rejects(tr(r1.id, 'deferido'), /não permitida \(aberto → deferido\)/);
  await tr(r1.id, 'em_analise', 'Conferir débitos');
  await assert.rejects(tr(r1.id, 'atendido'), /não permitida/); // trancamento é decisão
  await assert.rejects(tr(r1.id, 'pendente_aluno'), /o que falta/);
  await tr(r1.id, 'pendente_aluno', null, 'Anexe o comprovante de residência atualizado.');
  // Aluno responde e volta para análise.
  await svc(db, `select public.vertice_student_portal_request_action($1,$2,$3,'responder','Comprovante entregue na secretaria')`, [IES, A1, r1.id]);
  await assert.rejects(tr(r1.id, 'indeferido', null, 'curto'), /justificativa/);
  await tr(r1.id, 'deferido', null, 'Trancamento deferido para 2027.1.');
  await assert.rejects(tr(r1.id, 'cancelado', null, 'Tentativa após encerramento'), /não permitida/);

  const d = await one(db, OPER, `select public.vertice_gestao_sec_request($1,$2)`, [IES, r1.id]);
  assert.equal(d.status, 'deferido'); assert.ok(d.closedAt); assert.equal(d.assignedEmail, 'operador@exemplo.edu.br');
  assert.deepEqual(d.events.map((e) => e.kind + ':' + (e.toStatus ?? '')),
    ['aberto:aberto', 'status:em_analise', 'status:pendente_aluno', 'resposta_aluno:em_analise', 'status:deferido']);
  // A situação acadêmica do cadastro não é alterada pelo deferimento.
  assert.equal((await db.query(`select academic_status s from public.vertice_student_registry where id=$1`, [A1])).rows[0].s, 'active');

  // Atendimento fecha em atendido.
  await tr(r2.id, 'em_analise'); await tr(r2.id, 'atendido', 'Emitida e entregue');
  // Atraso e indicadores.
  const r3 = await one(db, OPER, `select public.vertice_gestao_sec_request_open($1,$2,'revisao_nota','Revisão da prova de Civil I')`, [IES, A2]);
  await db.exec(`update vertice_secretaria.requests set due_date = current_date - 3 where id = '${r3.id}'`);
  const late = await one(db, OPER, `select public.vertice_gestao_sec_requests($1,'abertos',true)`, [IES]);
  assert.equal(late.length, 1); assert.equal(late[0].daysOverdue, 3); assert.equal(late[0].typeLabel, 'Revisão de nota ou de prova');
  assert.equal((await one(db, OPER, `select public.vertice_gestao_sec_requests($1,'todos',false,'d002')`, [IES])).length, 2);
  const ov = await one(db, OPER, `select public.vertice_gestao_sec_overview($1)`, [IES]);
  assert.equal(ov.state, 'ok');
  assert.deepEqual(ov.totals, { open: 1, overdue: 1, waitingStudent: 0, unassigned: 1, closed180: 2 });
  assert.equal(Number(ov.withinSlaPct), 100);
  const audit = (await db.query(`select count(*)::int n from vertice_secretaria.audit where institution_id=$1`, [IES])).rows[0].n;
  assert.ok(audit >= 8, String(audit));
});

test('Área do Estudante: só os próprios protocolos, sem anotação interna; limites de abertura; só service_role', async (t) => {
  const db = await setup(t);
  await as(db, GESTOR, `select public.vertice_gestao_sec_staff_set($1,$2,'operador')`, [IES, OPER]);
  await as(db, GESTOR, `select public.vertice_gestao_sec_type_save($1,'trancamento',10,false,true)`, [IES]);
  await as(db, GESTOR, `select public.vertice_gestao_sec_type_save($1,'outro',10,true,false)`, [IES]);
  await assert.rejects(as(db, GESTOR, `select public.vertice_gestao_sec_type_save($1,'trancamento',90,true,true)`, [IES]), /1 e 60/);

  const view0 = await svc(db, `select public.vertice_student_portal_requests($1,$2)`, [IES, A1]);
  const codes = view0.types.map((x) => x.code);
  assert.ok(!codes.includes('trancamento') && !codes.includes('outro') && codes.includes('declaracao_matricula'));
  await assert.rejects(svc(db, `select public.vertice_student_portal_request_open($1,$2,'trancamento','Quero trancar o curso')`, [IES, A1]), /indisponível/);
  await assert.rejects(svc(db, `select public.vertice_student_portal_request_open($1,$2,'declaracao_matricula','curto')`, [IES, A1]), /10 caracteres/);
  const r = await svc(db, `select public.vertice_student_portal_request_open($1,$2,'revisao_nota','Revisão da prova de Penal I')`, [IES, A1]);
  await assert.rejects(svc(db, `select public.vertice_student_portal_request_open($1,$2,'revisao_nota','Outra revisão da mesma prova')`, [IES, A1]), /em andamento/);
  // Aluno de outra instituição não abre nesta.
  await assert.rejects(svc(db, `select public.vertice_student_portal_request_open($1,$2,'declaracao_matricula','Declaração para estágio')`, [IES, B1]), /não encontrado/);

  await as(db, OPER, `select public.vertice_gestao_sec_request_transition($1,$2,'em_analise','NOTA INTERNA SIGILOSA',null)`, [IES, r.id]);
  await as(db, OPER, `select public.vertice_gestao_sec_request_comment($1,$2,'Outra anotação interna reservada')`, [IES, r.id]);
  await as(db, OPER, `select public.vertice_gestao_sec_request_transition($1,$2,'indeferido',null,'Prazo de revisão encerrado em 10/12.')`, [IES, r.id]);
  const v = await svc(db, `select public.vertice_student_portal_requests($1,$2)`, [IES, A1]);
  assert.equal(v.requests.length, 1); assert.equal(v.requests[0].status, 'indeferido');
  assert.deepEqual(v.requests[0].events.map((e) => e.toStatus), ['aberto', 'em_analise', 'indeferido']);
  const txt = JSON.stringify(v);
  for (const hidden of ['NOTA INTERNA', 'anotação interna', 'operador@', OPER]) assert.ok(!txt.includes(hidden), hidden);
  assert.ok(txt.includes('Prazo de revisão encerrado'));
  assert.equal((await svc(db, `select public.vertice_student_portal_requests($1,$2)`, [IES, A2])).requests.length, 0);
  assert.equal((await svc(db, `select public.vertice_student_portal_requests($1,$2)`, [IES_B, A1])).requests.length, 0);

  // Cancelamento pelo aluno só antes da análise; ação em protocolo alheio é recusada.
  const c = await svc(db, `select public.vertice_student_portal_request_open($1,$2,'declaracao_matricula','Declaração para o banco')`, [IES, A1]);
  await assert.rejects(svc(db, `select public.vertice_student_portal_request_action($1,$2,$3,'cancelar','Não preciso mais')`, [IES, A2, c.id]), /não encontrado/);
  await svc(db, `select public.vertice_student_portal_request_action($1,$2,$3,'cancelar','Não preciso mais')`, [IES, A1, c.id]);
  await assert.rejects(svc(db, `select public.vertice_student_portal_request_action($1,$2,$3,'responder','Resposta fora de hora')`, [IES, A1, c.id]), /não aguarda/);

  // Limite de 5 em 24 horas.
  for (const code of ['declaracao_frequencia', 'historico_parcial', 'conteudo_programatico']) {
    await svc(db, `select public.vertice_student_portal_request_open($1,$2,$3,'Pedido sintético de teste')`, [IES, A1, code]);
  }
  await assert.rejects(svc(db, `select public.vertice_student_portal_request_open($1,$2,'segunda_chamada','Pedido sintético de teste')`, [IES, A1]), /Limite de 5/);

  // Chamado por usuário autenticado: negado.
  await assert.rejects(as(db, GESTOR, `select public.vertice_student_portal_requests($1,$2)`, [IES, A1]), /permission denied/);
  await assert.rejects(as(db, GESTOR, `select public.vertice_student_portal_request_open($1,$2,'outro','Tentativa pelo cliente')`, [IES, A1]), /permission denied/);
});
