-- Corretiva 20261228190000 — Aplicação de Alocações da planilha
-- IES: o destino (Professor × Turma) tinha custo quadrático no
-- payload de docentes e a fatia 0 do apply morria no relógio de
-- produção, sem gravar nada.
--
-- DIAGNÓSTICO (provado em bancada PostgreSQL 16 local, corpos
-- verbatim, configurações DEFAULT, payload REAL da UNITOP —
-- 634 alocações e 775 docentes do arquivo de 2026-12-27):
-- o cliente fatia o apply de Alocações corretamente (fatias de
-- 184/195/193/62) e a RPC tem o caminho fatiado; o que não
-- voltava era a PRIMEIRA fatia. Dentro dela, a RPC chama
-- public.vertice_teachers('import_confirm') uma vez por grupo
-- (curso|semestre) promovido, sempre com o payload COMPLETO de
-- docentes — e vertice_private.teacher_match_plan, chamado por
-- import_confirm, tinha dois custos quadráticos no tamanho
-- desse payload:
--   (1) o pré-laço de ambiguidade revarria o payload inteiro
--       para CADA docente (775 x 775 avaliações de
--       vertice_norm_name): 12,55 s medidos só neste laço;
--   (2) a checagem de ambiguidade de CADA alocação repetia a
--       mesma revarredura (~16 ms por alocação; 69 alocações
--       de um grupo = ~1,1 s).
-- Um grupo (Enfermagem, 69 alocações) custava 13,8 s só no
-- plano; a fatia 0, com vários grupos, passava de qualquer
-- relógio de produção: statement timeout, a transação da fatia
-- (inclusive a linha do lote) desfeita — nenhum registro e
-- nenhum progresso exibido, nas 4 tentativas de 2026-12-28.
-- A chamada única das 634 linhas media 254,7 s na bancada.
-- O laço de upsert de docentes de import_confirm foi medido à
-- parte e NÃO é causa material: 146 ms por chamada (a leitura
-- de 83,8 s durante a investigação era contenção de locks com
-- o apply concorrente, descartada na medição limpa) — fica
-- intocado.
-- Os testes não viam o defeito: a seção de alocações fatiadas
-- da suíte usa payload com 1 docente (o termo quadrático some)
-- e a bancada local não tem o relógio de produção.
--
-- CORREÇÃO (só vertice_private.teacher_match_plan; a RPC da
-- planilha, o cliente e os demais corpos não mudam):
-- o mapa de nomes duplicados do payload passa a sair de UMA
-- passada em conjunto (group by sobre o payload: 9,9 ms
-- medidos), com exatamente a mesma semântica — mesma contagem
-- por nome normalizado, inclusive o agrupamento de nomes
-- vazios. O laço de issues consulta o mapa (mesmas issues, na
-- mesma ordem) e a ambiguidade por alocação vira a consulta
-- O(1) ao mapa — a mesma pergunta do exists/group by/having
-- anterior. Nenhum desfecho muda: as saídas do plano foram
-- conferidas byte a byte, antes e depois, com o payload real
-- (775 docentes, 69 alocações) e com um payload de docente
-- duplicado; na bancada em escala real, a prévia seguiu
-- 185/0/449, o apply fatiado fechou o lote (4/4, complete)
-- com fatias de 0,8–1,5 s e o destino idêntico ao da chamada
-- única com o corpo antigo (185 alocações, 714 docentes); a
-- chamada única caiu de 254,7 s para 5,0 s.
--
-- Aplicar DEPOIS da 20261228180000. Idempotente (create or
-- replace). Rollback: reaplicar o corpo de teacher_match_plan
-- da 20261224150000_professor_turma.sql.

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
 v_dup_names jsonb := '{}'::jsonb;
 v_auto integer := 0; v_pend integer := 0; v_excl integer := 0;
 v_multi integer := 0; v_cand_matrices integer;
begin
 if v_semester is null or v_semester !~ '^\d{4}/[12]$' then
  raise exception 'Semestre inválido (esperado AAAA/1 ou AAAA/2).' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload->'allocations','[]'::jsonb)) <> 'array' then
  raise exception 'Requisição inválida: allocations deve ser uma lista.' using errcode='22023';
 end if;

 -- Docentes ambíguos no payload: mesmo nome normalizado em 2+
 -- cadastros. O mapa de nomes duplicados sai de UMA passada em
 -- conjunto sobre o payload (corretiva 20261228190000): o laço
 -- anterior revarria o payload inteiro para cada docente —
 -- 775 x 775 varreduras com o payload real de 775 docentes,
 -- 12,5 s medidos só neste pré-laço; a passada única leva
 -- ~10 ms e produz exatamente o mesmo mapa (a contagem por
 -- nome normalizado, com o mesmo agrupamento de vazios).
 select coalesce(jsonb_object_agg(d.nm, 'true'::jsonb), '{}'::jsonb)
   into v_dup_names
   from (select vertice_private.vertice_norm_name(e.value->>'name') as nm
           from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) e
          group by 1 having count(*) > 1) d;
 for t in select value from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) loop
  if v_dup_names ? vertice_private.vertice_norm_name(t->>'name') then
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
  -- A mesma pergunta do exists/group by/having de antes —
  -- "o nome aparece 2+ vezes no payload?" — respondida pelo
  -- mapa pré-computado, sem revarrer o payload por alocação
  -- (corretiva 20261228190000: ~16 ms por alocação medidos).
  v_teacher_ambiguous := v_dup_names ? v_norm;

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

-- Pós-checagem: o corpo vivo é o corrigido (mapa pré-computado
-- presente; a pergunta por alocação respondida pelo mapa).
do $$
begin
 assert position('v_dup_names' in pg_get_functiondef(
   'vertice_private.teacher_match_plan(uuid,jsonb)'::regprocedure)) > 0,
   '20261228190000: corpo de teacher_match_plan sem o mapa de duplicados';
 assert position('v_teacher_ambiguous := v_dup_names ? v_norm' in pg_get_functiondef(
   'vertice_private.teacher_match_plan(uuid,jsonb)'::regprocedure)) > 0,
   '20261228190000: ambiguidade por alocação ainda revarre o payload';
end $$;
