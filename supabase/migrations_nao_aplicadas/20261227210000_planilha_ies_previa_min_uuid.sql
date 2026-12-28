-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice) — o usuário
-- aplica à mão, como nas demais migrações deste módulo. CORREÇÃO DO
-- IMPORTADOR DE PLANILHAS IES (PRs #413/#414, migrações 20261227120000
-- e 20261227200000): recria vertice_private.planilha_ies_resolve_course
-- e vertice_private.planilha_ies_plan sem nenhum min() sobre uuid.
-- As migrações anteriores NÃO são alteradas.
--
-- ERRO EM PRODUÇÃO (2026-12-27 21:48): a aba "Importação de
-- planilhas" carrega e a leitura do arquivo funciona, mas a PRÉVIA do
-- cartão de Cursos devolve "function min(uuid) does not exist" e não
-- retorna. O PostgreSQL não tem agregado min()/max() para uuid.
--
-- CAUSA-RAIZ — três ocorrências do mesmo padrão (count(*) junto de
-- min(id) para "escolher o representante" quando há exatamente um
-- candidato; o min() explode na EXECUÇÃO, antes de qualquer contagem):
--   1. planilha_ies_resolve_course, resolução por CÓDIGO:
--      select count(*), min(c.id) ... de public.vertice_courses
--      (id uuid). Função da migração original, NÃO recriada pela
--      corretiva 20261227200000 — por isso o erro sobreviveu a ela.
--   2. planilha_ies_resolve_course, resolução por NOME normalizado:
--      a mesma expressão, no ramo seguinte da função.
--   3. planilha_ies_plan (versão viva, da corretiva), ramo
--      historicos, casamento por NOME do componente:
--      select count(*), min(k.id) ... de
--      vertice_curricular_components (id uuid). A prévia de
--      Históricos explodiria no mesmo erro assim que um histórico
--      resolvesse o curso e caísse no casamento por nome.
-- A resolução de curso é chamada pelo plano de TODOS os conjuntos
-- (cursos, alunos, historicos, matrizes, alocacoes, frequencia):
-- qualquer prévia cairia no erro 1/2; Cursos foi só a primeira
-- clicada. Os demais min()/max() do módulo são sobre integer
-- (max(version), max de aulas) e seguem válidos.
--
-- CORREÇÃO: nos três pontos, a contagem fica sozinha e o id passa a
-- ser buscado por select ... into, SÓ quando a contagem é exatamente
-- 1 — caso em que o representante é único e o comportamento é o
-- mesmo de antes (o ramo de código exato do próprio plano já usava
-- este padrão). Nenhuma outra linha das duas funções muda: os
-- corpos abaixo são os das migrações 20261227120000 (resolve_course)
-- e 20261227200000 (plan), com só estes trechos substituídos.
--
-- PÓS-CHECAGEM (depois de aplicar, na própria sessão): a prévia de
-- um arquivo de Cursos na aba deve responder com os contadores, sem
-- erro; equivalente por SQL, com uma instituição real:
--   select public.vertice_planilha_ies('<instituicao>', null,
--     'import_preview', '{"set":"cursos","rows":[
--       {"name":"DIREITO","code":"46","modality":"Presencial",
--        "totalHoursDeclared":"4200","referenceSemester":"2026/2"}
--     ]}'::jsonb);
--   deve devolver o JSON do plano (staging/pendencia), sem
--   "function min(uuid) does not exist".
-- =====================================================================
begin;

create or replace function vertice_private.planilha_ies_resolve_course(
 p_institution uuid, p_code text, p_name text)
returns uuid language plpgsql stable set search_path='' as $$
declare v_id uuid; v_count integer;
begin
 if nullif(btrim(coalesce(p_code,'')),'') is not null then
  select count(*) into v_count
    from public.vertice_courses c
   where c.institution_id = p_institution and c.code = btrim(p_code);
  if v_count = 1 then
   select c.id into v_id
     from public.vertice_courses c
    where c.institution_id = p_institution and c.code = btrim(p_code);
   return v_id;
  end if;
  if v_count > 1 then return null; end if;
 end if;
 select count(*) into v_count
   from public.vertice_courses c
  where c.institution_id = p_institution
    and vertice_private.vertice_norm_name(c.name)
        = vertice_private.vertice_norm_name(coalesce(p_name,''));
 if v_count = 1 then
  select c.id into v_id
    from public.vertice_courses c
   where c.institution_id = p_institution
     and vertice_private.vertice_norm_name(c.name)
         = vertice_private.vertice_norm_name(coalesce(p_name,''));
  return v_id;
 end if;
 return null;
end $$;

create or replace function vertice_private.planilha_ies_plan(
 p_institution uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_set text := p_payload->>'set';
 v_rows jsonb := coalesce(p_payload->'rows','[]'::jsonb);
 item jsonb; v_idx integer := 0;
 v_outcomes jsonb := '[]'::jsonb;
 v_seen text[] := '{}';
 v_key text; v_outcome text; v_reason text; v_course uuid; v_evidence jsonb;
 v_decl jsonb; v_student text; v_course_name text;
 v_cand integer; v_comp uuid;
 v_matrix record; v_version integer;
 v_gkey text;
begin
 if v_set is null or v_set not in
    ('cursos','alunos','historicos','matrizes','professores','alocacoes','frequencia') then
  raise exception 'Conjunto inválido (esperado cursos, alunos, historicos, matrizes, professores, alocacoes ou frequencia).'
   using errcode='22023'; end if;
 if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then
  raise exception 'Conjunto sem linhas para importar.' using errcode='22023'; end if;

 for item in select value from jsonb_array_elements(v_rows) loop
  v_idx := v_idx + 1;
  v_key := null; v_outcome := null; v_reason := null; v_course := null; v_evidence := null;

  if v_set = 'cursos' then
   if nullif(btrim(coalesce(item->>'name','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
    v_evidence := jsonb_build_object('field','name');
   else
    v_key := case when nullif(btrim(coalesce(item->>'code','')),'') is not null
                  then btrim(item->>'code')
                  else 'NOME:' || vertice_private.vertice_norm_key(item->>'name') end;
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, item->>'code', item->>'name');
    if v_course is null then v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
    elsif nullif(btrim(coalesce(item->>'totalHoursDeclared','')),'') is null
       or coalesce(item->>'totalHoursDeclared','') !~ '^\d+$'
       or (item->>'totalHoursDeclared')::integer <= 0 then
     -- Decisão do Virgilio (2026-12-27): campo obrigatório vazio
     -- não bloqueia o registro — a linha entra na staging como
     -- pendência rotulada. 28 dos 45 cursos da UNITOP estão assim.
     v_outcome := 'pendencia'; v_reason := 'ch_declarada_ausente';
    elsif nullif(btrim(coalesce(item->>'modality','')),'') is null then
     v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
     v_evidence := jsonb_build_object('field','modality');
    elsif coalesce(item->>'referenceSemester','') !~ '^\d{4}/[12]$' then
     v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
     v_evidence := jsonb_build_object('field','referenceSemester');
    else v_outcome := 'promovido'; end if;
   end if;

  elsif v_set = 'alunos' then
   v_key := nullif(btrim(coalesce(item->>'enrollment','')),'');
   if v_key is null or nullif(btrim(coalesce(item->>'name','')),'') is null then
    v_key := coalesce(v_key, 'LINHA:' || v_idx);
    v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    v_outcome := 'staging';
    v_evidence := jsonb_build_object('courseResolved', v_course is not null);
   end if;

  elsif v_set = 'historicos' then
   if nullif(btrim(coalesce(item->>'enrollment','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineCode','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineName','')),'') is null
      or coalesce(item->>'semester','') !~ '^\d{4}/[12]$'
      or coalesce(item->>'hours','') !~ '^\d+$'
      or nullif(btrim(coalesce(item->>'situation','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_key := btrim(item->>'enrollment') || '|' || upper(btrim(item->>'disciplineCode'))
             || '|' || (item->>'semester');
    v_course_name := p_payload->'enrollmentCourses'->>(item->>'enrollment');
    v_course := case when v_course_name is null then null
                     else vertice_private.planilha_ies_resolve_course(
                            p_institution, '', v_course_name) end;
    v_outcome := 'staging';
    if v_course is null then
     v_evidence := jsonb_build_object('matchReason','curso_nao_resolvido');
    else
     -- Casamento calculado como evidência (a promoção é fatia
     -- futura): código exato único nas matrizes publicadas do curso;
     -- senão, nome sem espaços único; divergente fica registrado.
     select count(*) into v_cand
       from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
      where m.institution_id = p_institution and m.course_id = v_course
        and m.status = 'published' and upper(btrim(k.code)) = upper(btrim(item->>'disciplineCode'));
     if v_cand = 1 then
      select k.id into v_comp
        from vertice_private.vertice_curricular_components k
        join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
       where m.institution_id = p_institution and m.course_id = v_course
         and m.status = 'published' and upper(btrim(k.code)) = upper(btrim(item->>'disciplineCode'));
      v_evidence := jsonb_build_object('rule','codigo_exato','componentId', v_comp, 'candidates', 1);
     else
      select count(*) into v_cand
        from vertice_private.vertice_curricular_components k
        join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
       where m.institution_id = p_institution and m.course_id = v_course
         and m.status = 'published'
         and vertice_private.vertice_norm_key(k.name)
             = vertice_private.vertice_norm_key(item->>'disciplineName');
      if v_cand = 1 then
       select k.id into v_comp
         from vertice_private.vertice_curricular_components k
         join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
        where m.institution_id = p_institution and m.course_id = v_course
          and m.status = 'published'
          and vertice_private.vertice_norm_key(k.name)
              = vertice_private.vertice_norm_key(item->>'disciplineName');
       v_evidence := jsonb_build_object('rule','nome','componentId', v_comp, 'candidates', 1);
      else
       v_evidence := jsonb_build_object('matchReason',
         case when v_cand = 0 then 'sem_componente' else 'ambiguo' end,
         'candidates', v_cand);
      end if;
     end if;
    end if;
   end if;

  elsif v_set = 'matrizes' then
   -- Identidade do componente: curso + grade + código; sem ela a
   -- linha não forma registro (campo_obrigatorio, como antes). Nome,
   -- CH e período são obrigatórios cuja falta vira pendência
   -- rotulada, não bloqueio (decisão do Virgilio, 2026-12-27);
   -- período vazio só é admitido em optativa, com rótulo próprio
   -- (periodo_ausente_optativa, ao fim do ramo).
   if nullif(btrim(coalesce(item->>'courseName','')),'') is null
      or nullif(btrim(coalesce(item->>'grade','')),'') is null
      or nullif(btrim(coalesce(item->>'code','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_gkey := vertice_private.vertice_norm_key(item->>'courseName')
              || '|' || lower(btrim(item->>'grade'));
    v_key := v_gkey || '|' || upper(btrim(item->>'code'));
    if nullif(btrim(coalesce(item->>'name','')),'') is null
       or coalesce(item->>'hours','') !~ '^\d+$'
       or (coalesce(item->>'period','') ~ '^\d+$'
           and (item->>'period')::integer not between 1 and 12)
       or (nullif(btrim(coalesce(item->>'period','')),'') is null
           and lower(btrim(coalesce(item->>'kind',''))) <> 'optativa') then
     v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    else
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    if v_course is null then
     v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    else
     select value into v_decl
       from jsonb_array_elements(coalesce(p_payload->'courseDeclarations','[]'::jsonb))
      where vertice_private.vertice_norm_name(value->>'courseName')
            = vertice_private.vertice_norm_name(item->>'courseName')
        and (nullif(btrim(coalesce(value->>'grade','')),'') is null
             or vertice_private.vertice_norm_name(value->>'grade')
                = vertice_private.vertice_norm_name(item->>'grade'))
      limit 1;
     select * into v_matrix
       from vertice_private.vertice_curricular_matrices m
      where m.institution_id = p_institution and m.course_id = v_course
        and lower(btrim(m.label)) = lower(btrim(item->>'grade'))
      order by m.version desc limit 1;
     if found and v_matrix.status = 'published' then
      v_outcome := 'pendencia'; v_reason := 'matriz_publicada';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', v_matrix.id);
     elsif found and v_matrix.status = 'draft'
           and not (v_matrix.source_kind = 'manual'
                    and coalesce(v_matrix.source_filename,'') like 'planilha_ies:%') then
      v_outcome := 'pendencia'; v_reason := 'rascunho_outra_origem';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', v_matrix.id);
     elsif found and v_matrix.status = 'draft' then
      -- Rascunho deste importador: a reimportação substitui os
      -- componentes na mesma versão.
      v_outcome := 'promovido';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', v_matrix.id,
        'replaced', true, 'version', v_matrix.version,
        'totalHoursDeclared', nullif(v_decl->>'totalHoursDeclared','')::integer);
     else
      select coalesce(max(m.version),0) + 1 into v_version
        from vertice_private.vertice_curricular_matrices m
       where m.institution_id = p_institution and m.course_id = v_course
         and lower(btrim(m.label)) = lower(btrim(item->>'grade'))
         and lower(btrim(m.shift)) = lower(btrim(coalesce(v_decl->>'shift','')))
         and lower(btrim(m.modality)) = lower(btrim(coalesce(v_decl->>'modality','')))
         and coalesce(m.valid_from_semester,'')
             = coalesce(nullif(v_decl->>'referenceSemester',''),'');
      v_outcome := 'promovido';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'version', v_version,
        'totalHoursDeclared', nullif(v_decl->>'totalHoursDeclared','')::integer,
        'shift', coalesce(v_decl->>'shift',''), 'modality', coalesce(v_decl->>'modality',''),
        'referenceSemester', nullif(v_decl->>'referenceSemester',''));
     end if;
    end if;
    end if;
    -- Optativa sem período na grade: entra, rotulada — não é
    -- promovida até a pendência ser resolvida.
    if v_outcome = 'promovido'
       and nullif(btrim(coalesce(item->>'period','')),'') is null then
     v_outcome := 'pendencia'; v_reason := 'periodo_ausente_optativa';
    end if;
   end if;

  elsif v_set = 'professores' then
   if nullif(btrim(coalesce(item->>'name','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
    v_evidence := jsonb_build_object('field','name');
   else
    v_key := 'NOME:' || vertice_private.vertice_norm_key(item->>'name');
    v_outcome := 'promovido';
    v_evidence := jsonb_build_object('code', nullif(btrim(coalesce(item->>'code','')),''));
   end if;

  elsif v_set = 'alocacoes' then
   if nullif(btrim(coalesce(item->>'courseName','')),'') is null
      or coalesce(item->>'semester','') !~ '^\d{4}/[12]$'
      or nullif(btrim(coalesce(item->>'disciplineCode','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineName','')),'') is null
      or nullif(btrim(coalesce(item->>'teacherName','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    if v_course is null then
     v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
    else
     v_key := 'PIES-' || substr(encode(sha256(convert_to(
       p_institution::text || '|' || v_course::text || '|' || (item->>'semester')
       || '|' || coalesce(item->>'period','') || '|' || upper(coalesce(item->>'classCode',''))
       || '|' || upper(btrim(item->>'disciplineCode'))
       || '|' || vertice_private.vertice_norm_key(item->>'disciplineName')
       || '|' || vertice_private.vertice_norm_key(item->>'teacherName'), 'UTF8')), 'hex'), 1, 32);
     v_outcome := 'promovido';
     v_evidence := jsonb_build_object('allocationCode', v_key,
       'groupKey', v_course::text || '|' || (item->>'semester'));
    end if;
   end if;

  elsif v_set = 'frequencia' then
   if nullif(btrim(coalesce(item->>'enrollment','')),'') is null
      or nullif(btrim(coalesce(item->>'courseName','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineCode','')),'') is null
      or coalesce(item->>'semester','') !~ '^\d{4}/[12]$'
      or coalesce(item->>'absences','') !~ '^\d+$' then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    v_gkey := coalesce(v_course::text, 'CURSO:' || vertice_private.vertice_norm_key(item->>'courseName'))
              || '|' || (item->>'semester') || '|' || upper(btrim(item->>'disciplineCode'))
              || '|' || upper(coalesce(item->>'classCode',''))
              || '|' || vertice_private.vertice_norm_key(coalesce(item->>'teacherName',''));
    v_key := btrim(item->>'enrollment') || '|' || v_gkey;
    -- Nome do aluno (o destino exige): arquivo → staging de alunos
    -- → históricos → frequências já importadas.
    v_student := nullif(btrim(coalesce(
      p_payload->'studentNames'->>(item->>'enrollment'), '')), '');
    if v_student is null then
     select r.payload->>'name' into v_student
       from vertice_private.vertice_planilha_ies_rows r
      where r.institution_id = p_institution and r.set_key = 'alunos'
        and r.row_key = btrim(item->>'enrollment') limit 1;
    end if;
    if v_student is null then
     select t.student_name into v_student
       from vertice_private.vertice_student_transcripts t
      where t.institution_id = p_institution
        and t.enrollment = btrim(item->>'enrollment')
      order by t.updated_at desc limit 1;
    end if;
    if v_student is null then
     select e.student_name into v_student
       from vertice_private.vertice_student_attendance_entries e
       join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
      where i.institution_id = p_institution
        and e.enrollment = btrim(item->>'enrollment') limit 1;
    end if;
    if v_course is null then
     v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    elsif v_student is null then
     v_outcome := 'pendencia'; v_reason := 'sem_nome_aluno';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    else
     v_outcome := 'promovido';
     v_evidence := jsonb_build_object('groupKey', v_gkey, 'studentName', v_student);
    end if;
   end if;
  end if;

  -- Chave repetida dentro do próprio arquivo: a primeira fica com
  -- o seu desfecho, as demais viram pendência rotulada (decisão do
  -- Virgilio, 2026-12-27: duplicidade não bloqueia nem une em
  -- silêncio — em professores, a promoção da duplicada não acontece,
  -- então nenhum cadastro é fundido sem decisão humana).
  if v_key is not null and v_key = any(v_seen) and v_outcome <> 'pendencia' then
   v_outcome := 'pendencia';
   v_reason := case v_set
     when 'matrizes' then 'codigo_repetido_na_grade'
     when 'professores' then 'nome_duplicado_cadastro'
     else 'chave_repetida' end;
  end if;
  if v_key is not null then v_seen := v_seen || v_key; end if;

  v_outcomes := v_outcomes || jsonb_build_array(jsonb_build_object(
   'key', v_key, 'outcome', v_outcome, 'reason', v_reason,
   'courseId', v_course, 'evidence', v_evidence, 'rowIndex', v_idx - 1));
 end loop;

 return jsonb_build_object(
  'set', v_set,
  'rows', jsonb_array_length(v_rows),
  'promovido', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'promovido'),
  'staging', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'staging'),
  'pendencia', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'pendencia'),
  'outcomes', v_outcomes,
  'issues', '[]'::jsonb);
end $$;

revoke all on function vertice_private.planilha_ies_plan(uuid, jsonb) from public, anon, authenticated;
revoke all on function vertice_private.planilha_ies_resolve_course(uuid, text, text) from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
