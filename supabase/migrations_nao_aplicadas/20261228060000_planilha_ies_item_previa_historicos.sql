-- =====================================================================
-- 20261228060000 — Importação de planilhas (modelo IES): a classe
-- `item` eliminada e a prévia de Históricos fora do relógio
-- =====================================================================
-- DEFEITOS (verificados em produção, 2026-12-28 05:35–05:42, arquivo
-- real da UNITOP, após o PR #417 + migração 20261227240000):
--   Cursos, Alunos, Matrizes e Alocações: erro
--     `column reference "item" is ambiguous`, sem contadores (2×).
--   Históricos (87.222): `canceling statement due to statement
--     timeout` após ~38 s — a prévia leve não resolveu.
--   Professores: OK (713 promovidos, 62 pendências), sem regressão.
--
-- DEFEITO 1 — a ambiguidade `item` é REAL nos corpos da 240000.
-- O relatório do PR #417 registrou que, na bancada, os corpos
-- verbatim levantavam exatamente este erro e que a bancada rodou
-- com plpgsql.variable_conflict='use_column' como "acomodação",
-- sob a hipótese de que em produção a resolução seria pela coluna.
-- A hipótese estava errada: com as configurações DEFAULT do
-- PostgreSQL (variable_conflict=error), os corpos verbatim da
-- 240000 falham — reproduzido nesta bancada (PG 16, sem nenhum
-- ajuste de sessão), conjunto a conjunto, chamando o plano direto:
--   cursos, alunos, historicos, matrizes, alocacoes, frequencia:
--     ERRO column reference "item" is ambiguous
--   professores: OK (é o único conjunto sem ramo de pré-cômputo)
-- (Em produção, Históricos apresentou timeout em vez de
-- ambiguidade; o corpo vivo exato de produção não é inspecionável
-- a partir da bancada — a divergência fica registrada, e esta
-- corretiva elimina os dois defeitos, qualquer que fosse a
-- combinação viva.)
--
-- ONDE ESTAVAM AS COLISÕES (variável PL/pgSQL × coluna de SRF,
-- ambas chamadas `item`):
--   planilha_ies_plan (declara `item jsonb` — a raiz da classe):
--     1. pré-cômputo de cursos: jsonb_array_elements(v_rows)
--        as t(item) com 5 referências `item->>` sem qualificação;
--     2. pré-cômputo de históricos: idem, 1 referência
--        (item->>'enrollment');
--     3. pré-cômputo de alunos/matrizes/alocacoes/frequencia:
--        idem, 3 referências (item->>'courseName');
--     4. pré-cômputo de matrizes: idem, 8 referências
--        (item->>'courseName'/'grade');
--     5. pré-cômputo de frequência: as t(item) 1× e as t2(item) 2×
--        (referências qualificadas t.item/t2.item — mesma classe,
--        renomeadas junto);
--     6. o laço principal `for item in select value from
--        jsonb_array_elements(v_rows)` — a variável que tornava
--        qualquer alias `item` ambíguo.
--   public.vertice_planilha_ies (declara `item jsonb`):
--     7. apply de alocações: subquery `... as item` com referências
--        qualificadas x.item/r.item (colisão latente da classe);
--     8. apply de frequência: `for item in select value from
--        jsonb_array_elements(v_entries)`.
--   planilha_ies_resolve_course: nenhuma ocorrência (conferido).
--
-- CORREÇÃO 1: a variável vira `v_item` e a coluna de saída dos
-- SRFs vira `row_item`, nas três funções (resolve_course intacta).
-- NENHUMA diretiva #variable_conflict em nenhum corpo — a suíte
-- SQL roda os corpos verbatim com as configurações default e
-- assevera, via pg_get_functiondef, que nenhum dos três corpos
-- contém 'variable_conflict' nem o token `item` fora de
-- v_item/row_item.
--
-- DEFEITO 2 — o timeout de Históricos, perfilado em bancada com
-- EXPLAIN/tempo por estágio, em shape de produção (45 cursos,
-- 2.520 componentes publicados, 3.241 matrículas × 27 linhas =
-- 87.507 linhas, mapas de componentes de 271–291 KB):
--   S1 pré-cômputo de cursos ............        538 ms
--   S2 mapas de componentes .............         41 ms
--   laço principal, só iterar (T0) ......        104 ms
--   laço + resolução de curso içada .....        632 ms
--   laço + mapa por código (T2') ........        840 ms
--   laço + mapa por nome (T3') ..........      1.351 ms
--   laço + appends + evidência (T4') ....      1.254 ms
--   laço + p_payload->'enrollmentCourses'->> POR LINHA (T1a):
--        23.564 ms em 5.000 linhas -> ~412 s extrapolados p/ 87,5 mil
-- O estágio dominante é UM acesso: a cada linha, o ramo de
-- históricos lia `p_payload->'enrollmentCourses'->>(...)` — e
-- referenciar o argumento gigante (~15 MB) numa expressão
-- PL/pgSQL por iteração re-desempacota o payload inteiro por
-- linha (~4,7 ms/linha). Os mapas jsonb (2,4 KB a 291 KB),
-- consultados por linha, NÃO são o problema (T2'/T3' acima).
-- A prévia leve da 240000 atacou a materialização dos desfechos;
-- o gargalo era este acesso, que ela não tocava.
--
-- CORREÇÃO 2 (estrutural, sem mexer no relógio): os sub-objetos
-- do payload passam a ser extraídos UMA vez, na declaração —
-- v_enrollment_courses, v_student_names, v_course_declarations —
-- e os laços leem os objetos extraídos (busca binária no
-- contêiner: 278 ms no lote inteiro, medido). A mesma classe é
-- corrigida no ramo de frequência (studentNames por linha) e no
-- pré-cômputo de matrizes (courseDeclarations por grupo). A
-- subquery S1 de históricos segue referenciando o payload, mas
-- dentro de UMA instrução SQL (538 ms no lote — sem repetição
-- por linha em PL/pgSQL).
-- Resultado na bancada (mesmo shape, mesma máquina, corpos
-- verbatim): a prévia completa de Históricos (87.507 linhas)
-- sai de 466.850 ms medidos (7min47s, corpo anterior a esta
-- corretiva, já sem a ambiguidade) para 2.228 ms medidos pela
-- RPC na suíte desta corretiva — ~210× mais rápida, 17× abaixo
-- do relógio de ~38 s observado em produção.
--
-- DEFEITO 3 — descoberto pela suíte verbatim ao rodar as seções
-- contra os corpos finais: a gravação da staging em uma operação
-- (240000) explode com "ON CONFLICT DO UPDATE command cannot
-- affect row a second time" em qualquer APLICAÇÃO cujo arquivo
-- tenha chave repetida — os desfechos duplicados mantêm a chave
-- da primeira ocorrência (a pendência codigo_repetido_na_grade /
-- nome_duplicado_cadastro / chave_repetida), e um único
-- insert ... select não pode tocar a mesma linha duas vezes.
-- O laço que a 240000 substituiu gravava em ordem e a última
-- ocorrência vencia no on conflict. O arquivo real da UNITOP
-- tem 214 grupos de código repetido em Matrizes e 53 nomes
-- repetidos em Professores: a primeira aplicação real desses
-- conjuntos quebraria. Na bancada do PR #417 o defeito ficou
-- latente porque as seções com duplicidade rodavam contra o
-- corpo anterior (o da 230000, com o laço) e as seções contra o
-- corpo da 240000 não aplicavam arquivos com chave repetida.
-- CORREÇÃO 3: o insert da staging deduplica os desfechos por
-- chave mantendo a ÚLTIMA ocorrência (distinct on ordenado por
-- rowIndex desc) — a semântica exata do laço, em uma operação.
--
-- DEFEITO 4 — também exposto pela suíte verbatim: a checagem de
-- escopo da RPC (coordenador/NDE só veem os cursos do vínculo)
-- lia os courseIds dos OUTCOMES — e, desde a prévia leve da
-- 240000, os outcomes da prévia só contêm as PENDÊNCIAS. Uma
-- prévia de curso fora do vínculo com todas as linhas
-- promovidas/staging passava sem checagem (a aplicação, em modo
-- completo, seguia bloqueada). CORREÇÃO 4: o plano devolve
-- também `courseIds` (os cursos resolvidos distintos do lote,
-- nos dois modos) e a checagem de escopo cobre outcomes ∪
-- courseIds. Nenhum outro comportamento muda; a tela ignora a
-- chave nova.
--
-- NÃO MUDA: nenhum desfecho, motivo, evidência ou contador de
-- nenhum conjunto, em prévia ou aplicação. As renomeações são
-- mecânicas (diff contra a 240000 mostra só item->v_item/
-- row_item e os içamentos) e os içamentos devolvem os mesmos
-- valores (coalesce para '{}'/'[]' onde a ausência do sub-objeto
-- já resultava em nulo/vazio nas leituras por linha).
--
-- PÓS-CHECAGEM (depois de aplicar, na mesma sessão):
--   -- nenhum corpo contém a muleta nem o token da classe:
--   select pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure)
--            not ilike '%variable_conflict%'
--      and pg_get_functiondef('public.vertice_planilha_ies(uuid, uuid, text, jsonb)'::regprocedure)
--            not ilike '%variable_conflict%';  -- true
--   -- os içamentos estão no corpo vivo:
--   select pg_get_functiondef('vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure)
--            ilike '%v_enrollment_courses%';  -- true
--   -- sem o relógio declarado que não governa a instrução:
--   select proconfig from pg_proc
--    where oid = 'vertice_private.planilha_ies_plan(uuid, jsonb)'::regprocedure;
--   -- (sem statement_timeout)
--
-- Aplicar DEPOIS da 20261227240000. Requer 20261227120000,
-- 20261227200000, 20261227210000, 20261227220000, 20261227230000
-- e 20261227240000 aplicadas.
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
   if nullif(btrim(coalesce(v_item->>'enrollment','')),'') is null
      or nullif(btrim(coalesce(v_item->>'disciplineCode','')),'') is null
      or nullif(btrim(coalesce(v_item->>'disciplineName','')),'') is null
      or coalesce(v_item->>'semester','') !~ '^\d{4}/[12]$'
      or coalesce(v_item->>'hours','') !~ '^\d+$'
      or nullif(btrim(coalesce(v_item->>'situation','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_key := btrim(v_item->>'enrollment') || '|' || upper(btrim(v_item->>'disciplineCode'))
             || '|' || (v_item->>'semester');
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
  -- o row_number sobre a chave depois do laço.)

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
           row_number() over (
             partition by coalesce(v_keys[z.i], 'LINHA:' || z.i)
             order by z.i) as rn
      from generate_series(1, coalesce(array_length(v_keys, 1), 0)) as z(i)
  ),
  fin as (
    select case when c.rn > 1 and c.outcome <> 'pendencia'
                then 'pendencia' else c.outcome end as outcome,
           case when c.rn > 1 and c.outcome <> 'pendencia'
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
            from fin f2 where f2.course_id is not null)
    into v_final, v_n_promovido, v_n_staging, v_n_pendencia, v_course_ids
    from fin f;
 else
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
        count(*) filter (where f.obj->>'outcome' = 'pendencia'),
        (select coalesce(jsonb_agg(distinct nullif(f2.obj->>'courseId','')::uuid),
                         '[]'::jsonb)
           from fin f2 where nullif(f2.obj->>'courseId','') is not null)
   into v_final, v_n_promovido, v_n_staging, v_n_pendencia, v_course_ids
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
 o jsonb; v_item jsonb; r record; g record;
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

 v_plan := vertice_private.planilha_ies_plan(p_institution,
   case when p_action = 'import_preview'
        then p_payload || jsonb_build_object('_mode', 'preview')
        else p_payload end);
 v_outcomes := v_plan->'outcomes';
 v_rows := coalesce(p_payload->'rows','[]'::jsonb);

 -- Escopo: coordenador/NDE só enxergam e aplicam conjuntos cujos
 -- cursos resolvidos estejam no vínculo ativo deles. A checagem
 -- cobre os outcomes E os courseIds do plano: na prévia leve os
 -- outcomes só trazem as pendências, e sem os courseIds as
 -- linhas promovidas/staging de cursos fora do vínculo passavam
 -- sem checagem na prévia (corretiva 20261228060000).
 if v_role in ('coordenador','nde') and exists(
   select 1 from (
     select nullif(oc->>'courseId','')::uuid as cid
       from jsonb_array_elements(v_outcomes) as t(oc)
     union
     select nullif(je.value #>> '{}','')::uuid as cid
       from jsonb_array_elements(coalesce(v_plan->'courseIds','[]'::jsonb)) as je
   ) z
    where z.cid is not null and not exists(
      select 1 from public.vertice_learning_staff_scope s
       where s.user_id = uid and s.institution_id = p_institution
         and s.course_id = z.cid and s.active)) then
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
   v_item := v_rows->((o->>'rowIndex')::integer);
   insert into vertice_private.vertice_teachers(institution_id, name, name_norm, email, source)
   values (p_institution, btrim(v_item->>'name'),
           vertice_private.vertice_norm_name(v_item->>'name'),
           nullif(btrim(coalesce(v_item->>'email','')),''), 'cadastro')
   on conflict (institution_id, name_norm) do update
     set email = coalesce(excluded.email, vertice_private.vertice_teachers.email),
         updated_at = now()
   returning id into v_teacher;
   if nullif(btrim(coalesce(v_item->>'code','')),'') is not null then
    insert into vertice_private.vertice_teacher_registrations(teacher_id, eorbit_code, coordination)
    values (v_teacher, btrim(v_item->>'code'),
            nullif(btrim(coalesce(v_item->>'coordination','')),''))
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
   v_item := v_rows->((v_first->>'rowIndex')::integer);
   v_course := (v_first->>'courseId')::uuid;
   v_matrix_id := nullif(v_first->'evidence'->>'matrixId','')::uuid;
   if v_matrix_id is null then
    insert into vertice_private.vertice_curricular_matrices(
      institution_id, course_id, label, shift, modality, valid_from_semester,
      status, version, total_hours_declared, source_kind, source_filename,
      source_sha256, created_by)
    values (p_institution, v_course, btrim(v_item->>'grade'),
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
    v_item := v_rows->((r.oc->>'rowIndex')::integer);
    v_sort := v_sort + 1;
    insert into vertice_private.vertice_curricular_components(
      matrix_id, code, name, name_norm, period, kind, hours_total, sort_order)
    values (v_matrix_id, upper(btrim(v_item->>'code')), btrim(v_item->>'name'),
      vertice_private.vertice_norm_name(v_item->>'name'),
      (v_item->>'period')::integer, v_item->>'kind',
      (v_item->>'hours')::integer, v_sort);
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
    v_item := v_rows->((r.oc->>'rowIndex')::integer);
    if not (v_cmap ? (v_item->>'courseName')) then
     v_cmap := v_cmap || jsonb_build_object(v_item->>'courseName', v_course);
    end if;
    v_allocs := v_allocs || jsonb_build_array(jsonb_build_object(
      'courseName', v_item->>'courseName',
      'period', nullif(v_item->>'period',''),
      'classCode', nullif(v_item->>'classCode',''),
      'disciplineName', v_item->>'disciplineName',
      'teacherName', v_item->>'teacherName',
      'allocationCode', r.oc->'evidence'->>'allocationCode',
      'source', 'planilha_ies'));
   end loop;
   v_teachers := coalesce(p_payload->'teachers','[]'::jsonb);
   -- Código de cadastro vindo da própria aba de alocações, para o
   -- docente que não está na aba de professores do arquivo.
   for r in select distinct on (vertice_private.vertice_norm_name(x.row_item->>'teacherName')) x.row_item
              from (select v_rows->((oc->>'rowIndex')::integer) as row_item
                      from jsonb_array_elements(v_outcomes) as t(oc)
                     where oc->>'outcome' = 'promovido'
                       and oc->'evidence'->>'groupKey' = g.gkey) x
             where nullif(btrim(coalesce(x.row_item->>'teacherCode','')),'') is not null loop
    if not exists(select 1 from jsonb_array_elements(v_teachers) as tt(tv)
                   where vertice_private.vertice_norm_name(tv->>'name')
                       = vertice_private.vertice_norm_name(r.row_item->>'teacherName')) then
     v_teachers := v_teachers || jsonb_build_array(jsonb_build_object(
       'name', r.row_item->>'teacherName', 'email', '', 'coordination', '',
       'codes', jsonb_build_array(btrim(r.row_item->>'teacherCode'))));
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
    v_item := v_rows->((r.oc->>'rowIndex')::integer);
    if v_first is null then v_first := v_item; v_course := (r.oc->>'courseId')::uuid; end if;
    v_entries := v_entries || jsonb_build_array(jsonb_build_object(
      'enrollment', v_item->>'enrollment',
      'studentName', r.oc->'evidence'->>'studentName',
      'absences', nullif(v_item->>'absences','')::integer,
      'av1', nullif(v_item->>'av1','')::numeric,
      'av2', nullif(v_item->>'av2','')::numeric,
      'ef', nullif(v_item->>'ef','')::numeric,
      'mf', nullif(v_item->>'mf','')::numeric,
      'rfGrade', null,
      'situation', coalesce(nullif(v_item->>'situation',''),'OU'),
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
   for v_item in select value from jsonb_array_elements(v_entries) loop
    insert into vertice_private.vertice_student_attendance_entries(
      import_id, enrollment, student_name, absences,
      grade_av1, grade_av2, grade_ef, grade_mf, grade_rf, situation, raw_line)
    values (v_import, btrim(v_item->>'enrollment'), btrim(v_item->>'studentName'),
      nullif(v_item->>'absences','')::integer,
      nullif(v_item->>'av1','')::numeric, nullif(v_item->>'av2','')::numeric,
      nullif(v_item->>'ef','')::numeric, nullif(v_item->>'mf','')::numeric,
      nullif(v_item->>'rfGrade','')::numeric,
      upper(v_item->>'situation'), '');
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
 -- Gravação da staging em UMA operação em conjunto (corretiva
 -- 20261227240000), com a deduplicação da corretiva
 -- 20261228060000: os desfechos de chave repetida (a duplicidade
 -- que o plano marca como pendência MANTÉM a chave da primeira
 -- ocorrência) são reduzidos à ÚLTIMA ocorrência antes do
 -- insert — sem isso, o insert ... select explode com
 -- "ON CONFLICT DO UPDATE command cannot affect row a second
 -- time" em qualquer aplicação com duplicidade (o arquivo real
 -- tem 214 grupos de código repetido em Matrizes e 53 nomes
 -- repetidos em Professores). O laço anterior gravava em ordem
 -- e o on conflict fazia a última ocorrência vencer: é essa a
 -- semântica reproduzida aqui, com os mesmos valores.
 insert into vertice_private.vertice_planilha_ies_rows(
   institution_id, set_key, row_key, course_id, payload, outcome, reason, evidence, batch_id)
 select p_institution, v_set, d.row_key, nullif(d.course_id,'')::uuid,
        d.payload, d.outcome, d.reason, d.evidence, v_batch
   from (select distinct on (oc->>'key')
                oc->>'key' as row_key, oc->>'courseId' as course_id,
                v_rows->((oc->>'rowIndex')::integer) as payload,
                oc->>'outcome' as outcome, oc->>'reason' as reason,
                oc->'evidence' as evidence,
                (oc->>'rowIndex')::integer as ri
           from jsonb_array_elements(v_outcomes) as t(oc)
          order by oc->>'key', (oc->>'rowIndex')::integer desc) d
  order by d.ri
 on conflict (institution_id, set_key, row_key) do update
   set course_id = excluded.course_id, payload = excluded.payload,
       outcome = excluded.outcome, reason = excluded.reason,
       evidence = excluded.evidence, batch_id = excluded.batch_id,
       updated_at = now();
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
