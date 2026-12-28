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
-- Cobre também a corretiva 20261227220000: prévia E aplicação dos
-- 7 conjuntos como COORDENADOR com vínculo no curso — a checagem de
-- escopo da RPC é o caminho exato do erro
-- column reference "o" is ambiguous (a variável `o jsonb` da RPC
-- era homônima da coluna `o` dos jsonb_array_elements sobre os
-- outcomes) — e o bloqueio 42501 para o curso fora do vínculo.
-- Cobre também a corretiva 20261227230000 (desempenho do plano):
-- históricos em volume (3.010 linhas geradas: casamento por código
-- exato e por nome em massa, duplicidade no passe final), o nome
-- do aluno da frequência resolvido da staging de alunos e o
-- statement_timeout de 120s declarado no plano e na RPC.
-- Cobre também a corretiva 20261227240000 (prévia leve): a prévia
-- pela RPC em volume (alunos 3.400; históricos 87.000) devolve em
-- outcomes só as pendências, com contadores idênticos aos do modo
-- completo; a aplicação grava as 87.000 linhas na staging em uma
-- operação; o statement_timeout declarado sai das duas funções; e
-- alocações sem código da disciplina casam pelo NOME dentro do
-- curso (nome único, desempate por período, desempate pela turma,
-- nome ambíguo, nome sem casamento e código preenchido intacto).
-- Cobre também a corretiva 20261228060000 (item × prévia de
-- históricos): os corpos VERBATIM das três funções com as
-- configurações DEFAULT do PostgreSQL — a bancada do PR #417 só
-- passava com plpgsql.variable_conflict='use_column', acomodação
-- que mascarava a ambiguidade real da variável `item` contra as
-- colunas `item` dos SRFs (em produção: Cursos, Alunos, Matrizes
-- e Alocações com "column reference item is ambiguous"). NENHUM
-- arquivo desta cadeia usa variable_conflict; a seção final
-- assevera current_setting = 'error' (o default) e que nenhum
-- corpo contém a diretiva nem o token `item` fora de
-- v_item/row_item. Como os corpos vivos finais são os da
-- corretiva nova, TODAS as seções rodam contra eles: as
-- migrações 20261227240000 e 20261228060000 são incluídas já no
-- bloco inicial (e a nova é reaplicada após a seção da 240000,
-- cujo include histórico ficou como ponteiro). A única asserção
-- de era ajustada é a do statement_timeout da seção da
-- 20261227230000 — a declaração existiu naquele corpo, foi
-- removida pela 20261227240000 e o assert acompanha o corpo vivo,
-- com a história registrada no comentário da seção. As asserções
-- que liam desfechos de linhas promovidas/staging dos outcomes
-- da PRÉVIA foram adaptadas ao contrato da prévia leve (a RPC
-- só devolve pendências): os desfechos completos são conferidos
-- na chamada direta ao plano ou no apply, com comentários nos
-- pontos. A seção
-- final mede a prévia de Históricos em shape de produção
-- (45 cursos, 2.520 componentes, 87.507 linhas): o defeito era o
-- acesso p_payload->'enrollmentCourses'->> POR LINHA dentro do
-- laço PL/pgSQL (23,6 s em 5.000 linhas medidos; ~412 s
-- extrapolados), corrigido içando os sub-objetos do payload
-- para fora do laço. Rodar as seções contra os corpos finais
-- expôs ainda dois defeitos latentes desde a 240000: (i) a
-- gravação da staging em uma operação explodia com ON CONFLICT
-- "cannot affect row a second time" em aplicações com chave
-- repetida (Matrizes G02 e Professores duplicados desta suíte);
-- a corretiva nova deduplica por chave mantendo a última
-- ocorrência — a semântica do laço que a 240000 substituiu;
-- (ii) a checagem de escopo do coordenador lia os courseIds dos
-- outcomes, que na prévia leve só contêm pendências — uma
-- prévia fora do vínculo sem pendências passava; o plano passa
-- a devolver courseIds e a checagem cobre os dois conjuntos
-- (a seção da 20261227220000 exercita o bloqueio).
-- Cobre também a migração 20261228120000 (fatiamento): prévia e
-- aplicação executadas em fatias por sessão (payload `chunk`),
-- com contadores finais IDÊNTICOS aos da chamada única sobre o
-- mesmo arquivo — Históricos em shape de produção (87.507 linhas
-- + 3 duplicadas plantadas entre fatias: a duplicidade vale para
-- o arquivo inteiro via chaves vistas persistidas), tempos por
-- fatia medidos, repetição da última fatia sem somar de novo,
-- fatia fora de sequência recusada, estado parcial visível no
-- list_imports (lote complete=false), aplicação fatiada de
-- Alocações (o conjunto cujo apply estourou o relógio em
-- produção com 634 linhas), grupos de Matrizes íntegros entre
-- fatias e duplicidade de Professores entre fatias. Como a seção
-- da 20261227240000 reaplica a 20261228060000 no meio da suíte, a
-- migração do fatiamento é reaplicada no início da seção dela —
-- os corpos vivos ao fim são os do fatiamento.
-- Cobre também a corretiva 20261228180000 (históricos sem
-- semestre cursado): a seção final roda os payloads da FORMA
-- REAL do arquivo (fixture gerado pelo código do cliente a
-- partir da amostra real da UNITOP — semestre vazio em 100% das
-- linhas de históricos, como o arquivo entregue), em chamada
-- única e fatiada: semestre vazio entra em staging com
-- semesterMissing na evidência, a duplicidade sem semestre vira
-- chave_repetida, semestre malformado segue campo_obrigatorio e
-- os demais conjuntos fatiados (alunos, matrizes, alocações)
-- conferem com a chamada única sobre os payloads reais. Foi a
-- forma sintética (semestre sempre preenchido) que escondeu o
-- defeito até a produção: 87.222 pendências campo_obrigatorio
-- e 0 em staging na prévia fatiada de 2026-12-28.
-- Cobre também a corretiva 20261228190000 (aplicação de
-- alocações: destino com custo quadrático no payload de
-- docentes): a seção final monta a ESCALA REAL do destino —
-- payload com 775 docentes (713 nomes distintos, 62 duplicados,
-- como o arquivo da UNITOP) e 634 alocações em 3 grupos — e
-- mede o tempo de cada chamada: o plano de casamento do
-- destino (teacher_match_plan) revarria o payload inteiro para
-- cada docente (775 x 775) e para cada alocação; a fatia 0 do
-- apply morria no relógio de produção sem gravar nada (a
-- chamada única das 634 media 254,7 s na bancada). Foi a
-- escala sintética (1 docente) das seções anteriores que
-- escondeu o defeito: com o corpo antigo, o plano de um grupo
-- neste cenário leva ~5 s; com o corrigido, ~0,1 s — os
-- asserts de tempo por fatia (< 2 s) e da chamada única
-- (< 6 s) reprovam o corpo antigo e aprovam o novo, e os
-- contadores/destino têm de ser idênticos nos dois caminhos.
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
-- Stub mínimo dos históricos importados: a tabela real é da
-- 20261217220000 (aplicada em produção, fora da cadeia de
-- includes deste arquivo) e o importador só lê dela enrollment,
-- student_name, institution_id e updated_at.
create table vertice_private.vertice_student_transcripts(
 enrollment text, student_name text, institution_id uuid,
 updated_at timestamptz default now());
\i supabase/migrations_nao_aplicadas/20261221120000_professores_vinculo_alocacoes.sql
\i supabase/migrations_nao_aplicadas/20261224150000_professor_turma.sql
\i supabase/migrations_nao_aplicadas/20261223120000_frequencia_resumo_final.sql
\i supabase/migrations_nao_aplicadas/20261227120000_planilha_ies_importacao.sql
\i supabase/migrations_nao_aplicadas/20261227120000_planilha_ies_importacao.sql
\i supabase/migrations_nao_aplicadas/20261227200000_planilha_ies_correcoes.sql
\i supabase/migrations_nao_aplicadas/20261227200000_planilha_ies_correcoes.sql
\i supabase/migrations_nao_aplicadas/20261227210000_planilha_ies_previa_min_uuid.sql
\i supabase/migrations_nao_aplicadas/20261227210000_planilha_ies_previa_min_uuid.sql
\i supabase/migrations_nao_aplicadas/20261227220000_planilha_ies_ambiguidade_o.sql
\i supabase/migrations_nao_aplicadas/20261227220000_planilha_ies_ambiguidade_o.sql
\i supabase/migrations_nao_aplicadas/20261227230000_planilha_ies_previa_desempenho.sql
\i supabase/migrations_nao_aplicadas/20261227230000_planilha_ies_previa_desempenho.sql
\i supabase/migrations_nao_aplicadas/20261227240000_planilha_ies_previa_leve.sql
\i supabase/migrations_nao_aplicadas/20261227240000_planilha_ies_previa_leve.sql
\i supabase/migrations_nao_aplicadas/20261228060000_planilha_ies_item_previa_historicos.sql
\i supabase/migrations_nao_aplicadas/20261228060000_planilha_ies_item_previa_historicos.sql
\i supabase/migrations_nao_aplicadas/20261228120000_planilha_ies_fatiamento.sql
\i supabase/migrations_nao_aplicadas/20261228120000_planilha_ies_fatiamento.sql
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
 -- (Chamada direta ao plano, modo completo: desde a 240000 a
 -- prévia da RPC é leve e só devolve as pendências em outcomes —
 -- os desfechos por linha são conferidos aqui no plano, como na
 -- seção de alocações por nome.)
 r := vertice_private.planilha_ies_plan(i, p);
 assert (r->'outcomes'->0->>'courseId') = c1::text, r::text;
 assert (r->'outcomes'->1->>'courseId') = '20000000-0000-0000-0000-000000000002', r::text;

 -- ---------- Históricos (prévia): casamento por nome sem min(uuid) ----------
 -- O mesmo erro morava no casamento por NOME do plano
 -- (min(k.id) sobre o id uuid de vertice_curricular_components):
 -- código inexistente cai no ramo do nome e casa pelo nome único.
 p := jsonb_build_object('set','historicos',
   'enrollmentCourses', jsonb_build_object('00102439','DIREITO'),
   'rows', jsonb_build_array(jsonb_build_object(
     'enrollment','00102439','disciplineCode','XXX99','disciplineName','TEORIA DO CRIME',
     'hours',80,'period',3,'semester','2026/1','grade',7.5,'absences',4,'situation','OU')));
 r := vertice_private.planilha_ies_plan(i, p);
 assert (r->>'staging')::int = 1, r::text;
 assert (r->'outcomes'->0->'evidence'->>'rule') = 'nome', r::text;
 assert (r->'outcomes'->0->'evidence'->>'componentId') is not null, r::text;

 raise notice 'planilha_ies_correcoes: todas as asserções passaram';
end $$;

-- =====================================================================
-- Corretiva 20261227220000
-- =====================================================================
insert into public.vertice_learning_staff_scope(institution_id, course_id, user_id, active)
 values ('10000000-0000-0000-0000-000000000001',
         '20000000-0000-0000-0000-000000000001',
         '50000000-0000-0000-0000-000000000001', true);
select set_config('t.role','coordenador',false);
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 c1 uuid := '20000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_blocked boolean;
begin
 -- ---------- Cursos: prévia como coordenador (regressão do "o") ----------
 -- Antes da corretiva, ESTA chamada devolvia
 -- column reference "o" is ambiguous: o plano completa e a
 -- checagem de escopo referencia a coluna `o` do SRF, homônima da
 -- variável `o jsonb` declarada na RPC.
 p := jsonb_build_object('set','cursos','rows', jsonb_build_array(
   jsonb_build_object('name','DIREITO','code','46','modality','Presencial','shift','Noturno',
     'degree','Bacharelado','totalHoursDeclared',4200,'currentGrade','G01','referenceSemester','2026/2')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1, r::text;
 -- (O courseId da linha promovida não vem na prévia leve — só as
 -- pendências vêm; ele é conferido no apply, de modo completo.)
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1, r::text;
 assert (r->'outcomes'->0->>'courseId') = c1::text, r::text;

 -- ---------- Coordenador fora do vínculo: bloqueio 42501 ----------
 -- MEDICINA resolve para o curso ...0002, fora do vínculo do
 -- coordenador: a mesma checagem de escopo deve RECUSAR (42501),
 -- não explodir nem deixar passar.
 p := jsonb_build_object('set','cursos','rows', jsonb_build_array(
   jsonb_build_object('name','MEDICINA','code','','modality','Presencial','shift','',
     'degree','Bacharelado','totalHoursDeclared',7200,'currentGrade','','referenceSemester','2026/2')));
 v_blocked := false;
 begin
  perform public.vertice_planilha_ies(i, null, 'import_preview', p);
 exception when insufficient_privilege then v_blocked := true;
 end;
 assert v_blocked, 'coordenador fora do vínculo não foi bloqueado pela checagem de escopo';

 -- ---------- Professores: prévia + aplicação como coordenador ----------
 -- (courseId nulo nos desfechos: a checagem passa sem vínculo.)
 p := jsonb_build_object('set','professores','sourceFilename','modelo.xlsx',
   'sourceSha256', repeat('b',64),
   'rows', jsonb_build_array(jsonb_build_object(
     'code','42926','name','DOCENTE TESTE','degree','Mestre','regime','Horista',
     'coordination','GRADUAÇÃO','email','docente@exemplo.test','phone','')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1, r::text;
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1, r::text;
 assert (select count(*) from vertice_private.vertice_teachers) = 2,
   'docentes após aplicação como coordenador'; -- DOCENTE TESTE + DOCENTE DUPLO (seções anteriores)

 -- ---------- Alunos: prévia + aplicação como coordenador ----------
 p := jsonb_build_object('set','alunos','rows', jsonb_build_array(jsonb_build_object(
   'enrollment','00102439','name','ALUNO TESTE','courseName','DIREITO','grade','G01',
   'currentPeriod',3,'status','matriculado','entrySemester','2025/1','entryForm','',
   'cpf','','email','','phone','')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'staging')::int = 1, r::text;
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 1, r::text;

 -- ---------- Históricos: prévia + aplicação como coordenador ----------
 p := jsonb_build_object('set','historicos',
   'enrollmentCourses', jsonb_build_object('00102439','DIREITO'),
   'rows', jsonb_build_array(jsonb_build_object(
     'enrollment','00102439','disciplineCode','DIR15','disciplineName','TEORIA DO CRIME',
     'hours',80,'period',3,'semester','2026/1','grade',7.5,'absences',4,'situation','AP')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'staging')::int = 1, r::text;
 -- (A evidência da linha em staging não vem na prévia leve; ela
 -- é conferida no apply, de modo completo.)
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 1, r::text;
 assert (r->'outcomes'->0->'evidence'->>'rule') = 'codigo_exato', r::text;

 -- ---------- Matrizes: prévia + aplicação como coordenador ----------
 -- (Exercita, no apply, os laços de grupo/linha e o merge de
 -- desfechos — todos com o alias corrigido.)
 p := jsonb_build_object('set','matrizes',
   'courseDeclarations', jsonb_build_array(jsonb_build_object(
     'courseName','DIREITO','grade','G01','totalHoursDeclared',4200,
     'modality','Presencial','shift','Noturno','referenceSemester','2026/2')),
   'rows', jsonb_build_array(
     jsonb_build_object('courseName','DIREITO','grade','G01','code','DIR15',
       'name','TEORIA DO CRIME','period',3,'hours',80,'kind','obrigatoria')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1, r::text;
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1, r::text;
 assert (select count(*) from vertice_private.vertice_curricular_components
          where matrix_id = (select id from vertice_private.vertice_curricular_matrices
                              where course_id = c1 and label = 'G01' and status = 'draft')) = 1,
   'componentes do rascunho G01 após reaplicação';

 -- ---------- Alocações: prévia como coordenador ----------
 -- (O apply de alocações chama public.vertice_teachers, cuja
 -- política de papéis é do módulo Professor × Turma; aqui só a
 -- prévia — que é onde a checagem de escopo e o plano rodam.)
 p := jsonb_build_object('set','alocacoes',
   'teachers', jsonb_build_array(jsonb_build_object(
     'name','DOCENTE TESTE','email','','coordination','','codes', jsonb_build_array('42926'))),
   'rows', jsonb_build_array(jsonb_build_object(
     'courseName','DIREITO','semester','2026/2','period',3,'classCode','DIR-3A',
     'disciplineCode','DIR15','disciplineName','TEORIA DO CRIME',
     'teacherName','DOCENTE TESTE','teacherCode','')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1, r::text;

 -- ---------- Frequência: prévia + aplicação como coordenador ----------
 p := jsonb_build_object('set','frequencia',
   'studentNames', jsonb_build_object('00102439','ALUNO TESTE'),
   'rows', jsonb_build_array(
     jsonb_build_object('enrollment','00102439','courseName','DIREITO','disciplineCode','DIR15',
       'disciplineName','TEORIA DO CRIME','classCode','DIR-3A','teacherName','DOCENTE TESTE',
       'semester','2026/2','absences',4,'lessonsTotal',40,'av1',7,'av2',8,'ef',null,'mf',7.5,'situation','AP'),
     jsonb_build_object('enrollment','00999999','courseName','DIREITO','disciplineCode','DIR15',
       'disciplineName','TEORIA DO CRIME','classCode','DIR-3A','teacherName','DOCENTE TESTE',
       'semester','2026/2','absences',0,'lessonsTotal',40,'av1',null,'av2',null,'ef',null,'mf',null,'situation','AP')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1 and (r->'plan'->>'pendencia')::int = 1, r::text;
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1 and (r->>'pendencia')::int = 1, r::text;
 assert (select count(*) from vertice_private.vertice_student_attendance_entries) = 1,
   'linha de frequência após aplicação como coordenador';

 raise notice 'planilha_ies_ambiguidade_o: todas as asserções passaram';
end $$;
select set_config('t.role','gestor',false);

-- =====================================================================
-- Corretiva 20261227230000 — desempenho do plano
-- =====================================================================
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_rows jsonb; v_ec jsonb;
begin
 -- ---------- statement_timeout: a história e o corpo vivo ----------
 -- O corpo da 20261227230000 DECLARAVA statement_timeout=120s no
 -- plano e na RPC, e esta asserção conferia a declaração. A
 -- 20261227240000 provou que o proconfig não governa a instrução
 -- em curso e REMOVEU a declaração; como esta suíte roda todas as
 -- seções contra os corpos vivos finais (ver o cabeçalho), a
 -- asserção acompanha o corpo vivo: a declaração NÃO existe mais.
 assert not exists(select 1 from pg_proc pr, unnest(pr.proconfig) as cfg
   where pr.oid = 'vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure
     and cfg like 'statement_timeout%'), 'plano voltou a declarar statement_timeout';
 assert not exists(select 1 from pg_proc pr, unnest(pr.proconfig) as cfg
   where pr.oid = 'public.vertice_planilha_ies(uuid, uuid, text, jsonb)'::regprocedure
     and cfg like 'statement_timeout%'), 'RPC voltou a declarar statement_timeout';

 -- ---------- Históricos em volume: casamento em conjunto ----------
 -- 3.010 linhas geradas: 1.500 por código exato (DIR15), 1.500 por
 -- nome (código inexistente, nome TEORIA DO CRIME) e 10 repetidas
 -- das primeiras — o plano novo resolve o curso uma vez por nome
 -- distinto e agrega os candidatos uma vez por (curso, chave); a
 -- duplicidade sai do passe final (row_number sobre a chave).
 select jsonb_agg(row_obj order by grp, ord) into v_rows from (
   select 1 as grp, n as ord, jsonb_build_object(
     'enrollment', '9' || lpad(n::text, 7, '0'),
     'disciplineCode', 'DIR15', 'disciplineName', 'HISTORICO VOLUME CODIGO',
     'hours', 80, 'period', 3, 'semester', '2026/1', 'grade', 7.0,
     'absences', 0, 'situation', 'AP') as row_obj
     from generate_series(1, 1500) n
   union all
   select 2, n, jsonb_build_object(
     'enrollment', '8' || lpad(n::text, 7, '0'),
     'disciplineCode', 'XXX99', 'disciplineName', 'TEORIA DO CRIME',
     'hours', 80, 'period', 3, 'semester', '2026/1', 'grade', 7.0,
     'absences', 0, 'situation', 'AP')
     from generate_series(1, 1500) n
   union all
   select 3, n, jsonb_build_object(
     'enrollment', '9' || lpad(n::text, 7, '0'),
     'disciplineCode', 'DIR15', 'disciplineName', 'HISTORICO VOLUME CODIGO',
     'hours', 80, 'period', 3, 'semester', '2026/1', 'grade', 7.0,
     'absences', 0, 'situation', 'AP')
     from generate_series(1, 10) n) s;
 select jsonb_object_agg(enr, 'DIREITO') into v_ec from (
   select '9' || lpad(n::text, 7, '0') as enr from generate_series(1, 1500) n
   union all
   select '8' || lpad(n::text, 7, '0') from generate_series(1, 1500) n) s;
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', v_ec, 'rows', v_rows);
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'rows')::int = 3010, 'volume: total de linhas';
 assert (r->'plan'->>'staging')::int = 3000, 'volume: staging';
 assert (r->'plan'->>'pendencia')::int = 10, 'volume: pendencia';
 -- 1.510, não 1.500: as 10 duplicadas viram chave_repetida no
 -- passe final, mas MANTÊM a evidência do casamento (o passe só
 -- troca outcome/reason) — a expectativa original deste assert
 -- nunca tinha sido executada e contava só as originais.
 -- (As contagens por evidência são do modo completo: a prévia
 -- leve da RPC só devolve as 10 pendências. O plano é chamado
 -- direto com o mesmo payload, sem a marca de prévia.)
 r := vertice_private.planilha_ies_plan(i, p);
 assert (select count(*) from jsonb_array_elements(r->'outcomes') oc
          where oc->'evidence'->>'rule' = 'codigo_exato') = 1510,
   'volume: regra codigo_exato';
 assert (select count(*) from jsonb_array_elements(r->'outcomes') oc
          where oc->'evidence'->>'rule' = 'nome') = 1500,
   'volume: regra nome';
 assert (select count(*) from jsonb_array_elements(r->'outcomes') oc
          where oc->>'reason' = 'chave_repetida') = 10,
   'volume: duplicadas viram chave_repetida';

 -- ---------- Frequência: nome resolvido da staging de alunos ----------
 -- Sem studentNames no payload: 00102439 foi gravado na staging de
 -- alunos pela seção da corretiva anterior (ALUNO TESTE) e o plano
 -- novo lê o mapa por matrícula; 00777777 não existe em nenhuma
 -- fonte e segue sem_nome_aluno.
 p := jsonb_build_object('set', 'frequencia', 'rows', jsonb_build_array(
   jsonb_build_object('enrollment', '00102439', 'courseName', 'DIREITO',
     'disciplineCode', 'DIR15', 'disciplineName', 'TEORIA DO CRIME',
     'classCode', 'DIR-3A', 'teacherName', 'DOCENTE TESTE',
     'semester', '2026/2', 'absences', 2, 'lessonsTotal', 40,
     'av1', null, 'av2', null, 'ef', null, 'mf', null, 'situation', 'AP'),
   jsonb_build_object('enrollment', '00777777', 'courseName', 'DIREITO',
     'disciplineCode', 'DIR15', 'disciplineName', 'TEORIA DO CRIME',
     'classCode', 'DIR-3A', 'teacherName', 'DOCENTE TESTE',
     'semester', '2026/2', 'absences', 0, 'lessonsTotal', 40,
     'av1', null, 'av2', null, 'ef', null, 'mf', null, 'situation', 'AP')));
 -- (Modo completo, chamada direta ao plano: a evidência da linha
 -- promovida não faz parte da prévia leve da RPC.)
 r := vertice_private.planilha_ies_plan(i, p);
 assert (r->>'promovido')::int = 1
    and (r->>'pendencia')::int = 1, 'frequencia: contadores';
 assert (r->'outcomes'->0->'evidence'->>'studentName') = 'ALUNO TESTE',
   'frequencia: nome veio da staging de alunos';
 assert (r->'outcomes'->1->>'reason') = 'sem_nome_aluno',
   'frequencia: matrícula desconhecida segue sem_nome_aluno';

 raise notice 'planilha_ies_previa_desempenho: todas as asserções passaram';
end $$;

-- =====================================================================
-- Corretiva 20261227240000 — prévia leve e corpo vivo garantido
-- =====================================================================
-- As migrações 20261227240000 e 20261228060000 já foram incluídas
-- no bloco inicial (os corpos vivos são os da corretiva nova, que
-- preserva a prévia leve); a corretiva nova é reaplicada aqui
-- para deixar explícito o corpo vigente ao fim da cadeia.
\i supabase/migrations_nao_aplicadas/20261228060000_planilha_ies_item_previa_historicos.sql
\i supabase/migrations_nao_aplicadas/20261228060000_planilha_ies_item_previa_historicos.sql
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_rows jsonb; v_ec jsonb;
begin
 -- ---------- Sem o relógio declarado que não governa a instrução ----------
 -- A 20261227230000 declarava statement_timeout='120s' no plano e
 -- na RPC; a bancada provou que o proconfig não rearma o relógio
 -- da instrução em curso (quem manda é o papel da sessão). A
 -- corretiva recria as funções sem a declaração.
 assert not exists(select 1 from pg_proc pr, unnest(pr.proconfig) as cfg
   where pr.oid = 'vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure
     and cfg like 'statement_timeout%'), 'plano ainda declara statement_timeout';
 assert not exists(select 1 from pg_proc pr, unnest(pr.proconfig) as cfg
   where pr.oid = 'public.vertice_planilha_ies(uuid, uuid, text, jsonb)'::regprocedure
     and cfg like 'statement_timeout%'), 'RPC ainda declara statement_timeout';

 -- ---------- Prévia leve: outcomes só com as pendências ----------
 -- Cursos: 1 promovido + 1 pendência (curso fantasma). No modo
 -- completo (apply), outcomes traz as 2 linhas; na prévia, só a
 -- pendência — contadores idênticos nos dois.
 p := jsonb_build_object('set','cursos','rows', jsonb_build_array(
   jsonb_build_object('name','DIREITO','code','46','modality','Presencial','shift','Noturno',
     'degree','Bacharelado','totalHoursDeclared',4200,'currentGrade','G01','referenceSemester','2026/2'),
   jsonb_build_object('name','CURSO FANTASMA','code','','modality','EAD','shift','',
     'degree','','totalHoursDeclared',1000,'currentGrade','','referenceSemester','2026/2')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 1 and (r->'plan'->>'pendencia')::int = 1,
   'prévia leve: contadores de cursos';
 assert jsonb_array_length(r->'plan'->'outcomes') = 1,
   'prévia leve: outcomes deveria trazer só a pendência';
 assert (r->'plan'->'outcomes'->0->>'outcome') = 'pendencia'
    and (r->'plan'->'outcomes'->0->>'reason') = 'curso_nao_resolvido',
   'prévia leve: a pendência é a do curso fantasma';
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert jsonb_array_length(r->'outcomes') = 2,
   'apply segue no modo completo: outcomes com as 2 linhas';

 -- ---------- Prévia leve em volume: duplicidade preservada ----------
 -- As 3.010 linhas da seção da 20261227230000 pela PRÉVIA: os
 -- contadores são os mesmos (3.000 staging, 10 pendências) e os
 -- outcomes são exatamente as 10 duplicadas, com a evidência do
 -- casamento preservada (rule=codigo_exato).
 select jsonb_agg(row_obj order by grp, ord) into v_rows from (
   select 1 as grp, n as ord, jsonb_build_object(
     'enrollment', '9' || lpad(n::text, 7, '0'),
     'disciplineCode', 'DIR15', 'disciplineName', 'HISTORICO VOLUME CODIGO',
     'hours', 80, 'period', 3, 'semester', '2026/1', 'grade', 7.0,
     'absences', 0, 'situation', 'AP') as row_obj
     from generate_series(1, 1500) n
   union all
   select 2, n, jsonb_build_object(
     'enrollment', '8' || lpad(n::text, 7, '0'),
     'disciplineCode', 'XXX99', 'disciplineName', 'TEORIA DO CRIME',
     'hours', 80, 'period', 3, 'semester', '2026/1', 'grade', 7.0,
     'absences', 0, 'situation', 'AP')
     from generate_series(1, 1500) n
   union all
   select 3, n, jsonb_build_object(
     'enrollment', '9' || lpad(n::text, 7, '0'),
     'disciplineCode', 'DIR15', 'disciplineName', 'HISTORICO VOLUME CODIGO',
     'hours', 80, 'period', 3, 'semester', '2026/1', 'grade', 7.0,
     'absences', 0, 'situation', 'AP')
     from generate_series(1, 10) n) s;
 select jsonb_object_agg(enr, 'DIREITO') into v_ec from (
   select '9' || lpad(n::text, 7, '0') as enr from generate_series(1, 1500) n
   union all
   select '8' || lpad(n::text, 7, '0') from generate_series(1, 1500) n) s;
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', v_ec, 'rows', v_rows);
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'staging')::int = 3000 and (r->'plan'->>'pendencia')::int = 10,
   'prévia leve em volume: contadores';
 assert jsonb_array_length(r->'plan'->'outcomes') = 10,
   'prévia leve em volume: outcomes só com as duplicadas';
 assert (select count(*) from jsonb_array_elements(r->'plan'->'outcomes') oc
          where oc->>'reason' = 'chave_repetida'
            and oc->'evidence'->>'rule' = 'codigo_exato') = 10,
   'prévia leve em volume: evidência das duplicadas preservada';

 -- ---------- Alunos em volume pela RPC (3.400 linhas) ----------
 select jsonb_agg(jsonb_build_object(
   'enrollment', '5' || lpad(n::text, 7, '0'), 'name', 'ALUNO VOLUME ' || n,
   'courseName', 'DIREITO', 'grade', 'G01', 'currentPeriod', 1,
   'status', 'matriculado', 'entrySemester', '2026/1', 'entryForm', '',
   'cpf', '', 'email', '', 'phone', '') order by n) into v_rows
   from generate_series(1, 3400) n;
 p := jsonb_build_object('set', 'alunos', 'rows', v_rows);
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'staging')::int = 3400, 'alunos em volume: staging';
 assert jsonb_array_length(r->'plan'->'outcomes') = 0,
   'alunos em volume: prévia sem pendências devolve outcomes vazio';

 -- ---------- Históricos em volume pela RPC (87.000 linhas) ----------
 -- O caminho COMPLETO da prévia (a RPC, não só o plano) na escala
 -- do arquivo real da UNITOP: 87.000 matrículas distintas, código
 -- DIR15 (casamento exato), curso por enrollmentCourses.
 select jsonb_agg(jsonb_build_object(
   'enrollment', '7' || lpad(n::text, 7, '0'),
   'disciplineCode', 'DIR15', 'disciplineName', 'HISTORICO VOLUME',
   'hours', 80, 'period', 3, 'semester', '2026/1', 'grade', 7.0,
   'absences', 0, 'situation', 'AP') order by n) into v_rows
   from generate_series(1, 87000) n;
 select jsonb_object_agg('7' || lpad(n::text, 7, '0'), 'DIREITO') into v_ec
   from generate_series(1, 87000) n;
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', v_ec, 'rows', v_rows);
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'rows')::int = 87000, 'históricos 87k: total';
 assert (r->'plan'->>'staging')::int = 87000, 'históricos 87k: staging';
 assert jsonb_array_length(r->'plan'->'outcomes') = 0,
   'históricos 87k: prévia leve sem outcomes de staging';
 -- E a aplicação no modo completo grava as 87.000 na staging em
 -- uma operação (insert ... select da corretiva), substituindo a
 -- leitura anterior do conjunto.
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 87000, 'históricos 87k: apply staging';
 assert jsonb_array_length(r->'outcomes') = 87000,
   'históricos 87k: apply no modo completo traz todos os outcomes';
 assert (select count(*) from vertice_private.vertice_planilha_ies_rows
          where set_key = 'historicos') = 87000,
   'históricos 87k: staging gravada em conjunto, leitura substituída';

 raise notice 'planilha_ies_previa_leve: todas as asserções passaram';
end $$;

-- ---------- Alocações sem código: casamento por nome ----------
-- (Decisão do Virgilio, 2026-12-27: código em branco casa pelo
-- nome da disciplina dentro do curso — candidato único, com
-- desempate por período/turma da própria linha. DIR10 tem nome
-- único no curso; TEORIA DO CRIME passa a existir em dois
-- períodos da matriz publicada: DIR15 no 3º e DIR55 no 5º.)
insert into vertice_private.vertice_curricular_components(matrix_id,code,name,name_norm,period,hours_total,sort_order)
 values ('60000000-0000-0000-0000-000000000001','DIR10','DIREITO ROMANO','direito romano',1,60,2),
        ('60000000-0000-0000-0000-000000000001','DIR55','TEORIA DO CRIME','teoria do crime',5,80,3);
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb;
 v_dir10 uuid; v_dir15 uuid; v_dir55 uuid;
begin
 select id into v_dir10 from vertice_private.vertice_curricular_components where code = 'DIR10';
 select id into v_dir15 from vertice_private.vertice_curricular_components where code = 'DIR15';
 select id into v_dir55 from vertice_private.vertice_curricular_components where code = 'DIR55';
 p := jsonb_build_object('set','alocacoes',
   'teachers', jsonb_build_array(jsonb_build_object(
     'name','DOCENTE TESTE','email','','coordination','','codes', jsonb_build_array('42926'))),
   'rows', jsonb_build_array(
     jsonb_build_object('courseName','DIREITO','semester','2026/2','period',1,
       'classCode','DIR-1A','disciplineCode','','disciplineName','DIREITO ROMANO',
       'teacherName','DOCENTE TESTE','teacherCode',''),
     jsonb_build_object('courseName','DIREITO','semester','2026/2','period',3,
       'classCode','DIR-3A','disciplineCode','','disciplineName','TEORIA DO CRIME',
       'teacherName','DOCENTE TESTE','teacherCode',''),
     jsonb_build_object('courseName','DIREITO','semester','2026/2','period',null,
       'classCode','DIR-5A2026/02','disciplineCode','','disciplineName','TEORIA DO CRIME',
       'teacherName','DOCENTE TESTE','teacherCode',''),
     jsonb_build_object('courseName','DIREITO','semester','2026/2','period',4,
       'classCode','DIR-4A','disciplineCode','','disciplineName','TEORIA DO CRIME',
       'teacherName','DOCENTE TESTE','teacherCode',''),
     jsonb_build_object('courseName','DIREITO','semester','2026/2','period',2,
       'classCode','DIR-2A','disciplineCode','','disciplineName','DISCIPLINA INEXISTENTE',
       'teacherName','DOCENTE TESTE','teacherCode',''),
     jsonb_build_object('courseName','DIREITO','semester','2026/2','period',3,
       'classCode','DIR-3B','disciplineCode','DIR15','disciplineName','TEORIA DO CRIME',
       'teacherName','DOCENTE TESTE','teacherCode','')));
 -- Modo completo (chamada direta ao plano): todos os desfechos.
 r := vertice_private.planilha_ies_plan(i, p);
 assert (r->>'promovido')::int = 4 and (r->>'pendencia')::int = 2, r::text;
 assert (r->'outcomes'->0->>'outcome') = 'promovido'
    and (r->'outcomes'->0->'evidence'->>'rule') = 'nome'
    and (r->'outcomes'->0->'evidence'->>'componentId') = v_dir10::text,
   'alocação 1: nome único promove por nome';
 assert (r->'outcomes'->1->>'outcome') = 'promovido'
    and (r->'outcomes'->1->'evidence'->>'rule') = 'nome_periodo'
    and (r->'outcomes'->1->'evidence'->>'componentId') = v_dir15::text,
   'alocação 2: desempate pelo período da linha';
 assert (r->'outcomes'->2->>'outcome') = 'promovido'
    and (r->'outcomes'->2->'evidence'->>'rule') = 'nome_turma'
    and (r->'outcomes'->2->'evidence'->>'componentId') = v_dir55::text,
   'alocação 3: desempate pela turma';
 assert (r->'outcomes'->3->>'outcome') = 'pendencia'
    and (r->'outcomes'->3->>'reason') = 'nome_ambiguo_no_curso',
   'alocação 4: nome ambíguo no curso';
 assert (r->'outcomes'->4->>'outcome') = 'pendencia'
    and (r->'outcomes'->4->>'reason') = 'sem_casamento_por_nome',
   'alocação 5: nome sem casamento';
 assert (r->'outcomes'->5->>'outcome') = 'promovido'
    and (r->'outcomes'->5->'evidence'->>'componentId') is null
    and (r->'outcomes'->5->'evidence'->>'rule') is null,
   'alocação 6: código preenchido, caminho atual intacto';
 -- Prévia pela RPC: contadores iguais e outcomes só com as
 -- duas pendências, na ordem das linhas.
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 4 and (r->'plan'->>'pendencia')::int = 2,
   'alocações por nome: contadores da prévia';
 assert jsonb_array_length(r->'plan'->'outcomes') = 2
    and (r->'plan'->'outcomes'->0->>'reason') = 'nome_ambiguo_no_curso'
    and (r->'plan'->'outcomes'->1->>'reason') = 'sem_casamento_por_nome',
   'alocações por nome: pendências da prévia';
 raise notice 'planilha_ies_alocacoes_nome: todas as asserções passaram';
end $$;

-- =====================================================================
-- Corretiva 20261228060000 — a classe `item` e a prévia de Históricos
-- =====================================================================
-- Referência em shape de produção para a medição de Históricos:
-- 45 cursos com matriz publicada e ~56 componentes cada (2.520).
insert into public.vertice_courses
select ('30000000-0000-0000-0000-' || lpad(c::text, 12, '0'))::uuid,
       '10000000-0000-0000-0000-000000000001',
       'CURSO ' || lpad(c::text, 2, '0'), 'C' || c
  from generate_series(1, 45) c;
insert into vertice_private.vertice_curricular_matrices
 (id, institution_id, course_id, label, status, version)
select ('40000000-0000-0000-0000-' || lpad(c::text, 12, '0'))::uuid,
       '10000000-0000-0000-0000-000000000001',
       ('30000000-0000-0000-0000-' || lpad(c::text, 12, '0'))::uuid,
       'G01', 'published', 1
  from generate_series(1, 45) c;
insert into vertice_private.vertice_curricular_components
 (matrix_id, code, name, name_norm, period, kind, hours_total, sort_order)
select ('40000000-0000-0000-0000-' || lpad(c::text, 12, '0'))::uuid,
       'D' || c || '-' || k,
       'DISCIPLINA ' || c || ' ' || k,
       vertice_private.vertice_norm_key('DISCIPLINA ' || c || ' ' || k),
       (k % 10) + 1, 'obrigatoria', 80, k
  from generate_series(1, 45) c, generate_series(1, 56) k;
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_rows jsonb; v_ec jsonb;
 v_def text; v_t timestamptz; v_ms numeric;
begin
 -- ---------- A sessão está nas configurações DEFAULT ----------
 -- (É a garantia de que esta suíte roda os corpos verbatim, sem a
 -- acomodação use_column da bancada do PR #417: o default do
 -- PostgreSQL para plpgsql.variable_conflict é 'error'.)
 assert current_setting('plpgsql.variable_conflict') = 'error',
   'a suíte deve rodar com plpgsql.variable_conflict no default (error)';

 -- ---------- Nenhum corpo contém a muleta nem o token da classe ----------
 for v_def in
  select pg_get_functiondef('vertice_private.planilha_ies_resolve_course(uuid, text, text)'::regprocedure)
  union all
  select pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure)
  union all
  select pg_get_functiondef('public.vertice_planilha_ies(uuid, uuid, text, jsonb)'::regprocedure)
 loop
  assert v_def not ilike '%variable_conflict%',
    'corpo do importador contém variable_conflict';
  assert regexp_replace(v_def, 'v_item|row_item', '', 'g') !~ '\mitem\M',
    'corpo do importador ainda tem o token `item` fora de v_item/row_item';
 end loop;

 -- ---------- Históricos em shape de produção, com tempo ----------
 -- 3.241 matrículas × 27 linhas = 87.507 linhas (o arquivo real
 -- tem 87.222), disciplinas dos componentes publicados do curso
 -- de cada matrícula, enrollmentCourses completo. Antes da
 -- corretiva, o estágio dominante (p_payload->'enrollmentCourses'
 -- por linha) media 23,6 s em 5.000 linhas (~412 s extrapolados)
 -- e a prévia morria no statement timeout; com os sub-objetos
 -- içados para fora do laço, a prévia inteira tem de caber com
 -- folga no relógio — o teto de 60 s desta asserção é ~15× o
 -- tempo medido na bancada e existe para a regressão da classe
 -- não voltar em silêncio.
 select jsonb_agg(row_obj order by e, rr) into v_rows from (
   select e, rr, jsonb_build_object(
     'enrollment', 'E' || lpad(e::text, 7, '0'),
     'disciplineCode', 'D' || ((e % 45) + 1) || '-' || (((e * 7 + rr * 13) % 56) + 1),
     'disciplineName', 'DISCIPLINA ' || ((e % 45) + 1) || ' ' || (((e * 7 + rr * 13) % 56) + 1),
     'hours', 80, 'period', (rr % 10) + 1, 'semester', '2026/1',
     'grade', 7.0, 'absences', 0, 'situation', 'AP') as row_obj
     from generate_series(1, 3241) e, generate_series(1, 27) rr) s;
 select jsonb_object_agg('E' || lpad(e::text, 7, '0'),
          'CURSO ' || lpad(((e % 45) + 1)::text, 2, '0'))
   into v_ec from generate_series(1, 3241) e;
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', v_ec, 'rows', v_rows);
 v_t := clock_timestamp();
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 v_ms := round(extract(epoch from clock_timestamp() - v_t) * 1000);
 assert (r->'plan'->>'rows')::int = 87507, 'históricos produção: total';
 assert (r->'plan'->>'staging')::int = 87507, 'históricos produção: staging';
 assert jsonb_array_length(r->'plan'->'outcomes') = 0,
   'históricos produção: prévia leve sem pendências';
 assert v_ms < 60000,
   'históricos produção: prévia acima de 60 s (' || v_ms || ' ms)';
 raise notice 'planilha_ies_item_historicos: prévia de 87.507 linhas em % ms', v_ms;

 raise notice 'planilha_ies_item_historicos: todas as asserções passaram';
end $$;

-- =====================================================================
-- Migração 20261228120000 — prévia e aplicação FATIADAS por sessão
-- =====================================================================
-- A seção da 20261227240000 reaplicou a 20261228060000 no meio da
-- suíte; os corpos vivos voltam a ser os do fatiamento aqui.
\i supabase/migrations_nao_aplicadas/20261228120000_planilha_ies_fatiamento.sql
\i supabase/migrations_nao_aplicadas/20261228120000_planilha_ies_fatiamento.sql
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 v_def text;
begin
 -- ---------- Corpos do fatiamento, sem muleta ----------
 assert current_setting('plpgsql.variable_conflict') = 'error',
   'fatiamento: a suíte deve rodar com variable_conflict no default';
 assert to_regclass('vertice_private.vertice_planilha_ies_sessions') is not null
    and to_regclass('vertice_private.vertice_planilha_ies_seen_keys') is not null,
   'fatiamento: tabelas de sessão/chaves vistas não criadas';
 for v_def in
  select pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure)
  union all
  select pg_get_functiondef('public.vertice_planilha_ies(uuid, uuid, text, jsonb)'::regprocedure)
 loop
  assert v_def not ilike '%variable_conflict%',
    'fatiamento: corpo contém variable_conflict';
  assert regexp_replace(v_def, 'v_item|row_item', '', 'g') !~ '\mitem\M',
    'fatiamento: corpo ainda tem o token `item` fora de v_item/row_item';
 end loop;
 assert pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure)
          ilike '%_seenKeys%', 'fatiamento: plano não lê _seenKeys';
 assert pg_get_functiondef('public.vertice_planilha_ies(uuid, uuid, text, jsonb)'::regprocedure)
          ilike '%vertice_planilha_ies_sessions%', 'fatiamento: RPC não usa as sessões';
 raise notice 'planilha_ies_fatiamento_corpos: asserções passaram';
end $$;

do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 s1 uuid := '70000000-0000-0000-0000-000000000001';
 s2 uuid := '70000000-0000-0000-0000-000000000002';
 p jsonb; r jsonb; v_rows jsonb; v_ec jsonb; v_slice jsonb;
 v_whole jsonb; v_keys_whole text[]; v_keys_chunk text[];
 v_sum_p integer := 0; v_sum_s integer := 0; v_sum_d integer := 0;
 v_k integer; v_total integer; v_t timestamptz; v_ms numeric; v_max_ms numeric := 0;
 v_batch uuid; v_before integer;
begin
 -- ---------- Históricos 87.507 + 3 duplicadas plantadas ----------
 -- O mesmo shape de produção da seção anterior, com três cópias
 -- plantadas no fim: da 1ª linha, da 1ª linha da fatia 2 e de uma
 -- linha do meio — a duplicidade tem de valer para o arquivo
 -- inteiro, não só dentro da fatia.
 select jsonb_agg(row_obj order by e, rr) into v_rows from (
   select e, rr, jsonb_build_object(
     'enrollment', 'E' || lpad(e::text, 7, '0'),
     'disciplineCode', 'D' || ((e % 45) + 1) || '-' || (((e * 7 + rr * 13) % 56) + 1),
     'disciplineName', 'DISCIPLINA ' || ((e % 45) + 1) || ' ' || (((e * 7 + rr * 13) % 56) + 1),
     'hours', 80, 'period', (rr % 10) + 1, 'semester', '2026/1',
     'grade', 7.0, 'absences', 0, 'situation', 'AP') as row_obj
     from generate_series(1, 3241) e, generate_series(1, 27) rr) s;
 select jsonb_object_agg('E' || lpad(e::text, 7, '0'),
          'CURSO ' || lpad(((e % 45) + 1)::text, 2, '0'))
   into v_ec from generate_series(1, 3241) e;
 v_rows := v_rows || jsonb_build_array(v_rows->0, v_rows->2000, v_rows->50000);
 assert jsonb_array_length(v_rows) = 87510, 'fatiamento: massa com 87.510 linhas';

 -- Chamada única (o equivalente): 87.507 staging, 3 pendências.
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', v_ec, 'rows', v_rows);
 v_whole := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (v_whole->'plan'->>'staging')::int = 87507
    and (v_whole->'plan'->>'pendencia')::int = 3,
   'fatiamento: contadores da chamada única';
 select array_agg(oc->>'key' order by oc->>'key') into v_keys_whole
   from jsonb_array_elements(v_whole->'plan'->'outcomes') oc;

 -- Prévia fatiada: 44 fatias de até 2.000, somando os contadores.
 v_total := 44;
 for v_k in 0 .. v_total - 1 loop
  select jsonb_agg(x.value order by x.ord) into v_slice
    from jsonb_array_elements(v_rows) with ordinality as x(value, ord)
   where x.ord > v_k * 2000 and x.ord <= (v_k + 1) * 2000;
  p := jsonb_build_object('set', 'historicos',
    'enrollmentCourses', v_ec, 'rows', v_slice,
    'chunk', jsonb_build_object('session', s1, 'index', v_k, 'total', v_total));
  v_t := clock_timestamp();
  r := public.vertice_planilha_ies(i, null, 'import_preview', p);
  v_ms := round(extract(epoch from clock_timestamp() - v_t) * 1000);
  v_max_ms := greatest(v_max_ms, v_ms);
  assert v_ms < 5000, 'fatiamento: fatia de prévia acima de 5 s (' || v_ms || ' ms)';
  v_sum_p := v_sum_p + (r->'plan'->>'promovido')::int;
  v_sum_s := v_sum_s + (r->'plan'->>'staging')::int;
  v_sum_d := v_sum_d + (r->'plan'->>'pendencia')::int;
  v_keys_chunk := coalesce(v_keys_chunk, '{}'::text[]) || coalesce(
    (select array_agg(oc->>'key')
       from jsonb_array_elements(r->'plan'->'outcomes') oc), '{}'::text[]);
 end loop;
 select array_agg(k order by k) into v_keys_chunk from unnest(v_keys_chunk) as k;
 assert v_sum_s = 87507 and v_sum_d = 3 and v_sum_p = 0,
   'fatiamento: soma das fatias difere da chamada única ('
   || v_sum_p || '/' || v_sum_s || '/' || v_sum_d || ')';
 assert v_keys_chunk = v_keys_whole,
   'fatiamento: as pendências das fatias não são as da chamada única';
 assert (select chunks_done from vertice_private.vertice_planilha_ies_sessions
          where session_id = s1) = 44, 'fatiamento: sessão de prévia não avançou';
 raise notice 'planilha_ies_fatiamento: prévia de 87.510 linhas em 44 fatias, maior fatia em % ms', v_max_ms;

 -- Aplicação de chamada única primeiro (a leitura anterior que a
 -- fatiada vai substituir).
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', v_ec, 'rows', v_rows);
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 87507 and (r->>'pendencia')::int = 3,
   'fatiamento: apply de chamada única';
 select count(*) into v_before
   from vertice_private.vertice_planilha_ies_rows where set_key = 'historicos';
 assert v_before = 87507, 'fatiamento: staging antes da aplicação fatiada';

 -- Aplicação fatiada: mesmos contadores, lote único, substituição
 -- da leitura anterior só no fim.
 v_max_ms := 0;
 for v_k in 0 .. v_total - 1 loop
  select jsonb_agg(x.value order by x.ord) into v_slice
    from jsonb_array_elements(v_rows) with ordinality as x(value, ord)
   where x.ord > v_k * 2000 and x.ord <= (v_k + 1) * 2000;
  p := jsonb_build_object('set', 'historicos',
    'enrollmentCourses', v_ec, 'rows', v_slice,
    'chunk', jsonb_build_object('session', s2, 'index', v_k, 'total', v_total));
  v_t := clock_timestamp();
  r := public.vertice_planilha_ies(i, null, 'import_apply', p);
  v_ms := round(extract(epoch from clock_timestamp() - v_t) * 1000);
  v_max_ms := greatest(v_max_ms, v_ms);
  assert v_ms < 5000, 'fatiamento: fatia de aplicação acima de 5 s (' || v_ms || ' ms)';
 end loop;
 v_batch := (r->>'batchId')::uuid;
 assert (r->>'rows')::int = 87510 and (r->>'staging')::int = 87507
    and (r->>'pendencia')::int = 3, 'fatiamento: totais da aplicação fatiada';
 assert (r->>'replacedRows')::int = v_before,
   'fatiamento: replacedRows da aplicação fatiada';
 assert (r->'chunk'->>'complete')::boolean, 'fatiamento: fechamento não marcado';
 assert (select count(*) from vertice_private.vertice_planilha_ies_rows
          where set_key = 'historicos') = 87507,
   'fatiamento: staging final da aplicação fatiada';
 assert (select count(*) from vertice_private.vertice_planilha_ies_rows
          where set_key = 'historicos' and batch_id = v_batch) = 87507,
   'fatiamento: staging final não é toda do lote fatiado';
 assert (select (summary->>'complete')::boolean
           from vertice_private.vertice_planilha_ies_batches where id = v_batch),
   'fatiamento: summary do lote sem complete=true';
 assert (select count(*) from vertice_private.vertice_planilha_ies_audit
          where batch_id = v_batch and action = 'import_chunk') = 44
    and (select count(*) from vertice_private.vertice_planilha_ies_audit
          where batch_id = v_batch and action = 'import') = 1,
   'fatiamento: auditoria por fatia + fechamento';

 -- Repetição da última fatia: mesmos totais, nada duplica.
 select jsonb_agg(x.value order by x.ord) into v_slice
   from jsonb_array_elements(v_rows) with ordinality as x(value, ord)
  where x.ord > 43 * 2000;
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', v_ec, 'rows', v_slice,
   'chunk', jsonb_build_object('session', s2, 'index', 43, 'total', 44));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 87507 and (r->>'pendencia')::int = 3,
   'fatiamento: repetição da última fatia somou de novo';
 assert (select count(*) from vertice_private.vertice_planilha_ies_rows
          where set_key = 'historicos') = 87507,
   'fatiamento: repetição alterou a staging';

 -- Fatia fora de sequência (10, com a execução completa): recusada.
 begin
  perform public.vertice_planilha_ies(i, null, 'import_apply',
    jsonb_build_object('set', 'historicos', 'enrollmentCourses', v_ec,
      'rows', jsonb_build_array(v_rows->0),
      'chunk', jsonb_build_object('session', s2, 'index', 10, 'total', 44)));
  assert false, 'fatiamento: fatia fora de sequência foi aceita';
 exception when sqlstate '22023' then null;
 end;
 raise notice 'planilha_ies_fatiamento_historicos: todas as asserções passaram';
end $$;

do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 s3 uuid := '70000000-0000-0000-0000-000000000003';
 p jsonb; r jsonb; v_rows jsonb; v_slice jsonb; v_k integer;
 v_overview jsonb; v_set_rows integer; v_batch uuid;
begin
 -- ---------- Alunos 5.000 em 3 fatias: estado parcial visível ----------
 select jsonb_agg(jsonb_build_object(
   'enrollment', '6' || lpad(n::text, 7, '0'), 'name', 'ALUNO FATIADO ' || n,
   'courseName', 'DIREITO', 'grade', 'G01', 'currentPeriod', 1,
   'status', 'matriculado', 'entrySemester', '2026/1', 'entryForm', '',
   'cpf', '', 'email', '', 'phone', '') order by n) into v_rows
   from generate_series(1, 5000) n;
 for v_k in 0 .. 1 loop
  select jsonb_agg(x.value order by x.ord) into v_slice
    from jsonb_array_elements(v_rows) with ordinality as x(value, ord)
   where x.ord > v_k * 2000 and x.ord <= (v_k + 1) * 2000;
  p := jsonb_build_object('set', 'alunos', 'rows', v_slice,
    'chunk', jsonb_build_object('session', s3, 'index', v_k, 'total', 3));
  r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 end loop;
 v_batch := (r->>'batchId')::uuid;
 assert not (r->'chunk'->>'complete')::boolean,
   'fatiamento parcial: fatia do meio marcada como completa';
 v_overview := public.vertice_planilha_ies(i, null, 'list_imports', '{}'::jsonb);
 select (s->>'rows')::int into v_set_rows
   from jsonb_array_elements(v_overview->'sets') s where s->>'set' = 'alunos';
 assert v_set_rows = 4000,
   'fatiamento parcial: list_imports deveria mostrar as 4.000 linhas já aplicadas, veio ' || v_set_rows;
 assert (select (summary->>'complete')::boolean
           from vertice_private.vertice_planilha_ies_batches where id = v_batch) = false
    and (select (summary->'chunks'->>'done')::int
           from vertice_private.vertice_planilha_ies_batches where id = v_batch) = 2,
   'fatiamento parcial: summary do lote não relata o parcial';
 -- Fecha a execução: a terceira fatia completa o conjunto.
 select jsonb_agg(x.value order by x.ord) into v_slice
   from jsonb_array_elements(v_rows) with ordinality as x(value, ord)
  where x.ord > 4000;
 p := jsonb_build_object('set', 'alunos', 'rows', v_slice,
   'chunk', jsonb_build_object('session', s3, 'index', 2, 'total', 3));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 5000 and (r->'chunk'->>'complete')::boolean,
   'fatiamento parcial: fechamento';
 v_overview := public.vertice_planilha_ies(i, null, 'list_imports', '{}'::jsonb);
 select (s->>'rows')::int into v_set_rows
   from jsonb_array_elements(v_overview->'sets') s where s->>'set' = 'alunos';
 assert v_set_rows = 5000, 'fatiamento parcial: leitura final de alunos';
 raise notice 'planilha_ies_fatiamento_parcial: todas as asserções passaram';
end $$;

do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 s4 uuid := '70000000-0000-0000-0000-000000000004';
 p jsonb; r jsonb; v_rows jsonb; v_slice jsonb;
 v_allocs_before integer; v_allocs_after integer;
begin
 -- ---------- Alocações: aplicação fatiada de 250 linhas ----------
 -- O conjunto cujo apply estourou o relógio em produção com 634
 -- linhas: a promoção chama o importador de alocações por grupo.
 -- Aqui, 250 promovidas por nome (DIREITO ROMANO, nome único),
 -- turmas distintas; chamada única e fatiada (200 + 50) têm de
 -- produzir o mesmo destino, sem duplicar alocações.
 select jsonb_agg(jsonb_build_object(
   'courseName', 'DIREITO', 'semester', '2026/2', 'period', 1,
   'classCode', 'DIR-1A' || n, 'disciplineCode', '',
   'disciplineName', 'DIREITO ROMANO', 'teacherName', 'DOCENTE TESTE',
   'teacherCode', '') order by n) into v_rows
   from generate_series(1, 250) n;
 p := jsonb_build_object('set', 'alocacoes',
   'teachers', jsonb_build_array(jsonb_build_object(
     'name','DOCENTE TESTE','email','','coordination','','codes', jsonb_build_array('42926'))),
   'rows', v_rows);
 select count(*) into v_allocs_before
   from vertice_private.vertice_teacher_allocations where source = 'planilha_ies';
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 250, 'alocações fatiadas: chamada única';
 select count(*) into v_allocs_after
   from vertice_private.vertice_teacher_allocations where source = 'planilha_ies';
 assert v_allocs_after = v_allocs_before + 250,
   'alocações fatiadas: destino após a chamada única';
 -- Fatiada (2 fatias de 200/50, como o cliente faz para o
 -- conjunto): mesmos contadores, destino idêntico (upserts).
 select jsonb_agg(x.value order by x.ord) into v_slice
   from jsonb_array_elements(v_rows) with ordinality as x(value, ord)
  where x.ord <= 200;
 p := jsonb_build_object('set', 'alocacoes',
   'teachers', jsonb_build_array(jsonb_build_object(
     'name','DOCENTE TESTE','email','','coordination','','codes', jsonb_build_array('42926'))),
   'rows', v_slice,
   'chunk', jsonb_build_object('session', s4, 'index', 0, 'total', 2));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 200, 'alocações fatiadas: fatia 1';
 select jsonb_agg(x.value order by x.ord) into v_slice
   from jsonb_array_elements(v_rows) with ordinality as x(value, ord)
  where x.ord > 200;
 p := jsonb_build_object('set', 'alocacoes',
   'teachers', jsonb_build_array(jsonb_build_object(
     'name','DOCENTE TESTE','email','','coordination','','codes', jsonb_build_array('42926'))),
   'rows', v_slice,
   'chunk', jsonb_build_object('session', s4, 'index', 1, 'total', 2));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 250 and (r->'chunk'->>'complete')::boolean,
   'alocações fatiadas: totais acumulados';
 select count(*) into v_allocs_after
   from vertice_private.vertice_teacher_allocations where source = 'planilha_ies';
 assert v_allocs_after = v_allocs_before + 250,
   'alocações fatiadas: a aplicação fatiada duplicou alocações no destino';
 raise notice 'planilha_ies_fatiamento_alocacoes: todas as asserções passaram';
end $$;

do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 c1 uuid := '20000000-0000-0000-0000-000000000001';
 s5 uuid := '70000000-0000-0000-0000-000000000005';
 s6 uuid := '70000000-0000-0000-0000-000000000006';
 s7 uuid := '70000000-0000-0000-0000-000000000007';
 p jsonb; r jsonb;
begin
 -- ---------- Matrizes: grupos íntegros entre fatias ----------
 -- G02 com 1.500 componentes e G03 com 700: o cliente fatia por
 -- grupo ([1500] e [700]); cada grupo é promovido inteiro na sua
 -- fatia e o rascunho nasce com todos os componentes.
 p := jsonb_build_object('set', 'matrizes',
   'courseDeclarations', jsonb_build_array(
     jsonb_build_object('courseName','DIREITO','grade','G02','totalHoursDeclared',4200,
       'modality','Presencial','shift','Noturno','referenceSemester','2026/2'),
     jsonb_build_object('courseName','DIREITO','grade','G03','totalHoursDeclared',4200,
       'modality','Presencial','shift','Noturno','referenceSemester','2026/2')),
   'rows', (select jsonb_agg(jsonb_build_object(
      'courseName','DIREITO','grade','G02','code','M2-' || n,
      'name','COMPONENTE G02 ' || n,'period',1,'hours',40,'kind','obrigatoria') order by n)
     from generate_series(1, 1500) n),
   'chunk', jsonb_build_object('session', s5, 'index', 0, 'total', 2));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 1500, 'matrizes fatiadas: fatia do grupo G02';
 p := jsonb_build_object('set', 'matrizes',
   'courseDeclarations', jsonb_build_array(
     jsonb_build_object('courseName','DIREITO','grade','G02','totalHoursDeclared',4200,
       'modality','Presencial','shift','Noturno','referenceSemester','2026/2'),
     jsonb_build_object('courseName','DIREITO','grade','G03','totalHoursDeclared',4200,
       'modality','Presencial','shift','Noturno','referenceSemester','2026/2')),
   'rows', (select jsonb_agg(jsonb_build_object(
      'courseName','DIREITO','grade','G03','code','M3-' || n,
      'name','COMPONENTE G03 ' || n,'period',1,'hours',40,'kind','obrigatoria') order by n)
     from generate_series(1, 700) n),
   'chunk', jsonb_build_object('session', s5, 'index', 1, 'total', 2));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 2200, 'matrizes fatiadas: totais';
 assert (select count(*) from vertice_private.vertice_curricular_components k
          join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
         where m.course_id = c1 and m.label = 'G02'
           and m.source_filename like 'planilha_ies:%') = 1500,
   'matrizes fatiadas: componentes da G02';
 assert (select count(*) from vertice_private.vertice_curricular_components k
          join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
         where m.course_id = c1 and m.label = 'G03'
           and m.source_filename like 'planilha_ies:%') = 700,
   'matrizes fatiadas: componentes da G03';

 -- ---------- Professores: duplicidade ENTRE fatias ----------
 p := jsonb_build_object('set', 'professores', 'rows', jsonb_build_array(
   jsonb_build_object('code','901','name','MARIA FATIADA','degree','','regime','',
     'coordination','','email','','phone',''),
   jsonb_build_object('code','902','name','JOSE FATIADO','degree','','regime','',
     'coordination','','email','','phone','')),
   'chunk', jsonb_build_object('session', s6, 'index', 0, 'total', 2));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 2, 'professores fatiados: prévia da fatia 1';
 p := jsonb_build_object('set', 'professores', 'rows', jsonb_build_array(
   jsonb_build_object('code','903','name','MARIA FATIADA','degree','','regime','',
     'coordination','','email','','phone','')),
   'chunk', jsonb_build_object('session', s6, 'index', 1, 'total', 2));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'pendencia')::int = 1
    and (r->'plan'->'outcomes'->0->>'reason') = 'nome_duplicado_cadastro',
   'professores fatiados: a duplicada da fatia 2 vira pendência pelo nome visto';
 -- E na aplicação fatiada: um cadastro só para MARIA FATIADA.
 p := jsonb_build_object('set', 'professores', 'rows', jsonb_build_array(
   jsonb_build_object('code','901','name','MARIA FATIADA','degree','','regime','',
     'coordination','','email','','phone',''),
   jsonb_build_object('code','902','name','JOSE FATIADO','degree','','regime','',
     'coordination','','email','','phone','')),
   'chunk', jsonb_build_object('session', s7, 'index', 0, 'total', 2));
 perform public.vertice_planilha_ies(i, null, 'import_apply', p);
 p := jsonb_build_object('set', 'professores', 'rows', jsonb_build_array(
   jsonb_build_object('code','903','name','MARIA FATIADA','degree','','regime','',
     'coordination','','email','','phone','')),
   'chunk', jsonb_build_object('session', s7, 'index', 1, 'total', 2));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'promovido')::int = 2 and (r->>'pendencia')::int = 1,
   'professores fatiados: totais da aplicação';
 assert (select count(*) from vertice_private.vertice_teachers
          where name = 'MARIA FATIADA') = 1,
   'professores fatiados: cadastros não unidos nem duplicados';
 assert (select outcome from vertice_private.vertice_planilha_ies_rows
          where set_key = 'professores' and row_key = 'NOME:mariafatiada') = 'pendencia',
   'professores fatiados: a linha da staging guarda a pendência da duplicada';
 raise notice 'planilha_ies_fatiamento_grupos: todas as asserções passaram';
end $$;

-- =====================================================================
-- Corretiva 20261228180000 + FORMA REAL do arquivo (fixture gerado
-- pelo código do cliente a partir da amostra real da UNITOP —
-- supabase/tests/fixtures/planilha_ies_payload_real.sql; os
-- payloads NÃO foram escritos à mão: buildSetPayload,
-- slicePlanilhaRows e chunkPayload sobre
-- client/src/lib/planilha-ies-real.fixture.ts).
--
-- O defeito: TODAS as seções anteriores geram históricos com
-- `semester` PREENCHIDO; o arquivo real o traz VAZIO em 100% das
-- linhas (o hisd não declara semestre por disciplina e projetar
-- é proibido). O plano tratava a ausência como campo_obrigatorio
-- e cortava a linha antes do casamento — em produção, a prévia
-- fatiada de Históricos fechou 44/44 fatias com 87.222
-- pendências campo_obrigatorio e 0 em staging (a chamada única
-- morria de timeout antes de mostrar os contadores; a bancada
-- reproduziu 0/0/87.222 nos DOIS caminhos com o payload real).
-- A corretiva: semestre vazio não bloqueia — a linha entra em
-- staging com `semesterMissing: true` na evidência; semestre
-- presente e malformado segue campo_obrigatorio.
-- Amostra: 73 linhas reais (66 chaves distintas; 7 chaves com a
-- mesma disciplina cursada 2x — sem semestre declarado, a
-- segunda ocorrência é indistinguível e vira chave_repetida).
-- =====================================================================
\i supabase/migrations_nao_aplicadas/20261228180000_planilha_ies_historicos_semestre_ausente.sql
\i supabase/migrations_nao_aplicadas/20261228180000_planilha_ies_historicos_semestre_ausente.sql
\i supabase/tests/fixtures/planilha_ies_payload_real.sql
select set_config('t.role','gestor',false);
do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 v_def text;
begin
 assert current_setting('plpgsql.variable_conflict') = 'error',
   'forma real: a suíte deve rodar com variable_conflict no default';
 v_def := pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure);
 assert v_def ilike '%semesterMissing%', 'forma real: plano sem o rótulo semesterMissing';
 assert v_def not ilike '%variable_conflict%', 'forma real: plano contém variable_conflict';
 raise notice 'planilha_ies_forma_real_corpos: asserções passaram';
end $$;

do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_nome text;
 v_p int; v_s int; v_d int;
 v_sp int := 0; v_ss int := 0; v_sd int := 0;
 v_batch uuid; v_stored int; v_stored_staging int; v_stored_pend int; v_rotuladas int;
begin
 -- ---------- Históricos, payload REAL, chamada única ----------
 select payload into p from pies_real_fixture where nome = 'historicos:whole';
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'promovido')::int = 0
    and (r->'plan'->>'staging')::int = 66
    and (r->'plan'->>'pendencia')::int = 7,
   'forma real: prévia de históricos diferente de 0/66/7 ('
   || (r->'plan'->>'promovido') || '/' || (r->'plan'->>'staging')
   || '/' || (r->'plan'->>'pendencia') || ')';
 assert not exists(select 1 from jsonb_array_elements(r->'plan'->'outcomes') oc
                    where oc->>'reason' = 'campo_obrigatorio'),
   'forma real: campo_obrigatorio em massa voltou para históricos';
 assert (select count(*) from jsonb_array_elements(r->'plan'->'outcomes') oc
          where oc->>'reason' = 'chave_repetida') = 7,
   'forma real: as 7 pendências da amostra são chave_repetida';

 -- ---------- Históricos, payload REAL, fatiado ≡ chamada única ----------
 for v_nome in select f.nome from pies_real_fixture f
              where f.nome like 'historicos:preview:%' order by f.nome loop
  select f.payload into p from pies_real_fixture f where f.nome = v_nome;
  r := public.vertice_planilha_ies(i, null, 'import_preview', p);
  v_sp := v_sp + (r->'plan'->>'promovido')::int;
  v_ss := v_ss + (r->'plan'->>'staging')::int;
  v_sd := v_sd + (r->'plan'->>'pendencia')::int;
 end loop;
 assert v_sp = 0 and v_ss = 66 and v_sd = 7,
   'forma real: soma das fatias de históricos difere da chamada única';
 assert (select chunks_done from vertice_private.vertice_planilha_ies_sessions
          where session_id = '80000000-0000-0000-0000-000000000001') = 3,
   'forma real: sessão de prévia de históricos não avançou';

 -- ---------- Históricos, aplicação fatiada: staging rotulada ----------
 for v_nome in select f.nome from pies_real_fixture f
              where f.nome like 'historicos:apply:%' order by f.nome loop
  select f.payload into p from pies_real_fixture f where f.nome = v_nome;
  r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 end loop;
 assert (r->>'promovido')::int = 0 and (r->>'staging')::int = 66
    and (r->>'pendencia')::int = 7,
   'forma real: totais acumulados da aplicação fatiada de históricos';
 v_batch := (r->>'batchId')::uuid;
 select count(*), count(*) filter (where outcome = 'staging'),
        count(*) filter (where outcome = 'pendencia'),
        count(*) filter (where evidence->>'semesterMissing' = 'true')
   into v_stored, v_stored_staging, v_stored_pend, v_rotuladas
   from vertice_private.vertice_planilha_ies_rows
  where batch_id = v_batch and set_key = 'historicos';
 assert v_stored = 66 and v_stored_staging = 59 and v_stored_pend = 7,
   'forma real: staging gravada por chave (última ocorrência) difere de 66/59/7';
 assert v_rotuladas = 66,
   'forma real: toda linha gravada de históricos carrega semesterMissing';

 -- ---------- Controles: malformado bloqueia; preenchido não rotula ----------
 select payload into p from pies_real_fixture where nome = 'historicos:whole';
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', p->'enrollmentCourses',
   'rows', jsonb_build_array((p->'rows'->0)
     || jsonb_build_object('semester', '2026/3')));
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'pendencia')::int = 1
    and (r->'plan'->'outcomes'->0->>'reason') = 'campo_obrigatorio',
   'forma real: semestre presente e malformado segue campo_obrigatorio';
 p := jsonb_build_object('set', 'historicos',
   'enrollmentCourses', p->'enrollmentCourses',
   'rows', jsonb_build_array((p->'rows'->0)
     || jsonb_build_object('semester', '2026/1')));
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 assert (r->>'staging')::int = 1, 'forma real: semestre preenchido entra em staging';
 assert (select evidence->>'semesterMissing'
           from vertice_private.vertice_planilha_ies_rows
          where set_key = 'historicos'
            and row_key = '01490001|A110|2026/1') is null,
   'forma real: semestre preenchido NÃO carrega semesterMissing';
 raise notice 'planilha_ies_forma_real_historicos: todas as asserções passaram';
end $$;

do $$
declare
 i uuid := '10000000-0000-0000-0000-000000000001';
 p jsonb; r jsonb; v_nome text;
 v_p int; v_s int; v_d int;
 v_sp int := 0; v_ss int := 0; v_sd int := 0;
begin
 -- ---------- Alunos reais: fatiado ≡ chamada única ----------
 select payload into p from pies_real_fixture where nome = 'alunos:whole';
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 assert (r->'plan'->>'staging')::int = 3 and (r->'plan'->>'pendencia')::int = 0,
   'forma real: prévia de alunos diferente de 3 em staging';
 for v_nome in select f.nome from pies_real_fixture f
              where f.nome like 'alunos:preview:%' order by f.nome loop
  select f.payload into p from pies_real_fixture f where f.nome = v_nome;
  r := public.vertice_planilha_ies(i, null, 'import_preview', p);
  v_ss := v_ss + (r->'plan'->>'staging')::int;
  v_sd := v_sd + (r->'plan'->>'pendencia')::int;
 end loop;
 assert v_ss = 3 and v_sd = 0, 'forma real: fatias de alunos diferem da chamada única';

 -- ---------- Matrizes reais: fatiado ≡ chamada única ----------
 select payload into p from pies_real_fixture where nome = 'matrizes:whole';
 r := public.vertice_planilha_ies(i, null, 'import_preview', p);
 v_p := (r->'plan'->>'promovido')::int; v_s := (r->'plan'->>'staging')::int;
 v_d := (r->'plan'->>'pendencia')::int;
 v_sp := 0; v_ss := 0; v_sd := 0;
 for v_nome in select f.nome from pies_real_fixture f
              where f.nome like 'matrizes:preview:%' order by f.nome loop
  select f.payload into p from pies_real_fixture f where f.nome = v_nome;
  r := public.vertice_planilha_ies(i, null, 'import_preview', p);
  v_sp := v_sp + (r->'plan'->>'promovido')::int;
  v_ss := v_ss + (r->'plan'->>'staging')::int;
  v_sd := v_sd + (r->'plan'->>'pendencia')::int;
 end loop;
 assert v_sp = v_p and v_ss = v_s and v_sd = v_d,
   'forma real: fatias de matrizes diferem da chamada única ('
   || v_sp || '/' || v_ss || '/' || v_sd || ' vs '
   || v_p || '/' || v_s || '/' || v_d || ')';

 -- ---------- Alocações reais: aplicação fatiada ≡ chamada única ----------
 select payload into p from pies_real_fixture where nome = 'alocacoes:whole';
 r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 v_p := (r->>'promovido')::int; v_s := (r->>'staging')::int; v_d := (r->>'pendencia')::int;
 for v_nome in select f.nome from pies_real_fixture f
              where f.nome like 'alocacoes:apply:%' order by f.nome loop
  select f.payload into p from pies_real_fixture f where f.nome = v_nome;
  r := public.vertice_planilha_ies(i, null, 'import_apply', p);
 end loop;
 assert (r->>'promovido')::int = v_p and (r->>'staging')::int = v_s
    and (r->>'pendencia')::int = v_d,
   'forma real: aplicação fatiada de alocações difere da chamada única';
 assert (select (summary->>'complete')::boolean
           from vertice_private.vertice_planilha_ies_batches
          where id = (r->>'batchId')::uuid),
   'forma real: lote fatiado de alocações não fechou complete=true';
 raise notice 'planilha_ies_forma_real_demais_conjuntos: todas as asserções passaram';
end $$;

-- =====================================================================
-- Corretiva 20261228190000: corpos vivos finais (a migração é
-- reaplicada aqui, no padrão da 20261228180000 — a seção seguinte
-- roda contra ela).
-- =====================================================================
\i supabase/migrations_nao_aplicadas/20261228190000_planilha_ies_alocacoes_apply_desempenho.sql
\i supabase/migrations_nao_aplicadas/20261228190000_planilha_ies_alocacoes_apply_desempenho.sql

select set_config('t.role','gestor',false);

do $$
declare
 i2 uuid := '10000000-0000-0000-0000-000000000003';
 s8 uuid := '70000000-0000-0000-0000-000000000008';
 p jsonb; r jsonb; v_plan jsonb;
 v_teachers jsonb; v_rows jsonb; v_slice jsonb;
 v_t0 timestamptz; v_ms numeric;
 v_dest int; v_auto int; v_pend int; v_teach int; v_issues int;
 c int; n int;
begin
 -- ---------- Escala real do destino (instituição hermética) ----------
 -- 3 cursos com matriz publicada de 30 componentes; payload de
 -- docentes com 775 entradas (713 nomes distintos + 62 nomes
 -- repetidos com outro código — a forma do arquivo real);
 -- 634 alocações em 3 grupos (curso x semestre), 2 delas com
 -- docente de nome duplicado no payload.
 insert into public.vertice_institutions values (i2);
 insert into public.vertice_courses(id, institution_id, name, code)
 select ('20000000-0000-0000-0000-' || lpad((300 + g)::text, 12, '0'))::uuid, i2,
        'CURSO ESCALA ' || g, 'ESC' || g
   from generate_series(1, 3) g;
 insert into vertice_private.vertice_curricular_matrices(
   id, institution_id, course_id, label, status, version)
 select ('60000000-0000-0000-0000-' || lpad((300 + g)::text, 12, '0'))::uuid, i2,
        ('20000000-0000-0000-0000-' || lpad((300 + g)::text, 12, '0'))::uuid,
        'G01', 'published', 1
   from generate_series(1, 3) g;
 insert into vertice_private.vertice_curricular_components(
   matrix_id, code, name, name_norm, period, kind, hours_total, sort_order)
 select ('60000000-0000-0000-0000-' || lpad((300 + g)::text, 12, '0'))::uuid,
        'ESC' || k, 'DISCIPLINA ' || lpad(k::text, 2, '0'),
        vertice_private.vertice_norm_name('DISCIPLINA ' || lpad(k::text, 2, '0')),
        ((k - 1) % 6) + 1, 'obrigatoria', 60, k
   from generate_series(1, 3) g, generate_series(1, 30) k;

 v_teachers :=
   (select jsonb_agg(jsonb_build_object('name', 'DOCENTE ' || lpad(x::text, 4, '0'),
      'email', '', 'coordination', '', 'codes', jsonb_build_array('T' || lpad(x::text, 4, '0')))
      order by x) from generate_series(1, 713) x)
   || (select jsonb_agg(jsonb_build_object('name', 'DOCENTE ' || lpad(x::text, 4, '0'),
      'email', '', 'coordination', '', 'codes', jsonb_build_array('T9' || lpad(x::text, 3, '0')))
      order by x) from generate_series(1, 62) x);
 assert jsonb_array_length(v_teachers) = 775, 'escala: payload de docentes';

 v_rows := '[]'::jsonb;
 for c in 1..3 loop
  v_rows := v_rows || coalesce((
   select jsonb_agg(jsonb_build_object(
     'courseName', 'CURSO ESCALA ' || c, 'semester', '2026/2',
     'period', (((x - 1) % 30) % 6) + 1,
     'classCode', 'ESC' || c || '-' || lpad(x::text, 4, '0'),
     'disciplineCode', '',
     'disciplineName', 'DISCIPLINA ' || lpad((((x - 1) % 30) + 1)::text, 2, '0'),
     'teacherName', case when c = 1 and x <= 2 then 'DOCENTE 0001'
                         else 'DOCENTE ' || lpad((101 + ((x - 1) % 500))::text, 4, '0') end,
     'teacherCode', '') order by x)
     from generate_series(1, case c when 1 then 212 when 2 then 211 else 211 end) x), '[]'::jsonb);
 end loop;
 assert jsonb_array_length(v_rows) = 634, 'escala: linhas de alocações';

 -- ---------- O plano do destino, em escala, com o relógio ----------
 -- Um grupo (212 alocações) com o payload inteiro de docentes:
 -- issues de duplicidade (62 nomes x 2 entradas = 124), resumo
 -- do casamento e o tempo da chamada. Com o corpo antigo este
 -- plano leva ~5 s neste cenário (e 13,8 s com os nomes reais);
 -- com o corrigido, ~0,1 s.
 select jsonb_agg(jsonb_build_object(
   'courseName', x->>'courseName', 'period', x->>'period',
   'classCode', x->>'classCode', 'disciplineName', x->>'disciplineName',
   'teacherName', x->>'teacherName',
   'allocationCode', 'PIES-ESC1-' || (x->>'classCode'), 'source', 'planilha_ies')
   order by x->>'classCode') into v_slice
   from jsonb_array_elements(v_rows) x where x->>'courseName' = 'CURSO ESCALA 1';
 v_t0 := clock_timestamp();
 v_plan := vertice_private.teacher_match_plan(i2, jsonb_build_object(
   'semester', '2026/2',
   'courseMap', jsonb_build_object('CURSO ESCALA 1',
     '20000000-0000-0000-0000-000000000301'),
   'teachers', v_teachers, 'allocations', v_slice));
 v_ms := extract(epoch from clock_timestamp() - v_t0) * 1000;
 assert v_ms < 2000, 'escala: plano do destino lento (' || round(v_ms) || ' ms)';
 assert (v_plan->'summary'->>'automatic')::int = 210
    and (v_plan->'summary'->>'pendency')::int = 2,
   'escala: resumo do plano do destino (' || (v_plan->'summary')::text || ')';
 select count(*) into v_issues from jsonb_array_elements(v_plan->'issues') e
  where e->>'kind' = 'docente_duplicado_no_payload';
 assert v_issues = 124, 'escala: issues de docente duplicado (' || v_issues || ')';

 -- ---------- Chamada única: contadores, destino e tempo ----------
 p := jsonb_build_object('set', 'alocacoes', 'teachers', v_teachers, 'rows', v_rows);
 v_t0 := clock_timestamp();
 r := public.vertice_planilha_ies(i2, null, 'import_apply', p);
 v_ms := extract(epoch from clock_timestamp() - v_t0) * 1000;
 assert v_ms < 6000, 'escala: chamada única lenta (' || round(v_ms) || ' ms)';
 assert (r->>'promovido')::int = 634 and (r->>'pendencia')::int = 0,
   'escala: contadores da chamada única';
 select count(*), count(*) filter (where match_status = 'automatico'),
        count(*) filter (where match_status = 'pendencia')
   into v_dest, v_auto, v_pend
   from vertice_private.vertice_teacher_allocations
  where institution_id = i2 and source = 'planilha_ies';
 assert v_dest = 634 and v_auto = 632 and v_pend = 2,
   'escala: destino após a chamada única (' || v_dest || '/' || v_auto || '/' || v_pend || ')';
 select count(*) into v_teach from vertice_private.vertice_teachers
  where institution_id = i2;
 assert v_teach = 713, 'escala: docentes no destino (' || v_teach || ')';

 -- ---------- Fatiado (3 fatias = os 3 grupos): idêntico, rápido ----------
 for c in 1..3 loop
  select jsonb_agg(x order by x->>'classCode') into v_slice
    from jsonb_array_elements(v_rows) x
   where x->>'courseName' = 'CURSO ESCALA ' || c;
  p := jsonb_build_object('set', 'alocacoes', 'teachers', v_teachers,
    'rows', v_slice,
    'chunk', jsonb_build_object('session', s8, 'index', c - 1, 'total', 3));
  v_t0 := clock_timestamp();
  r := public.vertice_planilha_ies(i2, null, 'import_apply', p);
  v_ms := extract(epoch from clock_timestamp() - v_t0) * 1000;
  assert v_ms < 2000, 'escala: fatia ' || (c - 1) || ' lenta (' || round(v_ms) || ' ms)';
 end loop;
 assert (r->>'promovido')::int = 634 and (r->>'pendencia')::int = 0
    and (r->'chunk'->>'complete')::boolean,
   'escala: totais acumulados do fatiado';
 select count(*) into v_dest from vertice_private.vertice_teacher_allocations
  where institution_id = i2 and source = 'planilha_ies';
 assert v_dest = 634, 'escala: aplicação fatiada duplicou o destino';
 select count(*) into v_teach from vertice_private.vertice_teachers
  where institution_id = i2;
 assert v_teach = 713, 'escala: docentes após o fatiado (' || v_teach || ')';

 -- Repetição da última fatia: não soma de novo.
 p := jsonb_build_object('set', 'alocacoes', 'teachers', v_teachers,
   'rows', v_slice,
   'chunk', jsonb_build_object('session', s8, 'index', 2, 'total', 3));
 r := public.vertice_planilha_ies(i2, null, 'import_apply', p);
 assert (r->>'promovido')::int = 634,
   'escala: repetição da última fatia somou de novo';
 raise notice 'planilha_ies_alocacoes_escala: todas as asserções passaram';
end $$;
