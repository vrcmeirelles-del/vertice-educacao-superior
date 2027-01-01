import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

// Contrato do registro de matrículas de aprendizagem (operação import_roster
// da ponte vertice-learning-bridge). As migrações são aplicadas verbatim,
// com a configuração padrão do PostgreSQL — nenhuma acomodação.
// CPFs sintéticos de exemplo (dígitos verificadores válidos), sem titular real.
const INST = '11111111-1111-4111-8111-111111111111';
const COURSE = '22222222-2222-4222-8222-222222222222';
const KEY = 'roster-contract-synthetic-key-0123456789';
const CPF1 = '11144477735', CPF2 = '52998224725';
// Mesmo cálculo da ponte (tokenFor): HMAC-SHA256 da chave de identidade.
const tokenFor = (cpf) => createHmac('sha256', KEY).update(`fo-vertice:v1:${INST}:${cpf}`).digest('hex');
const T1 = tokenFor(CPF1), T2 = tokenFor(CPF2);
// Payload exatamente no formato que a tela envia à ponte e a ponte repassa à RPC.
const payload = (label) => JSON.stringify([
  { studentToken: T1, courseId: COURSE, enrollmentRef: '2026001', sourceLabel: label },
  { studentToken: T2, courseId: COURSE, enrollmentRef: '2026002', sourceLabel: label },
]);

async function bench(t) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  const mig = (p) => readFile(new URL(p, import.meta.url), 'utf8');
  await db.exec(await readFile(new URL('./fixture.sql', import.meta.url), 'utf8'));
  await db.exec(await mig('../../../supabase/migrations/20261107214914_learning_connected_cpf_bridge.sql'));
  await db.exec(await mig('../../../supabase/migrations/20261107215054_learning_bridge_rpc.sql'));
  await db.exec(await mig('../../../supabase/migrations/20261119085509_sapiens_signals_roster.sql'));
  await db.query('insert into public.vertice_institutions values($1,$2)', [INST, 'IES Sintética']);
  await db.query('insert into public.vertice_courses values($1,$2,$3)', [COURSE, INST, 'Direito']);
  return db;
}
const asRole = async (db, role, fn) => {
  await db.exec(`set role ${role}`);
  try { return await fn(); } finally { await db.exec('reset role'); }
};
const accept = (db, rows) => asRole(db, 'service_role',
  () => db.query('select public.vertice_bridge_accept_roster($1,$2::jsonb) as result', [INST, rows]));

test('accept_roster grava a relação token × matrícula × curso, sem nenhum CPF', async (t) => {
  const db = await bench(t);
  const r = await accept(db, payload('Planilha alunos.csv'));
  assert.equal(r.rows[0].result.accepted, 2);
  const rows = (await db.query(
    'select enrollment_ref, source_label, active from vertice_private.learning_students order by enrollment_ref')).rows;
  assert.deepEqual(rows.map(x => x.enrollment_ref), ['2026001', '2026002']);
  assert.ok(rows.every(x => x.active === true && x.source_label === 'Planilha alunos.csv'));
  const serialized = JSON.stringify((await db.query('select * from vertice_private.learning_students')).rows);
  assert.equal(serialized.includes(CPF1), false);
  assert.equal(serialized.includes(CPF2), false);
});

test('reimportar a mesma relação é idempotente: atualiza a fonte conferida, sem duplicar', async (t) => {
  const db = await bench(t);
  await accept(db, payload('Planilha alunos.csv'));
  const r = await accept(db, payload('Planilha alunos-v2.csv'));
  assert.equal(r.rows[0].result.accepted, 2);
  const rows = (await db.query('select source_label from vertice_private.learning_students')).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows.every(x => x.source_label === 'Planilha alunos-v2.csv'));
});

test('a tradução dos Sinais devolve matrícula e curso a partir do token', async (t) => {
  const db = await bench(t);
  await accept(db, payload('Planilha alunos.csv'));
  const r = await asRole(db, 'service_role',
    () => db.query('select * from public.vertice_sapiens_signal_roster($1,$2::text[]) order by enrollment_ref', [INST, [T1, T2]]));
  assert.deepEqual(r.rows.map(x => [x.enrollment_ref, x.course_name]), [['2026001', 'Direito'], ['2026002', 'Direito']]);
});

test('a sincronização encontra os candidatos na relação importada', async (t) => {
  const db = await bench(t);
  await accept(db, payload('Planilha alunos.csv'));
  const r = await asRole(db, 'service_role',
    () => db.query('select public.vertice_bridge_candidates($1,$2::jsonb) as result', [INST, JSON.stringify([T1, T2])]));
  assert.equal(r.rows[0].result.length, 2);
  assert.ok(r.rows[0].result.every(x => x.courseId === COURSE));
});

test('lotes inválidos são recusados por inteiro', async (t) => {
  const db = await bench(t);
  await assert.rejects(() => accept(db, JSON.stringify([
    { studentToken: 'nao-e-token', courseId: COURSE, enrollmentRef: '2026001', sourceLabel: 'Planilha alunos.csv' }])), /Invalid token/);
  await assert.rejects(() => accept(db, JSON.stringify([
    { studentToken: T1, courseId: COURSE, enrollmentRef: '', sourceLabel: 'Planilha alunos.csv' }])), /Missing verified roster provenance/);
  const big = JSON.stringify(Array.from({ length: 201 }, (_, i) => (
    { studentToken: T1, courseId: COURSE, enrollmentRef: '2026' + i, sourceLabel: 'Planilha alunos.csv' })));
  await assert.rejects(() => accept(db, big), /Invalid roster batch size/);
  const n = (await db.query('select count(*)::int as n from vertice_private.learning_students')).rows[0].n;
  assert.equal(n, 0);
});

test('só o serviço da ponte executa e lê a relação; navegador não alcança a tabela', async (t) => {
  const db = await bench(t);
  await accept(db, payload('Planilha alunos.csv'));
  await assert.rejects(() => asRole(db, 'anon',
    () => db.query('select public.vertice_bridge_accept_roster($1,$2::jsonb)', [INST, payload('Planilha alunos.csv')])), /permission denied/);
  await assert.rejects(() => asRole(db, 'authenticated',
    () => db.query('select * from public.vertice_sapiens_signal_roster($1,$2::text[])', [INST, [T1]])), /permission denied/);
  await assert.rejects(() => asRole(db, 'authenticated',
    () => db.query('select * from vertice_private.learning_students')), /permission denied/);
});
