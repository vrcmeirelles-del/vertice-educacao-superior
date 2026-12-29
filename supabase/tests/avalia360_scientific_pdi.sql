\set ON_ERROR_STOP 1
-- Executado após o contrato da V1 na mesma sessão/banco.
select pg_temp.as_user(:'A');
select pg_temp.assert_true(not has_table_privilege('authenticated','public.vertice_scientific_projects','SELECT'),'projetos sem acesso direto');
select pg_temp.assert_true(not has_table_privilege('authenticated','public.vertice_scientific_project_events','INSERT'),'eventos sem acesso direto');
select pg_temp.assert_true(not has_function_privilege('anon','public.vertice_scientific_pdi(uuid,uuid,text,jsonb)','EXECUTE'),'sem RPC anônima');
create temp table proposal as select jsonb_build_object('evidence_id',(select id from evidence),'title','Projeto sintético','target_module','avalia','problem','Problema de teste','hypothesis','Hipótese de teste','protocol','Protocolo de teste','success_criteria','Critérios de teste','ethics_plan','Sem participantes reais') payload;
select pg_temp.expect_error(format('select public.vertice_scientific_pdi(%L,%L,%L,%L)',:'I',:'C','create',((select payload from proposal)||jsonb_build_object('evidence_id',(select id from own)))::text),'42501');
create temp table project as select public.vertice_scientific_pdi(:'I',:'C','create',payload)->>'id' id from proposal;
select pg_temp.assert_true(jsonb_array_length(public.vertice_scientific_pdi(:'I',null,'published','{}')->'items')=0,'Sapiens não vê projetos experimentais');
select pg_temp.expect_error(format('select public.vertice_scientific_pdi(%L,%L,%L,%L)',:'I',:'C','advance',jsonb_build_object('id',(select id from project),'stage',5,'detail','Tentativa de saltar etapa')::text),'22023');
select pg_temp.expect_error(format('select public.vertice_scientific_pdi(%L,%L,%L,%L)',:'I',:'C','advance',jsonb_build_object('id',(select id from project),'stage',4,'detail','Protótipo sem referência')::text),'22023');
select pg_temp.assert_true(public.vertice_scientific_pdi(:'I',:'C','advance',jsonb_build_object('id',(select id from project),'stage',4,'detail','Protótipo de teste','artifact_url','https://github.com/vrcmeirelles-del/vertice-educacao-superior/issues/1'))->>'stage'='4','prototipagem');
select pg_temp.assert_true(public.vertice_scientific_pdi(:'I',:'C','advance',jsonb_build_object('id',(select id from project),'stage',5,'detail','Registro de teste sintético','artifact_url','https://example.org/report'))->>'stage'='5','teste');
select pg_temp.expect_error(format('select public.vertice_scientific_pdi(%L,%L,%L,%L)',:'I',:'C','advance',jsonb_build_object('id',(select id from project),'stage',6,'detail','Validação de autor')::text),'42501');
select pg_temp.as_user(:'B');
select pg_temp.assert_true(public.vertice_scientific_pdi(:'I',:'C','advance',jsonb_build_object('id',(select id from project),'stage',6,'detail','Validação independente sintética'))->>'stage'='6','validação independente');
select pg_temp.assert_true(public.vertice_scientific_pdi(:'I',:'C','advance',jsonb_build_object('id',(select id from project),'stage',7,'detail','Incorporação de teste','artifact_url','https://github.com/vrcmeirelles-del/vertice-educacao-superior/pull/1'))->>'stage'='7','incorporação');
select pg_temp.assert_true(jsonb_array_length(public.vertice_scientific_pdi(:'I',:'C','list','{}')->'items'->0->'events')=5,'histórico de cinco etapas');
select pg_temp.assert_true(jsonb_array_length(public.vertice_scientific_pdi(:'I',null,'published','{}')->'items')=1,'Sapiens vê validado');
select pg_temp.as_user(:'X');
select pg_temp.assert_true(jsonb_array_length(public.vertice_scientific_pdi(:'I',null,'published','{}')->'items')=0,'Sapiens sem vínculo não vê projeto');
select pg_temp.expect_error(format('select public.vertice_scientific_pdi(%L,%L,%L,%L)',:'I',:'C','list','{}'),'42501');
\echo SCIENTIFIC_PDI_OK
