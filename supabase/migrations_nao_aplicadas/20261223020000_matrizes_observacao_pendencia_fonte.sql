-- Matrizes e Integralização 360° — OBSERVAÇÃO DE PENDÊNCIA DA FONTE
-- registrada manualmente na matriz (camada de anotação).
--
-- Problema (verificado em produção, 2026-12-23): não existe onde
-- registrar observações sobre uma matriz. A matriz publicada é
-- imutável; o cadastro (mesmo em rascunho) só tem rótulo, turno,
-- modalidade e vigências; e o detalhe da matriz exibe apenas o texto
-- AUTOMÁTICO de pendência da fonte oficial (códigos repetidos e
-- divergência de CH), sem aceitar anotação humana.
--
-- A decisão de Virgilio (2026-12-22) para a família 'matrizes
-- erradas/incompletas da fonte' (1.179 pendências no raio-x) é
-- registrar a observação na área de achados, SEM corrigir nada na
-- Vértice — o remédio é a secretaria corrigir a matriz no e-ORBIT.
-- Caso imediato: a GRADE 01 do Direito (41 componentes, só períodos
-- 1–5, 1.880h somadas × 4.200h declaradas), cuja parcialidade não
-- aparece em nenhum texto automático.
--
-- O que esta migração faz (diff mínimo sobre a função vigente, da
-- migração 20261219120000):
--   * adiciona à linha da matriz as colunas source_note (texto,
--     1–2000 caracteres), source_note_by e source_note_at — a
--     observação VIGENTE (uma por matriz; a edição substitui);
--   * nova ação 'update_source_note' na RPC: exige papel de escrita
--     (a mesma lista das demais ações de matriz) e o escopo de curso
--     já validado no preâmbulo; funciona em QUALQUER estado da
--     matriz porque é anotação — não altera componentes, grupos,
--     metadados, CH declarada, fonte, estado nem updated_at, e a
--     imutabilidade da matriz publicada permanece intacta;
--   * cada gravação insere o evento 'source_note' na auditoria
--     (details: from/to, actorRole, matrixStatus), e a CHECK de
--     action da auditoria é recriada com o sétimo valor, na mesma
--     migração (lição dos PRs #371/#372);
--   * a ação 'get' passa a devolver sourceNote/sourceNoteBy/
--     sourceNoteAt no objeto da matriz; 'list' e as demais ações
--     NÃO mudam de comportamento. Nova versão (new_version) NÃO
--     copia a observação: ela é registro sobre aquela versão da
--     matriz, e o histórico segue na auditoria da versão de origem.
--
-- Aplicação: manual na Supabase após o merge, registrando a versão
-- do nome do arquivo em supabase_migrations.schema_migrations (ver
-- supabase/MIGRACOES.md). NÃO aplicada por este PR.
-- Idempotente: colunas com if not exists, função create or replace
-- e constraint só recriada se ainda não contiver os sete valores;
-- reaplicar não muda dados.
--
-- Pré-checagem (esperado ANTES: false nos dois primeiros e true no
-- terceiro — a função vigente é a da migração 20261219120000):
--   select position('update_source_note' in pg_get_functiondef(
--     'public.vertice_curricular_matrices(uuid,uuid,text,jsonb)'::regprocedure)) > 0;
--   select exists(select 1 from information_schema.columns
--     where table_schema='vertice_private'
--       and table_name='vertice_curricular_matrices'
--       and column_name='source_note');
--   select position('ch_divergence_pendency' in pg_get_functiondef(
--     'public.vertice_curricular_matrices(uuid,uuid,text,jsonb)'::regprocedure)) > 0;
-- Pós-checagem (esperado DEPOIS: true em todos):
--   select position('update_source_note' in pg_get_functiondef(
--     'public.vertice_curricular_matrices(uuid,uuid,text,jsonb)'::regprocedure)) > 0;
--   select exists(select 1 from information_schema.columns
--     where table_schema='vertice_private'
--       and table_name='vertice_curricular_matrices'
--       and column_name='source_note');
--   select pg_get_constraintdef(c.oid) like '%source_note%'
--     from pg_constraint c
--     join pg_class t on t.oid = c.conrelid
--     join pg_namespace n on n.oid = t.relnamespace
--    where n.nspname = 'vertice_private'
--      and t.relname = 'vertice_curricular_matrix_audit'
--      and c.conname = 'vertice_curricular_matrix_audit_action_check';
--
-- Rollback (manual): reaplicar a migração 20261219120000 e, se
-- nenhuma observação precisar ser preservada, remover as colunas:
--   alter table vertice_private.vertice_curricular_matrices
--     drop column if exists source_note,
--     drop column if exists source_note_by,
--     drop column if exists source_note_at;
-- (a constraint só volta a seis valores se não houver linhas de
-- auditoria com action='source_note').
begin;

do $$
begin
 if to_regclass('vertice_private.vertice_curricular_matrices') is null then
  raise exception 'Pré-requisito ausente: tabelas de matrizes (migração 20261217190000).';
 end if;
 if to_regprocedure('public.vertice_curricular_matrices(uuid,uuid,text,jsonb)') is null then
  raise exception 'Pré-requisito ausente: RPC de matrizes (migração 20261217190000).';
 end if;
 if to_regclass('vertice_private.vertice_curricular_matrix_audit') is null then
  raise exception 'Pré-requisito ausente: tabela de auditoria de matrizes (migração 20261217210000).';
 end if;
end $$;

-- A MESMA migração que introduz o evento 'ch_divergence_pendency'
-- recria a CHECK da coluna action da auditoria com a lista COMPLETA
-- (lição dos PRs #371/#372: evento novo sem atualizar a constraint
-- quebra a gravação em produção). Lista final:
--   ('ac_adjustment','publish','archive','duplicate_codes_pendency',
--    'update_metadata','ch_divergence_pendency','source_note')
-- Localiza a constraint vigente pelo catálogo, sem presumir o nome;
-- idempotente: se ela já contém os sete valores, nada muda.
do $$
declare
 v_name text;
 v_def text;
begin
 select c.conname::text, pg_get_constraintdef(c.oid) into v_name, v_def
   from pg_constraint c
   join pg_class t on t.oid = c.conrelid
   join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'vertice_private'
    and t.relname = 'vertice_curricular_matrix_audit'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%action%';
 if v_name is null then
  raise exception 'Constraint de action da auditoria de matrizes não encontrada.';
 end if;
 if v_def like '%ac_adjustment%' and v_def like '%publish%'
    and v_def like '%archive%' and v_def like '%duplicate_codes_pendency%'
    and v_def like '%update_metadata%' and v_def like '%ch_divergence_pendency%'
    and v_def like '%source_note%' then
  raise notice 'Constraint % já contém os sete valores; nada a fazer.', v_name;
 else
  execute format('alter table vertice_private.vertice_curricular_matrix_audit drop constraint %I', v_name);
  execute 'alter table vertice_private.vertice_curricular_matrix_audit'
       || ' add constraint vertice_curricular_matrix_audit_action_check'
       || ' check (action in (''ac_adjustment'',''publish'',''archive'','
       || '''duplicate_codes_pendency'',''update_metadata'','
       || '''ch_divergence_pendency'',''source_note''))';
 end if;
end $$;

-- Colunas da observação de pendência da fonte (camada de anotação):
-- texto vigente, autor e instante da última gravação. Ficam na linha
-- da matriz, mas NENHUMA outra ação as lê ou altera, e a ação nova
-- ('update_source_note') não toca em nenhum outro campo.
alter table vertice_private.vertice_curricular_matrices
  add column if not exists source_note text
    check (source_note is null or length(btrim(source_note)) between 1 and 2000),
  add column if not exists source_note_by uuid,
  add column if not exists source_note_at timestamptz;

create or replace function public.vertice_curricular_matrices(
 p_institution uuid, p_course uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 v_role text;
 v_write_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','coordenador','nde'];
 v_read_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','cpa','coordenador','nde'];
 m vertice_private.vertice_curricular_matrices;
 comp jsonb; grp jsonb; pre jsonb;
 v_course uuid; v_hours integer; v_count integer; v_target uuid; v_matches integer;
 v_label text; v_shift text; v_modality text; v_from text; v_to text;
 v_ac_hours integer; v_ac_count integer; v_diff integer; v_new_ac integer;
 v_cap integer; v_justification text; v_created_code text; v_max_period integer;
 v_max_sort integer; v_remaining integer; v_take integer; rec record;
 v_adjustment jsonb := null;
 v_note text;
 v_duplicate_codes text[] := '{}';
 v_ch_divergence jsonb := null;
 v_source_kind text;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 if p_institution is null then raise exception 'Instituição obrigatória.' using errcode='22023'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then
  raise exception 'Acesso institucional ou verificação de segurança (MFA) pendente.' using errcode='42501';
 end if;
 if p_action not in ('list','get','save_draft','update_metadata','update_source_note','publish','archive','new_version') then
  raise exception 'Operação inválida.' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object' then
  raise exception 'Requisição inválida.' using errcode='22023';
 end if;
 if p_action in ('list','get') and not (v_role = any(v_read_roles)) then
  raise exception 'Seu perfil não acessa as matrizes curriculares.' using errcode='42501';
 end if;
 if p_action not in ('list','get') and not (v_role = any(v_write_roles)) then
  raise exception 'Matrizes são editadas pela gestão, pela coordenação ou pelo NDE.' using errcode='42501';
 end if;

 -- Curso alvo: parâmetro, payload ou matriz existente; sempre validado.
 v_course := coalesce(p_course, nullif(p_payload->>'courseId','')::uuid);
 if nullif(p_payload->>'matrixId','') is not null then
  select * into m from vertice_private.vertice_curricular_matrices
   where id = (p_payload->>'matrixId')::uuid and institution_id = p_institution;
  if not found then raise exception 'Matriz não encontrada nesta instituição.' using errcode='42501'; end if;
  v_course := m.course_id;
 end if;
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

 if p_action = 'list' then
  return jsonb_build_object(
   'canWrite', v_role = any(v_write_roles),
   'matrices', coalesce((
     select jsonb_agg(jsonb_build_object(
       'id', x.id, 'courseId', x.course_id, 'courseName', c.name,
       'label', x.label, 'shift', x.shift, 'modality', x.modality,
       'validFromSemester', x.valid_from_semester, 'validToSemester', x.valid_to_semester,
       'status', x.status, 'version', x.version,
       'totalHoursDeclared', x.total_hours_declared,
       'sourceFilename', x.source_filename, 'sourceSha256', x.source_sha256,
       'sourceKind', x.source_kind,
       'publishedAt', x.published_at, 'updatedAt', x.updated_at,
       'componentCount', (select count(*) from vertice_private.vertice_curricular_components k where k.matrix_id = x.id),
       'hoursSum', (select coalesce(sum(k.hours_total),0) from vertice_private.vertice_curricular_components k where k.matrix_id = x.id)
     ) order by c.name, x.label, x.version desc)
     from vertice_private.vertice_curricular_matrices x
     join public.vertice_courses c on c.id = x.course_id
     where x.institution_id = p_institution
       and (v_course is null or x.course_id = v_course)
       and (v_role not in ('coordenador','nde') or exists(
         select 1 from public.vertice_learning_staff_scope s
          where s.user_id = uid and s.institution_id = p_institution
            and s.course_id = x.course_id and s.active))
   ), '[]'::jsonb));
 end if;

 if p_action = 'get' then
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  return jsonb_build_object(
   'canWrite', v_role = any(v_write_roles),
   'matrix', jsonb_build_object(
     'id', m.id, 'courseId', m.course_id, 'label', m.label, 'shift', m.shift,
     'modality', m.modality, 'validFromSemester', m.valid_from_semester,
     'validToSemester', m.valid_to_semester, 'status', m.status, 'version', m.version,
     'totalHoursDeclared', m.total_hours_declared, 'sourceFilename', m.source_filename,
     'sourceSha256', m.source_sha256, 'sourceKind', m.source_kind,
     'publishedAt', m.published_at, 'updatedAt', m.updated_at,
     'sourceNote', m.source_note, 'sourceNoteBy', m.source_note_by,
     'sourceNoteAt', m.source_note_at),
   'components', coalesce((
     select jsonb_agg(jsonb_build_object(
       'id', k.id, 'code', k.code, 'name', k.name, 'nameNorm', k.name_norm,
       'period', k.period, 'kind', k.kind, 'classCode', k.class_code,
       'hoursTotal', k.hours_total, 'hoursTheory', k.hours_theory,
       'hoursPractice', k.hours_practice, 'hoursExtension', k.hours_extension,
       'repeatable', k.repeatable, 'sortOrder', k.sort_order,
       'prerequisites', coalesce((
         select jsonb_agg(jsonb_build_object(
           'rawText', pr.raw_text, 'kind', pr.kind, 'resolved', pr.resolved,
           'prerequisiteCode', (select t.code from vertice_private.vertice_curricular_components t
                                 where t.id = pr.prerequisite_component_id))
           order by pr.raw_text)
         from vertice_private.vertice_curricular_prerequisites pr where pr.component_id = k.id
       ), '[]'::jsonb)
     ) order by k.period, k.sort_order, k.name)
     from vertice_private.vertice_curricular_components k where k.matrix_id = m.id
   ), '[]'::jsonb),
   'auditEvents', coalesce((
     select jsonb_agg(jsonb_build_object('id', a.id, 'action', a.action,
       'actorId', a.actor_id, 'details', a.details, 'createdAt', a.created_at)
       order by a.created_at)
     from vertice_private.vertice_curricular_matrix_audit a where a.matrix_id = m.id
   ), '[]'::jsonb),
   'groups', coalesce((
     select jsonb_agg(jsonb_build_object('kind', g.kind, 'minHours', g.min_hours,
       'minComponents', g.min_components) order by g.kind)
     from vertice_private.vertice_curricular_requirement_groups g where g.matrix_id = m.id
   ), '[]'::jsonb));
 end if;

 if p_action = 'save_draft' then
  if v_course is null then raise exception 'Informe o curso da matriz.' using errcode='22023'; end if;
  v_label := btrim(coalesce(p_payload->>'label',''));
  v_shift := btrim(coalesce(p_payload->>'shift',''));
  v_modality := btrim(coalesce(p_payload->>'modality',''));
  v_from := nullif(btrim(coalesce(p_payload->>'validFromSemester','')),'');
  v_to := nullif(btrim(coalesce(p_payload->>'validToSemester','')),'');
  if length(v_label) not between 1 and 80 then
   raise exception 'Informe o rótulo da matriz (ex.: Matriz 2).' using errcode='22023';
  end if;
  if (v_from is not null and v_from !~ '^\d{4}/[12]$')
     or (v_to is not null and v_to !~ '^\d{4}/[12]$') then
   raise exception 'Vigência deve ser semestre no formato AAAA/1 ou AAAA/2.' using errcode='22023';
  end if;
  if jsonb_typeof(p_payload->'components') is distinct from 'array'
     or jsonb_array_length(p_payload->'components') not between 1 and 400 then
   raise exception 'Informe de 1 a 400 componentes.' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_payload->'components') c
     where jsonb_typeof(c) <> 'object'
        or length(btrim(coalesce(c->>'name',''))) not between 1 and 300
        or coalesce(c->>'period','') !~ '^\d{1,2}$'
        or (c->>'period')::int not between 1 and 12
        or coalesce(c->>'kind','obrigatoria') not in
           ('obrigatoria','optativa','atividades_complementares','estagio','tcc','extensao')
        or coalesce(c->>'hoursTotal','') !~ '^\d{1,5}$'
        or length(coalesce(c->>'classCode','')) > 20
        or jsonb_typeof(coalesce(c->'prerequisites','[]'::jsonb)) <> 'array'
        or jsonb_array_length(coalesce(c->'prerequisites','[]'::jsonb)) > 20) then
   raise exception 'Componente incompleto: nome, período de 1 a 12, tipo válido e CH total são obrigatórios.' using errcode='22023';
  end if;
  -- Códigos repetidos NÃO bloqueiam o rascunho (migração 20261218190000):
  -- a matriz oficial do e-ORBIT pode trazer o mesmo código em disciplinas
  -- distintas (Administração grade 06: A126 x2, A131 x3, A132 x2, A133 x2,
  -- ADM08 x2) e a duplicidade é dado da fonte — cada linha entra como
  -- componente distinto, sem deduplicar, renomear ou inventar sufixo.
  -- Origem declarada pelo fluxo de importação ('eorbit' = matriz oficial
  -- do e-ORBIT em PDF; 'word' = grades em Word): gravada na matriz para a
  -- publicação distinguir a fonte oficial das demais (migração
  -- 20261218210000). Na atualização, a ausência do campo preserva a origem
  -- já registrada — editar um rascunho oficial não o "desoficializa".
  v_source_kind := case when p_payload->>'sourceKind' in ('eorbit','word')
                        then p_payload->>'sourceKind' else null end;

  if m.id is not null then
   if m.status <> 'draft' then
    raise exception 'Matriz % é imutável. Abra uma nova versão para corrigir.',
      case m.status when 'published' then 'publicada' else 'arquivada' end using errcode='23514';
   end if;
   update vertice_private.vertice_curricular_matrices set
     label = v_label, shift = v_shift, modality = v_modality,
     valid_from_semester = v_from, valid_to_semester = v_to,
     total_hours_declared = nullif(p_payload->>'totalHoursDeclared','')::integer,
     source_filename = nullif(btrim(coalesce(p_payload->>'sourceFilename','')),''),
     source_sha256 = nullif(lower(btrim(coalesce(p_payload->>'sourceSha256',''))),''),
     source_kind = coalesce(v_source_kind, m.source_kind),
     updated_at = now()
   where id = m.id returning * into m;
  else
   insert into vertice_private.vertice_curricular_matrices(
     institution_id, course_id, label, shift, modality, valid_from_semester,
     valid_to_semester, status, version, total_hours_declared, source_filename,
     source_sha256, source_kind, created_by)
   values (p_institution, v_course, v_label, v_shift, v_modality, v_from, v_to,
     'draft',
     coalesce((select max(x.version) from vertice_private.vertice_curricular_matrices x
                where x.course_id = v_course and lower(btrim(x.label)) = lower(v_label)
                  and lower(btrim(x.shift)) = lower(v_shift)
                  and lower(btrim(x.modality)) = lower(v_modality)
                  and coalesce(x.valid_from_semester,'') = coalesce(v_from,'')), 0) + 1,
     nullif(p_payload->>'totalHoursDeclared','')::integer,
     nullif(btrim(coalesce(p_payload->>'sourceFilename','')),''),
     nullif(lower(btrim(coalesce(p_payload->>'sourceSha256',''))),''),
     v_source_kind,
     uid)
   returning * into m;
  end if;

  -- Substituição transacional do conteúdo do rascunho.
  delete from vertice_private.vertice_curricular_components where matrix_id = m.id;
  v_count := 0;
  for comp in select value from jsonb_array_elements(p_payload->'components') loop
   v_count := v_count + 1;
   insert into vertice_private.vertice_curricular_components(
     matrix_id, code, name, name_norm, period, kind, class_code, hours_total,
     hours_theory, hours_practice, hours_extension, repeatable, sort_order)
   values (m.id,
     coalesce(nullif(btrim(coalesce(comp->>'code','')),''), 'CMP-' || lpad(v_count::text, 3, '0')),
     btrim(comp->>'name'),
     btrim(regexp_replace(lower(translate(btrim(comp->>'name'),
       'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
       'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')),
       '[^a-z0-9]+', ' ', 'g')),
     (comp->>'period')::smallint,
     coalesce(comp->>'kind','obrigatoria'),
     nullif(btrim(coalesce(comp->>'classCode','')),''),
     (comp->>'hoursTotal')::integer,
     nullif(comp->>'hoursTheory','')::integer,
     nullif(comp->>'hoursPractice','')::integer,
     nullif(comp->>'hoursExtension','')::integer,
     coalesce((comp->>'repeatable')::boolean, false),
     coalesce(nullif(comp->>'sortOrder','')::integer, v_count));
  end loop;

  -- Pré-requisitos: texto original sempre; resolvido só com casamento único.
  v_count := 0;
  for comp in select value from jsonb_array_elements(p_payload->'components') loop
   v_count := v_count + 1;
   for pre in select value from jsonb_array_elements(coalesce(comp->'prerequisites','[]'::jsonb)) loop
    if length(btrim(coalesce(pre->>'rawText',''))) between 1 and 500 then
     v_target := null; v_matches := 0;
     if nullif(btrim(coalesce(pre->>'prerequisiteCode','')),'') is not null then
      select k.id into v_target from vertice_private.vertice_curricular_components k
       where k.matrix_id = m.id and lower(k.code) = lower(btrim(pre->>'prerequisiteCode'));
      v_matches := case when v_target is null then 0 else 1 end;
     else
      select count(*), (array_agg(k.id))[1] into v_matches, v_target
        from vertice_private.vertice_curricular_components k
       where k.matrix_id = m.id
         and k.name_norm = btrim(regexp_replace(lower(translate(btrim(pre->>'rawText'),
           'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
           'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')), '[^a-z0-9]+', ' ', 'g'));
      if v_matches <> 1 then v_target := null; end if;
     end if;
     insert into vertice_private.vertice_curricular_prerequisites(
       component_id, prerequisite_component_id, raw_text, kind, resolved)
     select k.id, v_target, btrim(pre->>'rawText'),
            case when coalesce(pre->>'kind','pre') = 'co' then 'co' else 'pre' end,
            v_target is not null
       from vertice_private.vertice_curricular_components k
      where k.matrix_id = m.id and k.sort_order =
            coalesce(nullif(comp->>'sortOrder','')::integer, v_count)
        and k.name = btrim(comp->>'name')
      limit 1
     on conflict (component_id, kind, raw_text) do nothing;
    end if;
   end loop;
  end loop;

  delete from vertice_private.vertice_curricular_requirement_groups where matrix_id = m.id;
  for grp in select value from jsonb_array_elements(coalesce(p_payload->'groups','[]'::jsonb)) loop
   if coalesce(grp->>'kind','') in ('optativas','atividades_complementares','extensao')
      and (nullif(grp->>'minHours','') is not null or nullif(grp->>'minComponents','') is not null) then
    insert into vertice_private.vertice_curricular_requirement_groups(
      matrix_id, kind, min_hours, min_components)
    values (m.id, grp->>'kind', nullif(grp->>'minHours','')::integer,
            nullif(grp->>'minComponents','')::integer)
    on conflict (matrix_id, kind) do update
      set min_hours = excluded.min_hours, min_components = excluded.min_components;
   end if;
  end loop;

  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version);
 end if;

 if p_action = 'update_metadata' then
  -- Edição de METADADOS de rascunho (migração 20261218220000): rótulo,
  -- turno, modalidade e vigências. Nasce da trava real dos rascunhos
  -- importados do e-ORBIT salvos sem turno/vigência (Administração
  -- grade 06 e Direito grade 01): a publicação exige os quatro campos,
  -- mas não havia caminho para preenchê-los num rascunho já salvo — o
  -- cartão só oferecia Conferir/Publicar/Arquivar e o painel de
  -- conferência não tem campo editável. A ação NÃO toca componentes,
  -- grupos, CH declarada nem fonte: é só o metadado que faltava,
  -- gravado com auditoria própria ('update_metadata', antes/depois).
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  if m.status <> 'draft' then
   raise exception 'Matriz % é imutável. Abra uma nova versão para corrigir.',
     case m.status when 'published' then 'publicada' else 'arquivada' end using errcode='23514';
  end if;
  v_label := btrim(coalesce(p_payload->>'label',''));
  v_shift := btrim(coalesce(p_payload->>'shift',''));
  v_modality := btrim(coalesce(p_payload->>'modality',''));
  v_from := nullif(btrim(coalesce(p_payload->>'validFromSemester','')),'');
  v_to := nullif(btrim(coalesce(p_payload->>'validToSemester','')),'');
  if length(v_label) not between 1 and 80 then
   raise exception 'Informe o rótulo da matriz (ex.: Matriz 2).' using errcode='22023';
  end if;
  if (v_from is not null and v_from !~ '^\d{4}/[12]$')
     or (v_to is not null and v_to !~ '^\d{4}/[12]$') then
   raise exception 'Vigência deve ser semestre no formato AAAA/1 ou AAAA/2.' using errcode='22023';
  end if;
  insert into vertice_private.vertice_curricular_matrix_audit(
    matrix_id, institution_id, actor_id, action, details)
  values (m.id, p_institution, uid, 'update_metadata', jsonb_build_object(
    'from', jsonb_build_object('label', m.label, 'shift', m.shift, 'modality', m.modality,
      'validFromSemester', m.valid_from_semester, 'validToSemester', m.valid_to_semester),
    'to', jsonb_build_object('label', v_label, 'shift', v_shift, 'modality', v_modality,
      'validFromSemester', v_from, 'validToSemester', v_to)));
  update vertice_private.vertice_curricular_matrices set
    label = v_label, shift = v_shift, modality = v_modality,
    valid_from_semester = v_from, valid_to_semester = v_to,
    updated_at = now()
  where id = m.id returning * into m;
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version);
 end if;

 if p_action = 'update_source_note' then
  -- Observação de pendência da fonte (decisão de Virgilio, 2026-12-22,
  -- família 'matrizes erradas/incompletas da fonte'): camada de
  -- ANOTAÇÃO sobre a matriz. Não é edição da matriz: funciona em
  -- QUALQUER estado (rascunho, publicada ou arquivada) justamente
  -- porque não toca em componentes, grupos, metadados, CH declarada,
  -- fonte nem estado — a imutabilidade da matriz publicada permanece
  -- intacta. Grava SOMENTE source_note/source_note_by/source_note_at
  -- (nem updated_at muda) e registra o evento 'source_note' na
  -- auditoria, com texto anterior e novo, para o histórico completo
  -- ficar consultável no detalhe da matriz.
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  v_note := btrim(coalesce(p_payload->>'note',''));
  if length(v_note) not between 1 and 2000 then
   raise exception 'Informe a observação de pendência da fonte (1 a 2000 caracteres).' using errcode='22023';
  end if;
  insert into vertice_private.vertice_curricular_matrix_audit(
    matrix_id, institution_id, actor_id, action, details)
  values (m.id, p_institution, uid, 'source_note', jsonb_build_object(
    'from', m.source_note, 'to', v_note, 'actorRole', v_role,
    'matrixStatus', m.status));
  update vertice_private.vertice_curricular_matrices set
    source_note = v_note, source_note_by = uid, source_note_at = now()
  where id = m.id returning * into m;
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version,
                            'sourceNote', m.source_note, 'sourceNoteBy', m.source_note_by,
                            'sourceNoteAt', m.source_note_at);
 end if;

 if p_action = 'publish' then
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  if m.status <> 'draft' then
   raise exception 'Somente matriz em rascunho pode ser publicada; publicada é imutável.' using errcode='23514';
  end if;
  if length(btrim(m.label)) = 0 or length(btrim(m.shift)) = 0
     or length(btrim(m.modality)) = 0 or m.valid_from_semester is null then
   raise exception 'Antes de publicar, informe rótulo, turno, modalidade e vigência inicial.' using errcode='23514';
  end if;
  -- CH declarada pode ser informada na publicação apenas se ainda não houver
  -- uma registrada; trocar a declarada de rascunho existente é curadoria.
  if nullif(p_payload->>'totalHoursDeclared','') is not null then
   if coalesce(p_payload->>'totalHoursDeclared','') !~ '^\d{1,5}$'
      or (p_payload->>'totalHoursDeclared')::integer <= 0 then
    raise exception 'CH total declarada inválida.' using errcode='22023';
   end if;
   if m.total_hours_declared is not null
      and m.total_hours_declared <> (p_payload->>'totalHoursDeclared')::integer then
    raise exception 'CH declarada já registrada (%h); corrija na curadoria antes de publicar.',
      m.total_hours_declared using errcode='23514';
   end if;
   update vertice_private.vertice_curricular_matrices
      set total_hours_declared = (p_payload->>'totalHoursDeclared')::integer, updated_at = now()
    where id = m.id returning * into m;
  end if;
  if m.total_hours_declared is null then
   raise exception 'Informe a CH total declarada para conferir o fechamento antes de publicar.' using errcode='23514';
  end if;
  select count(*), coalesce(sum(hours_total),0),
         coalesce(sum(hours_total) filter (where kind = 'atividades_complementares'),0),
         count(*) filter (where kind = 'atividades_complementares'),
         coalesce(max(period),1), coalesce(max(sort_order),0)
    into v_count, v_hours, v_ac_hours, v_ac_count, v_max_period, v_max_sort
    from vertice_private.vertice_curricular_components where matrix_id = m.id;
  -- Códigos repetidos (decisão de Virgilio, 2026-12-18 — migração
  -- 20261218210000): na matriz OFICIAL importada do e-ORBIT
  -- (source_kind = 'eorbit'), a repetição é dado da fonte e NÃO impede
  -- publicar — ela é coletada aqui e gravada como pendência auditável
  -- (evento 'duplicate_codes_pendency' + campo duplicateCodes do evento
  -- 'publish' e do retorno). Em qualquer outra origem (grades em Word,
  -- matriz criada/editada manualmente, origem não registrada), a
  -- publicação segue BLOQUEADA como desde a migração 20261218190000.
  -- Nada é deduplicado, renomeado ou sufixado: as linhas da fonte são
  -- preservadas, e o casamento de históricos por código ambíguo já cai
  -- como pendência pela regra vigente dos históricos.
  select coalesce(array_agg(d.code order by d.code), '{}'::text[])
    into v_duplicate_codes
    from (select min(k.code) as code
            from vertice_private.vertice_curricular_components k
           where k.matrix_id = m.id
           group by lower(btrim(k.code)) having count(*) > 1) d;
  if coalesce(array_length(v_duplicate_codes, 1), 0) > 0
     and m.source_kind is distinct from 'eorbit' then
   raise exception 'Códigos de componente repetidos na matriz: corrija os códigos repetidos na curadoria antes de publicar. A publicação com código repetido só é admitida na matriz oficial importada do e-ORBIT, em que a repetição é dado da fonte e fica registrada como pendência.' using errcode='23514';
  end if;
  if v_count = 0 or v_hours = 0 then
   raise exception 'Componentes sem carga horária na fonte (soma %h): a divergência não é das Atividades Complementares e precisa de curadoria da CH dos componentes.', v_hours using errcode='23514';
  end if;
  v_diff := m.total_hours_declared - v_hours;
  if v_diff <> 0 then
   v_new_ac := v_ac_hours + v_diff;
   v_cap := greatest(200, ceil(m.total_hours_declared * 0.10)::integer);
   if coalesce(p_payload->>'registerChDivergencePendency','') not in ('','true','false') then
    raise exception 'Requisição inválida.' using errcode='22023';
   end if;
   if coalesce(p_payload->>'registerChDivergencePendency','') = 'true' then
    -- Pendência de divergência da fonte oficial (decisões de Virgilio,
    -- 2026-12-18 e 2026-12-19): SOMENTE a matriz oficial do e-ORBIT
    -- pode publicar sem tocar nas AC, com a divergência registrada em
    -- auditoria própria ('ch_divergence_pendency'). Desde 2026-12-19
    -- vale para QUALQUER tamanho de divergência: a escolha entre
    -- ajustar as AC e registrar a pendência é de quem publica, não do
    -- tamanho da divergência. Nas demais origens, o pedido cai nas
    -- MESMAS mensagens de bloqueio do ajuste forçado.
    if m.source_kind is distinct from 'eorbit' then
     if v_new_ac <= 0 then
      raise exception 'A divergência de %h não cabe nas Atividades Complementares (%h): o ajuste deixaria as AC em %h. Corrija na curadoria.',
        -v_diff, v_ac_hours, v_new_ac using errcode='23514';
     end if;
     if v_new_ac > v_cap then
      raise exception 'A divergência de %h levaria as Atividades Complementares de %h para %h, acima do teto de plausibilidade de %h (10%% da CH declarada). A causa é outra: corrija na curadoria, sem forçar as AC.',
        -v_diff, v_ac_hours, v_new_ac, v_cap using errcode='23514';
     end if;
     raise exception 'Soma dos componentes (%h) diverge da CH total declarada (%h). Valide a divergência atribuindo o ajuste às Atividades Complementares ou corrija na curadoria antes de publicar.',
       v_hours, m.total_hours_declared using errcode='23514';
    end if;
    v_ch_divergence := jsonb_build_object(
      'hoursSum', v_hours, 'totalHoursDeclared', m.total_hours_declared,
      'divergence', v_hours - m.total_hours_declared,
      'divergencePercent', round(((v_hours - m.total_hours_declared)::numeric * 100)
        / nullif(m.total_hours_declared, 0), 1),
      'acHours', v_ac_hours, 'acCap', v_cap, 'sourceKind', m.source_kind,
      'pendencyOrigin', 'client-flag',
      'note', 'Divergência de CH vinda da matriz oficial do e-ORBIT publicada como pendência de conferência por escolha de quem publica (decisões de Virgilio, 2026-12-18 e 2026-12-19). Nenhum ajuste foi feito nas Atividades Complementares.');
   end if;
   if coalesce(p_payload->>'adjustComplementary','') not in ('','true','false') then
    raise exception 'Requisição inválida.' using errcode='22023';
   end if;
   if v_ch_divergence is null
      and m.source_kind = 'eorbit'
      and coalesce(p_payload->>'adjustComplementary','') is distinct from 'true'
      and (v_new_ac <= 0 or v_new_ac > v_cap) then
    -- Fallback do servidor (correção de 2026-12-19): a matriz OFICIAL
    -- do e-ORBIT cuja divergência NÃO cabe no ajuste plausível das AC
    -- e cujo pedido NÃO é de ajuste publica com a divergência como
    -- pendência — a regra do coordenador garantida no servidor, sem
    -- depender da flag do cliente. Sem este fallback, o pedido caía
    -- na mensagem genérica "atribuindo o ajuste às Atividades
    -- Complementares", um beco sem saída: o ajuste também seria
    -- recusado pelo teto. A origem fica registrada no objeto da
    -- pendência ('pendencyOrigin' = 'server-fallback') e no evento
    -- 'ch_divergence_pendency', como no caminho explícito.
    v_ch_divergence := jsonb_build_object(
      'hoursSum', v_hours, 'totalHoursDeclared', m.total_hours_declared,
      'divergence', v_hours - m.total_hours_declared,
      'divergencePercent', round(((v_hours - m.total_hours_declared)::numeric * 100)
        / nullif(m.total_hours_declared, 0), 1),
      'acHours', v_ac_hours, 'acCap', v_cap, 'sourceKind', m.source_kind,
      'pendencyOrigin', 'server-fallback',
      'note', 'Divergência de CH vinda da matriz oficial do e-ORBIT publicada como pendência de conferência (decisão de Virgilio, 2026-12-18), registrada pelo servidor sem a flag explícita do cliente: a divergência não cabe no ajuste plausível das Atividades Complementares e nenhum ajuste foi pedido. Nenhum ajuste foi feito nas Atividades Complementares.');
   end if;
   if v_ch_divergence is null then
   -- Validação da divergência atribuída às AC (decisão de Virgilio,
   -- 2026-12-17): ajuste explícito, fundamentado e auditado; nunca forçado.
   if coalesce(p_payload->>'adjustComplementary','') not in ('true','false') then
    raise exception 'Requisição inválida.' using errcode='22023';
   end if;
   if (p_payload->>'adjustComplementary')::boolean is not true then
    raise exception 'Soma dos componentes (%h) diverge da CH total declarada (%h). Valide a divergência atribuindo o ajuste às Atividades Complementares ou corrija na curadoria antes de publicar.',
      v_hours, m.total_hours_declared using errcode='23514';
   end if;
   v_justification := btrim(coalesce(p_payload->>'justification',''));
   if length(v_justification) not between 10 and 500 then
    raise exception 'Informe o fundamento da atribuição às Atividades Complementares (10 a 500 caracteres) para a auditoria.' using errcode='22023';
   end if;
   if v_new_ac <= 0 then
    raise exception 'A divergência de %h não cabe nas Atividades Complementares (%h): o ajuste deixaria as AC em %h. Corrija na curadoria.',
      -v_diff, v_ac_hours, v_new_ac using errcode='23514';
   end if;
   if v_new_ac > v_cap then
    raise exception 'A divergência de %h levaria as Atividades Complementares de %h para %h, acima do teto de plausibilidade de %h (10%% da CH declarada). A causa é outra: corrija na curadoria, sem forçar as AC.',
      -v_diff, v_ac_hours, v_new_ac, v_cap using errcode='23514';
   end if;
   end if;
   if v_ch_divergence is null then
   v_created_code := null;
   if v_ac_count = 0 then
    v_created_code := 'AC-AJUSTE';
    v_take := 1;
    while exists(select 1 from vertice_private.vertice_curricular_components k
                  where k.matrix_id = m.id and lower(k.code) = lower(v_created_code)) loop
     v_take := v_take + 1;
     v_created_code := 'AC-AJUSTE-' || v_take::text;
    end loop;
    insert into vertice_private.vertice_curricular_components(
      matrix_id, code, name, name_norm, period, kind, hours_total, repeatable, sort_order)
    values (m.id, v_created_code, 'Atividades Complementares', 'atividades complementares',
            v_max_period::smallint, 'atividades_complementares', v_new_ac, true, v_max_sort + 1);
   elsif v_diff > 0 then
    update vertice_private.vertice_curricular_components set hours_total = hours_total + v_diff
     where id = (select k.id from vertice_private.vertice_curricular_components k
                  where k.matrix_id = m.id and k.kind = 'atividades_complementares'
                  order by k.hours_total desc, k.sort_order limit 1);
   else
    -- Redução distribuída sem zerar componente enquanto houver AC total.
    v_remaining := -v_diff;
    for rec in select k.id, k.hours_total from vertice_private.vertice_curricular_components k
                where k.matrix_id = m.id and k.kind = 'atividades_complementares'
                order by k.hours_total desc, k.sort_order loop
     exit when v_remaining <= 0;
     v_take := least(greatest(rec.hours_total - 1, 0), v_remaining);
     if v_take > 0 then
      update vertice_private.vertice_curricular_components
         set hours_total = hours_total - v_take where id = rec.id;
      v_remaining := v_remaining - v_take;
     end if;
    end loop;
    for rec in select k.id, k.hours_total from vertice_private.vertice_curricular_components k
                where k.matrix_id = m.id and k.kind = 'atividades_complementares'
                order by k.hours_total asc, k.sort_order loop
     exit when v_remaining <= 0;
     v_take := least(rec.hours_total, v_remaining);
     if v_take > 0 then
      update vertice_private.vertice_curricular_components
         set hours_total = hours_total - v_take where id = rec.id;
      v_remaining := v_remaining - v_take;
     end if;
    end loop;
   end if;
   insert into vertice_private.vertice_curricular_requirement_groups(matrix_id, kind, min_hours)
   values (m.id, 'atividades_complementares', v_new_ac)
   on conflict (matrix_id, kind) do update set min_hours = excluded.min_hours;
   v_adjustment := jsonb_build_object(
     'adjustment', v_diff, 'acHoursBefore', v_ac_hours, 'acHoursAfter', v_new_ac,
     'acComponentCountBefore', v_ac_count, 'createdComponentCode', v_created_code,
     'hoursSumBefore', v_hours, 'totalHoursDeclared', m.total_hours_declared,
     'justification', v_justification);
   insert into vertice_private.vertice_curricular_matrix_audit(
     matrix_id, institution_id, actor_id, action, details)
   values (m.id, p_institution, uid, 'ac_adjustment', v_adjustment);
   select count(*), coalesce(sum(hours_total),0) into v_count, v_hours
     from vertice_private.vertice_curricular_components where matrix_id = m.id;
   end if;
  end if;
  if v_hours <> m.total_hours_declared and v_ch_divergence is null then
   raise exception 'Soma dos componentes (%h) diverge da CH total declarada (%h). Corrija na curadoria antes de publicar.',
     v_hours, m.total_hours_declared using errcode='23514';
  end if;
  -- Nova versão da mesma chave substitui a publicada anterior (arquivada, não apagada).
  update vertice_private.vertice_curricular_matrices set status = 'archived', updated_at = now()
   where course_id = m.course_id and status = 'published' and id <> m.id
     and lower(btrim(label)) = lower(btrim(m.label))
     and lower(btrim(shift)) = lower(btrim(m.shift))
     and lower(btrim(modality)) = lower(btrim(m.modality))
     and valid_from_semester = m.valid_from_semester;
  update vertice_private.vertice_curricular_matrices
     set status = 'published', published_by = uid, published_at = now(), updated_at = now()
   where id = m.id returning * into m;
  insert into vertice_private.vertice_curricular_matrix_audit(
    matrix_id, institution_id, actor_id, action, details)
  values (m.id, p_institution, uid, 'publish', jsonb_build_object(
    'version', m.version, 'componentCount', v_count, 'hoursSum', v_hours,
    'totalHoursDeclared', m.total_hours_declared, 'adjustment', v_adjustment,
    'sourceKind', m.source_kind, 'duplicateCodes', v_duplicate_codes,
    'chDivergencePendency', v_ch_divergence));
  if coalesce(array_length(v_duplicate_codes, 1), 0) > 0 then
   -- Pendência registrada: a matriz oficial foi publicada COM códigos
   -- repetidos da fonte. Fica em auditoria própria, visível na tela da
   -- matriz, para conferência da curadoria — nunca escondida.
   insert into vertice_private.vertice_curricular_matrix_audit(
     matrix_id, institution_id, actor_id, action, details)
   values (m.id, p_institution, uid, 'duplicate_codes_pendency', jsonb_build_object(
     'codes', v_duplicate_codes, 'sourceKind', m.source_kind,
     'note', 'Códigos repetidos vindos da matriz oficial do e-ORBIT, publicados como pendência de conferência (decisão de Virgilio, 2026-12-18). Linhas preservadas: sem deduplicar, sem renomear, sem sufixo.'));
  end if;
  if v_ch_divergence is not null then
   -- Pendência registrada: a matriz oficial foi publicada COM a
   -- divergência de CH da fonte, sem nenhum ajuste nas Atividades
   -- Complementares. Fica em auditoria própria,
   -- visível na tela da matriz, para conferência da curadoria.
   insert into vertice_private.vertice_curricular_matrix_audit(
     matrix_id, institution_id, actor_id, action, details)
   values (m.id, p_institution, uid, 'ch_divergence_pendency', v_ch_divergence);
  end if;
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version,
                            'componentCount', v_count, 'hoursSum', v_hours,
                            'adjustment', v_adjustment,
                            'duplicateCodes', v_duplicate_codes,
                            'chDivergencePendency', v_ch_divergence);
 end if;

 if p_action = 'archive' then
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  if m.status = 'archived' then
   raise exception 'Matriz já está arquivada.' using errcode='23514';
  end if;
  update vertice_private.vertice_curricular_matrices
     set status = 'archived', updated_at = now() where id = m.id returning * into m;
  insert into vertice_private.vertice_curricular_matrix_audit(
    matrix_id, institution_id, actor_id, action, details)
  values (m.id, p_institution, uid, 'archive', jsonb_build_object('version', m.version));
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version);
 end if;

 if p_action = 'new_version' then
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  insert into vertice_private.vertice_curricular_matrices(
    institution_id, course_id, label, shift, modality, valid_from_semester,
    valid_to_semester, status, version, total_hours_declared, source_filename,
    source_sha256, source_kind, created_by)
  values (m.institution_id, m.course_id, m.label, m.shift, m.modality,
    m.valid_from_semester, m.valid_to_semester, 'draft',
    coalesce((select max(x.version) from vertice_private.vertice_curricular_matrices x
               where x.course_id = m.course_id
                 and lower(btrim(x.label)) = lower(btrim(m.label))
                 and lower(btrim(x.shift)) = lower(btrim(m.shift))
                 and lower(btrim(x.modality)) = lower(btrim(m.modality))
                 and coalesce(x.valid_from_semester,'') = coalesce(m.valid_from_semester,'')), m.version) + 1,
    m.total_hours_declared, m.source_filename, m.source_sha256, m.source_kind, uid)
  returning * into m;
  -- Cópia com códigos estáveis; pré-requisitos religados pelo código.
  insert into vertice_private.vertice_curricular_components(
    matrix_id, code, name, name_norm, period, kind, class_code, hours_total,
    hours_theory, hours_practice, hours_extension, repeatable, sort_order)
  select m.id, k.code, k.name, k.name_norm, k.period, k.kind, k.class_code,
         k.hours_total, k.hours_theory, k.hours_practice, k.hours_extension,
         k.repeatable, k.sort_order
    from vertice_private.vertice_curricular_components k
   where k.matrix_id = (p_payload->>'matrixId')::uuid;
  insert into vertice_private.vertice_curricular_prerequisites(
    component_id, prerequisite_component_id, raw_text, kind, resolved)
  select nc.id, nt.id, pr.raw_text, pr.kind, nt.id is not null
    from vertice_private.vertice_curricular_prerequisites pr
    join vertice_private.vertice_curricular_components oc on oc.id = pr.component_id
    join vertice_private.vertice_curricular_components nc
      on nc.matrix_id = m.id and nc.code = oc.code
    left join vertice_private.vertice_curricular_components ot
      on ot.id = pr.prerequisite_component_id
    left join vertice_private.vertice_curricular_components nt
      on nt.matrix_id = m.id and nt.code = ot.code
   where oc.matrix_id = (p_payload->>'matrixId')::uuid;
  insert into vertice_private.vertice_curricular_requirement_groups(
    matrix_id, kind, min_hours, min_components)
  select m.id, g.kind, g.min_hours, g.min_components
    from vertice_private.vertice_curricular_requirement_groups g
   where g.matrix_id = (p_payload->>'matrixId')::uuid;
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version);
 end if;

 raise exception 'Operação inválida.' using errcode='22023';
end $$;

revoke all on function public.vertice_curricular_matrices(uuid,uuid,text,jsonb) from public, anon;
grant execute on function public.vertice_curricular_matrices(uuid,uuid,text,jsonb) to authenticated;

notify pgrst, 'reload schema';

commit;
