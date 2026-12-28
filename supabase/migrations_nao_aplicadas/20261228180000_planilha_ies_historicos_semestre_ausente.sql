-- =====================================================================
-- 20261228180000 — Planilha IES: histórico sem semestre cursado
-- entra em staging com a ausência rotulada (semesterMissing)
-- =====================================================================
-- DEFEITO (produção, 2026-12-28 07:46–07:50): a prévia FATIADA de
-- Históricos do arquivo real da UNITOP completou as 44/44 fatias
-- sem timeout, mas acumulou 0 promovidos, 0 em staging e 87.222
-- pendências — 100% das linhas com o motivo campo_obrigatorio
-- ("campo obrigatório vazio ou inválido no arquivo"). Nada foi
-- aplicado.
--
-- CAUSA PROVADA (bancada PostgreSQL 16 local, corpos verbatim da
-- 20261228120000, configurações DEFAULT, payloads gerados pelo
-- código do cliente a partir do arquivo real):
--   * O contrato do fatiamento NÃO diverge: o payload que o
--     cliente emite (linhas planas + `chunk: {session, index,
--     total}`) é o mesmo que a suíte injeta, e a reprodução com a
--     amostra real deu idêntico nos dois caminhos — chamada única
--     0/0/73 campo_obrigatorio, fatiado (soma) 0/0/73; em escala
--     real, 0/0/87.222 nos dois. O fatiamento só tornou o defeito
--     observável: na chamada única a prévia morria de timeout
--     antes de exibir os contadores.
--   * A divergência é da FORMA DAS LINHAS: a suíte sintética traz
--     `semester` preenchido ('2026/1') em 100% das linhas; o
--     arquivo real o traz VAZIO em 87.222/87.222 linhas — por
--     regra do próprio preenchimento (o documento hisd não
--     declara semestre por disciplina e projetar semestre é
--     proibido; a extração registra a regra). O ramo de
--     históricos do plano tratava semestre vazio como
--     campo_obrigatorio e cortava a linha ANTES da resolução do
--     curso e do casamento: o conjunto inteiro virava pendência
--     sem evidência, em qualquer caminho.
--
-- CORREÇÃO (só o ramo de históricos de planilha_ies_plan):
--   * Semestre PRESENTE e malformado: campo_obrigatorio, como
--     hoje (o leitor do cliente já o trata como problema de
--     leitura; a porta do servidor fica como defesa).
--   * Semestre VAZIO: a linha segue o caminho normal — resolução
--     do curso pela matrícula, casamento como evidência, desfecho
--     `staging` — com a ausência ROTULADA na evidência:
--     `semesterMissing: true`. A chave mantém o segmento vazio
--     (matrícula|código|): duas linhas da mesma matrícula+código
--     sem semestre são indistinguíveis e a duplicidade as rotula
--     (chave_repetida), conforme a regra de 2026-12-27 (campo
--     obrigatório vazio vira pendência rotulada; só a chave de
--     identidade bloqueia — e a identidade do histórico é
--     matrícula+disciplina, não o semestre).
--   * A chave passa a coalescer o semestre ('' em vez de null),
--     para a ausência nunca anular a chave.
--
-- NÃO MUDA: nenhum outro conjunto; nenhuma linha de histórico
-- com semestre preenchido (desfechos, motivos, evidências e
-- contadores idênticos); a RPC, as sessões e as chaves vistas
-- do fatiamento; o caminho sem `chunk` além do próprio ramo
-- corrigido, que é compartilhado pelos dois caminhos.
--
-- PÓS-CHECAGEM (depois de aplicar, na mesma sessão):
--   select pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure)
--            ilike '%semesterMissing%';  -- true
--   select pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure)
--            not ilike '%variable_conflict%';  -- true
--
-- Aplicar DEPOIS da 20261228120000. Requer a cadeia da planilha
-- IES (20261227120000 a 20261228120000) aplicada.
-- =====================================================================
begin;

create or replace function vertice_private.planilha_ies_plan(
 p_institution uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_set text := p_payload->>'set';
 v_rows jsonb := coalesce(p_payload->'rows','[]'::jsonb);
 -- Sub-objetos do payload extraídos UMA vez, fora do laço
 -- por linha (corretiva 20261228060000): referenciar
 -- p_payload->'...' por linha re-desempacota o payload
 -- inteiro a cada iteração (medido: 4,7 ms/linha num
 -- payload de ~15 MB -> ~412 s em 87,5 mil linhas). O
 -- objeto extraído é pequeno e a consulta por linha a
 -- ele é busca binária no contêiner: 278 ms no mesmo lote.
 v_enrollment_courses jsonb := coalesce(p_payload->'enrollmentCourses','{}'::jsonb);
 v_student_names jsonb := coalesce(p_payload->'studentNames','{}'::jsonb);
 v_course_declarations jsonb := coalesce(p_payload->'courseDeclarations','[]'::jsonb);
 -- Chaves vistas das fatias anteriores da mesma execução
 -- (fatiamento, 20261228120000): a RPC injeta `_seenKeys` só nas
 -- chamadas com `chunk`, como MAPA jsonb (chave -> true) — a
 -- consulta por linha é busca binária no contêiner. Um vetor
 -- com `= any(...)` seria busca linear por linha sobre até
 -- 87 mil chaves (medido na bancada: a fatia tardia ia a 3,1 s
 -- só por isso). Sem a chave, o mapa é vazio e o passe final é
 -- exatamente o de hoje. Extraído UMA vez na declaração, como
 -- os demais sub-objetos.
 v_seen_map jsonb := coalesce(p_payload->'_seenKeys','{}'::jsonb);
 v_all_keys jsonb;
 v_item jsonb; v_idx integer := 0;
 v_out_arr jsonb[] := '{}';
 -- Modo preview (corretiva 20261227240000): a RPC marca o payload
 -- com _mode='preview' só na import_preview. Os desfechos são
 -- calculados um a um, como no modo completo, mas acumulados em
 -- vetores escalares; no passe final, só as pendências viram
 -- objetos em outcomes (contadores idênticos). A tela só lê os
 -- contadores e a lista de pendências da prévia — o apply segue
 -- no modo completo, sem _mode.
 v_preview boolean := coalesce(p_payload->>'_mode', '') = 'preview';
 v_keys text[] := '{}'; v_outs text[] := '{}'; v_reasons text[] := '{}';
 v_courses uuid[] := '{}'; v_evid jsonb[] := '{}';
 v_course_map jsonb := '{}'::jsonb;
 v_comp_code jsonb := '{}'::jsonb;
 v_comp_name jsonb := '{}'::jsonb;
 v_comp_alloc jsonb := '{}'::jsonb;
 v_cands jsonb := '[]'::jsonb; v_cands_f jsonb := '[]'::jsonb;
 v_period integer; v_period_src text; v_tiebreak boolean;
 v_group_map jsonb := '{}'::jsonb;
 v_grp jsonb; grec record;
 v_student_staging jsonb := '{}'::jsonb;
 v_student_transcripts jsonb := '{}'::jsonb;
 v_student_attendance jsonb := '{}'::jsonb;
 v_final jsonb;
 v_course_ids jsonb;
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
     from (select distinct on (btrim(coalesce(row_item->>'code','')),
                    vertice_private.vertice_norm_name(coalesce(row_item->>'name','')))
                  btrim(coalesce(row_item->>'code','')) as bcode,
                  vertice_private.vertice_norm_name(coalesce(row_item->>'name','')) as nname,
                  row_item->>'name' as raw_name
             from jsonb_array_elements(v_rows) as t(row_item)) d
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
             from (select p_payload->'enrollmentCourses'->>(row_item->>'enrollment') as nm
                     from jsonb_array_elements(v_rows) as t(row_item)) s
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
     from (select distinct on (vertice_private.vertice_norm_name(coalesce(row_item->>'courseName','')))
                  vertice_private.vertice_norm_name(coalesce(row_item->>'courseName','')) as nname,
                  row_item->>'courseName' as raw_name
             from jsonb_array_elements(v_rows) as t(row_item)) d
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

 if v_set = 'alocacoes' then
  -- Candidatos do casamento por nome (decisão do Virgilio,
  -- 2026-12-27): componentes das matrizes PUBLICADAS dos cursos
  -- do lote, agregados por (curso, nome normalizado), cada um
  -- com o seu período — o desempate por período/turma da linha
  -- escolhe entre eles no laço.
  select coalesce(jsonb_object_agg(s.nkey, s.cands), '{}'::jsonb)
    into v_comp_alloc
    from (select m.course_id::text || '|' || vertice_private.vertice_norm_key(k.name) as nkey,
                 jsonb_agg(jsonb_build_object('comp', k.id::text, 'period', k.period)
                           order by k.id) as cands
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
     from (select distinct on (vertice_private.vertice_norm_key(row_item->>'courseName'),
                    lower(btrim(row_item->>'grade')))
                  vertice_private.vertice_norm_key(row_item->>'courseName')
                    || '|' || lower(btrim(row_item->>'grade')) as gkey,
                  row_item->>'courseName' as raw_course,
                  row_item->>'grade' as raw_grade
             from jsonb_array_elements(v_rows) as t(row_item)
            where nullif(btrim(coalesce(row_item->>'courseName','')),'') is not null
              and nullif(btrim(coalesce(row_item->>'grade','')),'') is not null) d
  loop
   select value into v_decl
     from jsonb_array_elements(v_course_declarations)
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
             and r.row_key in (select btrim(t.row_item->>'enrollment')
                                 from jsonb_array_elements(v_rows) as t(row_item))
           order by r.row_key, r.id desc) x;
  select coalesce(jsonb_object_agg(x.enrollment, to_jsonb(x.student_name)),
           '{}'::jsonb)
    into v_student_transcripts
    from (select distinct on (t.enrollment) t.enrollment, t.student_name
            from vertice_private.vertice_student_transcripts t
           where t.institution_id = p_institution
             and t.enrollment in (select btrim(t2.row_item->>'enrollment')
                                    from jsonb_array_elements(v_rows) as t2(row_item))
           order by t.enrollment, t.updated_at desc) x;
  select coalesce(jsonb_object_agg(x.enrollment, to_jsonb(x.student_name)),
           '{}'::jsonb)
    into v_student_attendance
    from (select distinct on (e.enrollment) e.enrollment, e.student_name
            from vertice_private.vertice_student_attendance_entries e
            join vertice_private.vertice_student_attendance_imports i
              on i.id = e.import_id
           where i.institution_id = p_institution
             and e.enrollment in (select btrim(t2.row_item->>'enrollment')
                                    from jsonb_array_elements(v_rows) as t2(row_item))) x;
 end if;

 for v_item in select value from jsonb_array_elements(v_rows) loop
  v_idx := v_idx + 1;
  v_key := null; v_outcome := null; v_reason := null; v_course := null; v_evidence := null;

  if v_set = 'cursos' then
   if nullif(btrim(coalesce(v_item->>'name','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
    v_evidence := jsonb_build_object('field','name');
   else
    v_key := case when nullif(btrim(coalesce(v_item->>'code','')),'') is not null
                  then btrim(v_item->>'code')
                  else 'NOME:' || vertice_private.vertice_norm_key(v_item->>'name') end;
    v_course := (v_course_map->>(btrim(coalesce(v_item->>'code','')) || '|'
      || vertice_private.vertice_norm_name(coalesce(v_item->>'name',''))))::uuid;
    if v_course is null then v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
    elsif not (case when coalesce(v_item->>'totalHoursDeclared','') ~ '^\d+$'
                    then (v_item->>'totalHoursDeclared')::integer > 0
                    else false end) then
     -- Decisão do Virgilio (2026-12-27): campo obrigatório vazio
     -- não bloqueia o registro — a linha entra na staging como
     -- pendência rotulada. 28 dos 45 cursos da UNITOP estão assim.
     v_outcome := 'pendencia'; v_reason := 'ch_declarada_ausente';
    elsif nullif(btrim(coalesce(v_item->>'modality','')),'') is null then
     v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
     v_evidence := jsonb_build_object('field','modality');
    elsif coalesce(v_item->>'referenceSemester','') !~ '^\d{4}/[12]$' then
     v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
     v_evidence := jsonb_build_object('field','referenceSemester');
    else v_outcome := 'promovido'; end if;
   end if;

  elsif v_set = 'alunos' then
   v_key := nullif(btrim(coalesce(v_item->>'enrollment','')),'');
   if v_key is null or nullif(btrim(coalesce(v_item->>'name','')),'') is null then
    v_key := coalesce(v_key, 'LINHA:' || v_idx);
    v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := (v_course_map->>('|' || vertice_private.vertice_norm_name(
      coalesce(v_item->>'courseName',''))))::uuid;
    v_outcome := 'staging';
    v_evidence := jsonb_build_object('courseResolved', v_course is not null);
   end if;

  elsif v_set = 'historicos' then
   -- Semestre cursado: PRESENTE e malformado segue
   -- campo_obrigatorio; VAZIO não bloqueia (corretiva
   -- 20261228180000 — ver o rótulo semesterMissing abaixo).
   if nullif(btrim(coalesce(v_item->>'enrollment','')),'') is null
      or nullif(btrim(coalesce(v_item->>'disciplineCode','')),'') is null
      or nullif(btrim(coalesce(v_item->>'disciplineName','')),'') is null
      or (coalesce(v_item->>'semester','') <> ''
          and coalesce(v_item->>'semester','') !~ '^\d{4}/[12]$')
      or coalesce(v_item->>'hours','') !~ '^\d+$'
      or nullif(btrim(coalesce(v_item->>'situation','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_key := btrim(v_item->>'enrollment') || '|' || upper(btrim(v_item->>'disciplineCode'))
             || '|' || coalesce(v_item->>'semester','');
    v_course_name := v_enrollment_courses->>(v_item->>'enrollment');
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
       || upper(btrim(v_item->>'disciplineCode')));
     v_cand := coalesce((v_grp->>'cand')::integer, 0);
     if v_cand = 1 then
      v_evidence := jsonb_build_object('rule','codigo_exato',
        'componentId', (v_grp->>'comp')::uuid, 'candidates', 1);
     else
      v_grp := v_comp_name->(v_course::text || '|'
        || vertice_private.vertice_norm_key(v_item->>'disciplineName'));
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
    -- Semestre cursado ausente (corretiva 20261228180000): a
    -- linha entra em staging com a ausência ROTULADA na
    -- evidência (semesterMissing). O documento-fonte (hisd)
    -- não declara semestre por disciplina e projetar é
    -- proibido, então no arquivo real da UNITOP a coluna vem
    -- vazia em 100% das 87.222 linhas — tratar a ausência
    -- como campo_obrigatorio rejeitava o conjunto inteiro
    -- antes da resolução do curso e do casamento. A chave
    -- fica com o segmento vazio: duas linhas da mesma
    -- matrícula+código sem semestre são indistinguíveis e a
    -- duplicidade as rotula (chave_repetida), como manda a
    -- regra de 2026-12-27.
    if coalesce(v_item->>'semester','') = '' then
     v_evidence := coalesce(v_evidence, '{}'::jsonb)
                   || jsonb_build_object('semesterMissing', true);
    end if;
   end if;

  elsif v_set = 'matrizes' then
   -- Identidade do componente: curso + grade + código; sem ela a
   -- linha não forma registro (campo_obrigatorio, como antes). Nome,
   -- CH e período são obrigatórios cuja falta vira pendência
   -- rotulada, não bloqueio (decisão do Virgilio, 2026-12-27);
   -- período vazio só é admitido em optativa, com rótulo próprio
   -- (periodo_ausente_optativa, ao fim do ramo).
   if nullif(btrim(coalesce(v_item->>'courseName','')),'') is null
      or nullif(btrim(coalesce(v_item->>'grade','')),'') is null
      or nullif(btrim(coalesce(v_item->>'code','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_gkey := vertice_private.vertice_norm_key(v_item->>'courseName')
              || '|' || lower(btrim(v_item->>'grade'));
    v_key := v_gkey || '|' || upper(btrim(v_item->>'code'));
    if nullif(btrim(coalesce(v_item->>'name','')),'') is null
       or coalesce(v_item->>'hours','') !~ '^\d+$'
       or (case when coalesce(v_item->>'period','') ~ '^\d+$'
                then (v_item->>'period')::integer not between 1 and 12
                else false end)
       or (nullif(btrim(coalesce(v_item->>'period','')),'') is null
           and lower(btrim(coalesce(v_item->>'kind',''))) <> 'optativa') then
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
       and nullif(btrim(coalesce(v_item->>'period','')),'') is null then
     v_outcome := 'pendencia'; v_reason := 'periodo_ausente_optativa';
    end if;
   end if;

  elsif v_set = 'professores' then
   if nullif(btrim(coalesce(v_item->>'name','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
    v_evidence := jsonb_build_object('field','name');
   else
    v_key := 'NOME:' || vertice_private.vertice_norm_key(v_item->>'name');
    v_outcome := 'promovido';
    v_evidence := jsonb_build_object('code', nullif(btrim(coalesce(v_item->>'code','')),''));
   end if;

  elsif v_set = 'alocacoes' then
   if nullif(btrim(coalesce(v_item->>'courseName','')),'') is null
      or coalesce(v_item->>'semester','') !~ '^\d{4}/[12]$'
      or nullif(btrim(coalesce(v_item->>'disciplineName','')),'') is null
      or nullif(btrim(coalesce(v_item->>'teacherName','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := (v_course_map->>('|' || vertice_private.vertice_norm_name(
      coalesce(v_item->>'courseName',''))))::uuid;
    if v_course is null then
     v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
    elsif nullif(btrim(coalesce(v_item->>'disciplineCode','')),'') is not null then
     -- Código preenchido: o caminho de sempre, sem tocar.
     v_key := 'PIES-' || substr(encode(sha256(convert_to(
       p_institution::text || '|' || v_course::text || '|' || (v_item->>'semester')
       || '|' || coalesce(v_item->>'period','') || '|' || upper(coalesce(v_item->>'classCode',''))
       || '|' || upper(btrim(v_item->>'disciplineCode'))
       || '|' || vertice_private.vertice_norm_key(v_item->>'disciplineName')
       || '|' || vertice_private.vertice_norm_key(v_item->>'teacherName'), 'UTF8')), 'hex'), 1, 32);
     v_outcome := 'promovido';
     v_evidence := jsonb_build_object('allocationCode', v_key,
       'groupKey', v_course::text || '|' || (v_item->>'semester'));
    else
     -- Código da disciplina em branco (decisão do Virgilio,
     -- 2026-12-27): casa pelo NOME da disciplina dentro do curso
     -- (matrizes publicadas), exigindo candidato único; o
     -- período da linha — ou, na falta dele, o período embutido
     -- na turma (ex.: DIR-3A2026/02) — desempata antes de
     -- desistir. Sem candidato: sem_casamento_por_nome; empate
     -- final: nome_ambiguo_no_curso. A evidência da promovida
     -- registra o componente casado e a regra (nome,
     -- nome_periodo ou nome_turma).
     v_cands := coalesce(v_comp_alloc->(v_course::text || '|'
       || vertice_private.vertice_norm_key(v_item->>'disciplineName')), '[]'::jsonb);
     v_period := case when coalesce(v_item->>'period','') ~ '^\d+$'
                      then (v_item->>'period')::integer end;
     v_period_src := case when v_period is not null then 'periodo' end;
     if v_period is null then
      v_period := nullif(substring(coalesce(v_item->>'classCode','')
                        from '^[^-]*-([0-9]+)'), '')::integer;
      v_period_src := case when v_period is not null then 'turma' end;
     end if;
     v_tiebreak := false;
     if jsonb_array_length(v_cands) = 0 then
      v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia';
      v_reason := 'sem_casamento_por_nome';
      v_evidence := jsonb_build_object('groupKey',
        v_course::text || '|' || (v_item->>'semester'));
     else
      if jsonb_array_length(v_cands) > 1 and v_period is not null then
       select coalesce(jsonb_agg(c), '[]'::jsonb) into v_cands_f
         from jsonb_array_elements(v_cands) as t(c)
        where (c->>'period')::integer = v_period;
       if jsonb_array_length(v_cands_f) >= 1 then
        v_cands := v_cands_f; v_tiebreak := true;
       end if;
      end if;
      if jsonb_array_length(v_cands) > 1 then
       v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia';
       v_reason := 'nome_ambiguo_no_curso';
       v_evidence := jsonb_build_object('groupKey',
         v_course::text || '|' || (v_item->>'semester'),
         'candidates', jsonb_array_length(v_cands));
      else
       v_key := 'PIES-' || substr(encode(sha256(convert_to(
       p_institution::text || '|' || v_course::text || '|' || (v_item->>'semester')
       || '|' || coalesce(v_item->>'period','') || '|' || upper(coalesce(v_item->>'classCode',''))
       || '|' || upper(btrim(v_item->>'disciplineCode'))
       || '|' || vertice_private.vertice_norm_key(v_item->>'disciplineName')
       || '|' || vertice_private.vertice_norm_key(v_item->>'teacherName'), 'UTF8')), 'hex'), 1, 32);
       v_outcome := 'promovido';
       v_evidence := jsonb_build_object('allocationCode', v_key,
         'groupKey', v_course::text || '|' || (v_item->>'semester'),
         'componentId', (v_cands->0->>'comp')::uuid,
         'rule', case when v_tiebreak
                      then case v_period_src when 'turma' then 'nome_turma'
                                             else 'nome_periodo' end
                      else 'nome' end);
      end if;
     end if;
    end if;
   end if;

  elsif v_set = 'frequencia' then
   if nullif(btrim(coalesce(v_item->>'enrollment','')),'') is null
      or nullif(btrim(coalesce(v_item->>'courseName','')),'') is null
      or nullif(btrim(coalesce(v_item->>'disciplineCode','')),'') is null
      or coalesce(v_item->>'semester','') !~ '^\d{4}/[12]$'
      or coalesce(v_item->>'absences','') !~ '^\d+$' then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := (v_course_map->>('|' || vertice_private.vertice_norm_name(
      coalesce(v_item->>'courseName',''))))::uuid;
    v_gkey := coalesce(v_course::text, 'CURSO:' || vertice_private.vertice_norm_key(v_item->>'courseName'))
              || '|' || (v_item->>'semester') || '|' || upper(btrim(v_item->>'disciplineCode'))
              || '|' || upper(coalesce(v_item->>'classCode',''))
              || '|' || vertice_private.vertice_norm_key(coalesce(v_item->>'teacherName',''));
    v_key := btrim(v_item->>'enrollment') || '|' || v_gkey;
    -- Nome do aluno (o destino exige): arquivo → staging de alunos
    -- → históricos → frequências já importadas.
    v_student := nullif(btrim(coalesce(
      v_student_names->>(v_item->>'enrollment'), '')), '');
    if v_student is null and (v_student_staging ? btrim(v_item->>'enrollment')) then
     v_student := v_student_staging->>btrim(v_item->>'enrollment');
    end if;
    if v_student is null and (v_student_transcripts ? btrim(v_item->>'enrollment')) then
     v_student := v_student_transcripts->>btrim(v_item->>'enrollment');
    end if;
    if v_student is null and (v_student_attendance ? btrim(v_item->>'enrollment')) then
     v_student := v_student_attendance->>btrim(v_item->>'enrollment');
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
  -- o row_number sobre a chave depois do laço. No modo fatiado,
  -- o passe final também converte quem cuja chave veio em
  -- `_seenKeys`: a duplicidade vale para o arquivo inteiro, não
  -- só para a fatia.)

  if v_preview then
   v_keys := array_append(v_keys, v_key);
   v_outs := array_append(v_outs, v_outcome);
   v_reasons := array_append(v_reasons, v_reason);
   v_courses := array_append(v_courses, v_course);
   v_evid := array_append(v_evid, v_evidence);
  else
   v_out_arr := v_out_arr || jsonb_build_object(
    'key', v_key, 'outcome', v_outcome, 'reason', v_reason,
    'courseId', v_course, 'evidence', v_evidence, 'rowIndex', v_idx - 1);
  end if;
 end loop;

 -- Passe final em conjunto: a duplicidade sai do row_number
 -- sobre a chave (a primeira ocorrência fica com o seu desfecho;
 -- as seguintes viram a pendência rotulada do conjunto) e os
 -- contadores saem da mesma varredura que monta os outcomes.
 if v_preview then
  -- Mesma duplicidade e mesmos contadores do modo completo, sobre
  -- os vetores escalares; outcomes materializa só as pendências
  -- (com chave, curso e evidência idênticos aos do modo completo).
  with collected as (
    select v_keys[z.i] as key, v_outs[z.i] as outcome,
           v_reasons[z.i] as reason, v_courses[z.i] as course_id,
           v_evid[z.i] as evidence, z.i as idx,
           (v_seen_map ? coalesce(v_keys[z.i], 'LINHA:' || z.i)) as seen,
           row_number() over (
             partition by coalesce(v_keys[z.i], 'LINHA:' || z.i)
             order by z.i) as rn
      from generate_series(1, coalesce(array_length(v_keys, 1), 0)) as z(i)
  ),
  fin as (
    select case when (c.rn > 1 or c.seen) and c.outcome <> 'pendencia'
                then 'pendencia' else c.outcome end as outcome,
           case when (c.rn > 1 or c.seen) and c.outcome <> 'pendencia'
                then case v_set
                       when 'matrizes' then 'codigo_repetido_na_grade'
                       when 'professores' then 'nome_duplicado_cadastro'
                       else 'chave_repetida' end
                else c.reason end as reason,
           c.key, c.course_id, c.evidence, c.idx
      from collected c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'key', f.key, 'outcome', f.outcome, 'reason', f.reason,
           'courseId', f.course_id, 'evidence', f.evidence,
           'rowIndex', f.idx - 1) order by f.idx)
           filter (where f.outcome = 'pendencia'), '[]'::jsonb),
         count(*) filter (where f.outcome = 'promovido'),
         count(*) filter (where f.outcome = 'staging'),
         count(*) filter (where f.outcome = 'pendencia'),
         (select coalesce(jsonb_agg(distinct f2.course_id), '[]'::jsonb)
            from fin f2 where f2.course_id is not null),
         coalesce(to_jsonb(v_keys), '[]'::jsonb)
    into v_final, v_n_promovido, v_n_staging, v_n_pendencia, v_course_ids,
         v_all_keys
    from fin f;
 else
 with collected as (
   select u.obj, u.idx,
          (v_seen_map ? coalesce(u.obj->>'key', 'LINHA:' || u.idx)) as seen,
          row_number() over (
            partition by coalesce(u.obj->>'key', 'LINHA:' || u.idx)
            order by u.idx) as rn
     from unnest(v_out_arr) with ordinality as u(obj, idx)
 ),
 fin as (
   select case when (c.rn > 1 or c.seen) and c.obj->>'outcome' <> 'pendencia'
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
        count(*) filter (where f.obj->>'outcome' = 'pendencia'),
        (select coalesce(jsonb_agg(distinct nullif(f2.obj->>'courseId','')::uuid),
                         '[]'::jsonb)
           from fin f2 where nullif(f2.obj->>'courseId','') is not null),
        (select coalesce(jsonb_agg(f3.obj->>'key' order by f3.idx), '[]'::jsonb)
           from fin f3)
   into v_final, v_n_promovido, v_n_staging, v_n_pendencia, v_course_ids,
        v_all_keys
   from fin f;
 end if;

 return jsonb_build_object(
  'set', v_set,
  'rows', jsonb_array_length(v_rows),
  'promovido', v_n_promovido,
  'staging', v_n_staging,
  'pendencia', v_n_pendencia,
  'outcomes', v_final,
  -- Cursos resolvidos do lote (distintos, os dois modos): a RPC
  -- confere o escopo do coordenador/NDE sobre TODAS as linhas —
  -- na prévia leve, os outcomes só trazem as pendências e a
  -- checagem sobre eles não enxergava as linhas
  -- promovidas/staging (corretiva 20261228060000).
  'courseIds', coalesce(v_course_ids, '[]'::jsonb),
  -- Todas as chaves da chamada, em ordem (fatiamento,
  -- 20261228120000): a RPC persiste as da fatia como vistas para
  -- as fatias seguintes da mesma execução. A tela ignora.
  'keys', coalesce(v_all_keys, '[]'::jsonb),
  'issues', '[]'::jsonb);
end $$;
commit;
