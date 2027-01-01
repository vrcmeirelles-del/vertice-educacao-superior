// Modo de operação e sistema de origem por instituição (migração 20270101160000) em PGlite. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), MASTER = id(1), GESTOR = id(2), GESTOR_B = id(7);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));

const NATIVE = `
CREATE OR REPLACE FUNCTION vertice_private.can_read_institution(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT vertice_private.is_master() OR exists(SELECT 1 FROM public.vertice_memberships WHERE user_id = (SELECT auth.uid()) AND institution_id = target);
$function$;
CREATE TABLE public.vertice_eorbit_institution_map(eorbit_instituicao_id uuid, institution_id uuid, mapped_at timestamptz);
CREATE TABLE vertice_private.vertice_student_transcripts(id uuid PRIMARY KEY, institution_id uuid);`;

async function setup(t) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  await db.exec(NATIVE);
  const m = await readMigration('20270101160000_modo_operacao_instituicao.sql');
  await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('commit;')));
  await db.exec(`
    GRANT USAGE ON SCHEMA public, vertice_private TO authenticated;
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${GESTOR_B}','${IES_B}','gestor');
    INSERT INTO public.vertice_eorbit_institution_map VALUES ('${id(900)}','${IES}',now());
    INSERT INTO vertice_private.vertice_student_transcripts VALUES ('${id(801)}','${IES}'),('${id(802)}','${IES}');`);
  return db;
}
async function as(db, sub, sql, params = [], { aal = 'aal2', role = 'authenticated' } = {}) {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role',$3,false)`, [sub ?? '', aal ?? '', role]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const get = (db, user, ies = IES, opts) => as(db, user, 'select public.vertice_institution_operating_mode_get($1) r', [ies], opts).then((x) => x.rows[0].r);
const set = (db, user, mode, src, label, note, opts, ies = IES) =>
  as(db, user, 'select public.vertice_institution_operating_mode_set($1,$2,$3,$4,$5) r', [ies, mode, src, label, note], opts).then((x) => x.rows[0].r);

test('sem decisão: apoio, origem não informada, evidência do e-ORBIT sem inferir a origem', async (t) => {
  const db = await setup(t);
  const r = await get(db, GESTOR);
  assert.deepEqual([r.operatingMode, r.sourceSystem, r.decided, r.canEdit], ['apoio', null, false, false]);
  assert.deepEqual(r.evidence, { eorbitMapped: true, eorbitTranscripts: 2 });
  assert.deepEqual(r.history, [], 'gestor não lê o histórico');
  const b = await get(db, MASTER, IES_B);
  assert.deepEqual([b.evidence.eorbitMapped, b.evidence.eorbitTranscripts, b.canEdit], [false, 0, true]);
});

test('Master decide com justificativa; histórico guarda o anterior e nada é apagado', async (t) => {
  const db = await setup(t);
  let r = await set(db, MASTER, 'apoio', 'eorbit', null, 'Contrato 2027: IES mantém o e-ORBIT como sistema oficial.');
  assert.deepEqual([r.operatingMode, r.sourceSystem, r.decided], ['apoio', 'eorbit', true]);
  r = await set(db, MASTER, 'oficial', null, null, 'IES migrou a secretaria para a Vértice em 2027/2.');
  assert.deepEqual([r.operatingMode, r.sourceSystem], ['oficial', null]);
  r = await set(db, MASTER, 'apoio', 'outro', '  Lyceum ', 'Retorno ao sistema anterior por decisão da reitoria.');
  assert.deepEqual([r.sourceSystem, r.sourceSystemLabel], ['outro', 'Lyceum']);
  assert.equal(r.history.length, 3);
  assert.deepEqual([r.history[0].previousMode, r.history[0].previousSourceSystem], ['oficial', null]);
  assert.deepEqual([r.history[2].previousMode, r.history[2].previousSourceSystem], [null, null], 'primeira decisão não tem anterior');
  const official = await db.query(`select vertice_private.institution_is_official('${IES}') a, vertice_private.institution_is_official('${IES_B}') b`);
  assert.deepEqual(official.rows[0], { a: false, b: false });
});

test('recusas: gestor, outra IES, sem MFA, anônimo, valores inválidos, sem justificativa e decisão repetida', async (t) => {
  const db = await setup(t);
  const note = 'Justificativa suficiente.';
  await assert.rejects(set(db, GESTOR, 'apoio', 'eorbit', null, note), /Somente o Master/);
  await assert.rejects(set(db, MASTER, 'apoio', 'eorbit', null, note, { aal: 'aal1' }), /Somente o Master/);
  await assert.rejects(set(db, null, 'apoio', 'eorbit', null, note), /Somente o Master/);
  await assert.rejects(get(db, GESTOR_B), /Sem acesso/);
  await assert.rejects(get(db, null, IES, { role: 'anon', aal: null }), /permission denied|Sem acesso/);
  await assert.rejects(set(db, MASTER, 'hibrido', 'eorbit', null, note), /apoio ou oficial/);
  await assert.rejects(set(db, MASTER, 'apoio', 'sapiens', null, note), /e-ORBIT ou outro/);
  await assert.rejects(set(db, MASTER, 'apoio', 'outro', ' ', note), /nome do sistema/);
  await assert.rejects(set(db, MASTER, 'apoio', null, null, note), /modo apoio, informe/);
  await assert.rejects(set(db, MASTER, 'apoio', 'eorbit', null, 'curta'), /justificativa/);
  await set(db, MASTER, 'apoio', 'eorbit', 'ignorado', note);
  assert.equal((await get(db, MASTER)).sourceSystemLabel, null, 'nome só vale para "outro"');
  await assert.rejects(set(db, MASTER, 'apoio', 'eorbit', null, note), /Nada mudou/);
});

test('escrita direta e leitura do histórico fora das funções são bloqueadas', async (t) => {
  const db = await setup(t);
  await db.exec('GRANT SELECT, UPDATE ON public.vertice_institutions TO authenticated');
  await assert.rejects(as(db, MASTER, `select * from vertice_private.institution_operating_mode_history`), /permission denied/);
  await assert.rejects(as(db, MASTER, `select vertice_private.institution_is_official('${IES}')`), /permission denied/);
  await assert.rejects(db.query(`update public.vertice_institutions set operating_mode='misto' where id='${IES}'`), /operating_mode_check/);
  await assert.rejects(db.query(`update public.vertice_institutions set source_system='outro' where id='${IES}'`), /source_system_label_check/);
});
