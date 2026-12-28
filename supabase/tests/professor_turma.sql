-- Banco SINTÉTICO e descartável (nunca em produção). Da raiz do repositório:
--   psql -v ON_ERROR_STOP=1 -d <banco_descartavel> -f supabase/tests/professor_turma.sql
create role anon; create role authenticated;
create schema auth; create schema vertice_private; grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select '50000000-0000-0000-0000-000000000001'::uuid $$;
create function vertice_private.member_role(uuid) returns text language sql stable as $$ select nullif(current_setting('t.role',true),'') $$;
create table public.vertice_institutions(id uuid primary key);
create table public.vertice_courses(id uuid primary key, institution_id uuid, name text);
create table public.vertice_learning_staff_scope(institution_id uuid, course_id uuid, user_id uuid, active boolean);
create table vertice_private.vertice_curricular_matrices(id uuid primary key, institution_id uuid, course_id uuid, label text, version int, status text);
create table vertice_private.vertice_curricular_components(id uuid primary key default gen_random_uuid(), matrix_id uuid, code text, name text, name_norm text, period smallint, hours_total int, sort_order int);
insert into public.vertice_institutions values ('10000000-0000-0000-0000-000000000001');
insert into public.vertice_courses select ('20000000-0000-0000-0000-00000000000'||n)::uuid,'10000000-0000-0000-0000-000000000001','CURSO '||n from generate_series(1,2) n;
insert into vertice_private.vertice_curricular_matrices
 select ('60000000-0000-0000-0000-00000000000'||n)::uuid,'10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','GRADE '||n,1,'published' from generate_series(1,2) n;
insert into vertice_private.vertice_curricular_components(matrix_id,code,name,name_norm,period,hours_total,sort_order) values
 ('60000000-0000-0000-0000-000000000001','A1','COMUM','comum',1,60,1),('60000000-0000-0000-0000-000000000002','B1','COMUM','comum',2,80,1),
 ('60000000-0000-0000-0000-000000000001','A2','ÚNICA','unica',1,30,2),('60000000-0000-0000-0000-000000000001','A3','DUPLA','dupla',3,30,3),
 ('60000000-0000-0000-0000-000000000001','A4','DUPLA','dupla',3,30,4);
\i supabase/migrations_nao_aplicadas/20261221120000_professores_vinculo_alocacoes.sql
\i supabase/migrations_nao_aplicadas/20261224150000_professor_turma.sql
\i supabase/migrations_nao_aplicadas/20261224150000_professor_turma.sql
-- Corretiva 20261228190000: o corpo vivo final de teacher_match_plan
-- (mapa de duplicados em uma passada) — esta suíte confere que o
-- comportamento do módulo é idêntico com ele.
\i supabase/migrations_nao_aplicadas/20261228190000_planilha_ies_alocacoes_apply_desempenho.sql
\i supabase/migrations_nao_aplicadas/20261228190000_planilha_ies_alocacoes_apply_desempenho.sql
select set_config('t.role','gestor',false);
do $$
declare i uuid := '10000000-0000-0000-0000-000000000001'; c1 uuid := '20000000-0000-0000-0000-000000000001'; c2 uuid := '20000000-0000-0000-0000-000000000002';
 p jsonb; r jsonb; o jsonb; ok boolean;
begin
 p := jsonb_build_object('semester','2026/2','courseMap',jsonb_build_object('CURSO 1',c1),
  'teachers', '[{"name":"Docente Um","codes":["10","11"],"email":"","coordination":"X"}]'::jsonb,
  'allocations',(select jsonb_agg(jsonb_build_object('courseName','CURSO 1','period',x.p,'classCode','T1','disciplineName',x.d,'teacherName',x.t,'allocationCode',x.k,'source','base_limpa'))
   from (values (1,'Comum','DOCENTE UM','1'),(1,'Única','Docente Um','2'),(5,'Única','Sem Cadastro','3'),(3,'Dupla','Docente Um','4'),(null,'Inexistente','Docente Um','5')) x(p,d,t,k)));
 r := public.vertice_teachers(i,c1,'import_preview',p);
 assert r->'plan'->'summary' = '{"automatic":1,"perMatrix":1,"pendency":3,"excluded":0}'::jsonb, r::text;
 assert (r->>'alreadySaved')::int = 0 and (select count(*) from vertice_private.vertice_teacher_allocations) = 0, 'prévia gravou';
 perform public.vertice_teachers(i,c1,'import_confirm',p);
 perform public.vertice_teachers(i,c1,'import_confirm',p);
 assert (select count(*) from vertice_private.vertice_teacher_allocations) = 5, 'duplicou';
 assert (select count(*) from vertice_private.vertice_teachers) = 2, 'docente duplicado';
 o := public.vertice_teachers(i,null,'list_offers','{}')->'offers';
 assert jsonb_array_length(o) = 5, o::text;
 assert (select x->>'status'='por_matriz' and (x->>'hoursMin')::int=60 and (x->>'hoursMax')::int=80 and jsonb_array_length(x->'candidates')=2 from jsonb_array_elements(o) x where x->>'allocationCode'='1'), 'por_matriz';
 assert (select x->>'reason'='periodo_divergente' and x->'hoursMin'='null' and jsonb_array_length(x->'candidates')=1 and not (x->>'teacherRegistered')::boolean from jsonb_array_elements(o) x where x->>'allocationCode'='3'), 'período divergente';
 assert (select x->>'reason'='ambiguo' and jsonb_array_length(x->'candidates')=2 from jsonb_array_elements(o) x where x->>'allocationCode'='4'), 'ambíguo';
 assert (select x->>'reason'='sem_componente' and (x->>'teacherRegistered')::boolean from jsonb_array_elements(o) x where x->>'allocationCode'='5'), 'sem componente';
 -- Decisão humana sobrevive à reimportação; ausência no arquivo é só informada.
 perform public.vertice_teachers(i,null,'decide_pendency',jsonb_build_object('allocationId',x->>'id','componentId',x->'candidates'->0->>'componentId')) from jsonb_array_elements(o) x where x->>'allocationCode'='3';
 perform public.vertice_teachers(i,c1,'import_confirm',p);
 assert (select match_status from vertice_private.vertice_teacher_allocations where eorbit_allocation_code='3') = 'validado', 'decisão perdida';
 r := public.vertice_teachers(i,c1,'import_preview',p #- '{allocations,0}');
 assert (r->>'missingFromFile')::int = 1 and (r->>'alreadySaved')::int = 5, r::text;
 r := public.vertice_teachers(i,c1,'list_course','{}');
 assert (r->'summary'->>'componentsWithTeacher')::int = 3, r->>'summary';
 -- Curso diferente do informado e coordenação fora do escopo são recusados.
 ok := false; begin perform public.vertice_teachers(i,c2,'import_preview',p); exception when invalid_parameter_value then ok := true; end; assert ok, 'curso trocado';
 perform set_config('t.role','coordenador',false);
 ok := false; begin perform public.vertice_teachers(i,null,'import_confirm',p); exception when insufficient_privilege then ok := true; end; assert ok, 'coordenação importou sem escopo';
 assert public.vertice_teachers(i,null,'list_offers','{}')->'offers' = '[]'::jsonb, 'coordenação leu sem escopo';
 insert into public.vertice_learning_staff_scope values (i,c1,auth.uid(),true);
 assert jsonb_array_length(public.vertice_teachers(i,null,'list_offers','{}')->'offers') = 5, 'escopo válido';
 perform set_config('t.role','leitor',false);
 ok := false; begin perform public.vertice_teachers(i,null,'list_offers','{}'); exception when insufficient_privilege then ok := true; end; assert ok, 'leitor leu';
end $$;
do $$ begin assert not has_function_privilege('anon','public.vertice_teachers(uuid,uuid,text,jsonb)','execute'), 'anon'; end $$;
select 'OK' as resultado;
