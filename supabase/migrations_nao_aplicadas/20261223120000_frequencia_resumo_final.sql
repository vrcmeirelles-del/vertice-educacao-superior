-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice) — o usuário
-- aplica à mão, como nas demais migrações deste módulo. RECEPTOR DO
-- RESUMO FINAL DE FREQUÊNCIA (Fase 0.1 do roadmap 360): tabelas novas
-- em vertice_private e a RPC public.vertice_student_attendance.
--
-- 1. O PROBLEMA (investigado em 2026-12-22, mapa em
--    your_files/vertice-mapa-frequencia-eorbit-2026-12-22.md): a
--    frequência da Graduação vive só no e-ORBIT (Diário eletrônico) e
--    a Vértice não recebia NENHUM dado dela. Sem frequência não há
--    como confirmar os candidatos a fantasma da área de Fantasmas
--    (PR #403: a confirmação exige frequência e financeiro) nem
--    prever RF durante o semestre. Das quatro fontes do diário, o
--    desenho aprovado é "consolidado primeiro": o RESUMO FINAL
--    (rfin/imprime.php) — por aluno/disciplina: FALTAS totais, AV1,
--    AV2, EF, MF, RF (nota de recuperação final) e SITUAÇÃO
--    (AP/RF/TR) — é a fonte do total oficial de faltas. O Registro de
--    classe (dia a dia) e o diário por aula ficam para fatias
--    seguintes, sob demanda.
--
-- 2. O DESENHO, no padrão dos módulos irmãos (históricos
--    20261217220000, professores 20261221120000):
--      - uma importação = UMA página do Resumo final = uma disciplina
--        (curso × semestre × disciplina × turma × professor). A chave
--        natural é (instituição, curso, semestre, discipline_key,
--        class_key, teacher_key); discipline_key é o código quando a
--        página o traz e 'NOME:'||nome normalizado sem espaços quando
--        não traz. Reimportar a mesma chave SUBSTITUI as linhas da
--        importação anterior (o Resumo final mais recente prevalece)
--        — diferente dos históricos, aqui não há decisão humana sobre
--        as linhas, e a auditoria guarda cada importação com os
--        contadores e o SHA-256 do arquivo;
--      - a disciplina casa com os componentes das matrizes PUBLICADAS
--        do curso: código exato único → automático ('codigo_exato');
--        senão, nome normalizado sem espaços único → automático
--        ('nome'); divergente (0 ou 2+ candidatos) → a importação
--        grava mesmo assim, com match_status='pendencia' e o motivo
--        na evidência — frequência não se perde por falta de
--        casamento; só o percentual e o vínculo com a matriz ficam
--        pendentes;
--      - percentual de faltas NÃO existe na fonte: é calculado na
--        LEITURA (student_view/list_course devolvem faltas, aulas
--        dadas e CH do componente; quem exibe calcula faltas ÷ aulas
--        dadas, ou ÷ CH do componente quando a página não declara
--        aulas dadas). Sem denominador, percentual é null — nunca
--        inventado;
--      - a coluna RF da fonte é NOTA (recuperação final) e vive em
--        grade_rf; RF como SITUAÇÃO (reprovado por falta) vive em
--        situation. Campos distintos, para a fatia seguinte não
--        confundir nota com situação;
--      - ações: import_preview (dry-run, nada grava), import_confirm
--        (idempotente pela chave natural), list_course (importações
--        do curso com totais) e student_view (todas as linhas de uma
--        matrícula — a visão por aluno da trajetória e a fonte que a
--        área de Fantasmas consumirá na fatia seguinte: por matrícula
--        e disciplina, faltas, MF, grade_rf e situation);
--      - papéis e escopo de curso idênticos aos dos históricos:
--        escrita = gestão/coordenação/NDE etc.; leitura inclui CPA;
--        coordenador/NDE só nos cursos do seu vínculo ativo.
--
-- 3. Sem esta migração, o cliente chama a RPC inexistente e a tela
--    mostra o erro do servidor, sem alterar nada. Nenhuma tabela
--    existente é tocada; a área de Fantasmas NÃO muda nesta fatia.
--
-- Pós-checagem (rodar logado como Master, no SQL Editor ou via painel):
--   select public.vertice_student_attendance(
--     '<institution_id>'::uuid, '<course_id>'::uuid, 'import_preview',
--     jsonb_build_object('semester','2026/2','disciplineCode','DIR15',
--       'disciplineName','TEORIA DO CRIME',
--       'entries', jsonb_build_array(jsonb_build_object(
--         'enrollment','02700001','studentName','ALUNO TESTE',
--         'absences',4,'av1',7,'av2',8,'ef',null,'mf',7.5,'rfGrade',null,
--         'situation','AP','rawLine','linha sintética'))));
--   (a prévia não grava nada; o esperado é students=1, totalAbsences=4
--    e o desfecho do casamento da disciplina com as matrizes
--    publicadas do curso.)
-- =====================================================================

begin;
do $$ begin
 if to_regnamespace('vertice_private') is null then
  raise exception 'Pré-requisito ausente: vertice_private.'; end if;
 if to_regclass('public.vertice_institutions') is null
    or to_regclass('public.vertice_courses') is null
    or to_regclass('public.vertice_learning_staff_scope') is null
    or to_regclass('vertice_private.vertice_curricular_matrices') is null
    or to_regclass('vertice_private.vertice_curricular_components') is null then
  raise exception 'Pré-requisito ausente: tabelas do portal (instituições/cursos/vínculo de curso) ou das matrizes curriculares.'; end if;
 if to_regprocedure('vertice_private.member_role(uuid)') is null then
  raise exception 'Pré-requisito ausente: member_role(uuid).'; end if;
end $$;

-- Normalização canônica de nomes (idêntica à de 20261221120000:
-- create or replace com a mesma expressão, para esta migração ser
-- autossuficiente mesmo se aplicada antes daquela).
create or replace function vertice_private.vertice_norm_name(p_name text)
returns text language sql immutable as $$
 select btrim(regexp_replace(lower(translate(btrim(coalesce(p_name,'')),
   'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
   'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')),
   '[^a-z0-9]+', ' ', 'g'));
$$;

create or replace function vertice_private.vertice_norm_key(p_name text)
returns text language sql immutable as $$
 select replace(vertice_private.vertice_norm_name(p_name), ' ', '');
$$;

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table if not exists vertice_private.vertice_student_attendance_imports (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 course_id uuid not null references public.vertice_courses(id),
 semester text not null check (semester ~ '^\d{4}/[12]$'),
 discipline_code text not null default '',
 discipline_name_raw text not null check (length(btrim(discipline_name_raw)) between 1 and 300),
 discipline_name_norm text not null,
 discipline_key text not null,
 teacher_name_raw text,
 teacher_key text not null default '',
 class_code text,
 class_key text not null default '',
 lessons_total integer check (lessons_total is null or lessons_total > 0),
 component_id uuid references vertice_private.vertice_curricular_components(id) on delete set null,
 match_status text not null default 'pendencia'
   check (match_status in ('automatico','pendencia')),
 match_rule text check (match_rule is null or match_rule in ('codigo_exato','nome')),
 match_evidence jsonb,
 source_kind text not null default 'resumo_final_eorbit',
 source_filename text,
 source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
 created_by uuid,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (match_status <> 'automatico' or component_id is not null),
 unique (institution_id, course_id, semester, discipline_key, class_key, teacher_key)
);

create table if not exists vertice_private.vertice_student_attendance_entries (
 id uuid primary key default gen_random_uuid(),
 import_id uuid not null references vertice_private.vertice_student_attendance_imports(id) on delete cascade,
 enrollment text not null check (length(btrim(enrollment)) between 1 and 60),
 student_name text not null check (length(btrim(student_name)) between 1 and 300),
 absences integer check (absences is null or absences >= 0),
 grade_av1 numeric(4,2) check (grade_av1 is null or (grade_av1 >= 0 and grade_av1 <= 10)),
 grade_av2 numeric(4,2) check (grade_av2 is null or (grade_av2 >= 0 and grade_av2 <= 10)),
 grade_ef numeric(4,2) check (grade_ef is null or (grade_ef >= 0 and grade_ef <= 10)),
 grade_mf numeric(4,2) check (grade_mf is null or (grade_mf >= 0 and grade_mf <= 10)),
 grade_rf numeric(4,2) check (grade_rf is null or (grade_rf >= 0 and grade_rf <= 10)),
 situation text not null check (situation in ('AP','RF','RN','TR','CU','DP','OU')),
 raw_line text not null default '',
 created_at timestamptz not null default now(),
 unique (import_id, enrollment)
);

create table if not exists vertice_private.vertice_student_attendance_audit (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 import_id uuid references vertice_private.vertice_student_attendance_imports(id) on delete cascade,
 entry_id uuid,
 action text not null check (action in ('import','match')),
 actor_id uuid,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);

create index if not exists vertice_attendance_imports_course
 on vertice_private.vertice_student_attendance_imports (institution_id, course_id, semester);
create index if not exists vertice_attendance_entries_import
 on vertice_private.vertice_student_attendance_entries (import_id);
create index if not exists vertice_attendance_entries_enrollment
 on vertice_private.vertice_student_attendance_entries (enrollment);

alter table vertice_private.vertice_student_attendance_imports enable row level security;
alter table vertice_private.vertice_student_attendance_entries enable row level security;
alter table vertice_private.vertice_student_attendance_audit enable row level security;
revoke all on vertice_private.vertice_student_attendance_imports,
              vertice_private.vertice_student_attendance_entries,
              vertice_private.vertice_student_attendance_audit
 from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Plano de importação (compartilhado por import_preview e
-- import_confirm). Não grava nada: valida o payload, calcula os
-- totais, o casamento da disciplina e a importação existente.
-- ---------------------------------------------------------------------------
create or replace function vertice_private.attendance_match_plan(
 p_institution uuid, p_course uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_semester text := nullif(btrim(coalesce(p_payload->>'semester','')),'');
 v_code text := upper(btrim(coalesce(p_payload->>'disciplineCode','')));
 v_name text := btrim(coalesce(p_payload->>'disciplineName',''));
 v_name_key text;
 v_teacher text := nullif(btrim(coalesce(p_payload->>'teacherName','')),'');
 v_class text := nullif(btrim(coalesce(p_payload->>'classCode','')),'');
 v_lessons integer := nullif(p_payload->>'lessonsTotal','')::integer;
 v_key text; v_class_key text; v_teacher_key text;
 item jsonb; r record;
 v_issues jsonb := '[]'::jsonb;
 v_students integer := 0; v_abs integer := 0; v_sit jsonb := '{}'::jsonb;
 v_cand integer := 0; v_code_cand integer := 0; v_comp uuid; v_comp_code text; v_comp_name text;
 v_comp_hours integer; v_mlabel text; v_mversion integer;
 v_status text := 'pendencia'; v_rule text; v_reason text;
 v_existing jsonb;
begin
 if v_semester is null or v_semester !~ '^\d{4}/[12]$' then
  raise exception 'Semestre inválido (esperado AAAA/1 ou AAAA/2).' using errcode='22023'; end if;
 if v_name = '' then
  raise exception 'Disciplina sem nome na leitura do Resumo final.' using errcode='22023'; end if;
 if jsonb_typeof(coalesce(p_payload->'entries','[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_payload->'entries','[]'::jsonb)) = 0 then
  raise exception 'Resumo final sem alunos para importar.' using errcode='22023'; end if;
 v_name_key := vertice_private.vertice_norm_key(v_name);
 v_key := case when v_code <> '' then v_code else 'NOME:' || v_name_key end;
 v_class_key := upper(coalesce(v_class,''));
 v_teacher_key := vertice_private.vertice_norm_key(coalesce(v_teacher,''));

 for item in select value from jsonb_array_elements(p_payload->'entries') loop
  if nullif(btrim(coalesce(item->>'enrollment','')),'') is null then
   v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind','sem_matricula'));
  end if;
  if nullif(btrim(coalesce(item->>'studentName','')),'') is null then
   v_issues := v_issues || jsonb_build_array(jsonb_build_object(
     'kind','sem_nome','enrollment', item->>'enrollment'));
  end if;
  if nullif(item->>'situation','') is not null
     and upper(item->>'situation') not in ('AP','RF','RN','TR','CU','DP','OU') then
   v_issues := v_issues || jsonb_build_array(jsonb_build_object(
     'kind','situacao_desconhecida','enrollment', item->>'enrollment',
     'situation', item->>'situation'));
  end if;
 end loop;
 for r in
  select value->>'enrollment' as enrollment
    from jsonb_array_elements(p_payload->'entries')
   where nullif(btrim(coalesce(value->>'enrollment','')),'') is not null
   group by 1 having count(*) > 1
 loop
  v_issues := v_issues || jsonb_build_array(jsonb_build_object(
    'kind','matricula_duplicada_no_arquivo','enrollment', r.enrollment));
 end loop;

 select count(*), coalesce(sum(coalesce(nullif(value->>'absences','')::integer,0)),0)
   into v_students, v_abs
   from jsonb_array_elements(p_payload->'entries');
 select coalesce(jsonb_object_agg(sit, cnt), '{}'::jsonb) into v_sit
   from (select upper(value->>'situation') as sit, count(*) as cnt
           from jsonb_array_elements(p_payload->'entries')
          group by 1) s;

 -- Casamento da disciplina: código exato único nas matrizes
 -- publicadas do curso; senão nome sem espaços único; divergente
 -- vira pendência com o motivo (a importação não é bloqueada).
 if v_code <> '' then
  select count(*) into v_cand
    from vertice_private.vertice_curricular_components k
    join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
   where m.institution_id = p_institution and m.course_id = p_course
     and m.status = 'published' and upper(btrim(k.code)) = v_code;
  v_code_cand := v_cand;
  if v_cand = 1 then
   select k.id, k.code, k.name, k.hours_total, m.label, m.version
     into v_comp, v_comp_code, v_comp_name, v_comp_hours, v_mlabel, v_mversion
     from vertice_private.vertice_curricular_components k
     join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
    where m.institution_id = p_institution and m.course_id = p_course
      and m.status = 'published' and upper(btrim(k.code)) = v_code;
   v_status := 'automatico'; v_rule := 'codigo_exato';
  end if;
 end if;
 if v_status = 'pendencia' then
  select count(*) into v_cand
    from vertice_private.vertice_curricular_components k
    join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
   where m.institution_id = p_institution and m.course_id = p_course
     and m.status = 'published'
     and vertice_private.vertice_norm_key(k.name) = v_name_key;
  if v_cand = 1 then
   select k.id, k.code, k.name, k.hours_total, m.label, m.version
     into v_comp, v_comp_code, v_comp_name, v_comp_hours, v_mlabel, v_mversion
     from vertice_private.vertice_curricular_components k
     join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
    where m.institution_id = p_institution and m.course_id = p_course
      and m.status = 'published'
      and vertice_private.vertice_norm_key(k.name) = v_name_key;
   v_status := 'automatico'; v_rule := 'nome'; v_reason := null;
  elsif v_cand = 0 and v_code_cand = 0 then
   v_reason := 'sem_componente';
  else
   v_reason := 'ambiguo';
  end if;
 end if;
 if v_status = 'pendencia' and v_reason is null then v_reason := 'ambiguo'; end if;

 select jsonb_build_object('importId', i.id,
          'students', (select count(*) from vertice_private.vertice_student_attendance_entries e
                        where e.import_id = i.id),
          'createdAt', i.created_at)
   into v_existing
   from vertice_private.vertice_student_attendance_imports i
  where i.institution_id = p_institution and i.course_id = p_course
    and i.semester = v_semester and i.discipline_key = v_key
    and i.class_key = v_class_key and i.teacher_key = v_teacher_key;

 return jsonb_build_object(
  'courseId', p_course,
  'courseName', (select c.name from public.vertice_courses c where c.id = p_course),
  'semester', v_semester,
  'disciplineCode', v_code, 'disciplineName', v_name,
  'disciplineKey', v_key, 'classKey', v_class_key, 'teacherKey', v_teacher_key,
  'teacherName', v_teacher, 'classCode', v_class, 'lessonsTotal', v_lessons,
  'students', v_students, 'totalAbsences', v_abs, 'bySituation', v_sit,
  'match', jsonb_build_object(
    'status', v_status, 'rule', v_rule,
    'componentId', v_comp, 'componentCode', v_comp_code,
    'componentName', v_comp_name, 'componentHours', v_comp_hours,
    'matrixLabel', v_mlabel, 'matrixVersion', v_mversion,
    'reason', v_reason, 'candidates', v_cand),
  'existing', v_existing,
  'issues', v_issues);
end $$;

-- ---------------------------------------------------------------------------
-- RPC do módulo
-- ---------------------------------------------------------------------------
create or replace function public.vertice_student_attendance(
 p_institution uuid, p_course uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); v_role text;
 v_write constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','coordenador','nde'];
 v_read constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa','coordenador','nde'];
 v_course uuid;
 v_plan jsonb; v_import uuid; v_old uuid; item jsonb;
 v_enrollment text;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if p_action not in ('import_preview','import_confirm','list_course','student_view') then
  raise exception 'Operação inválida.' using errcode='22023'; end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object' then
  raise exception 'Requisição inválida.' using errcode='22023'; end if;
 if p_action in ('list_course','student_view') and not (v_role = any(v_read)) then
  raise exception 'Seu perfil não acessa a frequência dos alunos.' using errcode='42501'; end if;
 if p_action in ('import_preview','import_confirm') and not (v_role = any(v_write)) then
  raise exception 'Resumos finais são importados pela gestão, coordenação ou NDE.' using errcode='42501'; end if;

 v_course := coalesce(p_course, nullif(p_payload->>'courseId','')::uuid);
 if p_action <> 'student_view' and v_course is null then
  raise exception 'Curso obrigatório.' using errcode='22023'; end if;
 if v_course is not null then
  if not exists(select 1 from public.vertice_courses c
                 where c.id = v_course and c.institution_id = p_institution) then
   raise exception 'Curso não pertence à instituição autorizada.' using errcode='42501'; end if;
  if v_role in ('coordenador','nde') and not exists(
      select 1 from public.vertice_learning_staff_scope s
       where s.user_id = uid and s.institution_id = p_institution
         and s.course_id = v_course and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501'; end if;
 end if;

 if p_action = 'import_preview' then
  return jsonb_build_object('canWrite', v_role = any(v_write),
    'plan', vertice_private.attendance_match_plan(p_institution, v_course, p_payload));
 end if;

 if p_action = 'import_confirm' then
  v_plan := vertice_private.attendance_match_plan(p_institution, v_course, p_payload);
  if jsonb_array_length(v_plan->'issues') > 0 then
   raise exception 'Leitura com problemas (%): corrija o arquivo antes de confirmar.',
     v_plan->'issues' using errcode='22023'; end if;
  select i.id into v_old
    from vertice_private.vertice_student_attendance_imports i
   where i.institution_id = p_institution and i.course_id = v_course
     and i.semester = v_plan->>'semester'
     and i.discipline_key = v_plan->>'disciplineKey'
     and i.class_key = v_plan->>'classKey'
     and i.teacher_key = v_plan->>'teacherKey';
  insert into vertice_private.vertice_student_attendance_imports(
    institution_id, course_id, semester, discipline_code, discipline_name_raw,
    discipline_name_norm, discipline_key, teacher_name_raw, teacher_key,
    class_code, class_key, lessons_total, component_id, match_status,
    match_rule, match_evidence, source_kind, source_filename, source_sha256, created_by)
  values (p_institution, v_course, v_plan->>'semester',
    v_plan->>'disciplineCode', v_plan->>'disciplineName',
    vertice_private.vertice_norm_name(v_plan->>'disciplineName'),
    v_plan->>'disciplineKey', v_plan->>'teacherName', v_plan->>'teacherKey',
    v_plan->>'classCode', v_plan->>'classKey',
    nullif(v_plan->>'lessonsTotal','')::integer,
    nullif(v_plan->'match'->>'componentId','')::uuid,
    v_plan->'match'->>'status', v_plan->'match'->>'rule',
    v_plan->'match', 'resumo_final_eorbit',
    nullif(p_payload->>'sourceFilename',''), nullif(p_payload->>'sourceSha256',''), uid)
  on conflict (institution_id, course_id, semester, discipline_key, class_key, teacher_key)
  do update set discipline_code = excluded.discipline_code,
    discipline_name_raw = excluded.discipline_name_raw,
    discipline_name_norm = excluded.discipline_name_norm,
    teacher_name_raw = excluded.teacher_name_raw,
    class_code = excluded.class_code,
    lessons_total = excluded.lessons_total,
    component_id = excluded.component_id,
    match_status = excluded.match_status,
    match_rule = excluded.match_rule,
    match_evidence = excluded.match_evidence,
    source_filename = excluded.source_filename,
    source_sha256 = excluded.source_sha256,
    updated_at = now()
  returning id into v_import;
  -- Substituição integral das linhas: sem decisão humana sobre elas,
  -- a reimportação da mesma chave troca a leitura inteira (a
  -- auditoria preserva os contadores de cada importação).
  delete from vertice_private.vertice_student_attendance_entries where import_id = v_import;
  for item in select value from jsonb_array_elements(p_payload->'entries') loop
   insert into vertice_private.vertice_student_attendance_entries(
     import_id, enrollment, student_name, absences,
     grade_av1, grade_av2, grade_ef, grade_mf, grade_rf, situation, raw_line)
   values (v_import, btrim(item->>'enrollment'), btrim(item->>'studentName'),
     nullif(item->>'absences','')::integer,
     nullif(item->>'av1','')::numeric, nullif(item->>'av2','')::numeric,
     nullif(item->>'ef','')::numeric, nullif(item->>'mf','')::numeric,
     nullif(item->>'rfGrade','')::numeric,
     upper(item->>'situation'), coalesce(item->>'rawLine',''));
  end loop;
  insert into vertice_private.vertice_student_attendance_audit(
    institution_id, import_id, action, actor_id, details)
  values (p_institution, v_import, 'import', uid,
    jsonb_build_object('semester', v_plan->>'semester',
      'disciplineKey', v_plan->>'disciplineKey',
      'students', v_plan->'students', 'totalAbsences', v_plan->'totalAbsences',
      'bySituation', v_plan->'bySituation',
      'sourceSha256', nullif(p_payload->>'sourceSha256',''),
      'replaced', v_old is not null));
  if v_plan->'match'->>'status' = 'automatico' then
   insert into vertice_private.vertice_student_attendance_audit(
     institution_id, import_id, action, actor_id, details)
   values (p_institution, v_import, 'match', uid,
     jsonb_build_object('rule', v_plan->'match'->>'rule',
       'componentId', v_plan->'match'->>'componentId',
       'origin','import_confirm'));
  end if;
  return jsonb_build_object('importId', v_import,
    'students', v_plan->'students', 'totalAbsences', v_plan->'totalAbsences',
    'bySituation', v_plan->'bySituation',
    'matchStatus', v_plan->'match'->>'status',
    'componentId', v_plan->'match'->>'componentId',
    'replaced', v_old is not null);
 end if;

 if p_action = 'list_course' then
  return jsonb_build_object(
   'canWrite', v_role = any(v_write),
   'courseId', v_course,
   'courseName', (select c.name from public.vertice_courses c where c.id = v_course),
   'imports', coalesce((
     select jsonb_agg(x.obj order by x.semester desc, x.disc)
       from (select i.semester, i.discipline_name_raw as disc,
              jsonb_build_object(
               'id', i.id, 'semester', i.semester,
               'disciplineCode', i.discipline_code, 'disciplineName', i.discipline_name_raw,
               'teacherName', i.teacher_name_raw, 'classCode', i.class_code,
               'lessonsTotal', i.lessons_total,
               'componentId', i.component_id,
               'componentCode', k.code, 'componentName', k.name, 'componentHours', k.hours_total,
               'matrixLabel', m.label, 'matrixVersion', m.version,
               'matchStatus', i.match_status, 'matchRule', i.match_rule,
               'students', (select count(*) from vertice_private.vertice_student_attendance_entries e
                             where e.import_id = i.id),
               'totalAbsences', (select coalesce(sum(e.absences),0)
                             from vertice_private.vertice_student_attendance_entries e
                            where e.import_id = i.id),
               'bySituation', coalesce((select jsonb_object_agg(e.situation, e.cnt)
                             from (select situation, count(*) as cnt
                                     from vertice_private.vertice_student_attendance_entries
                                    where import_id = i.id group by 1) e), '{}'::jsonb),
               'sourceFilename', i.source_filename,
               'createdAt', i.created_at, 'updatedAt', i.updated_at) as obj
          from vertice_private.vertice_student_attendance_imports i
          left join vertice_private.vertice_curricular_components k on k.id = i.component_id
          left join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
         where i.institution_id = p_institution and i.course_id = v_course
           and (nullif(p_payload->>'semester','') is null
                or i.semester = p_payload->>'semester')) x), '[]'::jsonb),
   'summary', jsonb_build_object(
     'imports', (select count(*) from vertice_private.vertice_student_attendance_imports i
                  where i.institution_id = p_institution and i.course_id = v_course
                    and (nullif(p_payload->>'semester','') is null
                         or i.semester = p_payload->>'semester')),
     'students', (select count(distinct e.enrollment)
                    from vertice_private.vertice_student_attendance_entries e
                    join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
                   where i.institution_id = p_institution and i.course_id = v_course
                     and (nullif(p_payload->>'semester','') is null
                          or i.semester = p_payload->>'semester')),
     'totalAbsences', (select coalesce(sum(e.absences),0)
                    from vertice_private.vertice_student_attendance_entries e
                    join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
                   where i.institution_id = p_institution and i.course_id = v_course
                     and (nullif(p_payload->>'semester','') is null
                          or i.semester = p_payload->>'semester'))));
 end if;

 -- student_view: todas as linhas da matrícula (a visão por aluno da
 -- trajetória; coordenador/NDE restritos aos cursos do vínculo).
 v_enrollment := nullif(btrim(coalesce(p_payload->>'enrollment','')),'');
 if v_enrollment is null then
  raise exception 'Matrícula obrigatória.' using errcode='22023'; end if;
 return jsonb_build_object(
  'canWrite', v_role = any(v_write),
  'enrollment', v_enrollment,
  'rows', coalesce((
    select jsonb_agg(x.obj order by x.semester, x.disc)
      from (select i.semester, i.discipline_name_raw as disc,
             jsonb_build_object(
              'importId', i.id, 'courseId', i.course_id,
              'courseName', c.name, 'semester', i.semester,
              'disciplineCode', i.discipline_code, 'disciplineName', i.discipline_name_raw,
              'teacherName', i.teacher_name_raw, 'classCode', i.class_code,
              'lessonsTotal', i.lessons_total,
              'componentId', i.component_id,
              'componentCode', k.code, 'componentHours', k.hours_total,
              'enrollment', e.enrollment, 'studentName', e.student_name,
              'absences', e.absences,
              'av1', e.grade_av1, 'av2', e.grade_av2, 'ef', e.grade_ef,
              'mf', e.grade_mf, 'rfGrade', e.grade_rf,
              'situation', e.situation) as obj
         from vertice_private.vertice_student_attendance_entries e
         join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
         join public.vertice_courses c on c.id = i.course_id
         left join vertice_private.vertice_curricular_components k on k.id = i.component_id
        where i.institution_id = p_institution and e.enrollment = v_enrollment
          and (v_course is null or i.course_id = v_course)
          and (v_role not in ('coordenador','nde') or exists(
            select 1 from public.vertice_learning_staff_scope s
             where s.user_id = uid and s.institution_id = p_institution
               and s.course_id = i.course_id and s.active))) x), '[]'::jsonb));
end $$;

revoke all on function public.vertice_student_attendance(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.vertice_student_attendance(uuid, uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
