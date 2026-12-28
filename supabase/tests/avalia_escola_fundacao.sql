-- Testes do Avalia 360° Escolar — Etapa 0 (fundação).
-- Requer fixtures/avalia_escola_stubs.sql + a migração 20261228200000 aplicados.
-- Usuários: 1111 = diretor_pedagogico (escola), 2222 = master (escola),
-- 3333 = leitor (escola), 4444 = sem vínculo, 5555 = diretor_geral (IES superior).
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text, aal text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub',u,'aal',aal)::text, false) $$;
create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
begin execute sql; raise exception 'esperava erro % em: %', code, sql;
exception when others then if sqlstate<>code then raise exception 'erro % (esperado %): %', sqlstate, code, sqlerrm; end if; end $$;
\set E '''eeeeeeee-0000-0000-0000-000000000001'''
\set S '''55555555-0000-0000-0000-000000000001'''
\set S2 '''55555555-0000-0000-0000-000000000002'''
\set I '''aaaaaaaa-0000-0000-0000-000000000001'''
\set Q '''{"meta":{"title":"Avaliação diagnóstica","schoolYear":2027,"termPeriod":"bimestre_1","purpose":"diagnostica"},"questions":[{"id":"q1","disciplineId":"Matemática","kind":"objetiva","statement":"Quanto é dois mais dois?","images":[]}]}'''

-- 1. Sem MFA não grava
select pg_temp.as_user('11111111-1111-1111-1111-111111111111','aal1');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','create', :Q), '42501');
-- 2. Tier superior não entra, mesmo com papel de gestão na IES
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :I, :S, 'Matemática','create', :Q), '42501');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_bank(%L,%L,%L,%L,%L)', :I, :S, 'Matemática','list', '{}'), '42501');
-- 3. Papel sem gestão (leitor) e usuário sem vínculo não entram
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','create', :Q), '42501');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','list', '{}'), '42501');
-- 4. Etapa de outra escola é recusada
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S2, 'Matemática','create', :Q), '22023');
-- 5. Gestão cria; versão 1
create temp table r as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'Matemática','create',:Q::jsonb) j;
select (j->>'revision')='1' as criou_v1 from r \gset
\if :criou_v1 \else \echo FALHA criou_v1 \quit \endif
-- 6. Atualiza com revisão correta -> 2; revisão antiga -> conflito; histórico tem 2 versões
select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'matemática','update',:Q::jsonb || jsonb_build_object('id',(select j->>'id' from r),'expectedRevision',1))->>'revision' = '2' as v2 \gset
\if :v2 \else \echo FALHA v2 \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','update', (:Q::jsonb || jsonb_build_object('id',(select j->>'id' from r),'expectedRevision',1))::text), '40001');
select count(*)=2 as historico from public.vertice_avalia_escola_draft_revisions where draft_id::text=(select j->>'id' from r) \gset
\if :historico \else \echo FALHA historico \quit \endif
-- 7. Leitura: autor e outra gestão leem; período/ano voltam na lista
select (public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'Matemática','get',jsonb_build_object('id',(select j->>'id' from r)))->'snapshot'->'questions'->0->>'id')='q1' as autor_le \gset
\if :autor_le \else \echo FALHA autor_le \quit \endif
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select (public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'Matemática','list','{}')->0->>'termPeriod')='bimestre_1'
   and (public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'Matemática','list','{}')->0->>'schoolYear')='2027' as gestao_lista \gset
\if :gestao_lista \else \echo FALHA gestao_lista \quit \endif
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
-- 8. Período fora da lista fechada e ano inválido são recusados
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','create',
  jsonb_set(:Q::jsonb,'{meta,termPeriod}','"bimestre_5"')::text), '22023');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','create',
  jsonb_set(:Q::jsonb,'{meta,schoolYear}','"abc"')::text), '22023');
-- 9. Questão de outra disciplina é recusada
select pg_temp.expect_error(format('select public.vertice_avalia_escola_draft(%L,%L,%L,%L,%L)', :E, :S, 'Português','create', :Q), '22023');
-- 10. Banco: salva com habilidade BNCC (chave hab:), lista, recusa duplicado
create temp table b as select public.vertice_avalia_escola_bank(:E::uuid,:S::uuid,'Matemática','save',
  jsonb_build_object('record',jsonb_build_object('bankId',gen_random_uuid(),'question',(:Q::jsonb)->'questions'->0,
    'skill',jsonb_build_object('code','EF05MA01','title','Resolver problemas de adição')))) j;
select (j->>'skillKey')='hab:EF05MA01|Resolver problemas de adição' as chave_hab from b \gset
\if :chave_hab \else \echo FALHA chave_hab \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_bank(:E::uuid,:S::uuid,'matemática','list','{}'))>=1 as banco from b \gset
\if :banco \else \echo FALHA banco \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_bank(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','save',
  jsonb_build_object('record',jsonb_build_object('bankId',(select j->>'bankId' from b),'question',(:Q::jsonb)->'questions'->0))::text), '23505');
-- 11. Banco sem habilidade continua utilizável; habilidade sem código é recusada
select (public.vertice_avalia_escola_bank(:E::uuid,:S::uuid,'Matemática','save',
  jsonb_build_object('record',jsonb_build_object('bankId',gen_random_uuid(),'question',(:Q::jsonb)->'questions'->0)))->>'skillKey') is null as sem_habilidade \gset
\if :sem_habilidade \else \echo FALHA sem_habilidade \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_bank(%L,%L,%L,%L,%L)', :E, :S, 'Matemática','save',
  jsonb_build_object('record',jsonb_build_object('bankId',gen_random_uuid(),'question',(:Q::jsonb)->'questions'->0,
    'skill',jsonb_build_object('code','','title','Sem código')))::text), '22023');
-- 12. Nenhuma leitura direta das tabelas
set role authenticated;
select pg_temp.expect_error('select * from public.vertice_avalia_escola_drafts', '42501');
select pg_temp.expect_error('select * from public.vertice_avalia_escola_bank', '42501');
reset role;
\echo AVALIA_ESCOLA_SQL_TESTS_OK
