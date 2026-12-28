-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice) — o usuário
-- aplica à mão, como nas demais migrações deste módulo. CORREÇÃO DO
-- IMPORTADOR DE PLANILHAS IES (PRs #413/#414/#415): auditoria exaustiva
-- das funções vivas e correção da referência ambígua "o" na RPC.
-- As migrações anteriores NÃO são alteradas.
--
-- ERRO EM PRODUÇÃO (2026-12-27 22:07, print do Virgilio, já com o
-- #415 mergeado e a 20261227210000 aplicada): a leitura do arquivo
-- funciona (Cursos 45, Alunos 3.361, ...), mas a PRÉVIA devolve
-- exatamente: column reference "o" is ambiguous (SQLSTATE 42702).
--
-- CAUSA-RAIZ: public.vertice_planilha_ies DECLARA a variável
-- `o jsonb` (laço de promoção/staging) e, na mesma função, 16
-- consultas usam `jsonb_array_elements(v_outcomes) as t(o)`,
-- referenciando a coluna `o` do SRF. Com o padrão do PL/pgSQL
-- (variable_conflict = error), o identificador `o` é as duas coisas —
-- variável e coluna — e TODA referência a ele nessas consultas é
-- ambígua. A primeira a executar é a checagem de escopo
-- (coordenador/NDE), que roda em import_preview e import_apply para
-- QUALQUER perfil (a condição do IF é planejada/avaliada inteira):
-- por isso a prévia do Master caiu nela assim que o plano passou a
-- completar (antes, o erro de min(uuid) dentro do plano a mascarava;
-- e o list_imports, que não passa por ali, funcionava desde o #414).
-- As demais 15 ocorrências explodiriam em sequência no apply:
-- promoções de matrizes, alocações e frequência e os contadores da
-- staging. É a mesma classe do record "r" do #414 (identificador
-- homônimo de variável), agora no outro sentido: variável homônima
-- da COLUNA de alias.
--
-- CORREÇÃO: nas 16 consultas da RPC, o alias do SRF vira `t(oc)` e as
-- referências viram `oc->>...` (e `r.oc` nos laços que leem a coluna
-- pelo record). NENHUMA outra linha da RPC muda. Os dois laços
-- `for o in select value from jsonb_array_elements(v_outcomes)` NÃO
-- mudam: neles `o` é a própria variável do laço e a consulta não
-- nomeia coluna `o`. No plano (planilha_ies_plan), `as t(o)` é
-- SEGURO e não muda: a função não declara variável `o`.
--
-- ENDURECIMENTO (mesma família, mudança zero para entradas válidas):
-- três casts de texto para integer no plano passam a ser protegidos
-- por CASE com a regex primeiro (a ordem de avaliação de AND/OR não
-- é garantida pelo planejador; CASE é): o cast de totalHoursDeclared
-- no ramo de cursos e os dois casts de totalHoursDeclared vindos de
-- courseDeclarations no ramo de matrizes. Com payload fora do
-- contrato (texto não numérico), o desfecho vira a pendência
-- desenhada (ch_declarada_ausente / CH nula na evidência), nunca um
-- erro de cast no meio da prévia.
--
-- AUDITORIA (função × classe, detalhe no corpo do PR):
-- (a) min/max sobre uuid: nenhuma ocorrência restante (resolve_course
--     e o casamento por nome do plano foram corrigidos no #415;
--     max(version) e max(aulas) são integer);
-- (b) record sem atribuição: nenhuma (r/g são variáveis de laço FOR;
--     v_matrix é lido sob `if found`);
-- (c) coluna ambígua: as 16 ocorrências acima, todas na RPC; plano e
--     resolve_course limpos (variáveis com prefixo v_/p_, aliases
--     sempre qualificados e sem homônimos);
-- (d) SELECT INTO sem STRICT: todos os usos são guardados por
--     contagem prévia = 1, por `if found` ou por leitura nulo-segura
--     (v_decl, v_old, v_student, v_first, agregados);
-- (e) RETURN QUERY/NEXT: inexistente nas três funções (retornos
--     escalares jsonb/uuid).
--
-- PÓS-CHECAGEM (depois de aplicar, na própria sessão): a prévia de
-- Cursos do arquivo real deve responder com os contadores, sem erro;
-- equivalente por SQL, com uma instituição real:
--   select public.vertice_planilha_ies('<instituicao>', null,
--     'import_preview', '{"set":"cursos","rows":[
--       {"name":"DIREITO","code":"46","modality":"Presencial",
--        "totalHoursDeclared":4200,"referenceSemester":"2026/2"}
--     ]}'::jsonb);
--   deve devolver o JSON do plano, sem "column reference \"o\"".
-- =====================================================================
begin;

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
    elsif not (case when coalesce(item->>'totalHoursDeclared','') ~ '^\d+$'
                    then (item->>'totalHoursDeclared')::integer > 0
                    else false end) then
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
       or (case when coalesce(item->>'period','') ~ '^\d+$'
                then (item->>'period')::integer not between 1 and 12
                else false end)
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
        'totalHoursDeclared', (case when coalesce(v_decl->>'totalHoursDeclared','') ~ '^\d+$' then (v_decl->>'totalHoursDeclared')::integer end));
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
        'totalHoursDeclared', (case when coalesce(v_decl->>'totalHoursDeclared','') ~ '^\d+$' then (v_decl->>'totalHoursDeclared')::integer end),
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

create or replace function public.vertice_planilha_ies(
 p_institution uuid, p_course uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); v_role text;
 v_write constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','coordenador','nde'];
 v_read constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa','coordenador','nde'];
 v_course uuid;
 v_set text := p_payload->>'set';
 v_plan jsonb; v_outcomes jsonb; v_rows jsonb;
 o jsonb; item jsonb; r record; g record;
 v_teacher uuid; v_matrix_id uuid; v_first jsonb; v_sort integer;
 v_cmap jsonb; v_allocs jsonb; v_teachers jsonb; v_tresult jsonb;
 v_entries jsonb; v_apayload jsonb; v_aplan jsonb; v_import uuid; v_old uuid;
 v_lessons integer; v_semester text;
 v_summary jsonb; v_batch uuid; v_replaced integer;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if p_action not in ('import_preview','import_apply','list_imports') then
  raise exception 'Operação inválida.' using errcode='22023'; end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object' then
  raise exception 'Requisição inválida.' using errcode='22023'; end if;
 if p_action = 'list_imports' and not (v_role = any(v_read)) then
  raise exception 'Seu perfil não acessa as importações de planilhas.' using errcode='42501'; end if;
 if p_action in ('import_preview','import_apply') and not (v_role = any(v_write)) then
  raise exception 'Planilhas do modelo IES são importadas pela gestão, coordenação ou NDE.' using errcode='42501'; end if;
 v_course := coalesce(p_course, nullif(p_payload->>'courseId','')::uuid);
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

 if p_action = 'list_imports' then
  return jsonb_build_object(
   'canWrite', v_role = any(v_write),
   'batches', coalesce((
     select jsonb_agg(x.obj order by x.created_at desc)
       from (select b.created_at,
              jsonb_build_object('id', b.id, 'set', b.set_key,
                'sourceFilename', b.source_filename, 'sourceSha256', b.source_sha256,
                'summary', b.summary, 'createdAt', b.created_at) as obj
               from vertice_private.vertice_planilha_ies_batches b
              where b.institution_id = p_institution
              order by b.created_at desc limit 50) x), '[]'::jsonb),
   'sets', coalesce((
     select jsonb_agg(jsonb_build_object(
       'set', s.set_key, 'rows', s.rows, 'promovido', s.promovido,
       'staging', s.staging, 'pendencia', s.pendencia))
       from (select rw.set_key, count(*) as rows,
              count(*) filter (where rw.outcome = 'promovido') as promovido,
              count(*) filter (where rw.outcome = 'staging') as staging,
              count(*) filter (where rw.outcome = 'pendencia') as pendencia
               from vertice_private.vertice_planilha_ies_rows rw
              where rw.institution_id = p_institution
              group by rw.set_key) s), '[]'::jsonb));
 end if;

 v_plan := vertice_private.planilha_ies_plan(p_institution, p_payload);
 v_outcomes := v_plan->'outcomes';
 v_rows := coalesce(p_payload->'rows','[]'::jsonb);

 -- Escopo: coordenador/NDE só enxergam e aplicam conjuntos cujos
 -- cursos resolvidos estejam no vínculo ativo deles.
 if v_role in ('coordenador','nde') and exists(
   select 1 from jsonb_array_elements(v_outcomes) as t(oc)
    where nullif(oc->>'courseId','') is not null and not exists(
      select 1 from public.vertice_learning_staff_scope s
       where s.user_id = uid and s.institution_id = p_institution
         and s.course_id = (oc->>'courseId')::uuid and s.active)) then
  raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
 end if;

 if p_action = 'import_preview' then
  return jsonb_build_object('canWrite', v_role = any(v_write), 'plan', v_plan);
 end if;

 -- ============================ import_apply ============================
 -- Promoções por conjunto. Cursos, alunos e históricos não têm
 -- destino final nesta fatia: ficam na staging (gravada abaixo).

 if v_set = 'professores' then
  for o in select value from jsonb_array_elements(v_outcomes) loop
   if o->>'outcome' <> 'promovido' then continue; end if;
   item := v_rows->((o->>'rowIndex')::integer);
   insert into vertice_private.vertice_teachers(institution_id, name, name_norm, email, source)
   values (p_institution, btrim(item->>'name'),
           vertice_private.vertice_norm_name(item->>'name'),
           nullif(btrim(coalesce(item->>'email','')),''), 'cadastro')
   on conflict (institution_id, name_norm) do update
     set email = coalesce(excluded.email, vertice_private.vertice_teachers.email),
         updated_at = now()
   returning id into v_teacher;
   if nullif(btrim(coalesce(item->>'code','')),'') is not null then
    insert into vertice_private.vertice_teacher_registrations(teacher_id, eorbit_code, coordination)
    values (v_teacher, btrim(item->>'code'),
            nullif(btrim(coalesce(item->>'coordination','')),''))
    on conflict (teacher_id, eorbit_code) do update
      set coordination = coalesce(excluded.coordination,
                        vertice_private.vertice_teacher_registrations.coordination);
   end if;
  end loop;
 end if;

 if v_set = 'matrizes' then
  for g in select distinct (oc->'evidence'->>'groupKey') as gkey
             from jsonb_array_elements(v_outcomes) as t(oc)
            where oc->>'outcome' = 'promovido' loop
   select oc into v_first
     from jsonb_array_elements(v_outcomes) as t(oc)
    where oc->>'outcome' = 'promovido' and oc->'evidence'->>'groupKey' = g.gkey
    order by (oc->>'rowIndex')::integer limit 1;
   item := v_rows->((v_first->>'rowIndex')::integer);
   v_course := (v_first->>'courseId')::uuid;
   v_matrix_id := nullif(v_first->'evidence'->>'matrixId','')::uuid;
   if v_matrix_id is null then
    insert into vertice_private.vertice_curricular_matrices(
      institution_id, course_id, label, shift, modality, valid_from_semester,
      status, version, total_hours_declared, source_kind, source_filename,
      source_sha256, created_by)
    values (p_institution, v_course, btrim(item->>'grade'),
      coalesce(v_first->'evidence'->>'shift',''),
      coalesce(v_first->'evidence'->>'modality',''),
      nullif(v_first->'evidence'->>'referenceSemester',''),
      'draft', (v_first->'evidence'->>'version')::integer,
      nullif(v_first->'evidence'->>'totalHoursDeclared','')::integer,
      'manual', 'planilha_ies:' || coalesce(p_payload->>'sourceFilename',''),
      nullif(p_payload->>'sourceSha256',''), uid)
    returning id into v_matrix_id;
   else
    -- Rascunho deste importador: componentes substituídos, mesma versão.
    delete from vertice_private.vertice_curricular_components
     where matrix_id = v_matrix_id;
    update vertice_private.vertice_curricular_matrices
       set total_hours_declared = nullif(v_first->'evidence'->>'totalHoursDeclared','')::integer,
           source_filename = 'planilha_ies:' || coalesce(p_payload->>'sourceFilename',''),
           source_sha256 = nullif(p_payload->>'sourceSha256',''),
           updated_at = now()
     where id = v_matrix_id;
   end if;
   v_sort := 0;
   for r in select oc from jsonb_array_elements(v_outcomes) as t(oc)
            where oc->>'outcome' = 'promovido' and oc->'evidence'->>'groupKey' = g.gkey
            order by (oc->>'rowIndex')::integer loop
    item := v_rows->((r.oc->>'rowIndex')::integer);
    v_sort := v_sort + 1;
    insert into vertice_private.vertice_curricular_components(
      matrix_id, code, name, name_norm, period, kind, hours_total, sort_order)
    values (v_matrix_id, upper(btrim(item->>'code')), btrim(item->>'name'),
      vertice_private.vertice_norm_name(item->>'name'),
      (item->>'period')::integer, item->>'kind',
      (item->>'hours')::integer, v_sort);
   end loop;
  end loop;
 end if;

 if v_set = 'alocacoes' then
  for g in select distinct (oc->'evidence'->>'groupKey') as gkey
             from jsonb_array_elements(v_outcomes) as t(oc)
            where oc->>'outcome' = 'promovido' loop
   v_course := split_part(g.gkey,'|',1)::uuid;
   v_semester := split_part(g.gkey,'|',2);
   v_cmap := '{}'::jsonb; v_allocs := '[]'::jsonb;
   for r in select oc from jsonb_array_elements(v_outcomes) as t(oc)
            where oc->>'outcome' = 'promovido' and oc->'evidence'->>'groupKey' = g.gkey loop
    item := v_rows->((r.oc->>'rowIndex')::integer);
    if not (v_cmap ? (item->>'courseName')) then
     v_cmap := v_cmap || jsonb_build_object(item->>'courseName', v_course);
    end if;
    v_allocs := v_allocs || jsonb_build_array(jsonb_build_object(
      'courseName', item->>'courseName',
      'period', nullif(item->>'period',''),
      'classCode', nullif(item->>'classCode',''),
      'disciplineName', item->>'disciplineName',
      'teacherName', item->>'teacherName',
      'allocationCode', r.oc->'evidence'->>'allocationCode',
      'source', 'planilha_ies'));
   end loop;
   v_teachers := coalesce(p_payload->'teachers','[]'::jsonb);
   -- Código de cadastro vindo da própria aba de alocações, para o
   -- docente que não está na aba de professores do arquivo.
   for r in select distinct on (vertice_private.vertice_norm_name(x.item->>'teacherName')) x.item
              from (select v_rows->((oc->>'rowIndex')::integer) as item
                      from jsonb_array_elements(v_outcomes) as t(oc)
                     where oc->>'outcome' = 'promovido'
                       and oc->'evidence'->>'groupKey' = g.gkey) x
             where nullif(btrim(coalesce(x.item->>'teacherCode','')),'') is not null loop
    if not exists(select 1 from jsonb_array_elements(v_teachers) as tt(tv)
                   where vertice_private.vertice_norm_name(tv->>'name')
                       = vertice_private.vertice_norm_name(r.item->>'teacherName')) then
     v_teachers := v_teachers || jsonb_build_array(jsonb_build_object(
       'name', r.item->>'teacherName', 'email', '', 'coordination', '',
       'codes', jsonb_build_array(btrim(r.item->>'teacherCode'))));
    end if;
   end loop;
   -- A promoção reusa o importador do módulo Professor × Turma:
   -- upsert de docentes/códigos, casamento nome+período, pendências
   -- e auditoria são os dele.
   v_tresult := public.vertice_teachers(p_institution, v_course, 'import_confirm',
     jsonb_build_object('semester', v_semester, 'courseMap', v_cmap,
                        'teachers', v_teachers, 'allocations', v_allocs));
   select coalesce(jsonb_agg(case
     when oc->'evidence'->>'groupKey' = g.gkey and oc->>'outcome' = 'promovido'
     then oc || jsonb_build_object('evidence', (oc->'evidence') || jsonb_build_object(
       'teacherOutcome', (select res->>'outcome'
                            from jsonb_array_elements(v_tresult->'plan'->'results') as t(res)
                           where res->>'allocationCode' = oc->'evidence'->>'allocationCode' limit 1),
       'teacherReason', (select res->>'reason'
                            from jsonb_array_elements(v_tresult->'plan'->'results') as t(res)
                           where res->>'allocationCode' = oc->'evidence'->>'allocationCode' limit 1)))
     else oc end order by (oc->>'rowIndex')::integer), '[]'::jsonb)
   into v_outcomes from jsonb_array_elements(v_outcomes) as t(oc);
  end loop;
 end if;

 if v_set = 'frequencia' then
  for g in select distinct (oc->'evidence'->>'groupKey') as gkey
             from jsonb_array_elements(v_outcomes) as t(oc)
            where oc->>'outcome' = 'promovido' loop
   v_entries := '[]'::jsonb; v_first := null; v_course := null;
   for r in select oc from jsonb_array_elements(v_outcomes) as t(oc)
            where oc->>'outcome' = 'promovido' and oc->'evidence'->>'groupKey' = g.gkey loop
    item := v_rows->((r.oc->>'rowIndex')::integer);
    if v_first is null then v_first := item; v_course := (r.oc->>'courseId')::uuid; end if;
    v_entries := v_entries || jsonb_build_array(jsonb_build_object(
      'enrollment', item->>'enrollment',
      'studentName', r.oc->'evidence'->>'studentName',
      'absences', nullif(item->>'absences','')::integer,
      'av1', nullif(item->>'av1','')::numeric,
      'av2', nullif(item->>'av2','')::numeric,
      'ef', nullif(item->>'ef','')::numeric,
      'mf', nullif(item->>'mf','')::numeric,
      'rfGrade', null,
      'situation', coalesce(nullif(item->>'situation',''),'OU'),
      'rawLine', ''));
   end loop;
   select max(nullif((v_rows->((oc->>'rowIndex')::integer))->>'lessonsTotal','')::integer)
     into v_lessons
     from jsonb_array_elements(v_outcomes) as t(oc)
    where oc->>'outcome' = 'promovido' and oc->'evidence'->>'groupKey' = g.gkey;
   v_apayload := jsonb_build_object(
     'semester', v_first->>'semester',
     'disciplineCode', coalesce(v_first->>'disciplineCode',''),
     'disciplineName', coalesce(nullif(v_first->>'disciplineName',''), v_first->>'disciplineCode'),
     'teacherName', coalesce(v_first->>'teacherName',''),
     'classCode', coalesce(v_first->>'classCode',''),
     'lessonsTotal', v_lessons,
     'sourceFilename', p_payload->>'sourceFilename',
     'sourceSha256', p_payload->>'sourceSha256',
     'entries', v_entries);
   v_aplan := vertice_private.attendance_match_plan(p_institution, v_course, v_apayload);
   if jsonb_array_length(v_aplan->'issues') > 0 then
    -- Grupo com problema de leitura no servidor: nada dele grava no
    -- destino; as linhas viram pendência com os problemas na
    -- evidência (a staging guarda a leitura).
    select coalesce(jsonb_agg(case
      when oc->'evidence'->>'groupKey' = g.gkey and oc->>'outcome' = 'promovido'
      then jsonb_build_object('key', oc->>'key', 'outcome', 'pendencia',
             'reason', 'linha_invalida', 'courseId', oc->'courseId',
             'evidence', (oc->'evidence') || jsonb_build_object('issues', v_aplan->'issues'),
             'rowIndex', oc->'rowIndex')
      else oc end order by (oc->>'rowIndex')::integer), '[]'::jsonb)
    into v_outcomes from jsonb_array_elements(v_outcomes) as t(oc);
    continue;
   end if;
   -- Gravação idêntica à do import_confirm de 20261223120000, com
   -- source_kind='planilha_ies' (a chave natural é a mesma: a
   -- reimportação pela planilha ou pelo Resumo final substitui a
   -- leitura anterior daquela disciplina, e a origem gravada é a da
   -- última fonte).
   select i.id into v_old
     from vertice_private.vertice_student_attendance_imports i
    where i.institution_id = p_institution and i.course_id = v_course
      and i.semester = v_aplan->>'semester'
      and i.discipline_key = v_aplan->>'disciplineKey'
      and i.class_key = v_aplan->>'classKey'
      and i.teacher_key = v_aplan->>'teacherKey';
   insert into vertice_private.vertice_student_attendance_imports(
     institution_id, course_id, semester, discipline_code, discipline_name_raw,
     discipline_name_norm, discipline_key, teacher_name_raw, teacher_key,
     class_code, class_key, lessons_total, component_id, match_status,
     match_rule, match_evidence, source_kind, source_filename, source_sha256, created_by)
   values (p_institution, v_course, v_aplan->>'semester',
     v_aplan->>'disciplineCode', v_aplan->>'disciplineName',
     vertice_private.vertice_norm_name(v_aplan->>'disciplineName'),
     v_aplan->>'disciplineKey', v_aplan->>'teacherName', v_aplan->>'teacherKey',
     v_aplan->>'classCode', v_aplan->>'classKey',
     nullif(v_aplan->>'lessonsTotal','')::integer,
     nullif(v_aplan->'match'->>'componentId','')::uuid,
     v_aplan->'match'->>'status', v_aplan->'match'->>'rule',
     v_aplan->'match', 'planilha_ies',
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
     source_kind = excluded.source_kind,
     source_filename = excluded.source_filename,
     source_sha256 = excluded.source_sha256,
     updated_at = now()
   returning id into v_import;
   delete from vertice_private.vertice_student_attendance_entries
    where import_id = v_import;
   for item in select value from jsonb_array_elements(v_entries) loop
    insert into vertice_private.vertice_student_attendance_entries(
      import_id, enrollment, student_name, absences,
      grade_av1, grade_av2, grade_ef, grade_mf, grade_rf, situation, raw_line)
    values (v_import, btrim(item->>'enrollment'), btrim(item->>'studentName'),
      nullif(item->>'absences','')::integer,
      nullif(item->>'av1','')::numeric, nullif(item->>'av2','')::numeric,
      nullif(item->>'ef','')::numeric, nullif(item->>'mf','')::numeric,
      nullif(item->>'rfGrade','')::numeric,
      upper(item->>'situation'), '');
   end loop;
   insert into vertice_private.vertice_student_attendance_audit(
     institution_id, import_id, action, actor_id, details)
   values (p_institution, v_import, 'import', uid,
     jsonb_build_object('semester', v_aplan->>'semester',
       'disciplineKey', v_aplan->>'disciplineKey',
       'students', v_aplan->'students', 'totalAbsences', v_aplan->'totalAbsences',
       'bySituation', v_aplan->'bySituation',
       'sourceSha256', nullif(p_payload->>'sourceSha256',''),
       'origin', 'planilha_ies', 'replaced', v_old is not null));
   if v_aplan->'match'->>'status' = 'automatico' then
    insert into vertice_private.vertice_student_attendance_audit(
      institution_id, import_id, action, actor_id, details)
    values (p_institution, v_import, 'match', uid,
      jsonb_build_object('rule', v_aplan->'match'->>'rule',
        'componentId', v_aplan->'match'->>'componentId',
        'origin','planilha_ies'));
   end if;
   select coalesce(jsonb_agg(case
     when oc->'evidence'->>'groupKey' = g.gkey and oc->>'outcome' = 'promovido'
     then oc || jsonb_build_object('evidence', (oc->'evidence') || jsonb_build_object(
       'importId', v_import, 'matchStatus', v_aplan->'match'->>'status'))
     else oc end order by (oc->>'rowIndex')::integer), '[]'::jsonb)
   into v_outcomes from jsonb_array_elements(v_outcomes) as t(oc);
  end loop;
 end if;

 -- ===================== Staging: lote + leitura atual =====================
 v_summary := jsonb_build_object(
  'rows', jsonb_array_length(v_rows),
  'promovido', (select count(*) from jsonb_array_elements(v_outcomes) as t(oc) where oc->>'outcome' = 'promovido'),
  'staging', (select count(*) from jsonb_array_elements(v_outcomes) as t(oc) where oc->>'outcome' = 'staging'),
  'pendencia', (select count(*) from jsonb_array_elements(v_outcomes) as t(oc) where oc->>'outcome' = 'pendencia'));
 insert into vertice_private.vertice_planilha_ies_batches(
   institution_id, set_key, source_filename, source_sha256, summary, created_by)
 values (p_institution, v_set, nullif(p_payload->>'sourceFilename',''),
         nullif(p_payload->>'sourceSha256',''), v_summary, uid)
 returning id into v_batch;
 select count(*) into v_replaced
   from vertice_private.vertice_planilha_ies_rows
  where institution_id = p_institution and set_key = v_set;
 for o in select value from jsonb_array_elements(v_outcomes) loop
  item := v_rows->((o->>'rowIndex')::integer);
  insert into vertice_private.vertice_planilha_ies_rows(
    institution_id, set_key, row_key, course_id, payload, outcome, reason, evidence, batch_id)
  values (p_institution, v_set, o->>'key', nullif(o->>'courseId','')::uuid, item,
          o->>'outcome', o->>'reason', o->'evidence', v_batch)
  on conflict (institution_id, set_key, row_key) do update
    set course_id = excluded.course_id, payload = excluded.payload,
        outcome = excluded.outcome, reason = excluded.reason,
        evidence = excluded.evidence, batch_id = excluded.batch_id,
        updated_at = now();
 end loop;
 -- Substituição da leitura anterior do conjunto: o que não veio
 -- neste lote sai da staging (o lote e a auditoria guardam a conta).
 delete from vertice_private.vertice_planilha_ies_rows
  where institution_id = p_institution and set_key = v_set and batch_id <> v_batch;
 insert into vertice_private.vertice_planilha_ies_audit(
   institution_id, batch_id, set_key, action, actor_id, details)
 values (p_institution, v_batch, v_set, 'import', uid,
   jsonb_build_object('summary', v_summary,
     'sourceSha256', nullif(p_payload->>'sourceSha256',''),
     'replacedRows', v_replaced));
 return jsonb_build_object(
  'set', v_set, 'rows', jsonb_array_length(v_rows),
  'promovido', v_summary->'promovido', 'staging', v_summary->'staging',
  'pendencia', v_summary->'pendencia',
  'outcomes', v_outcomes, 'issues', '[]'::jsonb,
  'batchId', v_batch, 'replacedRows', v_replaced);
end $$;
revoke all on function vertice_private.planilha_ies_plan(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.vertice_planilha_ies(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.vertice_planilha_ies(uuid, uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
