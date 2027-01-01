// Homologação da migração candidata da Automação 360° em PGlite (PostgreSQL 17), dados sintéticos.
// Cobre: catálogo, RBAC nativo com MFA, isolamento IES/curso, aprovação independente, CAS,
// imutabilidade, execução sombra com o motor real, fila operacional, 5W2H, painel e reversão.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { RULES } from '../../../supabase/functions/_shared/automacao360/catalog.mjs';
import { SOURCE_MAP } from '../../../supabase/functions/_shared/automacao360/source-map.mjs';
import { shadowRun } from '../../../supabase/functions/_shared/automacao360/native-integration.mjs';
import { prepareShadowReceipt } from '../../../supabase/functions/_shared/automacao360/persistence.mjs';
import { evaluate } from '../../../supabase/functions/_shared/automacao360/engine.mjs';
import { runAll, runConfig } from '../../../supabase/functions/_shared/automacao360/executor.mjs';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// UNITOP e UNICALDAS sintéticas (identificadores fictícios), mais um curso de cada.
const UNITOP = id(101), UNICALDAS = id(102), DIR_TOP = id(201), DIR_CAL = id(202);
const MASTER = id(1), GESTOR_TOP = id(2), GESTOR2_TOP = id(3), COORD_TOP = id(4), LEITOR_TOP = id(5), EQUIPE_TOP = id(6), GESTOR_CAL = id(7);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
// Migração ainda não aplicada fica em migrations_nao_aplicadas; depois de aplicada, em migrations.
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));

async function setup(t) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  await db.exec('ALTER TABLE public.vertice_goals ADD COLUMN IF NOT EXISTS frequency text'); // a governança acrescenta a sua
  const staff = await read('../../../supabase/migrations/20261122170000_course_staff_functions.sql');
  const s = staff.indexOf('create function vertice_private.course_function(');
  await db.exec(staff.slice(s, staff.indexOf('$$;', s) + 3));
  await db.exec(await read('../../../supabase/migrations/20261124210000_automacao360_nucleo.sql'));
  await db.exec(await read('../../../supabase/migrations/20261124210001_automacao360_catalogo.sql'));
  await db.exec(await read('../../../supabase/migrations/20261125090000_automacao360_executor.sql'));
  await db.exec(await read('../../../supabase/migrations/20261125100000_automacao360_fontes_academica_estrategica.sql'));
  await db.exec(await read('../../../supabase/migrations/20261125110000_automacao360_fontes_pedagogicas.sql'));
  await db.exec(await read('../../../supabase/migrations/20261125120000_automacao360_indices.sql'));
  await db.exec(await readMigration('20261125170000_automacao360_fontes_instrumentos.sql'));
  await db.exec(await readMigration('20261125200000_automacao360_meta_sem_medicao.sql'));
  await db.exec(await readMigration('20261125220000_automacao360_ciclo_operacional.sql'));
  // 20261230120000: o leitor acadêmico depende dos certificados (testado em certificados.test.mjs); aqui só o
  // estado da fonte no catálogo, para o catálogo do banco seguir igual a source-map.mjs.
  { const m = await readMigration('20261230120000_automacao360_certificados_pendentes.sql'); await db.exec(m.slice(m.indexOf('update vertice_automation.rules'))); }
  // 20270101100000: captação pelo Matrícula 360°. Tabelas do vínculo e dos instantâneos como em 20261203120000;
  // a rotina agendada (pg_cron) fica de fora do PGlite.
  await db.exec(`ALTER TABLE public.vertice_institutions ADD COLUMN IF NOT EXISTS status text DEFAULT 'ativa';
    CREATE TABLE vertice_private.m360_links(institution_id uuid PRIMARY KEY);
    CREATE TABLE public.vertice_m360_snapshots(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, fetched_at timestamptz NOT NULL DEFAULT now(), fetched_by uuid, payload jsonb NOT NULL);`);
  { const m = await readMigration('20270101100000_automacao360_captacao_m360.sql'); await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.indexOf('select cron.unschedule(jobid)'))); }
  // 20270101120000: enade.gap lê a matriz do exame validada (Avalia 360°). Tabelas mínimas como em 20261122130000,
  // e a chave de competência como em 20261121194400.
  await db.exec(`CREATE TABLE public.vertice_avalia_exam_matrices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, course_id uuid NOT NULL,
      exam text NOT NULL, edition text NOT NULL, areas jsonb NOT NULL, status text NOT NULL DEFAULT 'draft', validated_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.vertice_avalia_applications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, course_id uuid NOT NULL, draft_id uuid NOT NULL, revision int NOT NULL, status text NOT NULL);
    CREATE TABLE public.vertice_avalia_draft_revisions(draft_id uuid NOT NULL, revision int NOT NULL, snapshot jsonb NOT NULL, PRIMARY KEY(draft_id, revision));
    CREATE TABLE public.vertice_avalia_item_scores(application_id uuid NOT NULL, question_id text NOT NULL, outcome text NOT NULL);`);
  { const m = await read('../../../supabase/migrations/20261121194400_avalia360_curriculum_import.sql'); const s = m.indexOf('create or replace function vertice_private.avalia_competency_key'); await db.exec(m.slice(s, m.indexOf('$$;', s) + 3)); }
  { const m = await readMigration('20270101120000_automacao360_enade_matriz.sql'); await db.exec(m.slice(m.indexOf('\nbegin;') + 7)); }
  // 20270101200000: finance.overdue e finance.arrears passam a ler o Financeiro do aluno (testado em financeiro-sapiens.test.mjs);
  // aqui só o estado da fonte no catálogo, para seguir igual a source-map.mjs.
  { const m = await readMigration('20270101200000_gestao_financeiro_sapiens.sql'); const s = m.indexOf("update vertice_automation.rules set source_status = 'identificada' where id in ('finance.overdue'"); await db.exec(m.slice(s, m.indexOf(';', s) + 1)); }
  await db.exec(`
    INSERT INTO public.vertice_institutions VALUES ('${UNITOP}','UNITOP sintética','superior'),('${UNICALDAS}','UNICALDAS sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR_TOP}','${UNITOP}','Direito','DIR'),('${DIR_CAL}','${UNICALDAS}','Direito','DIR');
    INSERT INTO public.vertice_admins VALUES ('${MASTER}');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR_TOP}','${UNITOP}','gestor'),('${GESTOR2_TOP}','${UNITOP}','gestor'),('${COORD_TOP}','${UNITOP}','equipe'),
      ('${LEITOR_TOP}','${UNITOP}','leitor'),('${EQUIPE_TOP}','${UNITOP}','equipe'),('${GESTOR_CAL}','${UNICALDAS}','gestor');
    INSERT INTO public.vertice_course_staff_functions VALUES ('${UNITOP}','${DIR_TOP}','${COORD_TOP}','coordenador',true);
    INSERT INTO public.vertice_goals(id,institution_id,course_id,title) VALUES ('${id(301)}','${UNITOP}','${DIR_TOP}','Meta PPC'),('${id(302)}','${UNICALDAS}',null,'Meta UNICALDAS');
    INSERT INTO public.vertice_repository_requests(id,institution_id,course_id,title,due_date,not_applicable) VALUES
      ('${id(401)}','${UNITOP}','${DIR_TOP}','PPC vigente', current_date - 3, false),
      ('${id(402)}','${UNITOP}','${DIR_TOP}','Ata NDE', current_date + 2, false),
      ('${id(403)}','${UNITOP}','${DIR_TOP}','Regulamento', current_date - 10, false),
      ('${id(404)}','${UNITOP}','${DIR_TOP}','Sem prazo', null, false),
      ('${id(405)}','${UNITOP}','${DIR_TOP}','Não se aplica', current_date - 5, true),
      ('${id(406)}','${UNICALDAS}','${DIR_CAL}','Outra IES', current_date - 1, false);
    INSERT INTO public.vertice_repository_files(institution_id,request_id,status) VALUES ('${UNITOP}','${id(403)}','validado'),('${UNITOP}','${id(402)}','enviado');
  `);
  return db;
}

// Executa como um papel do Supabase com claims de JWT simuladas.
async function as(db, sub, sql, params = [], { aal = 'aal2', role = 'authenticated' } = {}) {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role',$3,false)`, [sub ?? '', aal ?? '', role]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const propose = (db, user, inst, course, rules, { enabled = true, mode = 'shadow', expected = 0, aal } = {}) =>
  as(db, user, 'select public.vertice_automation_propose_config($1,$2,$3,$4,$5,24,$6,$7) as id', [inst, course, rules, enabled, mode, expected, 'Configuração de teste'], { aal });
const approve = (db, user, cfg, opts) => as(db, user, 'select public.vertice_automation_approve_config($1,$2)', [cfg, 'Aprovação de teste'], opts);
// Homologação da fonte (Master com MFA): sem ela, o modo operacional não abre alerta.
const validate = (db, rules = ['repo.overdue', 'repo.due']) => Promise.all(rules.map((x) => as(db, MASTER, 'select public.vertice_automation_validate_source($1,true,$2)', [x, 'Fonte conferida em modo sombra'])));
const configured = async (db, opts = {}) => {
  const cfg = (await propose(db, opts.by ?? COORD_TOP, UNITOP, DIR_TOP, ['repo.overdue', 'repo.due'], opts)).rows[0].id;
  await approve(db, opts.approver ?? GESTOR_TOP, cfg);
  return cfg;
};

// Executor do servidor: fonte autorizada -> motor -> recibo -> gravação (service_role).
async function execute(db, { revision = 1, ruleIds = ['repo.overdue', 'repo.due'], runId = randomUUID() } = {}) {
  const scope = { institutionId: UNITOP, courseId: DIR_TOP };
  const source = (await as(db, null, 'select public.vertice_automation_source_documentary($1,$2) s', [UNITOP, DIR_TOP], { role: 'service_role', aal: null })).rows[0].s;
  const asOf = new Date().toISOString();
  const config = { ...scope, enabled: true, approved: true, revision, ruleIds, maxAgeHours: 24 };
  const actor = { ...scope, id: id(999), mfa: true, permissions: ['read'] };
  const result = await shadowRun({ scope, actor, config, asOf, timeZone: 'America/Sao_Paulo', adapters: { documentary: async () => source } });
  const receipt = prepareShadowReceipt({ scope, config, result, runId, asOf });
  const ack = (await as(db, null, 'select public.vertice_automation_record_run($1) r', [receipt], { role: 'service_role', aal: null })).rows[0].r;
  return { source, result, receipt, ack };
}

test('catálogo do banco é idêntico ao catálogo versionado e nenhuma regra nasce validada', async (t) => {
  const db = await setup(t);
  const rows = (await db.query('select id, version, priority, source_status from vertice_automation.rules order by id')).rows;
  assert.equal(rows.length, RULES.length);
  for (const r of RULES) assert.ok(rows.some((x) => x.id === r.id && x.version === r.version && x.priority === r.priority), r.id);
  assert.equal(rows.filter((r) => r.source_status === 'validada').length, 0);
  // Estado da fonte no banco (seed + migrações posteriores) = source-map.mjs.
  for (const m of SOURCE_MAP) assert.equal(rows.find((x) => x.id === m.id).source_status, m.sourceStatus, m.id);
  const mod = (await db.query("select active, tabs from public.vertice_module_catalog where code = 'GEST_AUTOMACAO360'")).rows[0];
  assert.deepEqual(mod, { active: false, tabs: ['automacao360'] }); // módulo nasce desativado
});

test('estado inicial: tudo inativo, sem execução e sem fila (nada vira zero)', async (t) => {
  const db = await setup(t);
  const d = (await as(db, GESTOR_TOP, 'select public.vertice_automation_dashboard($1,null) d', [UNITOP])).rows[0].d;
  assert.equal(d.config, null); assert.equal(d.lastRun, null); assert.equal(d.pending, null);
  assert.ok(d.rules.every((r) => r.state === 'inactive'));
});

test('MFA obrigatório: gestor sem aal2 não configura nem lê', async (t) => {
  const db = await setup(t);
  await assert.rejects(propose(db, GESTOR_TOP, UNITOP, null, ['repo.due'], { aal: 'aal1' }), /MFA/);
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_dashboard($1,null)', [UNITOP], { aal: 'aal1' }), /MFA/);
});

test('isolamento entre IES: gestor da UNICALDAS não acessa a UNITOP e vice-versa', async (t) => {
  const db = await setup(t);
  await assert.rejects(propose(db, GESTOR_CAL, UNITOP, null, ['repo.due']), /acesso negado/);
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_dashboard($1,null)', [UNICALDAS]), /acesso negado/);
  // Adaptador de fonte é exclusivo do servidor: nem o próprio gestor o executa pelo navegador.
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_source_documentary($1,$2)', [UNITOP, DIR_TOP]), /permission denied/);
});

test('isolamento entre cursos: curso de outra IES é recusado (FK composta corrigida)', async (t) => {
  const db = await setup(t);
  await assert.rejects(propose(db, MASTER, UNITOP, DIR_CAL, ['repo.due']), /acesso negado/);
  await assert.rejects(db.query(`insert into vertice_automation.config_revision(institution_id,course_id,revision,configured_by) values ($1,$2,1,$3)`, [UNITOP, DIR_CAL, MASTER]), /foreign key/);
});

test('papéis nativos: leitor não configura; coordenador só no próprio curso; equipe não aprova', async (t) => {
  const db = await setup(t);
  await assert.rejects(propose(db, LEITOR_TOP, UNITOP, null, ['repo.due']), /acesso negado/);
  await assert.rejects(propose(db, COORD_TOP, UNITOP, null, ['repo.due']), /acesso negado/);
  const cfg = (await propose(db, COORD_TOP, UNITOP, DIR_TOP, ['repo.due'])).rows[0].id;
  await assert.rejects(approve(db, EQUIPE_TOP, cfg), /acesso negado/);
  await assert.rejects(as(db, LEITOR_TOP, 'select public.vertice_automation_dashboard($1,$2)', [UNITOP, DIR_TOP]), /acesso negado/);
  assert.ok((await as(db, LEITOR_TOP, 'select public.vertice_automation_dashboard($1,null) d', [UNITOP])).rows[0].d);
});

test('aprovação independente, revisão superada e concorrência (CAS)', async (t) => {
  const db = await setup(t);
  const first = (await propose(db, GESTOR_TOP, UNITOP, null, ['repo.due'])).rows[0].id;
  await assert.rejects(approve(db, GESTOR_TOP, first), /autoaprovação/);
  await assert.rejects(propose(db, GESTOR2_TOP, UNITOP, null, ['repo.due'], { expected: 0 }), /concorrente/);
  const second = (await propose(db, GESTOR2_TOP, UNITOP, null, ['repo.overdue'], { expected: 1 })).rows[0].id;
  await assert.rejects(approve(db, GESTOR2_TOP, first), /superada/);
  await approve(db, GESTOR_TOP, second);
  await assert.rejects(approve(db, MASTER, second), /já aprovada/);
  await assert.rejects(db.query('update vertice_automation.config_revision set enabled = false where id = $1', [second]), /imutável/);
  await assert.rejects(propose(db, GESTOR_TOP, UNITOP, null, ['repo.due', 'repo.due'], { expected: 2 }), /repetida/);
  await assert.rejects(propose(db, GESTOR_TOP, UNITOP, null, ['nao.existe'], { expected: 2 }), /desconhecida/);
});

test('gravação de execução é exclusiva do servidor e exige revisão vigente aprovada e ativada', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_record_run($1)', [{}]), /permission denied/);
  await assert.rejects(execute(db), /divergente/); // sem configuração aprovada
  const cfg = (await propose(db, COORD_TOP, UNITOP, DIR_TOP, ['repo.overdue', 'repo.due'], { enabled: false })).rows[0].id;
  await approve(db, GESTOR_TOP, cfg);
  await assert.rejects(execute(db), /não aprovada ou desativada/);
});

test('modo sombra ponta a ponta com fonte documental e motor real, sem fila operacional', async (t) => {
  const db = await setup(t);
  await configured(db);
  const { source, result, ack, receipt } = await execute(db);
  assert.equal(source.requests.length, 4); // NSA fora; outra IES fora
  assert.deepEqual(source.requests.map((r) => r.status).sort(), ['open', 'open', 'submitted', 'validated']);
  assert.equal(result.status, 'partial'); // sem prazo vira issue, não zero
  assert.deepEqual(result.alerts.map((a) => a.ruleId).sort(), ['repo.overdue']); // 401 vencido; 402 enviado; 403 validado; 404 sem prazo
  assert.equal(ack.status, 'inserted');
  assert.equal((await db.query('select count(*)::int n from vertice_automation.alert')).rows[0].n, 0);
  const again = (await as(db, null, 'select public.vertice_automation_record_run($1) r', [receipt], { role: 'service_role', aal: null })).rows[0].r;
  assert.equal(again.status, 'existing');
  await assert.rejects(as(db, null, 'select public.vertice_automation_record_run($1)', [{ ...receipt, digest: 'f'.repeat(64) }], { role: 'service_role', aal: null }), /digest diferente/);
  const d = (await as(db, COORD_TOP, 'select public.vertice_automation_dashboard($1,$2) d', [UNITOP, DIR_TOP])).rows[0].d;
  assert.equal(d.lastRun.status, 'partial'); assert.equal(d.lastRun.alerts, 1); assert.equal(d.lastRun.mode, 'shadow');
  assert.equal(d.pending, null);
  assert.equal(d.rules.find((r) => r.id === 'repo.overdue').state, 'blocked'); // fonte ainda não validada
});

test('execução grava somente regras da configuração e no catálogo vigente', async (t) => {
  const db = await setup(t);
  const cfg = (await propose(db, COORD_TOP, UNITOP, DIR_TOP, ['repo.due'])).rows[0].id;
  await approve(db, GESTOR_TOP, cfg);
  const scope = { institutionId: UNITOP, courseId: DIR_TOP };
  const bad = { runId: randomUUID(), ...scope, configRevision: 1, asOf: new Date().toISOString(), status: 'evaluated', sourceCount: 1, unmappedCount: 0, digest: 'a'.repeat(64), alerts: [{ key: 'b'.repeat(64), rule: 'repo.overdue', version: RULES[0].version, priority: 'P0' }] };
  await assert.rejects(as(db, null, 'select public.vertice_automation_record_run($1)', [bad], { role: 'service_role', aal: null }), /fora da configuração/);
  bad.alerts = [{ key: 'b'.repeat(64), rule: 'repo.due', version: 'velha', priority: 'P0' }];
  await assert.rejects(as(db, null, 'select public.vertice_automation_record_run($1)', [bad], { role: 'service_role', aal: null }), /catálogo/);
});

test('trilha, execuções e alertas observados são imutáveis mesmo para o proprietário', async (t) => {
  const db = await setup(t);
  await configured(db);
  await execute(db);
  await assert.rejects(db.query('update vertice_automation.event set reason = $1', ['alterado manualmente']), /imutável/);
  await assert.rejects(db.query('delete from vertice_automation.event'), /imutável/);
  await assert.rejects(db.query('update vertice_automation.run set status = $1', ['evaluated']), /imutável/);
  await assert.rejects(db.query('delete from vertice_automation.run_alert'), /imutável/);
});

test('ciclo operacional: alerta -> revisão -> responsável -> 5W2H rascunho -> execução -> verificação independente', async (t) => {
  const db = await setup(t);
  await validate(db);
  await configured(db, { mode: 'operational' });
  await execute(db);
  const alert = (await db.query('select id, status, revision from vertice_automation.alert')).rows;
  assert.equal(alert.length, 1); assert.equal(alert[0].status, 'pending_review');
  const a = alert[0].id;
  const due = new Date(Date.now() + 7 * 864e5).toISOString();
  const decide = (user, action, rev, extra = {}) => as(db, user, 'select public.vertice_automation_decide($1,$2,$3,$4,$5,$6,$7) r',
    [a, action, rev, extra.reason ?? 'Decisão documentada', extra.owner ?? null, extra.due ?? null, extra.evidence ?? null]);
  await assert.rejects(decide(EQUIPE_TOP, 'approve', 0, { owner: EQUIPE_TOP, due }), /acesso negado/); // equipe não revisa
  await assert.rejects(decide(COORD_TOP, 'approve', 0, { owner: GESTOR_CAL, due }), /vínculo/); // responsável de outra IES
  await assert.rejects(decide(COORD_TOP, 'approve', 0, { owner: EQUIPE_TOP, due: new Date(Date.now() - 1000).toISOString() }), /prazo futuro/);
  await assert.rejects(as(db, EQUIPE_TOP, 'select public.vertice_automation_handoff_5w2h($1,$2,null,null)', [a, id(301)]), /somente alerta aprovado/);
  assert.equal((await decide(COORD_TOP, 'approve', 0, { owner: EQUIPE_TOP, due })).rows[0].r, 1);
  await assert.rejects(decide(COORD_TOP, 'start', 0), /concorrente/);
  await assert.rejects(as(db, EQUIPE_TOP, 'select public.vertice_automation_handoff_5w2h($1,$2,null,null)', [a, id(302)]), /meta ativa/); // meta de outra IES
  const action = (await as(db, EQUIPE_TOP, 'select public.vertice_automation_handoff_5w2h($1,$2,null,null) id', [a, id(301)])).rows[0].id;
  const again = (await as(db, EQUIPE_TOP, 'select public.vertice_automation_handoff_5w2h($1,$2,null,null) id', [a, id(301)])).rows[0].id;
  assert.equal(again, action);
  const act = (await db.query('select a.*, g.review_status from public.vertice_actions a join public.vertice_action_governance g on g.action_id = a.id')).rows;
  assert.equal(act.length, 1);
  assert.equal(act[0].origin_type, 'automacao_360'); assert.equal(act[0].origin_ref, a);
  assert.equal(act[0].how, null); assert.equal(act[0].how_much, null); assert.equal(act[0].review_status, 'rascunho');
  assert.equal(act[0].status, 'nao_iniciada'); assert.equal(act[0].responsible_user_id, EQUIPE_TOP);
  await decide(EQUIPE_TOP, 'start', 1);
  await assert.rejects(decide(EQUIPE_TOP, 'complete', 2), /evidência/);
  await decide(EQUIPE_TOP, 'complete', 2, { evidence: 'repositorio:arquivo-sintetico' });
  await assert.rejects(decide(GESTOR_TOP, 'verify', 3), /evidência/);
  await as(db, MASTER, 'select set_config($1,$2,false)', ['x.y', 'z']); // troca de sessão
  assert.equal((await decide(GESTOR_TOP, 'verify', 3, { evidence: 'repositorio:conferido' })).rows[0].r, 4);
  const trail = (await db.query("select action from vertice_automation.event where entity in ('alert','handoff') order by id")).rows.map((r) => r.action);
  assert.deepEqual(trail, ['approve', '5w2h_draft', 'start', 'complete', 'verify']);
  const d = (await as(db, GESTOR_TOP, 'select public.vertice_automation_dashboard($1,$2) d', [UNITOP, DIR_TOP])).rows[0].d;
  assert.deepEqual(d.pending, []);
});

test('verificação independente: quem concluiu não verifica; encerramento administrativo com justificativa', async (t) => {
  const db = await setup(t);
  await validate(db);
  await configured(db, { mode: 'operational' });
  await execute(db);
  const a = (await db.query('select id from vertice_automation.alert')).rows[0].id;
  const due = new Date(Date.now() + 864e5).toISOString();
  const decide = (user, action, rev, extra = {}) => as(db, user, 'select public.vertice_automation_decide($1,$2,$3,$4,$5,$6,$7) r', [a, action, rev, extra.reason ?? 'Decisão documentada', extra.owner ?? null, extra.due ?? null, extra.evidence ?? null]);
  await decide(GESTOR_TOP, 'approve', 0, { owner: GESTOR_TOP, due });
  await decide(GESTOR_TOP, 'start', 1);
  await decide(GESTOR_TOP, 'complete', 2, { evidence: 'ref' });
  await assert.rejects(decide(GESTOR_TOP, 'verify', 3, { evidence: 'ref' }), /independente/);
  await assert.rejects(decide(GESTOR2_TOP, 'close', 3, { reason: 'Encerramento após conclusão' }), /transição inválida/);
});

test('encerramento administrativo de alerta superado exige justificativa e fica na trilha', async (t) => {
  const db = await setup(t);
  await validate(db);
  await configured(db, { mode: 'operational' });
  await execute(db);
  const a = (await db.query('select id from vertice_automation.alert')).rows[0].id;
  const close = (reason) => as(db, COORD_TOP, 'select public.vertice_automation_decide($1,$2,$3,$4) r', [a, 'close', 0, reason]);
  await assert.rejects(close('ok'), /justificativa/);
  assert.equal((await close('Pendência resolvida na fonte antes da revisão')).rows[0].r, 1);
  const ev = (await db.query("select action, from_status, to_status from vertice_automation.event where entity='alert'")).rows;
  assert.deepEqual(ev, [{ action: 'close', from_status: 'pending_review', to_status: 'closed_admin' }]);
});

test('execução em lote repetida não duplica a fila (idempotência entre execuções)', async (t) => {
  const db = await setup(t);
  await validate(db);
  await configured(db, { mode: 'operational' });
  await execute(db); await execute(db);
  assert.equal((await db.query('select count(*)::int n from vertice_automation.run')).rows[0].n, 2);
  assert.equal((await db.query('select count(*)::int n from vertice_automation.alert')).rows[0].n, 1);
});

test('reversão: nova revisão desativada bloqueia execuções e preserva todo o histórico', async (t) => {
  const db = await setup(t);
  await validate(db);
  await configured(db, { mode: 'operational' });
  await execute(db);
  const before = (await db.query('select (select count(*) from vertice_automation.run)::int r, (select count(*) from vertice_automation.alert)::int a, (select count(*) from vertice_automation.event)::int e')).rows[0];
  const off = (await propose(db, COORD_TOP, UNITOP, DIR_TOP, ['repo.overdue', 'repo.due'], { enabled: false, expected: 1 })).rows[0].id;
  await approve(db, GESTOR_TOP, off);
  await assert.rejects(execute(db, { revision: 2 }), /não aprovada ou desativada/);
  const after = (await db.query('select (select count(*) from vertice_automation.run)::int r, (select count(*) from vertice_automation.alert)::int a, (select count(*) from vertice_automation.event)::int e')).rows[0];
  assert.equal(after.r, before.r); assert.equal(after.a, before.a); assert.equal(after.e, before.e + 2);
  const d = (await as(db, GESTOR_TOP, 'select public.vertice_automation_dashboard($1,$2) d', [UNITOP, DIR_TOP])).rows[0].d;
  assert.equal(d.config.enabled, false); assert.equal(d.pending, null);
  assert.ok(d.rules.every((r) => r.state === 'inactive'));
});

test('papéis da API não leem nem gravam as tabelas diretamente', async (t) => {
  const db = await setup(t);
  for (const role of ['anon', 'authenticated', 'service_role'])
    await assert.rejects(as(db, GESTOR_TOP, 'select * from vertice_automation.config_revision', [], { role }), /permission denied/);
  await assert.rejects(as(db, GESTOR_TOP, "insert into public.vertice_actions(institution_id,what,origin_type) values ($1,'x','inexistente')", [UNITOP], { role: 'service_role' }), /permission denied|check/);
});

test('adaptador do planejamento e da CPA: PEI institucional e evidências da CPA, com motor real e gravação', async (t) => {
  const db = await setup(t);
  await db.exec(`
    INSERT INTO public.vertice_goals(id,institution_id,course_id,title) VALUES ('${id(311)}','${UNITOP}',null,'Meta do PDI'),('${id(312)}','${UNITOP}',null,'Meta em dia');
    INSERT INTO public.vertice_actions(institution_id,goal_id,what,due_date,status) VALUES
      ('${UNITOP}','${id(311)}','Vencida em andamento', current_date - 4,'em_andamento'),
      ('${UNITOP}','${id(311)}','Vencida concluída', current_date - 9,'concluida'),
      ('${UNITOP}','${id(312)}','No prazo', current_date + 9,'nao_iniciada');
    INSERT INTO public.vertice_cpa_findings VALUES ('${id(801)}','${UNITOP}',null,'Achado CPA'),('${id(802)}','${UNICALDAS}',null,'Achado de outra IES');
    INSERT INTO public.vertice_cpa_actions(finding_id,institution_id,status,evidence_description,evidence_url) VALUES
      ('${id(801)}','${UNITOP}','executada',null,null),('${id(801)}','${UNITOP}','executada','Relatório anexado',null),('${id(801)}','${UNITOP}','planejada',null,null),
      ('${id(802)}','${UNICALDAS}','executada',null,null);`);
  const cfg = (await propose(db, GESTOR_TOP, UNITOP, null, ['pei.overdue', 'cpa.pending'])).rows[0].id;
  await approve(db, GESTOR2_TOP, cfg);
  const src = (await as(db, null, 'select public.vertice_automation_source_planning($1,null) s', [UNITOP], { role: 'service_role', aal: null })).rows[0].s;
  const metric = (rule, entity) => src.records.find((r) => r.ruleId === rule && r.entityId === entity).metrics;
  assert.deepEqual(metric('pei.overdue', id(311)), { overdueActions: 1 }); // concluída não conta
  assert.deepEqual(metric('pei.overdue', id(312)), { overdueActions: 0 });
  assert.deepEqual(metric('cpa.pending', id(801)), { missingEvidence: 1 }); // planejada não exige evidência
  assert.ok(!src.records.some((r) => r.entityId === id(802))); // outra IES fora
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_source_planning($1,null)', [UNITOP]), /permission denied/);
  const scope = { institutionId: UNITOP, courseId: null }, asOf = new Date().toISOString();
  const config = { ...scope, enabled: true, approved: true, revision: 1, ruleIds: ['pei.overdue', 'cpa.pending'], maxAgeHours: 24 };
  const out = evaluate({ scope, config, asOf, snapshot: { ...scope, sourceId: src.sourceId, observedAt: src.observedAt, records: src.records } });
  assert.deepEqual(out.alerts.map((a) => `${a.ruleId}:${a.entityId}`).sort(), [`cpa.pending:${id(801)}`, `pei.overdue:${id(311)}`]);
  const receipt = prepareShadowReceipt({ scope, config, runId: randomUUID(), asOf, result: { mode: 'shadow', status: out.status, alerts: out.alerts, sources: [{}], unmapped: [] } });
  const ack = (await as(db, null, 'select public.vertice_automation_record_run($1) r', [receipt], { role: 'service_role', aal: null })).rows[0].r;
  assert.equal(ack.status, 'inserted');
  assert.equal((await db.query('select count(*)::int n from vertice_automation.run_alert')).rows[0].n, 2);
});

// Executor (Edge Function vertice-automacao360-run): mesma orquestração, com RPC simulada como service_role.
const svcRpc = (db) => async (name, args) => {
  const keys = Object.keys(args);
  const sql = 'select public.' + name + '(' + keys.map((k, i) => k + ' => $' + (i + 1)).join(', ') + ') r';
  const vals = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
  return (await as(db, null, sql, vals, { role: 'service_role', aal: null })).rows[0].r;
};

test('executor: só configurações vigentes, aprovadas e ativadas; grava recibo sombra por escopo', async (t) => {
  const db = await setup(t);
  await db.exec(`UPDATE public.vertice_institutions SET state = 'TO' WHERE id = '${UNITOP}';
    INSERT INTO public.vertice_goals(id,institution_id,course_id,title) VALUES ('${id(321)}','${UNITOP}',null,'Meta institucional');
    INSERT INTO public.vertice_actions(institution_id,goal_id,what,due_date,status) VALUES ('${UNITOP}','${id(321)}','Atrasada', current_date - 3,'em_andamento');`);
  const rpc = svcRpc(db);
  assert.deepEqual(await rpc('vertice_automation_due_configs', {}), []); // nada aprovado: nada roda
  // Curso: documental. IES: planejamento + regra sem adaptador (fica parcial, sem inventar resultado).
  await configured(db);
  const cfgIes = (await propose(db, GESTOR_TOP, UNITOP, null, ['pei.overdue', 'sapiens.low'])).rows[0].id;
  await approve(db, GESTOR2_TOP, cfgIes);
  // Pendente (não aprovada) não entra.
  await propose(db, GESTOR_CAL, UNICALDAS, null, ['pei.overdue']);
  const due = await rpc('vertice_automation_due_configs', {});
  assert.equal(due.length, 2);
  assert.ok(due.every((c) => c.institutionId === UNITOP && c.timeZone === 'America/Araguaina'));
  const out = await runAll({ rpc });
  assert.equal(out.configs, 2);
  const byCourse = Object.fromEntries(out.results.map((r) => [r.courseId ?? 'ies', r]));
  // Solicitação sem prazo vira pendência de qualidade: execução parcial, nunca "completa" por omissão.
  assert.equal(byCourse[DIR_TOP].status, 'partial');
  assert.ok(byCourse[DIR_TOP].sources.includes('documentary:evaluated'));
  assert.equal(byCourse[DIR_TOP].alerts, 1); // 401 vencida; 402 já enviada; 403 validada; 405 não se aplica
  assert.equal(byCourse.ies.status, 'partial'); // sapiens.low sem adaptador
  assert.equal(byCourse.ies.alerts, 1);
  assert.ok(byCourse.ies.sources.includes('planning:evaluated'));
  assert.equal((await db.query('select count(*)::int n from vertice_automation.run')).rows[0].n, 2);
  assert.equal((await db.query('select count(*)::int n from vertice_automation.alert')).rows[0].n, 0); // sombra não abre fila
  // Desativar (nova revisão aprovada com enabled=false) tira o escopo da execução seguinte.
  const off = (await propose(db, GESTOR_TOP, UNITOP, null, ['pei.overdue'], { enabled: false, expected: 1 })).rows[0].id;
  await approve(db, GESTOR2_TOP, off);
  assert.equal((await rpc('vertice_automation_due_configs', {})).length, 1);
});

test('executor: falha de uma configuração não interrompe as outras e não vaza detalhe', async (t) => {
  const db = await setup(t);
  await configured(db);
  const real = svcRpc(db);
  const rpc = async (name, args) => {
    if (name === 'vertice_automation_due_configs') {
      const list = await real(name, args);
      return [{ ...list[0], configId: 9999, revision: 7 }, ...list]; // revisão divergente: record_run recusa
    }
    return real(name, args);
  };
  const out = await runAll({ rpc });
  assert.equal(out.results[0].status, 'failed');
  assert.equal(out.results[0].error, 'run_failed');
  assert.equal(out.results[1].ack, 'inserted');
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_due_configs()'), /permission denied/);
  await assert.rejects(runConfig({ config: { configId: 1 }, rpc, asOf: new Date().toISOString() }), /invalid_config_row/);
});

test('adaptadores acadêmico e estratégico: prazos, checklist, egressos reais e concorrência aprovada', async (t) => {
  const db = await setup(t);
  await db.exec(`
    INSERT INTO public.vertice_tcc_works(id,institution_id,course_id,stage,stage_deadline) VALUES
      ('${id(501)}','${UNITOP}','${DIR_TOP}','in_execution', current_date - 2),
      ('${id(502)}','${UNITOP}','${DIR_TOP}','final_submitted', current_date + 3),
      ('${id(503)}','${UNITOP}','${DIR_TOP}','deposited', current_date - 30),
      ('${id(504)}','${UNITOP}','${DIR_TOP}','draft', null),
      ('${id(505)}','${UNICALDAS}','${DIR_CAL}','in_execution', current_date - 2);
    INSERT INTO public.vertice_internship_placements(id,institution_id,course_id,lifecycle) VALUES ('${id(511)}','${UNITOP}','${DIR_TOP}','active');
    INSERT INTO public.vertice_internship_reports(institution_id,placement_id,status,due_date) VALUES
      ('${UNITOP}','${id(511)}','draft', current_date - 3),('${UNITOP}','${id(511)}','approved', current_date - 9);
    INSERT INTO public.vertice_teaching_activities(id,institution_id,course_id,activity_date,status,evidence_photos,evidence_attendance,report_submitted_at) VALUES
      ('${id(521)}','${UNITOP}','${DIR_TOP}', current_date - 5,'rascunho','["a.jpg"]'::jsonb,'[]'::jsonb,null),
      ('${id(522)}','${UNITOP}','${DIR_TOP}', current_date + 5,'rascunho',null,null,null);
    INSERT INTO public.vertice_alumni_surveys(id,institution_id,course_id,status,opens_at,closes_at,is_synthetic) VALUES
      ('${id(531)}','${UNITOP}','${DIR_TOP}','ativa', now() - interval '10 days', now() + interval '20 days', false),
      ('${id(532)}','${UNITOP}','${DIR_TOP}','ativa', now() - interval '10 days', now() + interval '20 days', true);
    INSERT INTO public.vertice_alumni_survey_invitations(survey_id,delivery_status,responded_at) VALUES
      ('${id(531)}','entregue',null),('${id(531)}','entregue',now()),('${id(531)}','falhou',null),('${id(532)}','entregue',null);
    INSERT INTO vertice_planning.competitive_findings(institution_id,course_id,status,action_id) VALUES
      ('${UNITOP}','${DIR_TOP}','approved',null),('${UNITOP}','${DIR_TOP}','approved','${id(999)}'),('${UNITOP}','${DIR_TOP}','pending',null);`);
  const rpc = svcRpc(db);
  const ac = await rpc('vertice_automation_source_academic', { p_institution: UNITOP, p_course: DIR_TOP });
  assert.ok(!ac.entries.some((e) => e.id === 'tcc:' + id(505))); // outra IES fora
  assert.deepEqual(ac.entries.find((e) => e.id === 'teaching:' + id(521)).linkedEvidence, ['fotos']);
  assert.ok(!ac.entries.some((e) => e.id === 'teaching:' + id(522))); // atividade futura não cobra evidência
  const st = await rpc('vertice_automation_source_strategic', { p_institution: UNITOP, p_course: DIR_TOP });
  assert.deepEqual(st.entries.map((e) => e.id).sort(), ['competition:' + DIR_TOP, 'survey:' + id(531)]); // sintética fora
  assert.equal(st.entries.find((e) => e.module === 'alumni').metrics.pendingSurveys, 1); // entregue sem resposta; falha não conta
  assert.equal(st.entries.find((e) => e.module === 'competition').metrics.confirmedChanges, 1); // aprovado e sem ação
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_source_academic($1,$2)', [UNITOP, DIR_TOP]), /permission denied/);
  const rules = ['tcc.overdue', 'tcc.due', 'internship.overdue', 'teaching.documents', 'alumni.pending', 'competition.change', 'extension.hours'];
  const cfg = (await propose(db, GESTOR_TOP, UNITOP, DIR_TOP, rules)).rows[0].id;
  await approve(db, GESTOR2_TOP, cfg);
  const out = await runAll({ rpc });
  const r = out.results[0];
  assert.equal(r.status, 'partial'); // TCC sem prazo e extension.hours sem adaptador
  assert.equal(r.unmapped, 1);
  const kinds = (await db.query('select rule_id, count(*)::int n from vertice_automation.run_alert group by 1 order by 1')).rows;
  assert.deepEqual(kinds, [
    { rule_id: 'alumni.pending', n: 1 }, { rule_id: 'competition.change', n: 1 }, { rule_id: 'internship.overdue', n: 1 },
    { rule_id: 'tcc.due', n: 1 }, { rule_id: 'tcc.overdue', n: 1 }, { rule_id: 'teaching.documents', n: 1 }]);
});

test('adaptador pedagógico: matriz publicada, recuperação ativa e alertas triados; sem nota provisória', async (t) => {
  const db = await setup(t);
  await db.exec(`
    INSERT INTO vertice_app.curriculum_builds(id,institution_id,course_id,version,status) VALUES
      ('${id(601)}','${UNITOP}','${DIR_TOP}',1,'published'),('${id(602)}','${UNITOP}','${DIR_TOP}',2,'published'),
      ('${id(603)}','${UNITOP}','${DIR_TOP}',3,'draft');
    INSERT INTO vertice_app.curriculum_competencies(id,build_id,code) VALUES
      ('${id(611)}','${id(602)}','C1'),('${id(612)}','${id(602)}','C2'),('${id(613)}','${id(602)}','C3'),('${id(614)}','${id(601)}','C9');
    INSERT INTO vertice_app.curriculum_discipline_links(competency_id,discipline_name) VALUES ('${id(611)}','Direito Civil I');
    INSERT INTO public.vertice_avalia_recovery_plans(institution_id,course_id,status,rules_version) VALUES
      ('${UNITOP}','${DIR_TOP}','active','avalia-recovery-v1'),('${UNITOP}','${DIR_TOP}','closed','avalia-recovery-v1'),
      ('${UNICALDAS}','${DIR_CAL}','active','avalia-recovery-v1');
    INSERT INTO vertice_app.alerts(institution_id,course_id,status,rule_version) VALUES
      ('${UNITOP}','${DIR_TOP}','assigned','perm-v1'),('${UNITOP}','${DIR_TOP}','open','perm-v1'),('${UNITOP}','${DIR_TOP}','resolved','perm-v1');`);
  const rpc = svcRpc(db);
  const src = await rpc('vertice_automation_source_pedagogical', { p_institution: UNITOP, p_course: DIR_TOP });
  const g = (rule) => src.groups.find((x) => x.ruleId === rule);
  assert.equal(g('curriculum.gap').matrixVersion, 'v2'); // última publicada; rascunho v3 fora
  assert.equal(g('curriculum.gap').required.length, 3);
  assert.deepEqual(g('curriculum.gap').covered, [id(611)]);
  assert.equal(g('avalia.recovery').pendingRecovery, 1); // encerrado e outra IES fora
  assert.equal(g('retention.alert').confirmedAlerts, 1); // só o triado; aberto e resolvido não contam
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_source_pedagogical($1,$2)', [UNITOP, DIR_TOP]), /permission denied/);
  const cfg = (await propose(db, GESTOR_TOP, UNITOP, DIR_TOP, ['curriculum.gap', 'avalia.recovery', 'retention.alert', 'sapiens.low'])).rows[0].id;
  await approve(db, GESTOR2_TOP, cfg);
  const out = await runAll({ rpc });
  assert.equal(out.results[0].status, 'partial'); // sapiens.low sem adaptador
  assert.equal(out.results[0].unmapped, 1);
  const kinds = (await db.query('select rule_id from vertice_automation.run_alert order by 1')).rows.map((r) => r.rule_id);
  assert.deepEqual(kinds, ['avalia.recovery', 'curriculum.gap', 'retention.alert']);
});

test('enade.gap: matriz ENADE validada x questões corrigidas em provas encerradas; rascunho e outro curso fora', async (t) => {
  const db = await setup(t);
  const k = (code, title) => 'cmp:' + code.toLowerCase() + '|' + title.toLowerCase();
  const areas = JSON.stringify([{ key: 'formacao-geral', label: 'Formação Geral', weight: 25, competencies: [] },
    { key: 'componente-especifico', label: 'CE', weight: 75, competencies: [k('ENADE-DIR-OC07', 'Direito constitucional'), k('ENADE-DIR-OC11', 'Direito penal'), k('ENADE-DIR-H2.4', 'Aplicar, de forma inovadora, métodos adequados de solução de controvérsias')] }]);
  const snap = (comps, qs) => JSON.stringify({ meta: { declaredPedagogy: { competencies: comps } }, questions: qs });
  await db.exec(`
    INSERT INTO public.vertice_avalia_exam_matrices(id,institution_id,course_id,exam,edition,areas,status,validated_at) VALUES
      ('${id(701)}','${UNITOP}','${DIR_TOP}','enade','2025','${areas}','validated', now() - interval '1 day'),
      ('${id(702)}','${UNITOP}','${DIR_TOP}','enade','2028','[{"key":"x","label":"x","weight":1,"competencies":["cmp:a|b"]}]','draft', null),
      ('${id(703)}','${UNITOP}','${DIR_TOP}','oab','45','${areas}','validated', now());
    INSERT INTO public.vertice_avalia_draft_revisions VALUES
      ('${id(711)}',1,'${snap([{ id: 'c1', code: 'ENADE-DIR-OC07', title: 'Direito constitucional' }, { id: 'c2', code: 'ENADE-DIR-OC11', title: 'Direito penal' }], [{ id: 'q1', competencyIds: ['c1'] }, { id: 'q2', competencyIds: ['c2'] }])}'),
      ('${id(712)}',1,'${snap([{ id: 'c3', code: 'ENADE-DIR-H2.4', title: 'Aplicar, de forma inovadora, métodos adequados de solução de controvérsias' }], [{ id: 'q1', competencyIds: ['c3'] }])}');
    INSERT INTO public.vertice_avalia_applications(id,institution_id,course_id,draft_id,revision,status) VALUES
      ('${id(721)}','${UNITOP}','${DIR_TOP}','${id(711)}',1,'closed'),
      ('${id(722)}','${UNITOP}','${DIR_TOP}','${id(712)}',1,'open'),
      ('${id(723)}','${UNICALDAS}','${DIR_CAL}','${id(712)}',1,'closed');
    -- q1 (constitucional) corrigida; q2 (penal) só pendente; a H2.4 só em prova aberta ou de outra IES.
    INSERT INTO public.vertice_avalia_item_scores VALUES ('${id(721)}','q1','correct'),('${id(721)}','q2','pending'),('${id(722)}','q1','correct'),('${id(723)}','q1','correct');`);
  const rpc = svcRpc(db);
  const src = await rpc('vertice_automation_source_pedagogical', { p_institution: UNITOP, p_course: DIR_TOP });
  const e = src.groups.filter((x) => x.ruleId === 'enade.gap');
  assert.equal(e.length, 1);
  assert.equal(e[0].id, 'enade:' + id(701)); // a OAB e o rascunho não entram
  assert.equal(e[0].matrixVersion, 'ed-2025');
  assert.equal(e[0].required.length, 3);
  assert.equal(e[0].covered.length, 1);
  assert.ok([...e[0].required, e[0].reviewId, e[0].id].every((x) => /^[a-zA-Z0-9:._-]{1,150}$/.test(x)));
  assert.equal((await db.query(`select source_status from vertice_automation.rules where id = 'enade.gap'`)).rows[0].source_status, 'identificada');
  const cfg = (await propose(db, GESTOR_TOP, UNITOP, DIR_TOP, ['enade.gap'])).rows[0].id;
  await approve(db, GESTOR2_TOP, cfg);
  const out = await runAll({ rpc });
  assert.equal(out.results[0].status, 'evaluated');
  const alerts = (await db.query('select rule_id, priority from vertice_automation.run_alert')).rows;
  assert.deepEqual(alerts, [{ rule_id: 'enade.gap', priority: 'P0' }]);
  // Lacunas: penal (só pendente) e H2.4 (só em prova aberta ou de outra IES).
  assert.equal(e[0].required.filter((x) => !e[0].covered.includes(x)).length, 2);
  // Sem matriz validada, a regra se abstém.
  await db.exec(`UPDATE public.vertice_avalia_exam_matrices SET status = 'archived' WHERE id = '${id(701)}'`);
  assert.equal((await rpc('vertice_automation_source_pedagogical', { p_institution: UNITOP, p_course: DIR_TOP })).groups.filter((x) => x.ruleId === 'enade.gap').length, 0);
});

test('toda chave estrangeira do schema vertice_automation tem índice que a cobre', async (t) => {
  const db = await setup(t);
  const missing = (await db.query(`
    select c.conname from pg_constraint c
    where c.contype = 'f' and c.connamespace = 'vertice_automation'::regnamespace
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
        and (i.indkey::int2[])[0:array_length(c.conkey,1)-1] @> c.conkey and (i.indkey::int2[])[0:array_length(c.conkey,1)-1] <@ c.conkey)`)).rows;
  assert.deepEqual(missing, []);
});

test('executor: fonte lida depois do início da rodada não é recusada como observação futura', async (t) => {
  const db = await setup(t);
  await configured(db);
  const rpc = svcRpc(db);
  // Rodada iniciada 3 s antes da leitura das fontes (o código antigo fixava o instante antes de ler).
  const out = await runAll({ rpc, asOf: new Date(Date.now() - 3000).toISOString() });
  assert.ok(out.results[0].sources.includes('documentary:evaluated'), JSON.stringify(out.results[0]));
  const run = (await db.query('select as_of from vertice_automation.run')).rows[0];
  assert.ok(Date.now() - new Date(run.as_of).getTime() < 3000); // instante fixado após a leitura
});

test('leitor de instrumentos: evidência, cobertura, arquivos parados, conceito sem lastro, checklist e ciclo', async (t) => {
  const db = await setup(t);
  const cat = id(601), CAT_CAL = id(602);
  await db.exec(`
    UPDATE public.vertice_institutions SET state = 'TO' WHERE id = '${UNITOP}';
    INSERT INTO public.vertice_instrument_catalog(id,institution_id,instrument_code,instrument_version) VALUES
      ('${cat}','${UNITOP}','reconhecimento_curso','2017'),('${CAT_CAL}','${UNICALDAS}','reconhecimento_curso','2017');
    INSERT INTO public.vertice_instrument_objects(catalog_id,object_code) VALUES ('${cat}','1.1'),('${cat}','1.2'),('${cat}','1.3'),('${cat}','2.8'),('${CAT_CAL}','1.1');
    INSERT INTO public.vertice_repository_requests(id,institution_id,course_id,title,indicator,repository_section,not_applicable) VALUES
      ('${id(611)}','${UNITOP}','${DIR_TOP}','PPC','1.1, 1.2','instrumento',false),
      ('${id(612)}','${UNITOP}','${DIR_TOP}','Regimento','1.3','instrumento',false),
      ('${id(613)}','${UNITOP}','${DIR_TOP}','Educação básica','2.8','instrumento',true),
      ('${id(614)}','${UNITOP}','${DIR_TOP}','Fora do catálogo','9.9','instrumento',false),
      ('${id(615)}','${UNICALDAS}','${DIR_CAL}','Outra IES','1.1','instrumento',false);
    INSERT INTO public.vertice_repository_files(institution_id,request_id,status,created_at,instrument_indicators) VALUES
      ('${UNITOP}','${id(611)}','validado', now() - interval '40 days', '{1.2}'),
      ('${UNITOP}','${id(612)}','enviado', now() - interval '20 days', null),
      ('${UNITOP}','${id(612)}','enviado', now() - interval '2 days', null),
      ('${UNICALDAS}','${id(615)}','enviado', now() - interval '30 days', null);
    INSERT INTO public.vertice_avaliacao_simulada(institution_id,course_id,indicador,conceito_atual) VALUES
      ('${UNITOP}','${DIR_TOP}','1.1',4),('${UNITOP}','${DIR_TOP}','1.3',3),('${UNITOP}','${DIR_TOP}','1.2',2);
    INSERT INTO public.vertice_instrumento_checklist(institution_id,course_id,object_code,status,responsible) VALUES
      ('${UNITOP}','${DIR_TOP}','1.1','nao_conforme',null),('${UNITOP}','${DIR_TOP}','1.2','parcial','Coordenação'),
      ('${UNITOP}','${DIR_TOP}','1.3','conforme',null),('${UNITOP}',null,'1.1','parcial','  ');
    INSERT INTO public.vertice_instrumento_ciclo(institution_id,milestone,target_year,status) VALUES
      ('${UNITOP}','enade', extract(year from now() at time zone 'America/Araguaina')::int - 1,'pendente'),('${UNITOP}','cpa', extract(year from now() at time zone 'America/Araguaina')::int - 1,'concluido'),
      ('${UNITOP}','visita', extract(year from now() at time zone 'America/Araguaina')::int + 2,'pendente');`); // ano no fuso da IES (TO), como a fonte
  const rpc = svcRpc(db);
  const metric = (src, module) => src.entries.find((e) => e.module === module);
  const c = await rpc('vertice_automation_source_instrumental', { p_institution: UNITOP, p_course: DIR_TOP });
  assert.equal(c.complete, true);
  // 1.1 e 1.2 estão na solicitação validada (1.2 também classificada); 1.3 só tem envio; 2.8 é "não se aplica"; 9.9 fora do catálogo.
  assert.equal(metric(c, 'evidence').metrics.indicatorsWithoutEvidence, 1);
  assert.equal(metric(c, 'uncovered').metrics.uncoveredIndicators, 0);
  assert.equal(metric(c, 'stalled').metrics.stalledFiles, 1); // só o envio de 20 dias; o de 2 dias e o da outra IES ficam fora
  assert.equal(metric(c, 'unbacked').metrics.unbackedConcepts, 1); // 1.3 com conceito 3 e sem validação; 1.1 tem lastro; 1.2 tem conceito 2
  assert.equal(metric(c, 'unassigned').metrics.unassignedItems, 1);
  assert.equal(metric(c, 'milestone').applicable, false);
  const i = await rpc('vertice_automation_source_instrumental', { p_institution: UNITOP, p_course: null });
  assert.equal(metric(i, 'evidence').complete, false); // sem catálogo do Recredenciamento: abstém-se, não zera
  assert.equal(metric(i, 'evidence').reason, 'catalog_missing');
  assert.equal(metric(i, 'unassigned').metrics.unassignedItems, 1); // responsável em branco conta como ausente
  assert.equal(metric(i, 'milestone').metrics.overdueMilestones, 1);
  await assert.rejects(rpc('vertice_automation_source_instrumental', { p_institution: UNITOP, p_course: DIR_CAL }), /curso fora da instituição/);
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_automation_source_instrumental($1,$2)', [UNITOP, DIR_TOP]), /permission denied/);
  // Execução sombra ponta a ponta pelo executor real.
  const rules = ['instrument.evidence', 'instrument.stalled', 'instrument.uncovered', 'instrument.unbacked', 'instrument.unassigned', 'instrument.milestone'];
  const cfg = (await propose(db, GESTOR_TOP, UNITOP, DIR_TOP, rules)).rows[0].id;
  await approve(db, GESTOR2_TOP, cfg);
  const out = await runAll({ rpc });
  assert.equal(out.results[0].status, 'evaluated');
  const kinds = (await db.query('select rule_id from vertice_automation.run_alert order by 1')).rows.map((r) => r.rule_id);
  assert.deepEqual(kinds, ['instrument.evidence', 'instrument.stalled', 'instrument.unassigned', 'instrument.unbacked']);
});

test('goal.unmeasured: meta manual com medição atrasada; checklist e frequência desconhecida fora', async (t) => {
  const db = await setup(t);
  const CHK = '100 × itens aplicáveis concluídos e conferidos ÷ total de itens aplicáveis';
  await db.exec(`
    INSERT INTO public.vertice_goals(id,institution_id,course_id,title,status,frequency,formula,created_at) VALUES
      ('${id(701)}','${UNITOP}','${DIR_TOP}','Mensal sem medição há 40 dias','ativa','mensal','Taxa', now() - interval '90 days'),
      ('${id(702)}','${UNITOP}','${DIR_TOP}','Mensal medida há 10 dias','ativa','mensal','Taxa', now() - interval '90 days'),
      ('${id(703)}','${UNITOP}','${DIR_TOP}','Checklist parada','ativa','mensal','${CHK}', now() - interval '90 days'),
      ('${id(704)}','${UNITOP}','${DIR_TOP}','Sem frequência','ativa',null,'Taxa', now() - interval '90 days'),
      ('${id(705)}','${UNITOP}','${DIR_TOP}','Concluída','concluida','mensal','Taxa', now() - interval '90 days'),
      ('${id(706)}','${UNITOP}','${DIR_TOP}','Anual nova, sem medição','ativa','anual','Taxa', now() - interval '20 days');
    INSERT INTO public.vertice_goal_measurements(institution_id,goal_id,measured_on,value) VALUES
      ('${UNITOP}','${id(701)}',current_date - 40, 1),('${UNITOP}','${id(702)}',current_date - 10, 1);`);
  const rpc = svcRpc(db);
  const src = await rpc('vertice_automation_source_planning', { p_institution: UNITOP, p_course: DIR_TOP });
  const rec = src.records.filter((r) => r.ruleId === 'goal.unmeasured');
  assert.equal(rec.length, 1);
  assert.deepEqual(rec[0].metrics, { unmeasuredGoals: 1, goalsWithoutFrequency: 2, eligibleGoals: 5 }); // inclui a 'Meta PPC' da estrutura, sem frequência
  // Escopo sem metas: nenhum registro (ausência não vira zero); outra IES não aparece.
  const ies = await rpc('vertice_automation_source_planning', { p_institution: UNICALDAS, p_course: DIR_CAL });
  assert.equal(ies.records.filter((r) => r.ruleId === 'goal.unmeasured').length, 0);
  const cfg = (await propose(db, GESTOR_TOP, UNITOP, DIR_TOP, ['goal.unmeasured'])).rows[0].id;
  await approve(db, GESTOR2_TOP, cfg);
  const out = await runAll({ rpc });
  assert.equal(out.results[0].status, 'evaluated');
  assert.deepEqual((await db.query('select rule_id from vertice_automation.run_alert')).rows.map((r) => r.rule_id), ['goal.unmeasured']);
});

test('homologação da fonte: só Master com MFA, com justificativa; fonte pendente não é validada; revogação volta a bloquear', async (t) => {
  const db = await setup(t);
  const v = (user, rule, ok, reason = 'Fonte conferida em modo sombra', opts) => as(db, user, 'select public.vertice_automation_validate_source($1,$2,$3) s', [rule, ok, reason], opts);
  await assert.rejects(v(GESTOR_TOP, 'repo.overdue', true), /acesso negado/);
  await assert.rejects(v(MASTER, 'repo.overdue', true, undefined, { aal: 'aal1' }), /acesso negado/);
  await assert.rejects(v(MASTER, 'repo.overdue', true, 'ok'), /justificativa/);
  await assert.rejects(v(MASTER, 'finance.cashgap', true), /somente fonte identificada/);
  await assert.rejects(v(MASTER, 'regra.inexistente', true), /desconhecida/);
  assert.equal((await v(MASTER, 'repo.overdue', true)).rows[0].s, 'validada');
  const row = (await db.query("select source_status, source_validated_by, source_validation_note from vertice_automation.rules where id='repo.overdue'")).rows[0];
  assert.deepEqual(row, { source_status: 'validada', source_validated_by: MASTER, source_validation_note: 'Fonte conferida em modo sombra' });
  await assert.rejects(v(MASTER, 'repo.overdue', true), /somente fonte identificada/);
  assert.equal((await v(MASTER, 'repo.overdue', false, 'Revogada para revisão')).rows[0].s, 'identificada');
  assert.equal((await db.query("select source_validated_by from vertice_automation.rules where id='repo.overdue'")).rows[0].source_validated_by, null);
});

test('modo operacional sem fonte homologada: execução registrada, nenhum alerta aberto', async (t) => {
  const db = await setup(t);
  await configured(db, { mode: 'operational' });
  await execute(db);
  assert.equal((await db.query('select count(*)::int n from vertice_automation.run_alert')).rows[0].n, 1);
  assert.equal((await db.query('select count(*)::int n from vertice_automation.alert')).rows[0].n, 0);
});

test('baixa na fonte: sem decisão humana vira resolvido; aprovado só recebe aviso; fonte com pendência não dá baixa', async (t) => {
  const db = await setup(t);
  await validate(db);
  await configured(db, { mode: 'operational' });
  const rpc = svcRpc(db);
  // Fonte com solicitação sem prazo (pendência de qualidade): avaliação não é limpa, nenhuma baixa.
  let out = await runAll({ rpc });
  assert.equal(out.results[0].mode, 'operational');
  assert.equal(out.results[0].alerts, 1); assert.equal(out.results[0].resolved, 0);
  const a1 = (await db.query('select id from vertice_automation.alert')).rows[0].id;
  await db.exec(`UPDATE public.vertice_repository_requests SET not_applicable = true WHERE id = '${id(401)}'`); // ocorrência some
  out = await runAll({ rpc });
  assert.equal(out.results[0].resolved, 0, 'fonte com registro recusado não autoriza baixa');
  assert.equal((await db.query('select status from vertice_automation.alert')).rows[0].status, 'pending_review');
  // Fonte limpa: a ocorrência ausente é baixada, com trilha.
  await db.exec(`UPDATE public.vertice_repository_requests SET due_date = current_date + 30 WHERE id = '${id(404)}'`);
  out = await runAll({ rpc });
  assert.equal(out.results[0].status, 'evaluated'); assert.equal(out.results[0].resolved, 1);
  const a = (await db.query('select status, revision from vertice_automation.alert where id=$1', [a1])).rows[0];
  assert.deepEqual(a, { status: 'resolved', revision: 1 });
  const ev = (await db.query("select action, from_status, to_status, actor_id from vertice_automation.event where entity='alert'")).rows;
  assert.deepEqual(ev, [{ action: 'resolve', from_status: 'pending_review', to_status: 'resolved', actor_id: null }]);
  // Nova ocorrência, aprovada por humano; quando some da fonte, o estado não muda: só um aviso, uma vez.
  await db.exec(`UPDATE public.vertice_repository_requests SET not_applicable = false WHERE id = '${id(401)}'`);
  out = await runAll({ rpc });
  // A mesma ocorrência voltou: o alerta baixado reabre para revisão (mesma chave), com trilha.
  const a2 = (await db.query("select id from vertice_automation.alert where status='pending_review'")).rows[0].id;
  assert.equal(a2, a1);
  assert.equal((await db.query("select count(*)::int n from vertice_automation.event where action='reopen'")).rows[0].n, 1);
  await as(db, COORD_TOP, 'select public.vertice_automation_decide($1,$2,$3,$4,$5,$6)', [a2, 'approve', 2, 'Responsável definido', EQUIPE_TOP, new Date(Date.now() + 864e5).toISOString()]);
  await db.exec(`UPDATE public.vertice_repository_requests SET not_applicable = true WHERE id = '${id(401)}'`);
  out = await runAll({ rpc }); out = await runAll({ rpc });
  assert.equal((await db.query('select status from vertice_automation.alert where id=$1', [a2])).rows[0].status, 'approved');
  assert.equal((await db.query("select count(*)::int n from vertice_automation.event where action='source_cleared'")).rows[0].n, 1);
  const d = (await as(db, GESTOR_TOP, 'select public.vertice_automation_dashboard($1,$2) d', [UNITOP, DIR_TOP])).rows[0].d;
  assert.equal(d.resolvedLast30, 0); // o único alerta baixado foi reaberto
  const p = d.pending.find((x) => x.id === a2);
  assert.equal(p.sourceCleared, true); assert.equal(p.ownerId, EQUIPE_TOP); assert.equal(p.actionId, null);
});

test('recibo: regra declarada avaliada fora da configuração é recusada; modo sombra ignora a baixa', async (t) => {
  const db = await setup(t);
  await validate(db);
  await configured(db, { mode: 'operational' });
  const { receipt } = await execute(db);
  const forged = { ...receipt, runId: randomUUID(), evaluatedRules: ['pei.overdue'] };
  await assert.rejects(as(db, null, 'select public.vertice_automation_record_run($1)', [forged], { role: 'service_role', aal: null }), /fora da configuração/);
});

test('captação pelo Matrícula 360°: estoque sem atendimento e prazo vencido viram alerta; sem vínculo nada; sem dado, pendência', async (t) => {
  const db = await setup(t);
  const rpc = svcRpc(db);
  const cap = async (inst, course) => (await rpc('vertice_automation_source_strategic', { p_institution: inst, p_course: course })).entries.filter((e) => e.module === 'capture');
  assert.deepEqual(await cap(UNITOP, null), []); // sem vínculo: nenhuma entrada
  await db.exec(`INSERT INTO vertice_private.m360_links VALUES ('${UNITOP}')`);
  const semDado = await cap(UNITOP, null);
  assert.equal(semDado.length, 1); assert.equal(semDado[0].complete, false); // vinculada sem instantâneo: pendência, não zero
  await db.query(`INSERT INTO public.vertice_m360_snapshots(institution_id, payload) VALUES ($1, $2)`, [UNITOP, JSON.stringify({ contrato: 'm360.indicadores.v1',
    atendimento: { politica: { versao: 'captacao-sla-v1-2du', dias_uteis: 2, janela_dias: 30, fuso: 'America/Sao_Paulo', feriados_descontados: false },
      gerado_em: new Date(Date.now() - 60000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      totais: { sem_atendimento: 3, prazos_vencidos: 6, no_prazo: 3, fora_do_prazo: 2, sem_registro: 1 },
      cursos: [{ curso_id: 1, codigo_vertice: 'DIR', sem_atendimento: 2, prazos_vencidos: 4, no_prazo: 2, fora_do_prazo: 1, sem_registro: 1 },
        { curso_id: 2, codigo_vertice: 'dir', sem_atendimento: 1, prazos_vencidos: 1, no_prazo: 1, fora_do_prazo: 0, sem_registro: 0 },
        { curso_id: 3, codigo_vertice: null, sem_atendimento: 0, prazos_vencidos: 1, no_prazo: 0, fora_do_prazo: 1, sem_registro: 0 }] } })]);
  const [ies] = await cap(UNITOP, null);
  assert.equal(ies.complete, true); assert.equal(ies.policyVersion, 'captacao-sla-v1-2du');
  assert.deepEqual(ies.metrics, { unattendedLeads: 3, slaBreaches: 2 });
  const [dir] = await cap(UNITOP, DIR_TOP);
  assert.deepEqual(dir.metrics, { unattendedLeads: 3, slaBreaches: 1 }); // dois cursos do Matrícula 360° com o código DIR somam
  assert.deepEqual(await cap(UNICALDAS, DIR_CAL), []); // outra IES, sem vínculo
  await db.exec(`UPDATE public.vertice_courses SET code = 'SEM' WHERE id = '${DIR_TOP}'`);
  assert.equal((await cap(UNITOP, DIR_TOP))[0].complete, false); // curso sem correspondência: pendência
  await db.exec(`UPDATE public.vertice_courses SET code = 'DIR' WHERE id = '${DIR_TOP}'`);
  await assert.rejects(as(db, GESTOR_TOP, 'select public.vertice_m360_linked_institutions()'), /permission denied/);
  assert.deepEqual(await rpc('vertice_m360_linked_institutions', {}), [UNITOP]);
  const cfg = (await propose(db, GESTOR_TOP, UNITOP, null, ['capture.stale', 'capture.sla'])).rows[0].id;
  await approve(db, GESTOR2_TOP, cfg);
  const out = await runAll({ rpc });
  assert.equal(out.results[0].status, 'evaluated');
  const kinds = (await db.query('select rule_id, count(*)::int n from vertice_automation.run_alert group by 1 order by 1')).rows;
  assert.deepEqual(kinds, [{ rule_id: 'capture.sla', n: 1 }, { rule_id: 'capture.stale', n: 1 }]);
});
