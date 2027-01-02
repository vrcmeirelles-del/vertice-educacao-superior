// Armazenamento (migração 20270102170000) em PGlite: envio e exclusão em vertice-documents, evidências do Ensino,
// pré-validação só pelo servidor. Reproduz as políticas anteriores e as funções de produção. Dados sintéticos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IES = id(101), IES_B = id(102), DIR = id(201), ADM = id(202);
const GESTOR = id(2), EQUIPE = id(3), EQUIPE_ENSINO = id(4), COORD = id(5), OUTRO = id(7);
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const readMigration = (name) => read('../../../supabase/migrations/' + name).catch(() => read('../../../supabase/migrations_nao_aplicadas/' + name));
const OLD_EXPR = `bucket_id = 'vertice-documents' AND (
  ((storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' AND vertice_private.can_read_institution(((storage.foldername(name))[1])::uuid))
  OR ((storage.foldername(name))[1] = 'ac' AND (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$' AND vertice_private.can_read_institution(((storage.foldername(name))[2])::uuid))
  OR ((storage.foldername(name))[1] = 'ac-regulations' AND (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$' AND vertice_private.can_read_institution(((storage.foldername(name))[2])::uuid)))`;

const NATIVE = `
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $f$SELECT jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$f$;
CREATE TABLE public.vertice_institution_security(institution_id uuid PRIMARY KEY, mfa_required boolean NOT NULL DEFAULT false);
CREATE TABLE public.vertice_learning_staff_scope(user_id uuid, institution_id uuid, course_id uuid, active boolean DEFAULT true);
CREATE OR REPLACE FUNCTION vertice_private.aal_efetivo() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  select case
    when coalesce(auth.jwt()->>'aal','') = 'aal2' then 'aal2'
    when auth.uid() is null then coalesce(auth.jwt()->>'aal','')
    when exists (select 1 from public.vertice_admins a where a.user_id = auth.uid()) then coalesce(auth.jwt()->>'aal','')
    when exists (select 1 from public.vertice_memberships m join public.vertice_institution_security s on s.institution_id = m.institution_id
                 where m.user_id = auth.uid() and s.mfa_required) then coalesce(auth.jwt()->>'aal','')
    else 'aal2' end
$f$;
CREATE OR REPLACE FUNCTION vertice_private.member_role(target uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
 select case when not coalesce((select vertice_private.aal_efetivo()) = 'aal2', false) then null
  when vertice_private.is_master() then 'master'
  else (select m.role from public.vertice_memberships m where m.user_id = (select auth.uid()) and m.institution_id = target) end;
$f$;
CREATE OR REPLACE FUNCTION vertice_private.can_read_institution(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $f$
  SELECT vertice_private.is_master() OR exists(SELECT 1 FROM public.vertice_memberships WHERE user_id = (SELECT auth.uid()) AND institution_id = target);
$f$;
CREATE OR REPLACE FUNCTION vertice_private.instrumento_can_record(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
 select coalesce((select vertice_private.aal_efetivo()) = 'aal2',false) and (vertice_private.is_master() or exists(
   select 1 from public.vertice_memberships where user_id=(select auth.uid()) and institution_id=target and role in ('gestor','equipe')));
$f$;
CREATE OR REPLACE FUNCTION vertice_private.has_role(target uuid, roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
 select coalesce(vertice_private.member_role(target) = 'master' or vertice_private.member_role(target) = any(roles), false);
$f$;
CREATE OR REPLACE FUNCTION vertice_private.teaching_access(inst uuid, course uuid, mode text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
 select coalesce(
   (select auth.uid()) is not null and (select vertice_private.aal_efetivo())='aal2'
   and exists(select 1 from public.vertice_courses c join public.vertice_institutions i on i.id=c.institution_id
              where c.id=course and c.institution_id=inst and i.tier='superior')
   and (vertice_private.member_role(inst) in ('master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador')
      or vertice_private.course_function(inst,course)='coordenador'
      or (mode='read' and vertice_private.course_function(inst,course)='nde')
      or (exists(select 1 from public.vertice_learning_staff_scope st
                 where st.user_id=(select auth.uid()) and st.institution_id=inst and st.course_id=course and st.active)
          and (vertice_private.member_role(inst)='coordenador'
             or (mode='read' and vertice_private.member_role(inst)='nde')
             or (mode in ('read','record') and vertice_private.member_role(inst)='equipe')))),false)
$f$;
CREATE OR REPLACE FUNCTION vertice_private.ac_can_decide(inst uuid, course uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $f$
  select coalesce((select auth.uid()) is not null
    and (vertice_private.member_role(inst) in ('master','gestor') or vertice_private.course_function(inst, course) = 'coordenador'), false)
$f$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA vertice_private TO authenticated;
CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
  select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)] $f$;
GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated;
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL, UNIQUE (bucket_id, name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
CREATE POLICY doc_read ON storage.objects FOR SELECT TO authenticated USING (${OLD_EXPR});
CREATE POLICY doc_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (${OLD_EXPR});
CREATE POLICY doc_delete ON storage.objects FOR DELETE TO authenticated USING (${OLD_EXPR});
CREATE TABLE public.vertice_doc_prevalidation(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), institution_id uuid NOT NULL, rules_action text, extracted_text text);
CREATE TABLE public.vertice_doc_prevalidation_tsv(prevalidation_id uuid PRIMARY KEY REFERENCES public.vertice_doc_prevalidation(id) ON DELETE CASCADE, tsv tsvector);
ALTER TABLE public.vertice_doc_prevalidation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vertice_doc_prevalidation_tsv ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.vertice_doc_prevalidation, public.vertice_doc_prevalidation_tsv TO anon, authenticated;
CREATE POLICY pv_read ON public.vertice_doc_prevalidation FOR SELECT USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY pv_insert ON public.vertice_doc_prevalidation FOR INSERT WITH CHECK (vertice_private.can_read_institution(institution_id));
CREATE POLICY pv_update ON public.vertice_doc_prevalidation FOR UPDATE USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY del_pv ON public.vertice_doc_prevalidation FOR DELETE USING (vertice_private.can_read_institution(institution_id));
CREATE POLICY prevalidation_tsv_read ON public.vertice_doc_prevalidation_tsv FOR SELECT USING (EXISTS (SELECT 1 FROM public.vertice_doc_prevalidation p WHERE p.id = prevalidation_id));`;

async function setup(t, { migrate = true } = {}) {
  const db = new PGlite();
  await db.waitReady;
  t.after(() => db.close());
  await db.exec(await read('./fixture.sql'));
  const staff = await read('../../../supabase/migrations/20261122170000_course_staff_functions.sql');
  const s = staff.indexOf('create function vertice_private.course_function(');
  await db.exec(staff.slice(s, staff.indexOf('$$;', s) + 3));
  await db.exec(NATIVE);
  await db.exec(`
    INSERT INTO public.vertice_institutions VALUES ('${IES}','IES sintética','superior'),('${IES_B}','IES B sintética','superior');
    INSERT INTO public.vertice_courses VALUES ('${DIR}','${IES}','Direito','DIR'),('${ADM}','${IES}','Administração','ADM');
    INSERT INTO public.vertice_memberships VALUES ('${GESTOR}','${IES}','gestor'),('${EQUIPE}','${IES}','equipe'),('${EQUIPE_ENSINO}','${IES}','equipe'),
      ('${COORD}','${IES}','equipe'),('${OUTRO}','${IES_B}','gestor');
    INSERT INTO public.vertice_course_staff_functions VALUES ('${IES}','${DIR}','${COORD}','coordenador',true);
    INSERT INTO public.vertice_learning_staff_scope VALUES ('${EQUIPE_ENSINO}','${IES}','${DIR}',true);
    INSERT INTO storage.objects(bucket_id,name) VALUES ('vertice-documents','${IES}/geral/1.pdf'),('vertice-documents','ac/${IES}/aluno/2.pdf'),
      ('vertice-documents','ac-regulations/${IES}/${DIR}/r_regulamento.pdf'),('vertice-validacoes-ies','${IES}/${id(900)}/00_manifesto_conciliacao.json');
    INSERT INTO public.vertice_doc_prevalidation(institution_id, rules_action) VALUES ('${IES}','ok');`);
  if (migrate) {
    const m = await readMigration('20270102170000_documentos_armazenamento.sql');
    await db.exec(m.slice(m.indexOf('\nbegin;') + 7, m.lastIndexOf('commit;')));
  }
  return db;
}
async function as(db, sub, sql, params = [], { aal = 'aal1', role = 'authenticated' } = {}) {
  await db.query(`select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claim.aal',$2,false), set_config('request.jwt.claim.role',$3,false)`, [sub ?? '', aal ?? '', role]);
  await db.exec(`SET ROLE ${role}`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const put = (db, user, name, opts) => as(db, user, `insert into storage.objects(bucket_id,name) values ('vertice-documents',$1)`, [name], opts);
const del = (db, user, name) => as(db, user, `delete from storage.objects where bucket_id = 'vertice-documents' and name = $1 returning id`, [name]).then((r) => r.rows.length);
const teaching = (course = DIR) => `teaching/${IES}/${course}/atividade/${id(700 + Math.floor(Math.random() * 99))}.pdf`;

test('linha de base: qualquer membro apaga documento e altera a pré-validação; evidência do Ensino é sempre recusada', async (t) => {
  const db = await setup(t, { migrate: false });
  assert.equal(await del(db, EQUIPE, `ac/${IES}/aluno/2.pdf`), 1, 'equipe apagou certificado de AC');
  await assert.rejects(put(db, GESTOR, teaching(), { aal: 'aal2' }), /row-level security/, 'nem o gestor com MFA envia evidência do Ensino');
  await as(db, EQUIPE, `update public.vertice_doc_prevalidation set rules_action = 'x'`);
  assert.equal((await db.query(`select rules_action r from public.vertice_doc_prevalidation`)).rows[0].r, 'x', 'equipe alterou resultado da pré-validação');
});

test('exclusão: ninguém apaga pela API; documentos existentes continuam legíveis', async (t) => {
  const db = await setup(t);
  for (const name of [`${IES}/geral/1.pdf`, `ac/${IES}/aluno/2.pdf`, `ac-regulations/${IES}/${DIR}/r_regulamento.pdf`]) {
    assert.equal(await del(db, GESTOR, name), 0);
    assert.equal((await as(db, EQUIPE, `select count(*)::int n from storage.objects where name = $1`, [name])).rows[0].n, 1, name);
  }
  assert.equal((await as(db, OUTRO, `select count(*)::int n from storage.objects where bucket_id = 'vertice-documents'`)).rows[0].n, 0, 'outra IES não lê');
});

test('envio: gestor e equipe na pasta da IES e em AC; outra IES, anônimo e caminho malformado não', async (t) => {
  const db = await setup(t);
  await put(db, EQUIPE, `${IES}/tcc/a.pdf`);
  await put(db, GESTOR, `ac/${IES}/aluno/b.pdf`);
  await assert.rejects(put(db, OUTRO, `${IES}/tcc/c.pdf`), /row-level security/);
  await assert.rejects(put(db, null, `${IES}/tcc/d.pdf`, { role: 'anon', aal: null }), /permission denied|row-level security/);
  for (const name of [`ac/${'-'.repeat(36)}/x.pdf`, `${'-'.repeat(36)}/x.pdf`, `ac/${IES}`, 'qualquer/coisa.pdf', `teaching/${IES}/nao-uuid/x.pdf`]) {
    await assert.rejects(put(db, GESTOR, name), /row-level security/, name);
  }
  await db.exec(`insert into public.vertice_institution_security values ('${IES}', true)`);
  await assert.rejects(put(db, EQUIPE, `${IES}/tcc/e.pdf`), /row-level security/, 'IES que exige MFA');
  await put(db, EQUIPE, `${IES}/tcc/e.pdf`, { aal: 'aal2' });
});

test('regulamento de AC: só quem decide no curso envia e substitui', async (t) => {
  const db = await setup(t);
  const reg = `ac-regulations/${IES}/${DIR}/nova_regulamento.pdf`;
  await assert.rejects(put(db, EQUIPE, reg), /row-level security/);
  await put(db, COORD, reg);
  assert.equal((await as(db, GESTOR, `update storage.objects set name = name where name = $1 returning id`, [reg])).rows.length, 1, 'substitui (upsert)');
  assert.equal((await as(db, EQUIPE, `update storage.objects set name = name where name = $1 returning id`, [reg])).rows.length, 0);
  await assert.rejects(put(db, COORD, `ac-regulations/${IES}/${ADM}/x_regulamento.pdf`), /row-level security/, 'coordenação de outro curso');
  assert.equal((await as(db, GESTOR, `update storage.objects set name = name where name = $1 returning id`, [`${IES}/geral/1.pdf`])).rows.length, 0, 'demais pastas não são substituídas');
});

test('evidências do Ensino: gestor, coordenação e equipe do curso enviam e leem (regra do Ensino, com MFA)', async (t) => {
  const db = await setup(t);
  const a = teaching();
  await put(db, EQUIPE_ENSINO, a, { aal: 'aal2' });
  await put(db, COORD, teaching(), { aal: 'aal2' });
  await put(db, GESTOR, teaching(ADM), { aal: 'aal2' });
  await assert.rejects(put(db, EQUIPE, teaching(), { aal: 'aal2' }), /row-level security/, 'equipe sem escopo no curso');
  await assert.rejects(put(db, EQUIPE_ENSINO, teaching(ADM), { aal: 'aal2' }), /row-level security/, 'equipe fora do curso');
  await assert.rejects(put(db, OUTRO, teaching(), { aal: 'aal2' }), /row-level security/);
  assert.equal((await as(db, COORD, `select count(*)::int n from storage.objects where name = $1`, [a], { aal: 'aal2' })).rows[0].n, 1);
  assert.equal((await as(db, EQUIPE, `select count(*)::int n from storage.objects where name = $1`, [a], { aal: 'aal2' })).rows[0].n, 0);
});

test('pré-validação só pelo servidor; validação de estrutura legível pelo gestor', async (t) => {
  const db = await setup(t);
  await assert.rejects(as(db, GESTOR, `update public.vertice_doc_prevalidation set rules_action = 'x'`), /permission denied/);
  await assert.rejects(as(db, GESTOR, `insert into public.vertice_doc_prevalidation(institution_id) values ($1)`, [IES]), /permission denied/);
  await assert.rejects(as(db, EQUIPE, `delete from public.vertice_doc_prevalidation`), /permission denied/);
  await assert.rejects(as(db, EQUIPE, `delete from public.vertice_doc_prevalidation_tsv`), /permission denied/);
  assert.equal((await as(db, EQUIPE, `select count(*)::int n from public.vertice_doc_prevalidation`)).rows[0].n, 1);
  assert.equal((await as(db, GESTOR, `select count(*)::int n from storage.objects where bucket_id = 'vertice-validacoes-ies'`)).rows[0].n, 1);
  assert.equal((await as(db, EQUIPE, `select count(*)::int n from storage.objects where bucket_id = 'vertice-validacoes-ies'`)).rows[0].n, 0);
});
