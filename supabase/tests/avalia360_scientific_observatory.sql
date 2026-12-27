\set ON_ERROR_STOP 1
-- Banco descartável: carregar fixtures/avalia360_stubs.sql e o candidato antes deste teste.
create or replace function pg_temp.as_user(u text,aal text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims',json_build_object('sub',u,'aal',aal)::text,false) $$;
create or replace function pg_temp.assert_true(v boolean,description text) returns void language plpgsql as
$$ begin if v is distinct from true then raise exception 'FALHA: %',description; end if; end $$;
create or replace function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as
$$ begin execute statement; raise exception 'Esperava erro %',expected;
 exception when others then if sqlstate<>expected then raise exception 'Esperado %, recebido %: %',expected,sqlstate,sqlerrm; end if; end $$;
\set I 'aaaaaaaa-0000-0000-0000-000000000001'
\set C 'cccccccc-0000-0000-0000-000000000001'
\set D 'cccccccc-0000-0000-0000-000000000002'
\set A '11111111-1111-1111-1111-111111111111'
\set B '22222222-2222-2222-2222-222222222222'
\set X '33333333-3333-3333-3333-333333333333'
insert into public.vertice_courses values(:'D',:'I','Curso sem vínculo');
select pg_temp.assert_true(not has_table_privilege('authenticated','public.vertice_avalia_scientific_evidence','SELECT'),'sem acesso direto');
select pg_temp.assert_true(not has_function_privilege('anon','public.vertice_avalia_scientific_observatory(uuid,uuid,text,jsonb)','EXECUTE'),'sem RPC anônima');
select pg_temp.as_user(:'A','aal1');
select pg_temp.expect_error(format('select public.vertice_avalia_scientific_observatory(%L,%L,%L,%L)',:'I',:'C','list','{}'),'42501');
select pg_temp.as_user(:'A');
create temp table sample as select jsonb_build_object('title','Estudo sintético para teste','source_url','https://example.org/teste','doi','10.0000/teste','checked_at',current_date,'topic','rubricas','access_level','parcial','methodology','Amostra sintética','findings','Resultados de teste','limitations','Sem validade externa','application','Teste de fluxo') as payload;
create temp table evidence as select public.vertice_avalia_scientific_observatory(:'I',:'C','submit',payload)->>'id' as id from sample;
select pg_temp.assert_true(jsonb_array_length(public.vertice_avalia_scientific_observatory(:'I',null,'approved','{}')->'items')=0,'Sapiens não vê pendentes');
select pg_temp.expect_error(format('select public.vertice_avalia_scientific_observatory(%L,%L,%L,%L)',:'I',:'C','submit',(select payload::text from sample)),'23505');
select pg_temp.expect_error(format('select public.vertice_avalia_scientific_observatory(%L,%L,%L,%L)',:'I',:'D','list','{}'),'42501');
select pg_temp.expect_error(format('select public.vertice_avalia_scientific_observatory(%L,%L,%L,%L)',:'I',:'C','review',jsonb_build_object('id',(select id from evidence),'decision','approved','note','teste')::text),'42501');
select pg_temp.as_user(:'B');
create temp table own as select public.vertice_avalia_scientific_observatory(:'I',:'C','submit',payload||'{"source_url":"https://example.org/proprio","doi":"10.0000/proprio"}'::jsonb)->>'id' as id from sample;
select pg_temp.expect_error(format('select public.vertice_avalia_scientific_observatory(%L,%L,%L,%L)',:'I',:'C','review',jsonb_build_object('id',(select id from own),'decision','approved','note','teste')::text),'42501');
select pg_temp.assert_true(public.vertice_avalia_scientific_observatory(:'I',:'C','review',jsonb_build_object('id',(select id from evidence),'decision','approved','note','Revisão independente de teste'))->>'status'='approved','homologação');
select pg_temp.expect_error(format('select public.vertice_avalia_scientific_observatory(%L,%L,%L,%L)',:'I',:'C','review',jsonb_build_object('id',(select id from evidence),'decision','rejected','note','repetição')::text),'42501');
select pg_temp.assert_true(jsonb_array_length(public.vertice_avalia_scientific_observatory(:'I',null,'approved','{}')->'items')=1,'Sapiens apenas homologadas');
select pg_temp.as_user(:'X');
select pg_temp.assert_true(jsonb_array_length(public.vertice_avalia_scientific_observatory(:'I',null,'approved','{}')->'items')=0,'Sapiens sem vínculo não vê evidência');
select pg_temp.expect_error(format('select public.vertice_avalia_scientific_observatory(%L,%L,%L,%L)',:'I',:'C','list','{}'),'42501');
\echo AVALIA360_SCIENTIFIC_OBSERVATORY_OK
