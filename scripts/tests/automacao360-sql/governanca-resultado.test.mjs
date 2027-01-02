// Exclusão na Governança, vínculos e Resultado por Curso (migração 20270102150000) em PGlite. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), MASTER = id(1), GESTOR = id(2), EQUIPE = id(3), GESTOR_B = id(4), DELIB = id(301), ANTIGA = id(302);
const NAME = '20270102150000_governanca_exclusao_vinculos_resultado_curso.sql';
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const migration = () => read('../../../supabase/migrations/' + NAME).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + NAME));
const TABLES = ['governance_bodies', 'governance_members', 'governance_meetings', 'governance_minutes', 'governance_deliberations'];

async function setup(t, links = '') {
  const db = new PGlite(); await db.waitReady; t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema vertice_private;
    grant usage on schema auth, vertice_private, public to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
    create table public.vertice_institutions(id uuid primary key);
    create table public.vertice_memberships(user_id uuid, institution_id uuid, role text);
    create table public.vertice_admins(user_id uuid);
    create function vertice_private.is_master() returns boolean language sql stable security definer as $$ select exists(select 1 from public.vertice_admins where user_id = auth.uid()) $$;
    create function vertice_private.can_read_institution(target uuid) returns boolean language sql stable security definer as $$
      select vertice_private.is_master() or exists(select 1 from public.vertice_memberships where user_id = auth.uid() and institution_id = target) $$;
    create table public.vertice_governance_deliberations(id uuid primary key);
    ${TABLES.map((n) => `create table public.${n}(id uuid primary key default gen_random_uuid(), institution_id uuid not null);
      alter table public.${n} enable row level security; grant select, insert, update, delete on public.${n} to authenticated;
      create policy ${n}_select on public.${n} for select using (vertice_private.can_read_institution(institution_id));
      create policy ${n}_delete on public.${n} for delete using (vertice_private.can_read_institution(institution_id));
      insert into public.${n}(id, institution_id) values ('${DELIB}', '${IES}');`).join('\n')}
    create table public.vertice_governance_links(id uuid primary key default gen_random_uuid(), institution_id uuid, deliberation_id uuid not null,
      constraint vertice_governance_links_deliberation_id_fkey foreign key (deliberation_id) references public.vertice_governance_deliberations(id) on delete cascade);
    insert into auth.users values ('${MASTER}'),('${GESTOR}'),('${EQUIPE}'),('${GESTOR_B}');
    insert into public.vertice_institutions values ('${IES}'),('${IES_B}');
    insert into public.vertice_admins values ('${MASTER}');
    insert into public.vertice_memberships values ('${GESTOR}','${IES}','gestor'),('${EQUIPE}','${IES}','equipe'),('${GESTOR_B}','${IES_B}','gestor');
    insert into public.vertice_governance_deliberations values ('${ANTIGA}'); ${links}`);
  return db;
}
const as = async (db, uid, sql) => {
  await db.exec(`select set_config('t.uid', '${uid}', false); set role authenticated;`);
  try { return await db.query(sql); } finally { await db.exec('reset role;'); }
};

test('exclusão na Governança exige gestor da própria instituição ou Master', async (t) => {
  const db = await setup(t); await db.exec(await migration());
  for (const n of TABLES) {
    const del = `delete from public.${n} where id = '${DELIB}' returning id`;
    assert.equal((await as(db, EQUIPE, del)).rows.length, 0, n);
    assert.equal((await as(db, GESTOR_B, del)).rows.length, 0, n);
    assert.equal((await as(db, EQUIPE, `select id from public.${n}`)).rows.length, 1, 'a leitura não muda');
    assert.equal((await as(db, n === 'governance_bodies' ? MASTER : GESTOR, del)).rows.length, 1, n);
  }
});

test('vínculo passa a apontar para a deliberação registrada pela tela', async (t) => {
  const db = await setup(t);
  const ins = (d) => db.query(`insert into public.vertice_governance_links(institution_id, deliberation_id) values ('${IES}', '${d}')`);
  await assert.rejects(ins(DELIB));
  await db.exec(await migration());
  await ins(DELIB);
  await assert.rejects(ins(ANTIGA));
});

test('migração para se já houver vínculo gravado', async (t) => {
  const db = await setup(t, `insert into public.vertice_governance_links(institution_id, deliberation_id) values ('${IES}', '${ANTIGA}');`);
  await assert.rejects(db.exec(await migration()), /há vínculos gravados/);
});

test('Resultado por Curso: gestor e Master gravam, os demais não leem; a revisão evita sobrescrita', async (t) => {
  const db = await setup(t); await db.exec(await migration());
  const ins = `insert into public.vertice_course_results(institution_id, data, scenarios, revision) values ('${IES}', '{"pessoal":[{}]}', '[]', 1) returning updated_by`;
  await assert.rejects(as(db, EQUIPE, ins));
  await assert.rejects(as(db, GESTOR_B, ins));
  assert.equal((await as(db, GESTOR, ins)).rows[0].updated_by, GESTOR);
  assert.equal((await as(db, EQUIPE, 'select * from public.vertice_course_results')).rows.length, 0);
  assert.equal((await as(db, GESTOR_B, 'select * from public.vertice_course_results')).rows.length, 0);
  const upd = `update public.vertice_course_results set revision = 2 where institution_id = '${IES}' and revision = 1 returning updated_by`;
  assert.equal((await as(db, MASTER, upd)).rows[0].updated_by, MASTER);
  assert.equal((await as(db, GESTOR, upd)).rows.length, 0);
  await assert.rejects(as(db, GESTOR, 'delete from public.vertice_course_results'));
});
