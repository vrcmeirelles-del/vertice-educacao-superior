-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice).
-- PROFESSOR × TURMA (Vértice Gestão, fatia 1.3, antecipada da Fase 3).
-- Requer 20261221120000 (PR #386). Pode ser reaplicada.
--
-- O QUE MUDA:
--  1. Estado 'por_matriz': disciplina que existe uma vez em CADA matriz
--     publicada do curso deixa de ser pendência 'ambiguo'. A turma pode
--     reunir alunos de matrizes diferentes; nenhuma é escolhida, e todas
--     ficam na evidência com a respectiva CH.
--  2. Ação de leitura 'list_offers': professor × turma × disciplina do
--     semestre, com CH, situação do vínculo e candidatos da pendência.
--  3. Prévia informa quantos vínculos já gravados não vieram no arquivo.
--     Nada é apagado.
--  4. Importação confere o escopo de TODOS os cursos do arquivo. Antes, a
--     chamada sem curso informado não verificava coordenação e NDE.
--  Nenhuma tabela nova. Históricos, matrizes e frequência não são tocados.
--
-- Reversão: reaplicar 20261221120000. Se já houver linhas 'por_matriz', a
-- restrição de situação precisa ser mantida.
-- =====================================================================
begin;
do $$ begin
 if to_regclass('vertice_private.vertice_teacher_allocations') is null
    or to_regprocedure('public.vertice_teachers(uuid,uuid,text,jsonb)') is null then
  raise exception 'Pré-requisito ausente: vínculo de professores (20261221120000).'; end if;
end $$;

alter table vertice_private.vertice_teacher_allocations
 drop constraint if exists vertice_teacher_allocations_match_status_check;
alter table vertice_private.vertice_teacher_allocations
 add constraint vertice_teacher_allocations_match_status_check
 check (match_status in ('automatico','por_matriz','pendencia','validado','revertido'));

create or replace function vertice_private.teacher_match_plan(
 p_institution uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_semester text := nullif(btrim(coalesce(p_payload->>'semester','')),'');
 v_coursemap jsonb := coalesce(p_payload->'courseMap','{}'::jsonb);
 item jsonb; t jsonb;
 v_results jsonb := '[]'::jsonb;
 v_issues jsonb := '[]'::jsonb;
 v_course uuid; v_key text; v_norm text;
 v_cand_total integer; v_cand_period integer; v_component uuid;
 v_evidence jsonb; v_status text; v_rule text; v_reason text;
 v_has_matrix boolean;
 v_teacher_ambiguous boolean;
 v_auto integer := 0; v_pend integer := 0; v_excl integer := 0;
 v_multi integer := 0; v_cand_matrices integer;
begin
 if v_semester is null or v_semester !~ '^\d{4}/[12]$' then
  raise exception 'Semestre inválido (esperado AAAA/1 ou AAAA/2).' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload->'allocations','[]'::jsonb)) <> 'array' then
  raise exception 'Requisição inválida: allocations deve ser uma lista.' using errcode='22023';
 end if;

 -- Docentes ambíguos no payload: mesmo nome normalizado em 2+ cadastros.
 for t in select value from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) loop
  if (select count(*) from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) e
        where vertice_private.vertice_norm_name(e.value->>'name')
            = vertice_private.vertice_norm_name(t->>'name')) > 1 then
   v_issues := v_issues || jsonb_build_array(jsonb_build_object(
     'kind','docente_duplicado_no_payload','teacherName', t->>'name'));
  end if;
 end loop;

 for item in select value from jsonb_array_elements(p_payload->'allocations') loop
  v_status := null; v_rule := null; v_reason := null; v_component := null; v_evidence := null;

  -- Curso: só via courseMap confirmado; fora do mapa, a alocação é excluída
  -- da importação e reportada (nunca some em silêncio).
  v_course := nullif(v_coursemap->>(item->>'courseName'),'')::uuid;
  if v_course is not null and not exists(
      select 1 from public.vertice_courses c
       where c.id = v_course and c.institution_id = p_institution) then
   v_course := null;
  end if;
  if v_course is null then
   v_excl := v_excl + 1;
   v_results := v_results || jsonb_build_array(jsonb_build_object(
     'allocationCode', item->>'allocationCode', 'outcome','excluida',
     'reason','curso_nao_mapeado', 'courseName', item->>'courseName',
     'disciplineName', item->>'disciplineName', 'teacherName', item->>'teacherName'));
   continue;
  end if;

  -- Docente ambíguo: payload traz 2+ cadastros com o mesmo nome normalizado.
  v_norm := vertice_private.vertice_norm_name(item->>'teacherName');
  v_teacher_ambiguous := exists(
    select 1 from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) e
     where vertice_private.vertice_norm_name(e.value->>'name') = v_norm
     group by 1 having count(*) > 1);

  -- Candidatos: componentes das matrizes PUBLICADAS do curso, nome na forma
  -- sem espaços (tolerância a espaços do recasamento, PR #383).
  v_key := vertice_private.vertice_norm_key(item->>'disciplineName');
  select count(*), count(*) filter (where k.period = nullif(item->>'period','')::smallint), count(distinct m.id)
    into v_cand_total, v_cand_period, v_cand_matrices
    from vertice_private.vertice_curricular_components k
    join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
   where m.institution_id = p_institution and m.course_id = v_course
     and m.status = 'published'
     and replace(k.name_norm,' ','') = v_key;
  v_has_matrix := exists(
    select 1 from vertice_private.vertice_curricular_matrices m
     where m.institution_id = p_institution and m.course_id = v_course
       and m.status = 'published');

  if v_teacher_ambiguous then
   v_status := 'pendencia'; v_reason := 'docente_ambiguo';
  elsif v_cand_total > 1 and v_cand_matrices = v_cand_total then
   -- Uma vez em cada matriz: a turma pode reunir alunos de matrizes
   -- diferentes, então não há o que escolher. Cada aluno usa a sua.
   v_status := 'por_matriz';
  elsif v_cand_period = 1 then
   select k.id into v_component
     from vertice_private.vertice_curricular_components k
     join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
    where m.institution_id = p_institution and m.course_id = v_course
      and m.status = 'published' and replace(k.name_norm,' ','') = v_key
      and k.period = nullif(item->>'period','')::smallint;
   v_status := 'automatico'; v_rule := 'nome_periodo';
  elsif v_cand_period > 1 then
   v_status := 'pendencia'; v_reason := 'ambiguo';
  elsif v_cand_total = 1 then
   v_status := 'pendencia'; v_reason := 'periodo_divergente';
   select k.id into v_component
     from vertice_private.vertice_curricular_components k
     join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
    where m.institution_id = p_institution and m.course_id = v_course
      and m.status = 'published' and replace(k.name_norm,' ','') = v_key;
   v_evidence := jsonb_build_object('suggestedComponentId', v_component);
   v_component := null;
  elsif v_cand_total > 1 then
   v_status := 'pendencia'; v_reason := 'ambiguo';
  elsif not v_has_matrix then
   v_status := 'pendencia'; v_reason := 'sem_matriz';
  else
   v_status := 'pendencia'; v_reason := 'sem_componente';
  end if;

  if v_status = 'por_matriz' or v_reason in ('ambiguo') then
   v_evidence := jsonb_build_object('candidates', coalesce((
     select jsonb_agg(jsonb_build_object('componentId', k.id, 'code', k.code,
              'name', k.name, 'period', k.period, 'matrixId', m.id))
       from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
      where m.institution_id = p_institution and m.course_id = v_course
        and m.status = 'published' and replace(k.name_norm,' ','') = v_key), '[]'::jsonb));
  end if;

  if v_status = 'automatico' then v_auto := v_auto + 1;
  elsif v_status = 'por_matriz' then v_multi := v_multi + 1;
  else v_pend := v_pend + 1; end if;
  v_results := v_results || jsonb_build_array(jsonb_build_object(
    'allocationCode', item->>'allocationCode', 'outcome', v_status,
    'rule', v_rule, 'reason', v_reason, 'componentId', v_component,
    'evidence', v_evidence, 'courseId', v_course,
    'courseName', item->>'courseName', 'disciplineName', item->>'disciplineName',
    'teacherName', item->>'teacherName', 'period', item->>'period',
    'classCode', item->>'classCode'));
 end loop;

 return jsonb_build_object(
   'semester', v_semester,
   'summary', jsonb_build_object('automatic', v_auto, 'perMatrix', v_multi, 'pendency', v_pend, 'excluded', v_excl),
   'issues', v_issues,
   'results', v_results);
end $$;

create or replace function public.vertice_teachers(
 p_institution uuid, p_course uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 v_role text;
 v_write_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','coordenador','nde'];
 v_read_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','cpa','coordenador','nde'];
 v_plan jsonb; r jsonb; t jsonb; item jsonb;
 v_teacher_map jsonb := '{}'::jsonb;
 v_teacher uuid; v_alloc uuid; v_course uuid; v_semester text;
 v_persisted_status text;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 if p_institution is null then raise exception 'Instituição obrigatória.' using errcode='22023'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then
  raise exception 'Acesso institucional ou verificação de segurança (MFA) pendente.' using errcode='42501';
 end if;
 if p_action not in ('import_preview','import_confirm','list_course','list_offers','decide_pendency','revert_match') then
  raise exception 'Operação inválida.' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object' then
  raise exception 'Requisição inválida.' using errcode='22023';
 end if;
 if p_action in ('list_course','list_offers') and not (v_role = any(v_read_roles)) then
  raise exception 'Seu perfil não acessa os vínculos de docentes.' using errcode='42501';
 end if;
 if p_action not in ('list_course','list_offers') and not (v_role = any(v_write_roles)) then
  raise exception 'Vínculos de docentes são editados pela gestão, pela coordenação ou pelo NDE.' using errcode='42501';
 end if;

 -- Escopo de curso para coordenador/NDE (quando o curso é conhecido).
 v_course := coalesce(p_course, nullif(p_payload->>'courseId','')::uuid);
 if v_course is not null then
  if not exists(select 1 from public.vertice_courses c
                 where c.id = v_course and c.institution_id = p_institution) then
   raise exception 'Curso não pertence à instituição autorizada.' using errcode='42501';
  end if;
  if v_role in ('coordenador','nde') and not exists(
      select 1 from public.vertice_learning_staff_scope s
       where s.user_id = uid and s.institution_id = p_institution
         and s.course_id = v_course and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
  end if;
 end if;

 -- Importação: todo curso do mapa tem de estar no escopo de quem importa,
 -- e só o curso da chamada quando ela informa um.
 if p_action in ('import_preview','import_confirm') then
  if v_course is not null and exists(
      select 1 from jsonb_each_text(coalesce(p_payload->'courseMap','{}'::jsonb)) cm
       where nullif(cm.value,'') is not null and cm.value::uuid <> v_course) then
   raise exception 'O arquivo mapeia curso diferente do informado na importação.' using errcode='22023';
  end if;
  if v_role in ('coordenador','nde') and exists(
      select 1 from jsonb_each_text(coalesce(p_payload->'courseMap','{}'::jsonb)) cm
       where nullif(cm.value,'') is not null and not exists(
         select 1 from public.vertice_learning_staff_scope s
          where s.user_id = uid and s.institution_id = p_institution
            and s.course_id = cm.value::uuid and s.active)) then
   raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
  end if;
 end if;

 if p_action = 'import_preview' then
  return jsonb_build_object('canWrite', v_role = any(v_write_roles),
    'plan', vertice_private.teacher_match_plan(p_institution, p_payload),
    'alreadySaved', (select count(*) from vertice_private.vertice_teacher_allocations a
      where a.institution_id = p_institution and a.course_id = v_course
        and a.semester = p_payload->>'semester'),
    -- Gravados antes e ausentes deste arquivo: só informados, nunca apagados.
    'missingFromFile', (select count(*) from vertice_private.vertice_teacher_allocations a
      where a.institution_id = p_institution and a.course_id = v_course
        and a.semester = p_payload->>'semester'
        and not exists(select 1 from jsonb_array_elements(p_payload->'allocations') x
          where x.value->>'allocationCode' = a.eorbit_allocation_code)));
 end if;

 if p_action = 'list_offers' then
  v_semester := nullif(btrim(coalesce(p_payload->>'semester','')),'');
  return jsonb_build_object(
   'canWrite', v_role = any(v_write_roles),
   'offers', coalesce((
     select jsonb_agg(jsonb_build_object(
       'id', a.id, 'semester', a.semester, 'courseId', a.course_id, 'courseName', c.name,
       'period', a.period, 'classCode', a.class_code, 'disciplineName', a.discipline_name_raw,
       'teacherId', a.teacher_id, 'teacherName', t.name,
       'teacherRegistered', coalesce(t.source = 'cadastro', false)
         and exists(select 1 from vertice_private.vertice_teacher_registrations g where g.teacher_id = t.id),
       'allocationCode', a.eorbit_allocation_code,
       'status', a.match_status, 'reason', a.pendency_reason,
       'hoursMin', cand.hmin, 'hoursMax', cand.hmax,
       'candidates', cand.list, 'updatedAt', a.updated_at)
       order by c.name, a.period, a.class_code, a.discipline_name_raw, t.name)
      from vertice_private.vertice_teacher_allocations a
      join public.vertice_courses c on c.id = a.course_id
      left join vertice_private.vertice_teachers t on t.id = a.teacher_id
      -- Componentes ligados à oferta: o casado, os das várias matrizes ou
      -- os sugeridos na pendência. A CH sai só dos dois primeiros.
      left join lateral (
        select min(k.hours_total) filter (where a.match_status <> 'pendencia') as hmin,
               max(k.hours_total) filter (where a.match_status <> 'pendencia') as hmax,
               jsonb_agg(jsonb_build_object('componentId', k.id, 'code', k.code, 'name', k.name,
                 'period', k.period, 'hours', k.hours_total,
                 'matrixLabel', m.label, 'matrixVersion', m.version) order by m.label, m.version) as list
          from vertice_private.vertice_curricular_components k
          join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
         where m.status = 'published' and (k.id = a.component_id
            or (a.component_id is null and (
               k.id = nullif(a.match_evidence->>'suggestedComponentId','')::uuid
               or k.id in (select (x.value->>'componentId')::uuid
                 from jsonb_array_elements(coalesce(a.match_evidence->'candidates','[]'::jsonb)) x))))
      ) cand on true
     where a.institution_id = p_institution
       and (v_course is null or a.course_id = v_course)
       and (v_semester is null or a.semester = v_semester)
       and (v_role not in ('coordenador','nde') or exists(
         select 1 from public.vertice_learning_staff_scope s
          where s.user_id = uid and s.institution_id = p_institution
            and s.course_id = a.course_id and s.active))), '[]'::jsonb));
 end if;

 if p_action = 'import_confirm' then
  v_plan := vertice_private.teacher_match_plan(p_institution, p_payload);
  v_semester := v_plan->>'semester';

  -- Docentes do payload: upsert por (instituição, nome normalizado).
  for t in select value from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) loop
   insert into vertice_private.vertice_teachers(institution_id, name, name_norm, email, source)
   values (p_institution, btrim(t->>'name'),
           vertice_private.vertice_norm_name(t->>'name'),
           nullif(btrim(coalesce(t->>'email','')),'') , 'cadastro')
   on conflict (institution_id, name_norm) do update
     set email = coalesce(excluded.email, vertice_private.vertice_teachers.email),
         updated_at = now()
   returning id into v_teacher;
   v_teacher_map := v_teacher_map ||
     jsonb_build_object(vertice_private.vertice_norm_name(t->>'name'), v_teacher);
   -- Códigos de cadastro no e-ORBIT (um docente pode ter vários).
   for item in select value from jsonb_array_elements(coalesce(t->'codes','[]'::jsonb)) loop
    insert into vertice_private.vertice_teacher_registrations(teacher_id, eorbit_code, coordination)
    values (v_teacher, btrim(item #>> '{}'), nullif(btrim(coalesce(t->>'coordination','')),''))
    on conflict (teacher_id, eorbit_code) do nothing;
   end loop;
  end loop;

  -- Alocações do plano (excluídas por curso não mapeado não são persistidas).
  for r in select value from jsonb_array_elements(v_plan->'results') loop
   if r->>'outcome' = 'excluida' then continue; end if;
   select a.value into item from jsonb_array_elements(p_payload->'allocations') a
    where a.value->>'allocationCode' = r->>'allocationCode' limit 1;

   v_teacher := nullif(v_teacher_map->>(vertice_private.vertice_norm_name(r->>'teacherName')),'')::uuid;
   if v_teacher is null then
    select id into v_teacher from vertice_private.vertice_teachers
     where institution_id = p_institution
       and name_norm = vertice_private.vertice_norm_name(r->>'teacherName');
   end if;
   if v_teacher is null and (r->>'reason') is distinct from 'docente_ambiguo' then
    -- Nome só aparece nas alocações (não consta no cadastro): cria o docente
    -- sinalizado, sem e-mail — nunca bloqueia a importação por isso.
    insert into vertice_private.vertice_teachers(institution_id, name, name_norm, source)
    values (p_institution, btrim(r->>'teacherName'),
            vertice_private.vertice_norm_name(r->>'teacherName'), 'allocation_only')
    on conflict (institution_id, name_norm) do update set updated_at = now()
    returning id into v_teacher;
   end if;

   insert into vertice_private.vertice_teacher_allocations(
     institution_id, teacher_id, course_id, course_name_raw, semester, period,
     class_code, discipline_name_raw, discipline_name_norm, eorbit_allocation_code,
     component_id, match_status, match_rule, match_evidence, pendency_reason, source)
   values (p_institution, v_teacher, (r->>'courseId')::uuid, r->>'courseName', v_semester,
     nullif(r->>'period','')::smallint, nullif(btrim(coalesce(r->>'classCode','')),''),
     r->>'disciplineName', vertice_private.vertice_norm_name(r->>'disciplineName'),
     r->>'allocationCode', nullif(r->>'componentId','')::uuid,
     r->>'outcome', r->>'rule', r->'evidence',
     case when r->>'outcome' = 'pendencia' then r->>'reason' end,
     coalesce(nullif(item->>'source',''), 'base_limpa'))
   on conflict (institution_id, semester, eorbit_allocation_code) do update
     set teacher_id = excluded.teacher_id,
         course_id = excluded.course_id,
         course_name_raw = excluded.course_name_raw,
         period = excluded.period,
         class_code = excluded.class_code,
         discipline_name_raw = excluded.discipline_name_raw,
         discipline_name_norm = excluded.discipline_name_norm,
         -- Decisão humana é preservada na reimportação: alocação validada
         -- manualmente ou cuja reversão humana está na evidência
         -- ('revertedFrom', gravado pelo revert_match) não é recasada.
         component_id = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.component_id
                             else excluded.component_id end,
         match_status = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.match_status
                             else excluded.match_status end,
         match_rule = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.match_rule
                             else excluded.match_rule end,
         match_evidence = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.match_evidence
                             else excluded.match_evidence end,
         pendency_reason = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                             then null
                             when vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.pendency_reason
                             else excluded.pendency_reason end,
         updated_at = now()
   returning id, match_status into v_alloc, v_persisted_status;

   if r->>'outcome' = 'automatico' and v_persisted_status = 'automatico' then
    insert into vertice_private.vertice_teacher_allocation_audit(
      institution_id, allocation_id, action, actor_id, details)
    values (p_institution, v_alloc, 'match', uid,
      jsonb_build_object('rule', r->>'rule', 'componentId', r->>'componentId',
                         'origin','import_confirm'));
   end if;
  end loop;

  insert into vertice_private.vertice_teacher_allocation_audit(
    institution_id, allocation_id, action, actor_id, details)
  values (p_institution, null, 'import', uid,
    jsonb_build_object('semester', v_semester, 'summary', v_plan->'summary',
                       'issues', v_plan->'issues'));
  return jsonb_build_object('canWrite', true, 'plan', v_plan);
 end if;

 if p_action = 'list_course' then
  if v_course is null then
   raise exception 'Curso obrigatório.' using errcode='22023';
  end if;
  v_semester := nullif(btrim(coalesce(p_payload->>'semester','')),'');
  return jsonb_build_object(
   'canWrite', v_role = any(v_write_roles),
   'courseId', v_course,
   'components', coalesce((
     select jsonb_agg(jsonb_build_object(
       'componentId', k.id, 'matrixId', m.id, 'matrixLabel', m.label,
       'matrixVersion', m.version, 'code', k.code, 'name', k.name,
       'period', k.period, 'hoursTotal', k.hours_total,
       'teachers', coalesce((
         select jsonb_agg(jsonb_build_object(
           'allocationId', a.id, 'teacherId', a.teacher_id,
           'teacherName', t.name, 'classCode', a.class_code,
           'matchStatus', a.match_status)
           order by t.name, a.class_code)
          from vertice_private.vertice_teacher_allocations a
          left join vertice_private.vertice_teachers t on t.id = a.teacher_id
         where (a.component_id = k.id or (a.match_status = 'por_matriz' and a.match_evidence->'candidates'
             @> jsonb_build_array(jsonb_build_object('componentId', k.id))))
           and (v_semester is null or a.semester = v_semester)), '[]'::jsonb))
       order by k.period, k.sort_order)
      from vertice_private.vertice_curricular_components k
      join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
     where m.institution_id = p_institution and m.course_id = v_course
       and m.status = 'published'), '[]'::jsonb),
   'unmatchedAllocations', coalesce((
     select jsonb_agg(jsonb_build_object(
       'allocationId', a.id, 'disciplineName', a.discipline_name_raw,
       'period', a.period, 'classCode', a.class_code,
       'teacherName', t.name, 'reason', a.pendency_reason,
       'evidence', a.match_evidence)
       order by a.period, a.discipline_name_raw)
      from vertice_private.vertice_teacher_allocations a
      left join vertice_private.vertice_teachers t on t.id = a.teacher_id
     where a.institution_id = p_institution and a.course_id = v_course
       and a.match_status = 'pendencia'
       and (v_semester is null or a.semester = v_semester)), '[]'::jsonb),
   'summary', jsonb_build_object(
     'componentsTotal', (select count(*) from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
       where m.institution_id = p_institution and m.course_id = v_course and m.status = 'published'),
     'componentsWithTeacher', (select count(distinct k.id)
       from vertice_private.vertice_teacher_allocations a
       join vertice_private.vertice_curricular_components k on k.id = a.component_id
         or (a.match_status = 'por_matriz' and a.match_evidence->'candidates'
             @> jsonb_build_array(jsonb_build_object('componentId', k.id)))
       where a.institution_id = p_institution and a.course_id = v_course
         and (v_semester is null or a.semester = v_semester)),
     'allocationsPending', (select count(*) from vertice_private.vertice_teacher_allocations a
       where a.institution_id = p_institution and a.course_id = v_course
         and a.match_status = 'pendencia'
         and (v_semester is null or a.semester = v_semester))));
 end if;

 if p_action = 'decide_pendency' then
  declare a_rec vertice_private.vertice_teacher_allocations;
  begin
   select * into a_rec from vertice_private.vertice_teacher_allocations
    where id = (p_payload->>'allocationId')::uuid and institution_id = p_institution;
   if not found then raise exception 'Alocação não encontrada nesta instituição.' using errcode='42501'; end if;
   if a_rec.course_id is not null and v_role in ('coordenador','nde') and not exists(
       select 1 from public.vertice_learning_staff_scope s
        where s.user_id = uid and s.institution_id = p_institution
          and s.course_id = a_rec.course_id and s.active) then
    raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
   end if;
   if not exists(
       select 1 from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
        where k.id = (p_payload->>'componentId')::uuid
          and m.institution_id = p_institution and m.course_id = a_rec.course_id
          and m.status = 'published') then
    raise exception 'Componente não pertence a uma matriz publicada deste curso.' using errcode='22023';
   end if;
   update vertice_private.vertice_teacher_allocations
      set component_id = (p_payload->>'componentId')::uuid,
          match_status = 'validado', match_rule = 'manual',
          pendency_reason = null, updated_at = now()
    where id = a_rec.id;
   insert into vertice_private.vertice_teacher_allocation_audit(
     institution_id, allocation_id, action, actor_id, details)
   values (p_institution, a_rec.id, 'decide', uid,
     jsonb_build_object('componentId', p_payload->>'componentId',
                        'previousComponentId', a_rec.component_id,
                        'previousReason', a_rec.pendency_reason));
   return jsonb_build_object('ok', true, 'allocationId', a_rec.id, 'matchStatus','validado');
  end;
 end if;

 if p_action = 'revert_match' then
  declare a_rec vertice_private.vertice_teacher_allocations;
  begin
   select * into a_rec from vertice_private.vertice_teacher_allocations
    where id = (p_payload->>'allocationId')::uuid and institution_id = p_institution;
   if not found then raise exception 'Alocação não encontrada nesta instituição.' using errcode='42501'; end if;
   if a_rec.course_id is not null and v_role in ('coordenador','nde') and not exists(
       select 1 from public.vertice_learning_staff_scope s
        where s.user_id = uid and s.institution_id = p_institution
          and s.course_id = a_rec.course_id and s.active) then
    raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
   end if;
   update vertice_private.vertice_teacher_allocations
      set component_id = null, match_status = 'pendencia', match_rule = null,
          pendency_reason = null,
          match_evidence = jsonb_build_object('revertedFrom', a_rec.component_id),
          updated_at = now()
    where id = a_rec.id;
   insert into vertice_private.vertice_teacher_allocation_audit(
     institution_id, allocation_id, action, actor_id, details)
   values (p_institution, a_rec.id, 'revert', uid,
     jsonb_build_object('previousComponentId', a_rec.component_id,
                        'previousStatus', a_rec.match_status));
   return jsonb_build_object('ok', true, 'allocationId', a_rec.id, 'matchStatus','pendencia');
  end;
 end if;

 raise exception 'Operação inválida.' using errcode='22023';
end $$;

revoke all on function vertice_private.teacher_match_plan(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.vertice_teachers(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.vertice_teachers(uuid, uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
