-- Testes do Avalia 360° Escolar — Etapa 1 (estúdio).
-- Requer fixtures/avalia_escola_stubs.sql + migrações 20261228200000 (fundação)
-- e 20261228210000 (estúdio) aplicadas. Disciplina/ano próprios (História/2028)
-- para não depender dos registros do teste da fundação.
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text, aal text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub',u,'aal',aal)::text, false) $$;
create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
begin execute sql; raise exception 'esperava erro % em: %', code, sql;
exception when others then if sqlstate<>code then raise exception 'erro % (esperado %): %', sqlstate, code, sqlerrm; end if; end $$;
\set E '''eeeeeeee-0000-0000-0000-000000000001'''
\set S '''55555555-0000-0000-0000-000000000001'''
\set S2 '''55555555-0000-0000-0000-000000000002'''
\set QH '''{"meta":{"title":"Prova de História","schoolYear":2028,"termPeriod":"trimestre_2","purpose":"somativa"},"questions":[{"id":"q1","disciplineId":"História","kind":"objetiva","statement":"Em que ano foi proclamada a República no Brasil?","images":[]}]}'''

-- 1. Dois cadernos de História: um do diretor pedagógico, um do master
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
create temp table a as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'História','create',:QH::jsonb) j;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
create temp table b as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'História','create',:QH::jsonb) j;

-- 2. Lista com filtros: disciplina isola; autoria, etapa, ano, período e situação filtram
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História')))=2 as lista_dois \gset
\if :lista_dois \else \echo FALHA lista_dois \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','mineOnly',true)))=1 as lista_so_meus \gset
\if :lista_so_meus \else \echo FALHA lista_so_meus \quit \endif
select (public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','mineOnly',true))->0->>'mine')='true' as lista_marca_autoria \gset
\if :lista_marca_autoria \else \echo FALHA lista_marca_autoria \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','segmentId',:S)))=2 as lista_etapa \gset
\if :lista_etapa \else \echo FALHA lista_etapa \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','schoolYear',2028)))=2
   and jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','schoolYear',2027)))=0 as lista_ano \gset
\if :lista_ano \else \echo FALHA lista_ano \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','termPeriod','trimestre_2')))=2
   and jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','termPeriod','bimestre_1')))=0 as lista_periodo \gset
\if :lista_periodo \else \echo FALHA lista_periodo \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','status','draft')))=2
   and jsonb_array_length(public.vertice_avalia_escola_drafts_list(:E::uuid,jsonb_build_object('discipline','História','status','validated')))=0 as lista_situacao \gset
\if :lista_situacao \else \echo FALHA lista_situacao \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_drafts_list(%L,%L)', :E, '{"status":"publicada"}'), '22023');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_drafts_list(%L,%L)', :E, '{}'), '42501');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');

-- 3. Duplicar: cópia nova, em rascunho, revisão 1, título com (cópia), histórico próprio
create temp table dup as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'História','duplicate',
  jsonb_build_object('id',(select j->>'id' from a))) j;
select (j->>'id')<>(select j->>'id' from a) and (j->>'revision')='1' and (j->>'status')='draft' as duplicou from dup \gset
\if :duplicou \else \echo FALHA duplicou \quit \endif
select title like '%(cópia)' as titulo_copia from public.vertice_avalia_escola_drafts where id::text=(select j->>'id' from dup) \gset
\if :titulo_copia \else \echo FALHA titulo_copia \quit \endif
select count(*)=1 as copia_historico from public.vertice_avalia_escola_draft_revisions where draft_id::text=(select j->>'id' from dup) \gset
\if :copia_historico \else \echo FALHA copia_historico \quit \endif
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'História','duplicate',
  jsonb_build_object('id',(select j->>'id' from a))::text), '42501');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');

-- 4. Excluir: cópia some (get -> P0002); caderno fora de rascunho não exclui
select (public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'História','delete',
  jsonb_build_object('id',(select j->>'id' from dup)))->>'deleted')='true' as excluiu \gset
\if :excluiu \else \echo FALHA excluiu \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'História','get',
  jsonb_build_object('id',(select j->>'id' from dup))::text), 'P0002');
update public.vertice_avalia_escola_drafts set status='submitted' where id::text=(select j->>'id' from b);
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'História','delete',
  jsonb_build_object('id',(select j->>'id' from b))::text), '23514');
update public.vertice_avalia_escola_drafts set status='draft' where id::text=(select j->>'id' from b);
select (public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'História','delete',
  jsonb_build_object('id',(select j->>'id' from b)))->>'deleted')='true' as excluiu_alheio \gset
\if :excluiu_alheio \else \echo FALHA excluiu_alheio \quit \endif
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');

-- 5. Banco: curadoria simples muda a situação e a lista reflete
create temp table bk as select public.vertice_avalia_escola_bank(:E::uuid,:S::uuid,'História','save',
  jsonb_build_object('record',jsonb_build_object('bankId',gen_random_uuid(),'question',(:QH::jsonb)->'questions'->0,
    'skill',jsonb_build_object('code','EF89HI01','title','Analisar fontes históricas')))) j;
select (j->>'status')='rascunho' as banco_rascunho from bk \gset
\if :banco_rascunho \else \echo FALHA banco_rascunho \quit \endif
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select (public.vertice_avalia_escola_bank(:E::uuid,:S::uuid,'História','set_status',
  jsonb_build_object('bankId',(select j->>'bankId' from bk),'status','em_curadoria'))->>'status')='em_curadoria' as curadoria_1 \gset
\if :curadoria_1 \else \echo FALHA curadoria_1 \quit \endif
select (public.vertice_avalia_escola_bank(:E::uuid,:S::uuid,'História','set_status',
  jsonb_build_object('bankId',(select j->>'bankId' from bk),'status','validada'))->>'status')='validada' as curadoria_2 \gset
\if :curadoria_2 \else \echo FALHA curadoria_2 \quit \endif
select (public.vertice_avalia_escola_bank(:E::uuid,:S::uuid,'História','list','{}')->0->>'status')='validada' as lista_reflete \gset
\if :lista_reflete \else \echo FALHA lista_reflete \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_bank(%L,%L,%L,%L,%L)', :E, :S, 'História','set_status',
  jsonb_build_object('bankId',(select j->>'bankId' from bk),'status','publicada')::text), '22023');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_bank(%L,%L,%L,%L,%L)', :E, :S, 'História','set_status',
  jsonb_build_object('bankId',gen_random_uuid(),'status','validada')::text), 'P0002');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');

-- 6. Mídia: prepare emite caminho no bucket lógico da escola e grava pendente
create temp table mp as select public.vertice_avalia_escola_media_prepare(:E::uuid,:S::uuid,'História','q1',repeat('a',64),'image/png',1234) j;
select (j->>'path') like (:E||'/'||:S||'/%') as caminho_escola from mp \gset
\if :caminho_escola \else \echo FALHA caminho_escola \quit \endif
select status='pending' as midia_pendente from public.vertice_avalia_escola_media where id::text=(select j->>'imageId' from mp) \gset
\if :midia_pendente \else \echo FALHA midia_pendente \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_media_prepare(%L,%L,%L,%L,%L,%L,%L)', :E, :S, 'História','q1', repeat('a',64), 'image/gif', 1234), '22023');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_media_prepare(%L,%L,%L,%L,%L,%L,%L)', :E, :S2, 'História','q1', repeat('a',64), 'image/png', 1234), '22023');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_media_prepare(%L,%L,%L,%L,%L,%L,%L)', :E, :S, 'História','q1', repeat('a',64), 'image/png', 1234), '42501');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');

-- 7. Caderno com imagem pendente é recusado; confirmada, salva e a leitura devolve a imagem
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'História','create',
  jsonb_set(:QH::jsonb,'{questions,0,images}',jsonb_build_array(jsonb_build_object('imageId',(select j->>'imageId' from mp),'path',(select j->>'path' from mp),'sha256',repeat('a',64))))::text), '22023');
update public.vertice_avalia_escola_media set status='confirmed', confirmed_at=now() where id::text=(select j->>'imageId' from mp);
create temp table comimg as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'História','create',
  jsonb_set(:QH::jsonb,'{questions,0,images}',jsonb_build_array(jsonb_build_object('imageId',(select j->>'imageId' from mp),'path',(select j->>'path' from mp),'sha256',repeat('a',64))))) j;
select jsonb_array_length(public.vertice_avalia_escola_draft_media(:E::uuid,:S::uuid,'História',(select (j->>'id')::uuid from comimg)))=1 as leitura_uma \gset
\if :leitura_uma \else \echo FALHA leitura_uma \quit \endif
select (public.vertice_avalia_escola_draft_media(:E::uuid,:S::uuid,'História',(select (j->>'id')::uuid from comimg))->0->>'questionId')='q1' as leitura_questao \gset
\if :leitura_questao \else \echo FALHA leitura_questao \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_draft_media(:E::uuid,:S::uuid,'História',(select (j->>'id')::uuid from a)))=0 as leitura_vazia \gset
\if :leitura_vazia \else \echo FALHA leitura_vazia \quit \endif

\echo AVALIA_ESCOLA_ESTUDIO_SQL_TESTS_OK
