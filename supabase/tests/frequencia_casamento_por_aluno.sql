-- Banco SINTÉTICO e descartável (nunca em produção). Da raiz do repositório:
--   psql -v ON_ERROR_STOP=1 -d <banco_descartavel> -f supabase/tests/frequencia_casamento_por_aluno.sql
create role anon; create role authenticated;
create schema auth; create schema vertice_private; grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select '50000000-0000-0000-0000-000000000001'::uuid $$;
create function vertice_private.member_role(uuid) returns text language sql stable as $$ select 'gestor' $$;
create table public.vertice_institutions(id uuid primary key);
create table public.vertice_courses(id uuid primary key, institution_id uuid, name text);
create table public.vertice_learning_staff_scope(institution_id uuid, course_id uuid, user_id uuid, active boolean);
create table vertice_private.vertice_curricular_matrices(id uuid primary key, institution_id uuid, course_id uuid, label text, version int, status text);
create table vertice_private.vertice_curricular_components(id uuid primary key default gen_random_uuid(), matrix_id uuid, code text, name text, hours_total int);
create table vertice_private.vertice_student_transcripts(id uuid primary key default gen_random_uuid(), institution_id uuid, course_id uuid, matrix_id uuid, enrollment text);
insert into public.vertice_institutions values ('10000000-0000-0000-0000-000000000001');
insert into public.vertice_courses values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','CURSO');
insert into vertice_private.vertice_curricular_matrices
 select ('60000000-0000-0000-0000-00000000000'||n)::uuid,'10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','GRADE '||n,1,'published' from generate_series(1,4) n;
-- Grade 1: código e nome concordam (60h). Grade 2: idem, 80h.
-- Grade 3: B34 é OUTRA disciplina e o nome vive em B36. Grade 4: não tem.
insert into vertice_private.vertice_curricular_components(matrix_id,code,name,hours_total) values
 ('60000000-0000-0000-0000-000000000001','B34','CITOPATOLOGIA',60),
 ('60000000-0000-0000-0000-000000000002','B34','CITOPATOLOGIA',80),
 ('60000000-0000-0000-0000-000000000003','B34','BIOMEDICINA ESTÉTICA',34),
 ('60000000-0000-0000-0000-000000000003','B36','CITOPATOLOGIA',68),
 ('60000000-0000-0000-0000-000000000004','X1','OUTRA',30);
insert into vertice_private.vertice_student_transcripts(institution_id,course_id,matrix_id,enrollment)
 select '10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',('60000000-0000-0000-0000-00000000000'||m)::uuid,e
 from (values (1,'90000001'),(2,'90000002'),(3,'90000003'),(4,'90000004'),(1,'90000005'),(2,'90000005')) v(m,e);
\i supabase/migrations_nao_aplicadas/20261223120000_frequencia_resumo_final.sql
\i supabase/migrations_nao_aplicadas/20261224120000_frequencia_casamento_por_aluno.sql
\i supabase/migrations_nao_aplicadas/20261224120000_frequencia_casamento_por_aluno.sql
create function pg_temp.pay(p_code text, p_name text) returns jsonb language sql as $$
 select jsonb_build_object('semester','2026/2','disciplineCode',p_code,'disciplineName',p_name,'entries',
  (select jsonb_agg(jsonb_build_object('enrollment','9000000'||n,'studentName','SINTETICO','absences',n,'situation','AP')) from generate_series(1,6) n)) $$;
do $$
declare i uuid := '10000000-0000-0000-0000-000000000001'; c uuid := '20000000-0000-0000-0000-000000000001'; r jsonb; s jsonb; v jsonb;
begin
 s := public.vertice_student_attendance(i,c,'import_preview',pg_temp.pay('B34','Citopatologia'))->'plan'->'studentMatch';
 assert s = '{"matched":2,"pending":3,"withoutTranscript":1,"byRule":{"codigo_nome":2},"byReason":{"codigo_nome_divergem":1,"sem_componente":1,"mais_de_uma_matriz":1,"sem_historico":1}}'::jsonb, s::text;
 assert (select count(*) from vertice_private.vertice_student_attendance_entries) = 0, 'prévia gravou';
 r := public.vertice_student_attendance(i,c,'import_confirm',pg_temp.pay('B34','Citopatologia'));
 assert r->'studentMatch' = s and (r->>'students')::int = 6, r::text;
 -- Cada aluno recebe a CH da PRÓPRIA matriz; divergência fica sem CH.
 for v in select jsonb_build_object('e','90000001','h',60) union all select jsonb_build_object('e','90000002','h',80)
          union all select jsonb_build_object('e','90000003','h',null) union all select jsonb_build_object('e','90000006','h',null) loop
  r := public.vertice_student_attendance(i,null,'student_view',jsonb_build_object('enrollment',v->>'e'))->'rows'->0;
  assert r->'componentHours' = v->'h', v::text||' '||r::text;
  assert (r->>'absences')::int = right(v->>'e',1)::int, 'falta perdida';
 end loop;
 assert (public.vertice_student_attendance(i,c,'list_course','{}')->'imports'->0->>'matchedStudents')::int = 2, 'matchedStudents';
 -- Reimportar substitui sem duplicar.
 r := public.vertice_student_attendance(i,c,'import_confirm',pg_temp.pay('B34','Citopatologia'));
 assert (r->>'replaced')::boolean and (select count(*) from vertice_private.vertice_student_attendance_entries) = 6, 'duplicou';
 -- Sem código: só o nome, e a grade 3 resolve pelo B36.
 s := public.vertice_student_attendance(i,c,'import_preview',pg_temp.pay('','Citopatologia'))->'plan'->'studentMatch';
 assert s->'byRule' = '{"nome":3}'::jsonb, s::text;
 -- Código conhecido com nome que não identifica nada.
 s := public.vertice_student_attendance(i,c,'import_preview',pg_temp.pay('X1','Nome ilegível'))->'plan'->'studentMatch';
 assert s->'byRule' = '{"codigo":1}'::jsonb, s::text;
 -- Curso com candidato único: vale para quem não tem histórico, nunca para quem tem.
 r := public.vertice_student_attendance(i,c,'import_confirm',pg_temp.pay('X1','OUTRA'));
 assert r->>'matchStatus' = 'automatico', r::text;
 assert public.vertice_student_attendance(i,null,'student_view','{"enrollment":"90000006"}')->'rows' @> '[{"disciplineCode":"X1","componentHours":30}]', 'sem histórico deveria usar o curso';
 assert public.vertice_student_attendance(i,null,'student_view','{"enrollment":"90000001"}')->'rows' @> '[{"disciplineCode":"X1","componentHours":null}]', 'usou matriz alheia';
end $$;
do $$ begin assert not has_function_privilege('authenticated','vertice_private.attendance_student_match(uuid,uuid,text,text,text[])','execute')
 and not has_function_privilege('anon','public.vertice_student_attendance(uuid,uuid,text,jsonb)','execute'), 'permissão indevida'; end $$;
select 'OK' as resultado;
