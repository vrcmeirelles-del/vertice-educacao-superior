-- Teste em banco SINTÉTICO e descartável (nunca em produção).
-- Cria o esqueleto mínimo, aplica a migração real e confere contagens,
-- escopo por instituição/curso e recusas. Rodar da raiz do repositório:
--   psql -v ON_ERROR_STOP=1 -d <banco_descartavel> -f supabase/tests/fantasmas_evidencia_frequencia.sql
create role anon; create role authenticated;
create schema auth; create schema vertice_private;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid',true),'')::uuid $$;
create function vertice_private.member_role(uuid) returns text language sql stable as $$
 select case when $1 = '10000000-0000-0000-0000-000000000001' then nullif(current_setting('t.role',true),'') end $$;
create table public.vertice_learning_staff_scope(institution_id uuid, course_id uuid, user_id uuid, active boolean);
create table vertice_private.vertice_student_transcripts(id uuid primary key, institution_id uuid, course_id uuid, enrollment text);
create table vertice_private.vertice_student_transcript_entries(transcript_id uuid, situation text, grade numeric, hours integer, absences integer);
create table vertice_private.vertice_student_attendance_imports(id uuid primary key, institution_id uuid, course_id uuid);
create table vertice_private.vertice_student_attendance_entries(import_id uuid, enrollment text, situation text, absences integer,
 grade_av1 numeric, grade_av2 numeric, grade_ef numeric, grade_mf numeric, grade_rf numeric);
\set i1 '''10000000-0000-0000-0000-000000000001'''
\set i2 '''10000000-0000-0000-0000-000000000002'''
\set c1 '''20000000-0000-0000-0000-000000000001'''
\set c2 '''20000000-0000-0000-0000-000000000002'''
insert into vertice_private.vertice_student_transcripts values
 ('30000000-0000-0000-0000-000000000001',:i1,:c1,'90000001'),
 ('30000000-0000-0000-0000-000000000002',:i1,:c2,'90000002'),
 ('30000000-0000-0000-0000-000000000003',:i2,:c1,'90000003');
insert into vertice_private.vertice_student_transcript_entries values
 ('30000000-0000-0000-0000-000000000001','RF',0,60,16),
 ('30000000-0000-0000-0000-000000000001','RF',0,60,15),
 ('30000000-0000-0000-0000-000000000001','CU',null,60,null),
 ('30000000-0000-0000-0000-000000000003','AD',9,60,0);
insert into vertice_private.vertice_student_attendance_imports values
 ('40000000-0000-0000-0000-000000000001',:i1,:c1),('40000000-0000-0000-0000-000000000002',:i1,:c2);
insert into vertice_private.vertice_student_attendance_entries(import_id,enrollment,situation,absences,grade_av1) values
 ('40000000-0000-0000-0000-000000000001','90000001','TR',null,null),
 ('40000000-0000-0000-0000-000000000001','90000001','RF',20,2),
 ('40000000-0000-0000-0000-000000000002','90000001','AP',0,9);
\i supabase/migrations_nao_aplicadas/20261224090000_fantasmas_evidencia_frequencia.sql
\i supabase/migrations_nao_aplicadas/20261224090000_fantasmas_evidencia_frequencia.sql
select set_config('t.uid','50000000-0000-0000-0000-000000000001',false), set_config('t.role','gestor',false);
set role authenticated;
do $$
declare r jsonb; a jsonb; i1 uuid := '10000000-0000-0000-0000-000000000001'; ok boolean;
begin
 r := public.vertice_ghost_evidence(i1);
 assert jsonb_array_length(r->'records') = 2, 'instituição alheia vazou';
 select value into a from jsonb_array_elements(r->'records') where value->>'id' like '%0001';
 assert a->'transcript' = '{"total":3,"approved":0,"inProgress":1,"rf":2,"graded":0,"declared":2,"absences":31,"overLimit":1}'::jsonb, a::text;
 -- TR do Resumo final é trancado; linha de outro curso não entra.
 assert a->'summary' = '{"total":2,"approved":0,"rf":1,"graded":1,"declared":1,"absences":20}'::jsonb, a::text;
 select value into a from jsonb_array_elements(r->'records') where value->>'id' like '%0002';
 assert a->'summary' = 'null'::jsonb and (a->'transcript'->>'total')::int = 0, a::text;

 perform set_config('t.role','coordenador',false);
 assert jsonb_array_length(public.vertice_ghost_evidence(i1)->'records') = 0, 'coordenador sem vínculo leu dados';

 foreach r in array array['"leitor"'::jsonb,'""'::jsonb] loop
  perform set_config('t.role', r #>> '{}', false); ok := false;
  begin perform public.vertice_ghost_evidence(i1); exception when insufficient_privilege then ok := true; end;
  assert ok, 'papel recusado passou: ' || r::text;
 end loop;
end $$;
reset role;
insert into public.vertice_learning_staff_scope values (:i1,:c1,'50000000-0000-0000-0000-000000000001',true);
select set_config('t.role','coordenador',false);
set role authenticated;
do $$ begin
 assert jsonb_array_length(public.vertice_ghost_evidence('10000000-0000-0000-0000-000000000001')->'records') = 1, 'escopo de curso';
end $$;
reset role;
do $$ begin assert not has_function_privilege('anon','public.vertice_ghost_evidence(uuid)','execute'), 'anon executa'; end $$;
select 'OK' as resultado;
