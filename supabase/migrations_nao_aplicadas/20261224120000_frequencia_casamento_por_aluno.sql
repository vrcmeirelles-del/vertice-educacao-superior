-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice).
-- RESUMO FINAL: CASAMENTO POR ALUNO (Vértice Gestão, Fase 1, fatia 1.2).
-- Requer 20261223120000. Pode ser reaplicada.
--
-- 1. O PROBLEMA: o receptor (PR #408) casa a disciplina com TODAS as
--    matrizes publicadas do curso e só aceita candidato único. Curso com
--    duas ou mais matrizes publicadas repete a disciplina em cada uma, e
--    a importação cai em 'ambiguo'. Quando casa, o componente pode ser o
--    de uma matriz que não é a do aluno.
--
-- 2. O DESENHO: cada linha do Resumo final é casada com a matriz do
--    HISTÓRICO do próprio aluno (mesma instituição, curso e matrícula):
--      - 'codigo_nome'    código e nome apontam o mesmo componente;
--      - 'codigo'         código único; o nome não identifica nenhum;
--      - 'nome'           nome único; o código não identifica nenhum.
--    Sem casamento, o motivo fica gravado na linha:
--      - 'codigo_nome_divergem'  código e nome apontam componentes
--        DIFERENTES da matriz: ninguém escolhe em silêncio;
--      - 'ambiguo', 'sem_componente', 'mais_de_uma_matriz';
--      - 'sem_historico': só aqui vale o casamento pelo curso, como antes.
--    Faltas, notas e situação são gravadas em todos os casos.
--
-- 3. O QUE MUDA NO BANCO: três colunas opcionais em
--    vertice_student_attendance_entries, uma função auxiliar e as duas
--    funções do receptor recriadas com o mesmo corpo mais este
--    casamento. Nenhuma linha existente é alterada e os HISTÓRICOS NÃO
--    são tocados.
--
-- Reversão: reaplicar 20261223120000 (as colunas podem permanecer).
-- =====================================================================
begin;
do $$ begin
 if to_regclass('vertice_private.vertice_student_attendance_entries') is null
    or to_regclass('vertice_private.vertice_student_transcripts') is null
    or to_regprocedure('vertice_private.vertice_norm_key(text)') is null then
  raise exception 'Pré-requisito ausente: receptor do Resumo final (20261223120000) ou históricos.'; end if;
end $$;

alter table vertice_private.vertice_student_attendance_entries
 add column if not exists component_id uuid
   references vertice_private.vertice_curricular_components(id) on delete set null,
 add column if not exists match_rule text
   check (match_rule is null or match_rule in ('codigo_nome','codigo','nome')),
 add column if not exists match_reason text
   check (match_reason is null or match_reason in
    ('codigo_nome_divergem','ambiguo','sem_componente','mais_de_uma_matriz','sem_historico'));
create index if not exists vertice_attendance_entries_component
 on vertice_private.vertice_student_attendance_entries (component_id) where component_id is not null;

create or replace function vertice_private.attendance_student_match(
 p_institution uuid, p_course uuid, p_code text, p_name text, p_enrollments text[])
returns table (enrollment text, component_id uuid, rule text, reason text)
language sql stable security definer set search_path='' as $$
 with en as (
  select distinct btrim(u) as enrollment from unnest(p_enrollments) u
   where nullif(btrim(u),'') is not null
 ), tx as (
  select en.enrollment, count(distinct t.matrix_id) as matrices, (array_agg(t.matrix_id))[1] as matrix_id
    from en left join vertice_private.vertice_student_transcripts t
      on t.institution_id = p_institution and t.course_id = p_course and t.enrollment = en.enrollment
   group by en.enrollment
 ), mx as (
  select k.matrix_id,
         array_agg(k.id) filter (where upper(btrim(k.code)) = upper(btrim(p_code))) as by_code,
         array_agg(k.id) filter (where vertice_private.vertice_norm_key(k.name)
                                     = vertice_private.vertice_norm_key(p_name)) as by_name
    from vertice_private.vertice_curricular_components k
   where k.matrix_id in (select tx.matrix_id from tx where tx.matrices = 1)
     and ((btrim(coalesce(p_code,'')) <> '' and upper(btrim(k.code)) = upper(btrim(p_code)))
       or vertice_private.vertice_norm_key(k.name) = vertice_private.vertice_norm_key(p_name))
   group by k.matrix_id
 ), c as (
  select tx.enrollment, tx.matrices,
         case when btrim(coalesce(p_code,'')) = '' then '{}'::uuid[]
              else coalesce(mx.by_code,'{}'::uuid[]) end as cs,
         coalesce(mx.by_name,'{}'::uuid[]) as ns
    from tx left join mx on mx.matrix_id = tx.matrix_id
 ), o as (
  select c.enrollment, c.cs, c.ns,
   case when c.matrices = 0 then 'sem_historico'
        when c.matrices > 1 then 'mais_de_uma_matriz'
        when cardinality(c.cs) = 0 and cardinality(c.ns) = 0 then 'sem_componente'
        -- Código e nome encontram componentes, mas nenhum em comum.
        when cardinality(c.cs) > 0 and cardinality(c.ns) > 0 and not (c.cs && c.ns) then 'codigo_nome_divergem'
        when cardinality(c.cs) > 0 and cardinality(c.ns) > 0 then
          case when (select count(*) from unnest(c.cs) x where x = any(c.ns)) = 1 then 'codigo_nome' else 'ambiguo' end
        when cardinality(c.cs) = 1 then 'codigo'
        when cardinality(c.ns) = 1 then 'nome'
        else 'ambiguo' end as outcome
    from c
 )
 select o.enrollment,
  case o.outcome when 'codigo_nome' then (select x from unnest(o.cs) x where x = any(o.ns))
                 when 'codigo' then o.cs[1] when 'nome' then o.ns[1] end,
  case when o.outcome in ('codigo_nome','codigo','nome') then o.outcome end,
  case when o.outcome not in ('codigo_nome','codigo','nome') then o.outcome end
 from o;
$$;
revoke all on function vertice_private.attendance_student_match(uuid,uuid,text,text,text[]) from public, anon, authenticated;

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
 v_existing jsonb; v_by_student jsonb;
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

 -- Casamento por aluno: agregado da regra única de
 -- attendance_student_match (a mesma que import_confirm grava).
 select jsonb_build_object(
   'matched', coalesce(sum(n) filter (where rule is not null),0),
   'pending', coalesce(sum(n) filter (where rule is null and reason <> 'sem_historico'),0),
   'withoutTranscript', coalesce(sum(n) filter (where reason = 'sem_historico'),0),
   'byRule', coalesce(jsonb_object_agg(rule, n) filter (where rule is not null),'{}'::jsonb),
   'byReason', coalesce(jsonb_object_agg(reason, n) filter (where reason is not null),'{}'::jsonb))
   into v_by_student
   from (select s.rule, s.reason, count(*) as n
           from vertice_private.attendance_student_match(p_institution, p_course, v_code, v_name,
             array(select value->>'enrollment' from jsonb_array_elements(p_payload->'entries'))) s
          group by 1,2) g;

 return jsonb_build_object(
  'studentMatch', v_by_student,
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
  update vertice_private.vertice_student_attendance_entries e
     set component_id = s.component_id, match_rule = s.rule, match_reason = s.reason
    from vertice_private.attendance_student_match(p_institution, v_course,
      v_plan->>'disciplineCode', v_plan->>'disciplineName',
      array(select x.enrollment from vertice_private.vertice_student_attendance_entries x
             where x.import_id = v_import)) s
   where e.import_id = v_import and e.enrollment = s.enrollment;
  insert into vertice_private.vertice_student_attendance_audit(
    institution_id, import_id, action, actor_id, details)
  values (p_institution, v_import, 'import', uid,
    jsonb_build_object('semester', v_plan->>'semester',
      'disciplineKey', v_plan->>'disciplineKey',
      'students', v_plan->'students', 'totalAbsences', v_plan->'totalAbsences',
      'bySituation', v_plan->'bySituation',
      'studentMatch', v_plan->'studentMatch',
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
    'studentMatch', v_plan->'studentMatch',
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
               'matchedStudents', (select count(*) from vertice_private.vertice_student_attendance_entries e
                             where e.import_id = i.id and e.component_id is not null),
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
              'componentId', k.id,
              'componentCode', k.code, 'componentHours', k.hours_total,
              'matchRule', e.match_rule, 'matchReason', e.match_reason,
              'enrollment', e.enrollment, 'studentName', e.student_name,
              'absences', e.absences,
              'av1', e.grade_av1, 'av2', e.grade_av2, 'ef', e.grade_ef,
              'mf', e.grade_mf, 'rfGrade', e.grade_rf,
              'situation', e.situation) as obj
         from vertice_private.vertice_student_attendance_entries e
         join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
         join public.vertice_courses c on c.id = i.course_id
         -- Componente da matriz do aluno. O casamento pelo curso só vale
         -- para quem não tem histórico importado: usar o de outra matriz
         -- daria uma CH que não é a dele.
         left join vertice_private.vertice_curricular_components k
           on k.id = case when coalesce(e.match_reason,'sem_historico') = 'sem_historico'
                          then coalesce(e.component_id, i.component_id) else e.component_id end
        where i.institution_id = p_institution and e.enrollment = v_enrollment
          and (v_course is null or i.course_id = v_course)
          and (v_role not in ('coordenador','nde') or exists(
            select 1 from public.vertice_learning_staff_scope s
             where s.user_id = uid and s.institution_id = p_institution
               and s.course_id = i.course_id and s.active))) x), '[]'::jsonb));
end $$;

revoke all on function vertice_private.attendance_match_plan(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.vertice_student_attendance(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.vertice_student_attendance(uuid, uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
