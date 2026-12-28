-- Banco SINTÉTICO e descartável (nunca em produção). Da raiz do repositório:
--   psql -v ON_ERROR_STOP=1 -d <banco_descartavel> -f supabase/tests/planilha_ies_importacao.sql
-- Cobre a migração 20261227120000 (importação do modelo de planilha
-- IES): prévia sem gravação, promoções por conjunto (professores,
-- matrizes rascunho, alocações via vertice_teachers com código
-- sintético PIES-*, frequência com source_kind='planilha_ies'),
-- staging com substituição da leitura anterior, pendências rotuladas
-- e idempotência das reaplicações.
-- Cobre também a corretiva 20261227200000: list_imports sem nenhum
-- lote (o erro record "r" is not assigned yet nascia exatamente aí:
-- alias de tabela homônimo da variável record da RPC) e a regra de
-- pendência de 2026-12-27 (obrigatório vazio e duplicidade viram
-- pendência rotulada: ch_declarada_ausente, codigo_repetido_na_grade,
-- periodo_ausente_optativa, nome_duplicado_cadastro).
-- Cobre também a corretiva 20261227210000: a PRÉVIA de Cursos com o
-- curso resolvido por código e por nome, e a de Históricos com
-- casamento por nome — a regressão "function min(uuid) does not
-- exist" (min() sobre id uuid em planilha_ies_resolve_course e no
-- casamento por nome do plano) nascia exatamente nessas chamadas.
create role anon; create role authenticated;
create schema auth; create schema vertice_private; grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select '50000000-0000-0000-0000-000000000001'::uuid $$;
create function vertice_private.member_role(uuid) returns text language sql stable as $$ select nullif(current_setting('t.role',true),'') $$;
create table public.vertice_institutions(id uuid primary key);
create table public.vertice_courses(id uuid primary key, institution_id uuid, name text, code text);
create table public.vertice_learning_staff_scope(institution_id uuid, course_id uuid, user_id uuid, active boolean);
create table vertice_private.vertice_curricular_matrices(
 id uuid primary key default gen_random_uuid(), institution_id uuid, course_id uuid,
 label text, shift text default '', modality text default '', valid_from_semester text,
 status text, version int, total_hours_declared int,
 source_kind text, source_filename text, source_sha256 text, created_by uuid,
 created_at timestamptz default now(), updated_at timestamptz default now());
create table vertice_private.vertice_curricular_components(
 id uuid primary key default gen_random_uuid(), matrix_id uuid, code text, name text,
 name_norm text, period smallint, kind text, hours_total int, sort_order int);
insert into public.vertice_institutions values ('10000000-0000-0000-0000-000000000001');
insert into public.vertice_courses values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','DIREITO','46'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','MEDICINA',null);
insert into vertice_private.vertice_curricular_matrices
 (id, institution_id, course_id, label, status, version)
 values ('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
         '20000000-0000-0000-0000-000000000001','GPUB','published',1);
insert into vertice_private.vertice_curricular_components(matrix_id,code,name,name_norm,period,hours_total,sort_order)
 values ('60000000-0000-0000-0000-000000000001','DIR15','TEORIA DO CRIME','teoria do crime',3,80,1);
\i supabase/migrations_nao_aplicadas/20261221120000_professores_vinculo_alocacoes.sql
\i supabase/migrations_nao_aplicadas/20261224150000_professor_turma.sql
\i supabase/migrations_nao_aplicadas/20261223120000_frequencia_resumo_final.sql
\i supabase/migrations_nao_aplicadas/20261227120000_planilha_ies_importacao.sql
\i supabase/migrations_nao_aplicadas/20261227120000_planilha_ies_importacao.sql
\i supabase/migrations_nao_aplicadas/20261227200000_planilha_ies_correcoes.sql
\i supabase/migrations_nao_aplicadas/20261227200000_planilha_ies_correcoes.sql
\i supabase/migrations_nao_aplicadas/20261227210000_planilha_ies_previa_min_uuid.sql
\i supabase/migrations_nao_aplicadas/20261227210000_planilha_ies_previa_min_uuid.sql
select set_config('t.role','gestor',false);
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 c1 uuid := '20000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_mid uuid;
begin
 -- ---------- Professores: prévia não grava; apply promove ----------
 p := jsonb_build_object('set','professores','sourceFilename','modelo.xlsx',
   'sourceSha256', repeat('a',64),
   'rows', jsonb_build_array(jsonb_build_object(
     'code','42926','name','DOCENTE TESTE','degree','Mestre','regime','Horista',
     'coordination','GRADUAÇÃO','email','docente@exemplo.test','phone','')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1, r::text;
 assert (select count(*) from vertice_private.vertice_planilha_ies_rows) = 0, 'prévia gravou staging';
 assert (select count(*) from vertice_private.vertice_teachers) = 0, 'prévia gravou docente';
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1 and (r->>'batchId') is not null, r::text;
 assert (select count(*) from vertice_private.vertice_teachers) = 1, 'docente não promovido';
 assert (select count(*) from vertice_private.vertice_teacher_registrations
          where eorbit_code = '42926') = 1, 'código de cadastro não gravado';
 perform public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (select count(*) from vertice_private.vertice_teachers) = 1, 'reaplicação duplicou docente';
 assert (select count(*) from vertice_private.vertice_planilha_ies_batches
          where set_key = 'professores') = 2, 'lotes de professores';

 -- ---------- Cursos: liga pelo código; desconhecido é pendência ----------
 p := jsonb_build_object('set','cursos','rows', jsonb_build_array(
   jsonb_build_object('name','DIREITO','code','46','modality','Presencial','shift','Noturno',
     'degree','Bacharelado','totalHoursDeclared',4200,'currentGrade','G01','referenceSemester','2026/2'),
   jsonb_build_object('name','CURSO FANTASMA','code','','modality','EAD','shift','',
     'degree','','totalHoursDeclared',1000,'currentGrade','','referenceSemester','2026/2')));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1 and (r->>'pendencia')::int = 1, r::text;
 assert (select course_id from vertice_private.vertice_planilha_ies_rows
          where set_key = 'cursos' and row_key = '46') = c1, 'curso não ligado pelo código';
 assert (select reason from vertice_private.vertice_planilha_ies_rows
          where set_key = 'cursos' and outcome = 'pendencia') = 'curso_nao_resolvido', 'motivo da pendência';
 assert (select count(*) from public.vertice_courses) = 2, 'curso criado em silêncio';

 -- ---------- Alunos: staging, sem destino final ----------
 p := jsonb_build_object('set','alunos','rows', jsonb_build_array(jsonb_build_object(
   'enrollment','00102439','name','ALUNO TESTE','courseName','DIREITO','grade','G01',
   'currentPeriod',3,'status','matriculado','entrySemester','2025/1','entryForm','',
   'cpf','','email','','phone','')));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 1, r::text;
 assert (select course_id from vertice_private.vertice_planilha_ies_rows
          where set_key = 'alunos' and row_key = '00102439') = c1, 'curso do aluno não resolvido';

 -- ---------- Históricos: casamento como evidência na staging ----------
 p := jsonb_build_object('set','historicos',
   'enrollmentCourses', jsonb_build_object('00102439','DIREITO'),
   'rows', jsonb_build_array(jsonb_build_object(
     'enrollment','00102439','disciplineCode','DIR15','disciplineName','TEORIA DO CRIME',
     'hours',80,'period',3,'semester','2026/1','grade',7.5,'absences',4,'situation','AP')));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 1, r::text;
 assert (select evidence->>'rule' from vertice_private.vertice_planilha_ies_rows
          where set_key = 'historicos') = 'codigo_exato', 'evidência de casamento do histórico';

 -- ---------- Matrizes: rascunho novo; publicada é pendência ----------
 p := jsonb_build_object('set','matrizes',
   'courseDeclarations', jsonb_build_array(jsonb_build_object(
     'courseName','DIREITO','grade','G01','totalHoursDeclared',4200,
     'modality','Presencial','shift','Noturno','referenceSemester','2026/2')),
   'rows', jsonb_build_array(
     jsonb_build_object('courseName','DIREITO','grade','G01','code','DIR15',
       'name','TEORIA DO CRIME','period',3,'hours',80,'kind','obrigatoria'),
     jsonb_build_object('courseName','DIREITO','grade','GPUB','code','DIR99',
       'name','OUTRA DISCIPLINA','period',1,'hours',40,'kind','obrigatoria')));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1 and (r->>'pendencia')::int = 1, r::text;
 assert (select reason from vertice_private.vertice_planilha_ies_rows
          where set_key = 'matrizes' and outcome = 'pendencia') = 'matriz_publicada', 'publicada tocada';
 select id into v_mid from vertice_private.vertice_curricular_matrices
  where course_id = c1 and label = 'G01' and status = 'draft';
 assert v_mid is not null, 'rascunho G01 não criado';
 assert (select source_kind from vertice_private.vertice_curricular_matrices where id = v_mid) = 'manual',
   'source_kind do rascunho';
 assert (select total_hours_declared from vertice_private.vertice_curricular_matrices where id = v_mid) = 4200,
   'CH declarada da aba de cursos';
 assert (select count(*) from vertice_private.vertice_curricular_components where matrix_id = v_mid) = 1,
   'componentes do rascunho';
 perform public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (select count(*) from vertice_private.vertice_curricular_matrices
          where course_id = c1 and label = 'G01') = 1, 'reaplicação criou nova versão';
 assert (select count(*) from vertice_private.vertice_curricular_components where matrix_id = v_mid) = 1,
   'reaplicação duplicou componentes';

 -- ---------- Alocações: código sintético estável, source novo ----------
 p := jsonb_build_object('set','alocacoes',
   'teachers', jsonb_build_array(jsonb_build_object(
     'name','DOCENTE TESTE','email','','coordination','','codes', jsonb_build_array('42926'))),
   'rows', jsonb_build_array(jsonb_build_object(
     'courseName','DIREITO','semester','2026/2','period',3,'classCode','DIR-3A',
     'disciplineCode','DIR15','disciplineName','TEORIA DO CRIME',
     'teacherName','DOCENTE TESTE','teacherCode','')));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1, r::text;
 assert (select count(*) from vertice_private.vertice_teacher_allocations
          where source = 'planilha_ies' and eorbit_allocation_code like 'PIES-%') = 1,
   'alocação promovida com código sintético';
 assert (select match_status from vertice_private.vertice_teacher_allocations
          where source = 'planilha_ies') = 'automatico', 'casamento da alocação';
 perform public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (select count(*) from vertice_private.vertice_teacher_allocations
          where source = 'planilha_ies') = 1, 'reaplicação duplicou alocação';

 -- ---------- Frequência: entra no receptor com a origem certa ----------
 p := jsonb_build_object('set','frequencia',
   'studentNames', jsonb_build_object('00102439','ALUNO TESTE'),
   'rows', jsonb_build_array(
     jsonb_build_object('enrollment','00102439','courseName','DIREITO','disciplineCode','DIR15',
       'disciplineName','TEORIA DO CRIME','classCode','DIR-3A','teacherName','DOCENTE TESTE',
       'semester','2026/2','absences',4,'lessonsTotal',40,'av1',7,'av2',8,'ef',null,'mf',7.5,'situation','AP'),
     jsonb_build_object('enrollment','00999999','courseName','DIREITO','disciplineCode','DIR15',
       'disciplineName','TEORIA DO CRIME','classCode','DIR-3A','teacherName','DOCENTE TESTE',
       'semester','2026/2','absences',0,'lessonsTotal',40,'av1',null,'av2',null,'ef',null,'mf',null,'situation','AP')));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1 and (r->>'pendencia')::int = 1, r::text;
 assert (select reason from vertice_private.vertice_planilha_ies_rows
          where set_key = 'frequencia' and outcome = 'pendencia') = 'sem_nome_aluno', 'pendência de nome';
 assert (select source_kind from vertice_private.vertice_student_attendance_imports
          where course_id = c1) = 'planilha_ies', 'origem da importação de frequência';
 assert (select count(*) from vertice_private.vertice_student_attendance_entries) = 1,
   'linha de frequência gravada';
 assert (select match_status from vertice_private.vertice_student_attendance_imports
          where course_id = c1) = 'automatico', 'casamento da disciplina de frequência';
 perform public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (select count(*) from vertice_private.vertice_student_attendance_entries) = 1,
   'reaplicação duplicou frequência';

 -- ---------- Substituição da leitura anterior do conjunto ----------
 p := jsonb_build_object('set','alunos','rows', jsonb_build_array(jsonb_build_object(
   'enrollment','00111111','name','OUTRO ALUNO','courseName','DIREITO','grade','G01',
   'currentPeriod',1,'status','matriculado','entrySemester','2026/2','entryForm','',
   'cpf','','email','','phone','')));
 perform public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (select count(*) from vertice_private.vertice_planilha_ies_rows
          where set_key = 'alunos') = 1, 'leitura anterior de alunos não substituída';
 assert (select row_key from vertice_private.vertice_planilha_ies_rows
          where set_key = 'alunos') = '00111111', 'linha atual de alunos';

 -- ---------- list_imports ----------
 r := public.vertice_planilha_ies(i, null, 'list_imports', '{}');
 assert jsonb_array_length(r->'batches') >= 7, r::text;
 assert exists(select 1 from jsonb_array_elements(r->'sets') s where s->>'set' = 'frequencia'
   and (s->>'rows')::int = 2), r::text;

 raise notice 'planilha_ies_importacao: todas as asserções passaram';
end $$;

-- =====================================================================
-- Corretiva 20261227200000
-- =====================================================================
insert into public.vertice_institutions values ('10000000-0000-0000-0000-000000000002');
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 i2 uuid := '10000000-0000-0000-0000-000000000002';
 c1 uuid := '20000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_mid uuid;
begin
 -- ---------- list_imports SEM lotes: devolve vazio, não erro ----------
 -- (Era o caminho do erro record "r" is not assigned yet: a aba
 -- chama list_imports ao abrir, antes de qualquer importação.)
 r := public.vertice_planilha_ies(i2, null, 'list_imports', '{}');
 assert r->'batches' = '[]'::jsonb, r::text;
 assert r->'sets' = '[]'::jsonb, r::text;

 -- ---------- Cursos: CH declarada ausente vira pendência rotulada ----------
 p := jsonb_build_object('set','cursos','rows', jsonb_build_array(
   jsonb_build_object('name','MEDICINA','code','','modality','Presencial','shift','',
     'degree','Bacharelado','totalHoursDeclared',null,'currentGrade','','referenceSemester','2026/2')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 0 and (r->'plan'->>'pendencia')::int = 1, r::text;
 assert exists(select 1 from jsonb_array_elements(r->'plan'->'outcomes') o
   where o->>'reason' = 'ch_declarada_ausente'), r::text;

 -- ---------- Matrizes: código repetido e optativa sem período ----------
 p := jsonb_build_object('set','matrizes',
   'courseDeclarations', jsonb_build_array(jsonb_build_object(
     'courseName','DIREITO','grade','G02','totalHoursDeclared',4200,
     'modality','Presencial','shift','Noturno','referenceSemester','2026/2')),
   'rows', jsonb_build_array(
     jsonb_build_object('courseName','DIREITO','grade','G02','code','DIR15',
       'name','TEORIA DO CRIME','period',3,'hours',80,'kind','obrigatoria'),
     jsonb_build_object('courseName','DIREITO','grade','G02','code','DIR15',
       'name','TEORIA DO CRIME','period',3,'hours',80,'kind','obrigatoria'),
     jsonb_build_object('courseName','DIREITO','grade','G02','code','DIR91',
       'name','TOPICOS ESPECIAIS','period',null,'hours',40,'kind','optativa')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1 and (r->'plan'->>'pendencia')::int = 2, r::text;
 assert exists(select 1 from jsonb_array_elements(r->'plan'->'outcomes') o
   where o->>'reason' = 'codigo_repetido_na_grade'), r::text;
 assert exists(select 1 from jsonb_array_elements(r->'plan'->'outcomes') o
   where o->>'reason' = 'periodo_ausente_optativa'), r::text;
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 select id into v_mid from vertice_private.vertice_curricular_matrices
  where course_id = c1 and label = 'G02' and status = 'draft';
 assert v_mid is not null, 'rascunho G02 não criado';
 assert (select count(*) from vertice_private.vertice_curricular_components
          where matrix_id = v_mid) = 1, 'só o componente promovido entra no rascunho';
 assert (select count(*) from vertice_private.vertice_planilha_ies_rows
          where set_key = 'matrizes' and outcome = 'pendencia'
            and reason in ('codigo_repetido_na_grade','periodo_ausente_optativa')) = 2,
   'pendências de matrizes gravadas na staging';

 -- ---------- Professores: nome duplicado não é unido em silêncio ----------
 p := jsonb_build_object('set','professores','rows', jsonb_build_array(
   jsonb_build_object('code','111','name','DOCENTE DUPLO','degree','','regime','',
     'coordination','','email','','phone',''),
   jsonb_build_object('code','222','name','DOCENTE DUPLO','degree','','regime','',
     'coordination','','email','','phone','')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1 and (r->'plan'->>'pendencia')::int = 1, r::text;
 assert exists(select 1 from jsonb_array_elements(r->'plan'->'outcomes') o
   where o->>'reason' = 'nome_duplicado_cadastro'), r::text;
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (select count(*) from vertice_private.vertice_teachers
          where name = 'DOCENTE DUPLO') = 1, 'cadastros duplicados foram unidos';
 assert (select count(*) from vertice_private.vertice_teacher_registrations
          where eorbit_code in ('111','222')) = 1, 'os dois códigos foram gravados';
 assert (select eorbit_code from vertice_private.vertice_teacher_registrations
          where eorbit_code in ('111','222')) = '111', 'só o código da primeira ocorrência';

 -- ---------- Cursos (prévia): resolve por código e por nome ----------
 -- Regressão 2026-12-27 (corretiva 20261227210000): a prévia
 -- devolvia "function min(uuid) does not exist" —
 -- planilha_ies_resolve_course usava min(c.id) sobre o id uuid de
 -- vertice_courses nos DOIS ramos (por código e por nome). A chamada
 -- abaixo exercita os dois e confere o curso resolvido de cada linha.
 p := jsonb_build_object('set','cursos','rows', jsonb_build_array(
   jsonb_build_object('name','DIREITO','code','46','modality','Presencial','shift','Noturno',
     'degree','Bacharelado','totalHoursDeclared',4200,'currentGrade','G01','referenceSemester','2026/2'),
   jsonb_build_object('name','MEDICINA','code','','modality','Presencial','shift','',
     'degree','Bacharelado','totalHoursDeclared',7200,'currentGrade','','referenceSemester','2026/2')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->'outcomes'->0->>'courseId') = c1::text, r::text;
 assert (r->'plan'->'outcomes'->1->>'courseId') = '20000000-0000-0000-0000-000000000002', r::text;

 -- ---------- Históricos (prévia): casamento por nome sem min(uuid) ----------
 -- O mesmo erro morava no casamento por NOME do plano
 -- (min(k.id) sobre o id uuid de vertice_curricular_components):
 -- código inexistente cai no ramo do nome e casa pelo nome único.
 p := jsonb_build_object('set','historicos',
   'enrollmentCourses', jsonb_build_object('00102439','DIREITO'),
   'rows', jsonb_build_array(jsonb_build_object(
     'enrollment','00102439','disciplineCode','XXX99','disciplineName','TEORIA DO CRIME',
     'hours',80,'period',3,'semester','2026/1','grade',7.5,'absences',4,'situation','OU')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'staging')::int = 1, r::text;
 assert (r->'plan'->'outcomes'->0->'evidence'->>'rule') = 'nome', r::text;
 assert (r->'plan'->'outcomes'->0->'evidence'->>'componentId') is not null, r::text;

 raise notice 'planilha_ies_correcoes: todas as asserções passaram';
end $$;
