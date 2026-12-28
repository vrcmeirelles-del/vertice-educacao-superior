-- Testes do Catálogo BNCC das Escolas.
-- Requer fixtures/avalia_escola_stubs.sql + fixtures/bncc_items_stub.sql +
-- a migração 20261228230000 aplicados.
-- Usuários: 1111 = diretor_pedagogico (escola), 2222 = master (escola),
-- 3333 = leitor (escola), 4444 = sem vínculo, 5555 = diretor_geral (IES superior).
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text, aal text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub',u,'aal',aal)::text, false) $$;
create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
begin execute sql; raise exception 'esperava erro % em: %', code, sql;
exception when others then if sqlstate<>code then raise exception 'erro % (esperado %): %', sqlstate, code, sqlerrm; end if; end $$;
\set E '''eeeeeeee-0000-0000-0000-000000000001'''
\set E2 '''eeeeeeee-0000-0000-0000-000000000002'''
\set I '''aaaaaaaa-0000-0000-0000-000000000001'''
-- Segunda escola com gestão do mesmo master, para o teste de isolamento.
insert into public.role_stub values ('22222222-2222-2222-2222-222222222222','eeeeeeee-0000-0000-0000-000000000002','master');

-- 1. Sem MFA não entra
select pg_temp.as_user('11111111-1111-1111-1111-111111111111','aal1');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'get', '{}'), '42501');
-- 2. Tier superior não entra, mesmo com papel de gestão na IES
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :I, 'get', '{}'), '42501');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :I, 'search', '{}'), '42501');
-- 3. Leitor e usuário sem vínculo não entram
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'save', '{"skills":[]}'), '42501');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'get', '{}'), '42501');

-- 4. Carga nacional idempotente: upsert 2× não duplica e atualiza o texto
select vertice_private.bncc_reference_upsert('[
 {"stage":"EF","kind":"habilidade","code":"EF05MA01","component":"Matemática","year_label":"5º ano","description":"Texto de carga atualizado da habilidade EF05MA01.","source":"Fonte de teste"},
 {"stage":"EF","kind":"habilidade","code":"EF07MA01","component":"Matemática","year_label":"7º ano","description":"Texto de carga da habilidade EF07MA01.","source":"Fonte de teste"}]'::jsonb) = 2 as carga_1 \gset
\if :carga_1 \else \echo FALHA carga_1 \quit \endif
select vertice_private.bncc_reference_upsert('[
 {"stage":"EF","kind":"habilidade","code":"EF05MA01","component":"Matemática","year_label":"5º ano","description":"Texto de carga atualizado da habilidade EF05MA01.","source":"Fonte de teste"},
 {"stage":"EF","kind":"habilidade","code":"EF07MA01","component":"Matemática","year_label":"7º ano","description":"Texto de carga da habilidade EF07MA01.","source":"Fonte de teste"}]'::jsonb) = 2 as carga_2 \gset
\if :carga_2 \else \echo FALHA carga_2 \quit \endif
select count(*)=4 as total_ref from public.bncc_items where kind='habilidade' \gset
\if :total_ref \else \echo FALHA total_ref \quit \endif
select description='Texto de carga atualizado da habilidade EF05MA01.' as texto_atualizado from public.bncc_items where code='EF05MA01' \gset
\if :texto_atualizado \else \echo FALHA texto_atualizado \quit \endif
select pg_temp.expect_error('select vertice_private.bncc_reference_upsert(''[{"stage":"XX","kind":"habilidade","code":"EF01MA01","description":"x","source":"y"}]'')', '22023');

-- 5. Estado inicial: sem catálogo; publicar sem rascunho é recusado
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
create temp table g0 as select public.vertice_escola_bncc_catalog(:E::uuid,'get','{}'::jsonb) j;
select (j->'catalog')='null'::jsonb and jsonb_array_length(j->'skills')=0 and (j->>'referenceCount')='4' as inicial from g0 \gset
\if :inicial \else \echo FALHA inicial \quit \endif
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'publish', '{}'), '23514');
-- 6. Rascunho vazio pode ser salvo, mas não publicado
select (public.vertice_escola_bncc_catalog(:E::uuid,'save','{"skills":[],"referenceNote":"Catálogo BNCC da escola (projeto pedagógico)."}'::jsonb)->'catalog'->>'version')='1' as draft_v1 \gset
\if :draft_v1 \else \echo FALHA draft_v1 \quit \endif
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'publish', '{}'), '23514');

-- 7. Importação da referência: importa, e repetir não duplica
create temp table imp1 as select public.vertice_escola_bncc_catalog(:E::uuid,'import_reference',
  '{"itemIds":["bbbbbbbb-0000-0000-0000-000000000001","bbbbbbbb-0000-0000-0000-000000000002"]}'::jsonb) j;
select (j->>'imported')='2' and (j->>'skipped')='0' and jsonb_array_length(j->'skills')=2 as importou from imp1 \gset
\if :importou \else \echo FALHA importou \quit \endif
create temp table imp2 as select public.vertice_escola_bncc_catalog(:E::uuid,'import_reference',
  '{"itemIds":["bbbbbbbb-0000-0000-0000-000000000001","bbbbbbbb-0000-0000-0000-000000000002"]}'::jsonb) j;
select (j->>'imported')='0' and (j->>'skipped')='2' and jsonb_array_length(j->'skills')=2 as nao_duplicou from imp2 \gset
\if :nao_duplicou \else \echo FALHA nao_duplicou \quit \endif

-- 8. Save completo: nacional com texto adulterado no payload é derivado da
-- referência no servidor (complemento local não sobrescreve a carga nacional)
create temp table sv as select public.vertice_escola_bncc_catalog(:E::uuid,'save',jsonb_build_object(
  'referenceNote','Catálogo BNCC da escola (projeto pedagógico).',
  'skills', jsonb_build_array(
    jsonb_build_object('code','EF05MA01','title','TÍTULO ADULTERADO','description','descrição adulterada','stage','EM','component','Outro','yearLabel','','origin','nacional','bnccItemId','bbbbbbbb-0000-0000-0000-000000000001'),
    jsonb_build_object('code','EF06MA01','title','qualquer','description','','stage','EF','component','Matemática','yearLabel','','origin','nacional','bnccItemId','bbbbbbbb-0000-0000-0000-000000000002'),
    jsonb_build_object('code','LOC01','title','Habilidade local da escola','description','Complemento local.','stage','EF','component','Matemática','yearLabel','5º ano','origin','local')
  ))) j;
select jsonb_array_length(j->'skills')=3 as salvou_3 from sv \gset
\if :salvou_3 \else \echo FALHA salvou_3 \quit \endif
select (j->'skills'->0->>'title') = (select left(description,200) from public.bncc_items where code='EF05MA01')
   and (j->'skills'->0->>'stage')='EF' and (j->'skills'->0->>'component')='Matemática' as nacional_derivado from sv \gset
\if :nacional_derivado \else \echo FALHA nacional_derivado \quit \endif
select (j->'skills'->0->>'skillKey') = 'hab:EF05MA01|' || (select left(description,200) from public.bncc_items where code='EF05MA01') as chave_hab from sv \gset
\if :chave_hab \else \echo FALHA chave_hab \quit \endif
select (j->'skills'->2->>'origin')='local' and (j->'skills'->2->>'skillKey')='hab:LOC01|Habilidade local da escola' as local_ok from sv \gset
\if :local_ok \else \echo FALHA local_ok \quit \endif

-- 9. Recusas de save: código local que existe na referência; código repetido;
-- etapa inválida; conflito de versão (catalogId de outra sessão)
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'save',
  '{"skills":[{"code":"EF07MA01","title":"Cópia local de código nacional","stage":"EF","component":"Matemática","origin":"local"}]}'), '22023');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'save',
  '{"skills":[{"code":"LOC02","title":"Uma","stage":"EF","component":"Arte","origin":"local"},{"code":"loc02","title":"Outra","stage":"EF","component":"Arte","origin":"local"}]}'), '22023');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'save',
  '{"skills":[{"code":"LOC03","title":"Uma","stage":"XX","component":"Arte","origin":"local"}]}'), '22023');
select pg_temp.expect_error(format('select public.vertice_escola_bncc_catalog(%L,%L,%L)', :E, 'save',
  '{"catalogId":"99999999-9999-9999-9999-999999999999","skills":[]}'), '40001');

-- 10. Busca do Avalia só enxerga o catálogo PUBLICADO
select jsonb_array_length(public.vertice_escola_bncc_catalog(:E::uuid,'search','{}'::jsonb))=0 as busca_sem_publicado \gset
\if :busca_sem_publicado \else \echo FALHA busca_sem_publicado \quit \endif
select (public.vertice_escola_bncc_catalog(:E::uuid,'publish','{}'::jsonb)->>'publishedVersion')='1' as publicou_v1 \gset
\if :publicou_v1 \else \echo FALHA publicou_v1 \quit \endif
select jsonb_array_length(public.vertice_escola_bncc_catalog(:E::uuid,'search','{"component":"Matemática"}'::jsonb))=3 as busca_componente \gset
\if :busca_componente \else \echo FALHA busca_componente \quit \endif
select jsonb_array_length(public.vertice_escola_bncc_catalog(:E::uuid,'search','{"query":"loc01"}'::jsonb))=1 as busca_texto \gset
\if :busca_texto \else \echo FALHA busca_texto \quit \endif
select (public.vertice_escola_bncc_catalog(:E::uuid,'search','{"query":"EF05MA01"}'::jsonb)->0->>'skillKey')
   = 'hab:EF05MA01|' || (select left(description,200) from public.bncc_items where code='EF05MA01') as busca_chave from sv \gset
\if :busca_chave \else \echo FALHA busca_chave \quit \endif
-- 11. Isolamento: a outra escola não enxerga o catálogo publicado desta
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select jsonb_array_length(public.vertice_escola_bncc_catalog(:E2::uuid,'search','{}'::jsonb))=0 as outra_escola_vazia \gset
\if :outra_escola_vazia \else \echo FALHA outra_escola_vazia \quit \endif
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');

-- 12. Nova versão: salvar após publicar cria o rascunho v2 como cópia do
-- publicado; publicar de novo promove a v2
create temp table sv2 as select public.vertice_escola_bncc_catalog(:E::uuid,'save',jsonb_build_object(
  'skills',(select j->'skills' from sv))) j;
select (j->'catalog'->>'version')='2' and (j->'catalog'->>'status')='draft' and jsonb_array_length(j->'skills')=3 as draft_v2 from sv2 \gset
\if :draft_v2 \else \echo FALHA draft_v2 \quit \endif
select (public.vertice_escola_bncc_catalog(:E::uuid,'publish','{}'::jsonb)->>'publishedVersion')='2' as publicou_v2 \gset
\if :publicou_v2 \else \echo FALHA publicou_v2 \quit \endif

-- 13. Nenhuma leitura direta das tabelas do catálogo
set role authenticated;
select pg_temp.expect_error('select * from public.vertice_escola_bncc_catalogs', '42501');
select pg_temp.expect_error('select * from public.vertice_escola_bncc_skills', '42501');
reset role;
\echo AVALIA_ESCOLA_BNCC_SQL_TESTS_OK
