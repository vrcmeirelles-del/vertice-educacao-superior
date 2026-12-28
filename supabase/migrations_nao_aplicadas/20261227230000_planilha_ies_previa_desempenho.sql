-- Corretiva 20261227230000 — Importação de planilha IES:
-- desempenho do plano de importação (timeout da prévia).
--
-- Verificado em produção em 2026-12-27: com o arquivo real da
-- UNITOP, as prévias de Alunos (3.361 linhas), Históricos
-- (87.222) e Matrizes (2.515) morriam com "canceling statement
-- due to statement timeout", enquanto os conjuntos pequenos
-- falhavam rápido no erro de ambiguidade (corrigido na
-- 20261227220000). Causas, todas no plano
-- vertice_private.planilha_ies_plan (a RPC só chama o plano):
--
-- 1. Resolução de curso POR LINHA: planilha_ies_resolve_course
--    faz até 3 varreduras com vertice_norm_name sobre os cursos
--    da instituição a cada chamada — em Históricos, uma chamada
--    por linha (87 mil). O desfecho da função depende só do
--    código aparado e do nome normalizado: a resolução passa a
--    ser calculada UMA vez por chave distinta do lote.
-- 2. Casamento de componentes POR LINHA (Históricos): duas
--    consultas com count/array_agg sobre os componentes das
--    matrizes publicadas do curso a cada linha. Passa a um
--    agregado único por (curso, código) e (curso, nome
--    normalizado) sobre os cursos do lote, com as mesmas
--    contagens e o mesmo primeiro candidato.
-- 3. Matrizes: declaração do curso, matriz vigente e próxima
--    versão eram consultados por linha; passam a ser resolvidos
--    uma vez por grupo (curso + grade), com as consultas
--    originais intactas — inclusive a próxima versão, que o
--    corpo por linha calculava também para matriz encontrada
--    fora de published/draft.
-- 4. Frequência: a cadeia de nomes do aluno (staging de alunos,
--    históricos, frequências importadas) era consultada por
--    linha; passa a mapas por matrícula distinta do lote (na
--    staging, a linha mais recente, como no corpo original).
-- 5. Acúmulo quadrático: os outcomes eram montados com
--    v_outcomes := v_outcomes || jsonb_build_object(...) — o
--    jsonb inteiro é copiado a cada linha — e a duplicidade
--    usava v_key = any(v_seen), varredura linear por linha.
--    Passa a array jsonb[] com append e a um passe final em
--    conjunto (row_number sobre a chave) que aplica a regra da
--    duplicidade e conta os desfechos na mesma varredura.
--
-- O laço por linha continua existindo, mas só lê os mapas —
-- nenhuma consulta SQL por linha. Os desfechos, motivos e
-- evidências são idênticos aos do corpo anterior (conferidos
-- ramo a ramo); a regra da duplicidade é a mesma (1ª ocorrência
-- mantém o desfecho; seguintes viram a pendência rotulada do
-- conjunto), agora aplicada no passe final.
--
-- statement_timeout: mesmo em conjunto, o volume de Históricos
-- (87 mil linhas) pede folga sobre o limite da sessão do
-- PostgREST/Supabase. O plano declara set statement_timeout =
-- '120s' na própria assinatura e a RPC recebe o mesmo ajuste
-- via alter function (sem recriar o corpo, para o diff da
-- corretiva anterior ficar intacto) — o laço de staging da RPC
-- segue por linha (auditado na 20261227220000) e fica coberto
-- pelo teto da função. É folga sobre a otimização, não
-- substituto dela.
--
-- Aplicar DEPOIS da 20261227220000 (que já deve estar aplicada).
-- Requer as migrações 20261227120000, 20261227200000 e
-- 20261227210000 aplicadas.

begin;

create or replace function vertice_private.planilha_ies_plan(
 p_institution uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='120s' as $$
declare
 v_set text := p_payload->>'set';
 v_rows jsonb := coalesce(p_payload->'rows','[]'::jsonb);
 item jsonb; v_idx integer := 0;
 v_out_arr jsonb[] := '{}';
 v_course_map jsonb := '{}'::jsonb;
 v_comp_code jsonb := '{}'::jsonb;
 v_comp_name jsonb := '{}'::jsonb;
 v_group_map jsonb := '{}'::jsonb;
 v_grp jsonb; grec record;
 v_student_staging jsonb := '{}'::jsonb;
 v_student_transcripts jsonb := '{}'::jsonb;
 v_student_attendance jsonb := '{}'::jsonb;
 v_final jsonb;
 v_n_promovido bigint; v_n_staging bigint; v_n_pendencia bigint;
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

 -- ===== Pré-cômputo em conjunto (corretiva 20261227230000) =====
 -- Tudo o que o laço por linha consultava repetidamente passa a
 -- ser resolvido UMA vez por chave distinta do lote, em mapas
 -- jsonb: (1) a resolução de curso — o desfecho de
 -- planilha_ies_resolve_course depende só do código aparado e do
 -- nome normalizado, então a memoização por essa chave é exata;
 -- (2) históricos: os candidatos do casamento (por código e por
 -- nome) agregados por (curso, chave) sobre as matrizes publicadas
 -- dos cursos do lote — as mesmas contagens que o laço fazia linha
 -- a linha; (3) matrizes: declaração, matriz vigente e próxima
 -- versão por grupo (curso + grade), com as consultas originais
 -- intactas; (4) frequência: a cadeia de nomes do aluno (staging
 -- de alunos, históricos, frequências importadas) por matrícula.
 if v_set = 'cursos' then
  for grec in
   select d.bcode, d.nname, d.raw_name
     from (select distinct on (btrim(coalesce(item->>'code','')),
                    vertice_private.vertice_norm_name(coalesce(item->>'name','')))
                  btrim(coalesce(item->>'code','')) as bcode,
                  vertice_private.vertice_norm_name(coalesce(item->>'name','')) as nname,
                  item->>'name' as raw_name
             from jsonb_array_elements(v_rows) as t(item)) d
  loop
   v_course_map := v_course_map || jsonb_build_object(
     grec.bcode || '|' || grec.nname,
     vertice_private.planilha_ies_resolve_course(
       p_institution, grec.bcode, grec.raw_name));
  end loop;
 elsif v_set = 'historicos' then
  for grec in
   select d.nname, d.raw_name
     from (select distinct on (vertice_private.vertice_norm_name(nm))
                  vertice_private.vertice_norm_name(nm) as nname, nm as raw_name
             from (select p_payload->'enrollmentCourses'->>(item->>'enrollment') as nm
                     from jsonb_array_elements(v_rows) as t(item)) s
            where nm is not null) d
  loop
   v_course_map := v_course_map || jsonb_build_object(
     '|' || grec.nname,
     vertice_private.planilha_ies_resolve_course(
       p_institution, '', grec.raw_name));
  end loop;
 elsif v_set in ('alunos','matrizes','alocacoes','frequencia') then
  for grec in
   select d.nname, d.raw_name
     from (select distinct on (vertice_private.vertice_norm_name(coalesce(item->>'courseName','')))
                  vertice_private.vertice_norm_name(coalesce(item->>'courseName','')) as nname,
                  item->>'courseName' as raw_name
             from jsonb_array_elements(v_rows) as t(item)) d
  loop
   v_course_map := v_course_map || jsonb_build_object(
     '|' || grec.nname,
     vertice_private.planilha_ies_resolve_course(
       p_institution, '', grec.raw_name));
  end loop;
 end if;

 if v_set = 'historicos' then
  select coalesce(jsonb_object_agg(s.ckey,
           jsonb_build_object('cand', s.cand, 'comp', s.comp)), '{}'::jsonb)
    into v_comp_code
    from (select m.course_id::text || '|' || upper(btrim(k.code)) as ckey,
                 count(*)::integer as cand,
                 (array_agg(k.id))[1]::text as comp
            from vertice_private.vertice_curricular_components k
            join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
           where m.institution_id = p_institution and m.status = 'published'
             and m.course_id in (select je.value::uuid
                                   from jsonb_each_text(v_course_map) je
                                  where je.value is not null)
           group by m.course_id, upper(btrim(k.code))) s;
  select coalesce(jsonb_object_agg(s.nkey,
           jsonb_build_object('cand', s.cand, 'comp', s.comp)), '{}'::jsonb)
    into v_comp_name
    from (select m.course_id::text || '|' || vertice_private.vertice_norm_key(k.name) as nkey,
                 count(*)::integer as cand,
                 (array_agg(k.id))[1]::text as comp
            from vertice_private.vertice_curricular_components k
            join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
           where m.institution_id = p_institution and m.status = 'published'
             and m.course_id in (select je.value::uuid
                                   from jsonb_each_text(v_course_map) je
                                  where je.value is not null)
           group by m.course_id, vertice_private.vertice_norm_key(k.name)) s;
 end if;

 if v_set = 'matrizes' then
  for grec in
   select d.gkey, d.raw_course, d.raw_grade
     from (select distinct on (vertice_private.vertice_norm_key(item->>'courseName'),
                    lower(btrim(item->>'grade')))
                  vertice_private.vertice_norm_key(item->>'courseName')
                    || '|' || lower(btrim(item->>'grade')) as gkey,
                  item->>'courseName' as raw_course,
                  item->>'grade' as raw_grade
             from jsonb_array_elements(v_rows) as t(item)
            where nullif(btrim(coalesce(item->>'courseName','')),'') is not null
              and nullif(btrim(coalesce(item->>'grade','')),'') is not null) d
  loop
   select value into v_decl
     from jsonb_array_elements(coalesce(p_payload->'courseDeclarations','[]'::jsonb))
    where vertice_private.vertice_norm_name(value->>'courseName')
          = vertice_private.vertice_norm_name(grec.raw_course)
      and (nullif(btrim(coalesce(value->>'grade','')),'') is null
           or vertice_private.vertice_norm_name(value->>'grade')
              = vertice_private.vertice_norm_name(grec.raw_grade))
    limit 1;
   v_course := (v_course_map->>('|' || vertice_private.vertice_norm_name(
     coalesce(grec.raw_course,''))))::uuid;
   select coalesce(max(m.version),0) + 1 into v_version
     from vertice_private.vertice_curricular_matrices m
    where v_course is not null
      and m.institution_id = p_institution and m.course_id = v_course
      and lower(btrim(m.label)) = lower(btrim(grec.raw_grade))
      and lower(btrim(m.shift)) = lower(btrim(coalesce(v_decl->>'shift','')))
      and lower(btrim(m.modality)) = lower(btrim(coalesce(v_decl->>'modality','')))
      and coalesce(m.valid_from_semester,'')
          = coalesce(nullif(v_decl->>'referenceSemester',''),'');
   select * into v_matrix
     from vertice_private.vertice_curricular_matrices m
    where v_course is not null
      and m.institution_id = p_institution and m.course_id = v_course
      and lower(btrim(m.label)) = lower(btrim(grec.raw_grade))
    order by m.version desc limit 1;
   if v_course is null then
    v_group_map := v_group_map || jsonb_build_object(grec.gkey,
      jsonb_build_object('courseId', null, 'decl', v_decl));
   elsif found then
    v_group_map := v_group_map || jsonb_build_object(grec.gkey,
      jsonb_build_object('courseId', v_course, 'decl', v_decl, 'found', true,
        'status', v_matrix.status, 'matrixId', v_matrix.id,
        'matrixVersion', v_matrix.version, 'newVersion', v_version,
        'sourceKind', v_matrix.source_kind,
        'sourceFilename', v_matrix.source_filename));
   else
    v_group_map := v_group_map || jsonb_build_object(grec.gkey,
      jsonb_build_object('courseId', v_course, 'decl', v_decl, 'found', false,
        'newVersion', v_version));
   end if;
  end loop;
 end if;

 if v_set = 'frequencia' then
  select coalesce(jsonb_object_agg(x.row_key, to_jsonb(x.nm)),
           '{}'::jsonb)
    into v_student_staging
    from (select distinct on (r.row_key) r.row_key, r.payload->>'name' as nm
            from vertice_private.vertice_planilha_ies_rows r
           where r.institution_id = p_institution and r.set_key = 'alunos'
             and r.row_key in (select btrim(t.item->>'enrollment')
                                 from jsonb_array_elements(v_rows) as t(item))
           order by r.row_key, r.id desc) x;
  select coalesce(jsonb_object_agg(x.enrollment, to_jsonb(x.student_name)),
           '{}'::jsonb)
    into v_student_transcripts
    from (select distinct on (t.enrollment) t.enrollment, t.student_name
            from vertice_private.vertice_student_transcripts t
           where t.institution_id = p_institution
             and t.enrollment in (select btrim(t2.item->>'enrollment')
                                    from jsonb_array_elements(v_rows) as t2(item))
           order by t.enrollment, t.updated_at desc) x;
  select coalesce(jsonb_object_agg(x.enrollment, to_jsonb(x.student_name)),
           '{}'::jsonb)
    into v_student_attendance
    from (select distinct on (e.enrollment) e.enrollment, e.student_name
            from vertice_private.vertice_student_attendance_entries e
            join vertice_private.vertice_student_attendance_imports i
              on i.id = e.import_id
           where i.institution_id = p_institution
             and e.enrollment in (select btrim(t2.item->>'enrollment')
                                    from jsonb_array_elements(v_rows) as t2(item))) x;
 end if;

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
    v_course := (v_course_map->>(btrim(coalesce(item->>'code','')) || '|'
      || vertice_private.vertice_norm_name(coalesce(item->>'name',''))))::uuid;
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
    v_course := (v_course_map->>('|' || vertice_private.vertice_norm_name(
      coalesce(item->>'courseName',''))))::uuid;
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
                     else (v_course_map->>('|' || vertice_private.vertice_norm_name(
                            v_course_name)))::uuid end;
    v_outcome := 'staging';
    if v_course is null then
     v_evidence := jsonb_build_object('matchReason','curso_nao_resolvido');
    else
     -- Casamento calculado como evidência (a promoção é fatia
     -- futura): código exato único nas matrizes publicadas do curso;
     -- senão, nome sem espaços único; divergente fica registrado.
     v_grp := v_comp_code->(v_course::text || '|'
       || upper(btrim(item->>'disciplineCode')));
     v_cand := coalesce((v_grp->>'cand')::integer, 0);
     if v_cand = 1 then
      v_evidence := jsonb_build_object('rule','codigo_exato',
        'componentId', (v_grp->>'comp')::uuid, 'candidates', 1);
     else
      v_grp := v_comp_name->(v_course::text || '|'
        || vertice_private.vertice_norm_key(item->>'disciplineName'));
      v_cand := coalesce((v_grp->>'cand')::integer, 0);
      if v_cand = 1 then
       v_evidence := jsonb_build_object('rule','nome',
         'componentId', (v_grp->>'comp')::uuid, 'candidates', 1);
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
    v_grp := v_group_map->v_gkey;
    v_course := (v_grp->>'courseId')::uuid;
    if v_course is null then
     v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    else
     v_decl := v_grp->'decl';
     if (v_grp->>'found')::boolean and v_grp->>'status' = 'published' then
      v_outcome := 'pendencia'; v_reason := 'matriz_publicada';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', (v_grp->>'matrixId')::uuid);
     elsif (v_grp->>'found')::boolean and v_grp->>'status' = 'draft'
           and not (v_grp->>'sourceKind' = 'manual'
                    and coalesce(v_grp->>'sourceFilename','') like 'planilha_ies:%') then
      v_outcome := 'pendencia'; v_reason := 'rascunho_outra_origem';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', (v_grp->>'matrixId')::uuid);
     elsif (v_grp->>'found')::boolean and v_grp->>'status' = 'draft' then
      -- Rascunho deste importador: a reimportação substitui os
      -- componentes na mesma versão.
      v_outcome := 'promovido';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', (v_grp->>'matrixId')::uuid,
        'replaced', true, 'version', (v_grp->>'matrixVersion')::integer,
        'totalHoursDeclared', (case when coalesce(v_decl->>'totalHoursDeclared','') ~ '^\d+$' then (v_decl->>'totalHoursDeclared')::integer end));
     else
      v_outcome := 'promovido';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'version', (v_grp->>'newVersion')::integer,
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
    v_course := (v_course_map->>('|' || vertice_private.vertice_norm_name(
      coalesce(item->>'courseName',''))))::uuid;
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
    v_course := (v_course_map->>('|' || vertice_private.vertice_norm_name(
      coalesce(item->>'courseName',''))))::uuid;
    v_gkey := coalesce(v_course::text, 'CURSO:' || vertice_private.vertice_norm_key(item->>'courseName'))
              || '|' || (item->>'semester') || '|' || upper(btrim(item->>'disciplineCode'))
              || '|' || upper(coalesce(item->>'classCode',''))
              || '|' || vertice_private.vertice_norm_key(coalesce(item->>'teacherName',''));
    v_key := btrim(item->>'enrollment') || '|' || v_gkey;
    -- Nome do aluno (o destino exige): arquivo → staging de alunos
    -- → históricos → frequências já importadas.
    v_student := nullif(btrim(coalesce(
      p_payload->'studentNames'->>(item->>'enrollment'), '')), '');
    if v_student is null and (v_student_staging ? btrim(item->>'enrollment')) then
     v_student := v_student_staging->>btrim(item->>'enrollment');
    end if;
    if v_student is null and (v_student_transcripts ? btrim(item->>'enrollment')) then
     v_student := v_student_transcripts->>btrim(item->>'enrollment');
    end if;
    if v_student is null and (v_student_attendance ? btrim(item->>'enrollment')) then
     v_student := v_student_attendance->>btrim(item->>'enrollment');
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
  -- (A duplicidade é aplicada no passe final, em conjunto — ver
  -- o row_number sobre a chave depois do laço.)

  v_out_arr := v_out_arr || jsonb_build_object(
   'key', v_key, 'outcome', v_outcome, 'reason', v_reason,
   'courseId', v_course, 'evidence', v_evidence, 'rowIndex', v_idx - 1);
 end loop;

 -- Passe final em conjunto: a duplicidade sai do row_number
 -- sobre a chave (a primeira ocorrência fica com o seu desfecho;
 -- as seguintes viram a pendência rotulada do conjunto) e os
 -- contadores saem da mesma varredura que monta os outcomes.
 with collected as (
   select u.obj, u.idx,
          row_number() over (
            partition by coalesce(u.obj->>'key', 'LINHA:' || u.idx)
            order by u.idx) as rn
     from unnest(v_out_arr) with ordinality as u(obj, idx)
 ),
 fin as (
   select case when c.rn > 1 and c.obj->>'outcome' <> 'pendencia'
               then c.obj || jsonb_build_object('outcome', 'pendencia',
                      'reason', case v_set
                        when 'matrizes' then 'codigo_repetido_na_grade'
                        when 'professores' then 'nome_duplicado_cadastro'
                        else 'chave_repetida' end)
               else c.obj end as obj,
          c.idx
     from collected c
 )
 select coalesce(jsonb_agg(f.obj order by f.idx), '[]'::jsonb),
        count(*) filter (where f.obj->>'outcome' = 'promovido'),
        count(*) filter (where f.obj->>'outcome' = 'staging'),
        count(*) filter (where f.obj->>'outcome' = 'pendencia')
   into v_final, v_n_promovido, v_n_staging, v_n_pendencia
   from fin f;

 return jsonb_build_object(
  'set', v_set,
  'rows', jsonb_array_length(v_rows),
  'promovido', v_n_promovido,
  'staging', v_n_staging,
  'pendencia', v_n_pendencia,
  'outcomes', v_final,
  'issues', '[]'::jsonb);
end $$;

revoke all on function vertice_private.planilha_ies_plan(uuid, jsonb) from public;

alter function public.vertice_planilha_ies(uuid, uuid, text, jsonb)
  set statement_timeout = '120s';

notify pgrst, 'reload schema';

commit;
