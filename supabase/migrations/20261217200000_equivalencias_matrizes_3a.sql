-- Matrizes e Integralização 360° — etapa 3a: ajuste de matrizes por equivalências
-- (confronto entre matrizes HOSPEDADAS).
--
-- Escopo: conjuntos de equivalência versionados entre duas matrizes do módulo,
-- itens com decisão humana registrada, origens com snapshot e aliases aprendidos.
-- Fora deste PR: origem externa completa, absorção do banco de precedentes
-- (PR #332) e decisão individual do aluno (etapas 3b/3c); histórico/trajetória
-- são a etapa 2. Nada é deferido automaticamente: o motor no cliente propõe
-- candidatos; quem grava homologação é pessoa com papel, escopo e fundamento.
--
-- Regras garantidas no servidor (não só na interface):
--   * conjunto publicado só aponta para matriz publicada/arquivada (imutável);
--     entre rascunhos, apenas candidatas de trabalho e simulação;
--   * conjunto publicado é imutável: correção abre nova versão;
--   * item homologado/indeferido exige fundamento; item homologado nunca é
--     apagado nem editado no lugar — mudança revoga o anterior e insere novo
--     item que o sucede (supersedes_item_id);
--   * régua de CH da política do conjunto: integral exige razão >= limiar
--     integral (padrão 75%); parcial exige >= 50% e complementação descrita;
--     abaixo disso, só conjunto N→1 (soma das origens) ou grupo de CH;
--   * origem não é consumida duas vezes entre homologadas do mesmo conjunto;
--     destino coberto duas vezes só com conflito registrado (conflict_note);
--   * uma publicada por (origem, destino, finalidade); publicar nova versão
--     arquiva a anterior preservando o conteúdo;
--   * regra do Virgilio (17/12/2026): casamento lógico determinístico e sem
--     ambiguidade (código exato, ou nome normalizado exato + mesma CH +
--     período compatível, origem única) é homologado automaticamente, com a
--     regra gravada em auto_rule e como fundamento (auditoria, reversível por
--     decisão humana). O servidor revalida as condições do casamento lógico;
--     todo o resto é pendência de validação humana com fundamento obrigatório.
--
-- Aplicação: manual na Supabase após o merge, registrando a versão do nome do
-- arquivo em supabase_migrations.schema_migrations (ver supabase/MIGRACOES.md).
-- Idempotente: pode ser reaplicada sem duplicar objetos nem dados.
--
-- Rollback (manual, somente se nenhum conjunto real tiver sido cadastrado):
--   drop function if exists public.vertice_curricular_equivalences(uuid,text,jsonb);
--   drop table if exists vertice_private.vertice_discipline_aliases;
--   drop table if exists vertice_private.vertice_equivalence_item_sources;
--   drop table if exists vertice_private.vertice_equivalence_items;
--   drop table if exists vertice_private.vertice_equivalence_sets;
--   notify pgrst, 'reload schema';
begin;

do $$
begin
 if to_regnamespace('vertice_private') is null then
  raise exception 'Pré-requisito ausente: schema vertice_private.';
 end if;
 if to_regclass('vertice_private.vertice_curricular_matrices') is null
    or to_regclass('vertice_private.vertice_curricular_components') is null then
  raise exception 'Pré-requisito ausente: matrizes da etapa 1 (20261217190000). Aplique-a antes.';
 end if;
 if to_regprocedure('vertice_private.member_role(uuid)') is null then
  raise exception 'Pré-requisito ausente: vertice_private.member_role(uuid) (papel + MFA).';
 end if;
end $$;

create table if not exists vertice_private.vertice_equivalence_sets (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 purpose text not null default 'alinhamento'
   check (purpose in ('migracao','aproveitamento','alinhamento')),
 source_matrix_id uuid not null
   references vertice_private.vertice_curricular_matrices(id),
 target_matrix_id uuid not null
   references vertice_private.vertice_curricular_matrices(id),
 status text not null default 'draft' check (status in ('draft','published','archived')),
 version integer not null default 1 check (version >= 1),
 policy jsonb not null default '{}'::jsonb,
 created_by uuid,
 published_by uuid,
 published_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (jsonb_typeof(policy) = 'object'),
 check (status <> 'published' or (published_by is not null and published_at is not null))
);

create table if not exists vertice_private.vertice_equivalence_items (
 id uuid primary key default gen_random_uuid(),
 set_id uuid not null references vertice_private.vertice_equivalence_sets(id) on delete cascade,
 target_component_id uuid references vertice_private.vertice_curricular_components(id),
 target_group_kind text check (target_group_kind in ('optativas','atividades_complementares','extensao')),
 outcome text not null default 'integral'
   check (outcome in ('integral','parcial_complementacao','grupo_ch')),
 hours_recognized integer check (hours_recognized is null or hours_recognized >= 0),
 complement_hours integer check (complement_hours is null or complement_hours >= 0),
 complement_description text,
 state text not null default 'candidata'
   check (state in ('candidata','homologada','indeferida','revogada')),
 fundamento text,
 evidencia_ref text,
 conflict_note text,
 auto_rule text,
 match_kind text,
 confidence numeric(4,3) check (confidence is null or (confidence >= 0 and confidence <= 1)),
 decided_by uuid,
 decided_at timestamptz,
 supersedes_item_id uuid references vertice_private.vertice_equivalence_items(id),
 created_at timestamptz not null default now(),
 check ((target_component_id is null) <> (target_group_kind is null)),
 check (outcome <> 'grupo_ch' or target_group_kind is not null),
 check (state not in ('homologada','indeferida')
        or (length(btrim(coalesce(fundamento,''))) >= 3
            and decided_by is not null and decided_at is not null)),
 check (outcome <> 'parcial_complementacao' or state <> 'homologada'
        or length(btrim(coalesce(complement_description,''))) >= 3)
);

create table if not exists vertice_private.vertice_equivalence_item_sources (
 id uuid primary key default gen_random_uuid(),
 item_id uuid not null references vertice_private.vertice_equivalence_items(id) on delete cascade,
 source_component_id uuid references vertice_private.vertice_curricular_components(id),
 source_code_snapshot text not null,
 source_name_snapshot text not null,
 source_name_norm_snapshot text not null,
 source_hours_snapshot integer not null default 0 check (source_hours_snapshot >= 0),
 source_period_snapshot smallint,
 source_kind_snapshot text,
 role text not null default 'principal' check (role in ('principal','complementar')),
 unique (item_id, source_code_snapshot, source_name_norm_snapshot)
);

create table if not exists vertice_private.vertice_discipline_aliases (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 name_norm_origem text not null,
 target_component_id uuid not null
   references vertice_private.vertice_curricular_components(id) on delete cascade,
 learned_from text not null default 'equivalencia_homologada',
 created_by uuid,
 created_at timestamptz not null default now(),
 unique (institution_id, name_norm_origem, target_component_id)
);

create unique index if not exists vertice_equivalence_sets_published_key
 on vertice_private.vertice_equivalence_sets (source_matrix_id, target_matrix_id, purpose)
 where status = 'published';
create unique index if not exists vertice_equivalence_sets_version_key
 on vertice_private.vertice_equivalence_sets (source_matrix_id, target_matrix_id, purpose, version);
create index if not exists vertice_equivalence_sets_institution
 on vertice_private.vertice_equivalence_sets (institution_id, status);
create index if not exists vertice_equivalence_items_set
 on vertice_private.vertice_equivalence_items (set_id, state);
create index if not exists vertice_equivalence_item_sources_item
 on vertice_private.vertice_equivalence_item_sources (item_id);

alter table vertice_private.vertice_equivalence_sets enable row level security;
alter table vertice_private.vertice_equivalence_items enable row level security;
alter table vertice_private.vertice_equivalence_item_sources enable row level security;
alter table vertice_private.vertice_discipline_aliases enable row level security;
revoke all on vertice_private.vertice_equivalence_sets,
              vertice_private.vertice_equivalence_items,
              vertice_private.vertice_equivalence_item_sources,
              vertice_private.vertice_discipline_aliases
 from public, anon, authenticated;

create or replace function public.vertice_curricular_equivalences(
 p_institution uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 v_role text;
 v_write_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','coordenador','nde'];
 v_read_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','cpa','coordenador','nde'];
 s vertice_private.vertice_equivalence_sets;
 src vertice_private.vertice_curricular_matrices;
 tgt vertice_private.vertice_curricular_matrices;
 item jsonb; srcc jsonb;
 v_purpose text; v_policy jsonb;
 v_integral_min numeric; v_partial_min numeric;
 v_item_id uuid; v_target_hours integer; v_source_hours integer; v_ratio numeric;
 v_existing record; v_matched uuid[] := '{}';
 v_count integer;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 if p_institution is null then raise exception 'Instituição obrigatória.' using errcode='22023'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then
  raise exception 'Acesso institucional ou verificação de segurança (MFA) pendente.' using errcode='42501';
 end if;
 if p_action not in ('list_sets','get_set','save_set','publish_set','archive_set','new_version') then
  raise exception 'Operação inválida.' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object' then
  raise exception 'Requisição inválida.' using errcode='22023';
 end if;
 if p_action in ('list_sets','get_set') and not (v_role = any(v_read_roles)) then
  raise exception 'Seu perfil não acessa as equivalências curriculares.' using errcode='42501';
 end if;
 if p_action not in ('list_sets','get_set') and not (v_role = any(v_write_roles)) then
  raise exception 'Equivalências são decididas pela gestão, pela coordenação ou pelo NDE.' using errcode='42501';
 end if;

 -- Conjunto e matrizes alvo, sempre validados na instituição.
 if nullif(p_payload->>'setId','') is not null then
  select * into s from vertice_private.vertice_equivalence_sets
   where id = (p_payload->>'setId')::uuid and institution_id = p_institution;
  if not found then raise exception 'Conjunto de equivalências não encontrado nesta instituição.' using errcode='42501'; end if;
 end if;
 if s.id is not null then
  select * into src from vertice_private.vertice_curricular_matrices where id = s.source_matrix_id;
  select * into tgt from vertice_private.vertice_curricular_matrices where id = s.target_matrix_id;
 else
  if nullif(p_payload->>'sourceMatrixId','') is not null then
   select * into src from vertice_private.vertice_curricular_matrices
    where id = (p_payload->>'sourceMatrixId')::uuid and institution_id = p_institution;
   if not found then raise exception 'Matriz de origem não encontrada nesta instituição.' using errcode='42501'; end if;
  end if;
  if nullif(p_payload->>'targetMatrixId','') is not null then
   select * into tgt from vertice_private.vertice_curricular_matrices
    where id = (p_payload->>'targetMatrixId')::uuid and institution_id = p_institution;
   if not found then raise exception 'Matriz de destino não encontrada nesta instituição.' using errcode='42501'; end if;
  end if;
 end if;
 -- Escopo de curso: coordenação/NDE precisam de vínculo nos dois cursos.
 if v_role in ('coordenador','nde') then
  if src.id is not null and not exists(
      select 1 from public.vertice_learning_staff_scope sc
       where sc.user_id = uid and sc.institution_id = p_institution
         and sc.course_id = src.course_id and sc.active) then
   raise exception 'Seu vínculo com o curso da matriz de origem precisa ser validado pela gestão.' using errcode='42501';
  end if;
  if tgt.id is not null and not exists(
      select 1 from public.vertice_learning_staff_scope sc
       where sc.user_id = uid and sc.institution_id = p_institution
         and sc.course_id = tgt.course_id and sc.active) then
   raise exception 'Seu vínculo com o curso da matriz de destino precisa ser validado pela gestão.' using errcode='42501';
  end if;
 end if;

 if p_action = 'list_sets' then
  return jsonb_build_object(
   'canWrite', v_role = any(v_write_roles),
   'sets', coalesce((
     select jsonb_agg(jsonb_build_object(
       'id', x.id, 'purpose', x.purpose, 'status', x.status, 'version', x.version,
       'policy', x.policy, 'publishedAt', x.published_at, 'updatedAt', x.updated_at,
       'sourceMatrixId', x.source_matrix_id, 'targetMatrixId', x.target_matrix_id,
       'sourceLabel', sm.label, 'sourceStatus', sm.status, 'sourceCourseName', sc.name,
       'targetLabel', tm.label, 'targetStatus', tm.status, 'targetCourseName', tc.name,
       'itemCounts', coalesce((
         select jsonb_object_agg(state, n) from (
           select state, count(*) as n from vertice_private.vertice_equivalence_items i
            where i.set_id = x.id group by state) q), '{}'::jsonb)
     ) order by x.updated_at desc)
     from vertice_private.vertice_equivalence_sets x
     join vertice_private.vertice_curricular_matrices sm on sm.id = x.source_matrix_id
     join vertice_private.vertice_curricular_matrices tm on tm.id = x.target_matrix_id
     join public.vertice_courses sc on sc.id = sm.course_id
     join public.vertice_courses tc on tc.id = tm.course_id
     where x.institution_id = p_institution
       and (v_role not in ('coordenador','nde') or (
         exists(select 1 from public.vertice_learning_staff_scope q
                 where q.user_id = uid and q.institution_id = p_institution
                   and q.course_id = sm.course_id and q.active)
         and exists(select 1 from public.vertice_learning_staff_scope q
                 where q.user_id = uid and q.institution_id = p_institution
                   and q.course_id = tm.course_id and q.active)))
   ), '[]'::jsonb));
 end if;

 if p_action = 'get_set' then
  if s.id is null then raise exception 'Informe o conjunto.' using errcode='22023'; end if;
  return jsonb_build_object(
   'canWrite', v_role = any(v_write_roles),
   'set', jsonb_build_object(
     'id', s.id, 'purpose', s.purpose, 'status', s.status, 'version', s.version,
     'policy', s.policy, 'publishedAt', s.published_at, 'updatedAt', s.updated_at,
     'sourceMatrixId', s.source_matrix_id, 'targetMatrixId', s.target_matrix_id,
     'sourceStatus', src.status, 'targetStatus', tgt.status),
   'items', coalesce((
     select jsonb_agg(jsonb_build_object(
       'id', i.id, 'targetComponentId', i.target_component_id,
       'targetCode', (select k.code from vertice_private.vertice_curricular_components k
                       where k.id = i.target_component_id),
       'targetGroupKind', i.target_group_kind, 'outcome', i.outcome,
       'hoursRecognized', i.hours_recognized, 'complementHours', i.complement_hours,
       'complementDescription', i.complement_description, 'state', i.state,
       'fundamento', i.fundamento, 'evidenciaRef', i.evidencia_ref,
       'conflictNote', i.conflict_note, 'autoRule', i.auto_rule, 'matchKind', i.match_kind,
       'confidence', i.confidence, 'decidedAt', i.decided_at,
       'supersedesItemId', i.supersedes_item_id,
       'sources', coalesce((
         select jsonb_agg(jsonb_build_object(
           'sourceComponentId', o.source_component_id, 'code', o.source_code_snapshot,
           'name', o.source_name_snapshot, 'nameNorm', o.source_name_norm_snapshot,
           'hoursTotal', o.source_hours_snapshot, 'period', o.source_period_snapshot,
           'kind', o.source_kind_snapshot, 'role', o.role) order by o.source_code_snapshot)
         from vertice_private.vertice_equivalence_item_sources o where o.item_id = i.id
       ), '[]'::jsonb)
     ) order by i.created_at)
     from vertice_private.vertice_equivalence_items i where i.set_id = s.id
   ), '[]'::jsonb),
   'aliases', coalesce((
     select jsonb_agg(jsonb_build_object('nameNormOrigem', a.name_norm_origem,
       'targetCode', k.code) order by a.name_norm_origem)
     from vertice_private.vertice_discipline_aliases a
     join vertice_private.vertice_curricular_components k on k.id = a.target_component_id
     where a.institution_id = p_institution and k.matrix_id = s.target_matrix_id
   ), '[]'::jsonb));
 end if;

 if p_action = 'save_set' then
  if src.id is null or tgt.id is null then
   raise exception 'Informe a matriz de origem e a matriz de destino.' using errcode='22023';
  end if;
  v_purpose := coalesce(nullif(p_payload->>'purpose',''), 'alinhamento');
  if v_purpose not in ('migracao','aproveitamento','alinhamento') then
   raise exception 'Finalidade inválida.' using errcode='22023';
  end if;
  v_policy := coalesce(p_payload->'policy', '{}'::jsonb);
  if jsonb_typeof(v_policy) <> 'object' then
   raise exception 'Política do conjunto inválida.' using errcode='22023';
  end if;
  v_integral_min := coalesce(nullif(v_policy->>'integralMinRatio','')::numeric, 0.75);
  v_partial_min := coalesce(nullif(v_policy->>'partialMinRatio','')::numeric, 0.5);
  if v_partial_min <= 0 or v_integral_min > 1 or v_partial_min >= v_integral_min then
   raise exception 'Limiares de CH da política inválidos (parcial < integral, entre 0 e 1).' using errcode='22023';
  end if;
  if jsonb_typeof(coalesce(p_payload->'items','[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_payload->'items','[]'::jsonb)) > 600 then
   raise exception 'Informe até 600 itens de equivalência.' using errcode='22023';
  end if;

  if s.id is not null then
   if s.status <> 'draft' then
    raise exception 'Conjunto % é imutável. Abra uma nova versão para corrigir.',
      case s.status when 'published' then 'publicado' else 'arquivado' end using errcode='23514';
   end if;
   if s.source_matrix_id <> src.id or s.target_matrix_id <> tgt.id then
    raise exception 'Origem e destino de um conjunto não mudam; crie outro conjunto.' using errcode='23514';
   end if;
   update vertice_private.vertice_equivalence_sets
      set purpose = v_purpose, policy = v_policy, updated_at = now()
    where id = s.id returning * into s;
  else
   insert into vertice_private.vertice_equivalence_sets(
     institution_id, purpose, source_matrix_id, target_matrix_id, status, version, policy, created_by)
   values (p_institution, v_purpose, src.id, tgt.id, 'draft',
     coalesce((select max(x.version) from vertice_private.vertice_equivalence_sets x
                where x.source_matrix_id = src.id and x.target_matrix_id = tgt.id
                  and x.purpose = v_purpose), 0) + 1,
     v_policy, uid)
   returning * into s;
  end if;

  -- Validação completa antes de gravar qualquer item.
  for item in select value from jsonb_array_elements(coalesce(p_payload->'items','[]'::jsonb)) loop
   if coalesce(item->>'state','candidata') not in ('candidata','homologada','indeferida') then
    raise exception 'Estado de item inválido (revogada é gerada pelo servidor).' using errcode='22023';
   end if;
   if coalesce(item->>'outcome','integral') not in ('integral','parcial_complementacao','grupo_ch') then
    raise exception 'Resultado de equivalência inválido.' using errcode='22023';
   end if;
   if (nullif(item->>'targetComponentId','') is null)
      = (nullif(item->>'targetGroupKind','') is null) then
    raise exception 'Cada item tem exatamente um destino: componente ou grupo.' using errcode='22023';
   end if;
   if nullif(item->>'targetGroupKind','') is not null
      and item->>'targetGroupKind' not in ('optativas','atividades_complementares','extensao') then
    raise exception 'Grupo de destino inválido.' using errcode='22023';
   end if;
   if coalesce(item->>'outcome','integral') = 'grupo_ch'
      and nullif(item->>'targetGroupKind','') is null then
    raise exception 'Resultado por grupo exige grupo de destino.' using errcode='22023';
   end if;
   if nullif(item->>'targetComponentId','') is not null and not exists(
      select 1 from vertice_private.vertice_curricular_components k
       where k.id = (item->>'targetComponentId')::uuid and k.matrix_id = tgt.id) then
    raise exception 'Componente de destino não pertence à matriz de destino.' using errcode='42501';
   end if;
   if jsonb_typeof(coalesce(item->'sources','[]'::jsonb)) <> 'array'
      or jsonb_array_length(coalesce(item->'sources','[]'::jsonb)) not between 1 and 10 then
    raise exception 'Cada item precisa de 1 a 10 origens.' using errcode='22023';
   end if;
   if exists(select 1 from jsonb_array_elements(item->'sources') o
      where not exists(select 1 from vertice_private.vertice_curricular_components k
                        where k.id = (o->>'sourceComponentId')::uuid and k.matrix_id = src.id)) then
    raise exception 'Origem não pertence à matriz de origem.' using errcode='42501';
   end if;
   if coalesce(item->>'state','candidata') in ('homologada','indeferida')
      and length(btrim(coalesce(item->>'fundamento',''))) < 3 then
    raise exception 'Homologar ou indeferir exige fundamento registrado.' using errcode='23514';
   end if;
   if nullif(btrim(coalesce(item->>'autoRule','')),'') is not null then
    -- Casamento automático só nas condições lógicas, revalidadas no servidor.
    if coalesce(item->>'state','candidata') <> 'homologada'
       or nullif(item->>'targetComponentId','') is null
       or jsonb_array_length(item->'sources') <> 1
       or coalesce(item->>'outcome','integral') <> 'integral' then
     raise exception 'Casamento automático exige item homologado integral, destino componente e origem única.' using errcode='23514';
    end if;
    if not exists(
      select 1
        from vertice_private.vertice_curricular_components o
        join vertice_private.vertice_curricular_components t
          on t.id = (item->>'targetComponentId')::uuid
       where o.id = ((item->'sources'->0)->>'sourceComponentId')::uuid
         and o.hours_total = t.hours_total and o.hours_total > 0
         and abs(o.period - t.period) <= 1
         and (o.name_norm = t.name_norm
              or (lower(o.code) = lower(t.code) and o.code !~* '^CMP-[0-9]+$'))
         and ((o.kind in ('obrigatoria','optativa') and t.kind in ('obrigatoria','optativa'))
              or o.kind = t.kind)) then
     raise exception 'Casamento automático recusado: identidade, mesma CH, período compatível e tipo compatível são obrigatórios; divergência é pendência de validação humana.' using errcode='23514';
    end if;
   end if;
   if coalesce(item->>'state','candidata') = 'homologada'
      and coalesce(item->>'outcome','integral') = 'parcial_complementacao'
      and length(btrim(coalesce(item->>'complementDescription',''))) < 3 then
    raise exception 'Equivalência parcial homologada exige complementação descrita.' using errcode='23514';
   end if;
   if coalesce(item->>'state','candidata') = 'homologada'
      and nullif(item->>'targetComponentId','') is not null then
    select k.hours_total into v_target_hours
      from vertice_private.vertice_curricular_components k
     where k.id = (item->>'targetComponentId')::uuid;
    select coalesce(sum(k.hours_total),0) into v_source_hours
      from jsonb_array_elements(item->'sources') o
      join vertice_private.vertice_curricular_components k
        on k.id = (o->>'sourceComponentId')::uuid;
    v_ratio := case when v_target_hours > 0 then v_source_hours::numeric / v_target_hours else 0 end;
    if coalesce(item->>'outcome','integral') = 'integral' and v_ratio < v_integral_min then
     raise exception 'CH de origem (%h) abaixo do limiar integral da política para o destino (%h). Use parcial com complementação ou conjunto N→1.',
       v_source_hours, v_target_hours using errcode='23514';
    end if;
    if coalesce(item->>'outcome','integral') = 'parcial_complementacao' and v_ratio < v_partial_min then
     raise exception 'CH de origem (%h) abaixo do limiar parcial da política para o destino (%h).',
       v_source_hours, v_target_hours using errcode='23514';
    end if;
   end if;
  end loop;
  -- Origem consumida duas vezes / destino coberto duas vezes entre homologadas.
  if exists(
    select 1 from (
      select o->>'sourceComponentId' as sid, count(*) as n
        from jsonb_array_elements(coalesce(p_payload->'items','[]'::jsonb)) i
        cross join jsonb_array_elements(i->'sources') o
       where coalesce(i->>'state','candidata') = 'homologada'
       group by 1) q where q.n > 1) then
   raise exception 'Origem consumida em mais de um item homologado do conjunto.' using errcode='23514';
  end if;
  if exists(
    select 1 from (
      select i->>'targetComponentId' as tid, count(*) as n,
             bool_and(length(btrim(coalesce(i->>'conflictNote',''))) >= 3) as noted
        from jsonb_array_elements(coalesce(p_payload->'items','[]'::jsonb)) i
       where coalesce(i->>'state','candidata') = 'homologada'
         and nullif(i->>'targetComponentId','') is not null
       group by 1) q where q.n > 1 and not q.noted) then
   raise exception 'Destino coberto por mais de um item homologado sem conflito registrado.' using errcode='23514';
  end if;

  -- Gravação: candidatas de trabalho são substituídas; homologadas nunca são
  -- apagadas/editadas — mudança revoga a anterior e insere sucessora.
  delete from vertice_private.vertice_equivalence_items
   where set_id = s.id and state = 'candidata';
  v_matched := '{}';
  for item in select value from jsonb_array_elements(coalesce(p_payload->'items','[]'::jsonb)) loop
   v_item_id := null;
   -- Item homologado idêntico (destino + origens + fundamento) é preservado.
   if coalesce(item->>'state','candidata') = 'homologada' then
    select i.id into v_item_id
      from vertice_private.vertice_equivalence_items i
     where i.set_id = s.id and i.state = 'homologada'
       and i.target_component_id is not distinct from nullif(item->>'targetComponentId','')::uuid
       and i.target_group_kind is not distinct from nullif(item->>'targetGroupKind','')
       and coalesce(i.fundamento,'') = coalesce(nullif(btrim(coalesce(item->>'fundamento','')),''),'')
       and (select array_agg(o.source_component_id order by o.source_component_id)
              from vertice_private.vertice_equivalence_item_sources o where o.item_id = i.id)
           = (select array_agg((o->>'sourceComponentId')::uuid order by (o->>'sourceComponentId')::uuid)
                from jsonb_array_elements(item->'sources') o)
     limit 1;
   end if;
   if v_item_id is not null then
    v_matched := v_matched || v_item_id;
    continue;
   end if;
   insert into vertice_private.vertice_equivalence_items(
     set_id, target_component_id, target_group_kind, outcome, hours_recognized,
     complement_hours, complement_description, state, fundamento, evidencia_ref,
     conflict_note, auto_rule, match_kind, confidence, decided_by, decided_at, supersedes_item_id)
   values (s.id,
     nullif(item->>'targetComponentId','')::uuid,
     nullif(item->>'targetGroupKind',''),
     coalesce(item->>'outcome','integral'),
     nullif(item->>'hoursRecognized','')::integer,
     nullif(item->>'complementHours','')::integer,
     nullif(btrim(coalesce(item->>'complementDescription','')),''),
     coalesce(item->>'state','candidata'),
     nullif(btrim(coalesce(item->>'fundamento','')),''),
     nullif(btrim(coalesce(item->>'evidenciaRef','')),''),
     nullif(btrim(coalesce(item->>'conflictNote','')),''),
     nullif(btrim(coalesce(item->>'autoRule','')),''),
     nullif(btrim(coalesce(item->>'matchKind','')),''),
     nullif(item->>'confidence','')::numeric,
     case when coalesce(item->>'state','candidata') in ('homologada','indeferida') then uid end,
     case when coalesce(item->>'state','candidata') in ('homologada','indeferida') then now() end,
     (select i.id from vertice_private.vertice_equivalence_items i
       where i.set_id = s.id and i.state = 'homologada'
         and i.target_component_id is not distinct from nullif(item->>'targetComponentId','')::uuid
       order by i.created_at desc limit 1))
   returning id into v_item_id;
   if coalesce(item->>'state','candidata') = 'homologada' then
    v_matched := v_matched || v_item_id;
   end if;
   for srcc in select value from jsonb_array_elements(item->'sources') loop
    insert into vertice_private.vertice_equivalence_item_sources(
      item_id, source_component_id, source_code_snapshot, source_name_snapshot,
      source_name_norm_snapshot, source_hours_snapshot, source_period_snapshot,
      source_kind_snapshot, role)
    select v_item_id, k.id, k.code, k.name, k.name_norm, k.hours_total, k.period, k.kind,
           case when coalesce(srcc->>'role','principal') = 'complementar'
                then 'complementar' else 'principal' end
      from vertice_private.vertice_curricular_components k
     where k.id = (srcc->>'sourceComponentId')::uuid
    on conflict (item_id, source_code_snapshot, source_name_norm_snapshot) do nothing;
   end loop;
   -- Alias aprendido: homologação 1→1 ensina o casamento de nomes.
   if coalesce(item->>'state','candidata') = 'homologada'
      and nullif(item->>'targetComponentId','') is not null
      and jsonb_array_length(item->'sources') = 1 then
    insert into vertice_private.vertice_discipline_aliases(
      institution_id, name_norm_origem, target_component_id, learned_from, created_by)
    select p_institution, k.name_norm, (item->>'targetComponentId')::uuid,
           'equivalencia_homologada', uid
      from vertice_private.vertice_curricular_components k
     where k.id = ((item->'sources'->0)->>'sourceComponentId')::uuid
    on conflict (institution_id, name_norm_origem, target_component_id) do nothing;
   end if;
  end loop;
  -- Homologadas que saíram do payload (ou mudaram) são revogadas, nunca apagadas.
  update vertice_private.vertice_equivalence_items
     set state = 'revogada', decided_by = uid, decided_at = now()
   where set_id = s.id and state = 'homologada' and not (id = any(v_matched));
  -- Indeferidas de trabalho que saíram do payload são descartadas do rascunho.
  delete from vertice_private.vertice_equivalence_items i
   where i.set_id = s.id and i.state = 'indeferida'
     and not exists(
       select 1 from jsonb_array_elements(coalesce(p_payload->'items','[]'::jsonb)) p
        where coalesce(p->>'state','candidata') = 'indeferida'
          and nullif(p->>'targetComponentId','')::uuid is not distinct from i.target_component_id
          and coalesce(p->>'fundamento','') = coalesce(i.fundamento,''));

  update vertice_private.vertice_equivalence_sets set updated_at = now() where id = s.id;
  select count(*) into v_count from vertice_private.vertice_equivalence_items
   where set_id = s.id and state = 'homologada';
  return jsonb_build_object('setId', s.id, 'status', s.status, 'version', s.version,
                            'homologatedCount', v_count);
 end if;

 if p_action = 'publish_set' then
  if s.id is null then raise exception 'Informe o conjunto.' using errcode='22023'; end if;
  if s.status <> 'draft' then
   raise exception 'Somente conjunto em rascunho pode ser publicado.' using errcode='23514';
  end if;
  if src.status not in ('published','archived') or tgt.status not in ('published','archived') then
   raise exception 'Conjunto publicado só aponta para matriz publicada ou arquivada. Publique as matrizes antes; entre rascunhos, use candidatas e simulação.'
     using errcode='23514';
  end if;
  select count(*) into v_count from vertice_private.vertice_equivalence_items
   where set_id = s.id and state = 'homologada';
  if v_count = 0 then
   raise exception 'Homologue ao menos um item antes de publicar o conjunto.' using errcode='23514';
  end if;
  if exists(select 1 from vertice_private.vertice_equivalence_items i
             where i.set_id = s.id and i.state = 'homologada'
               and length(btrim(coalesce(i.fundamento,''))) < 3) then
   raise exception 'Item homologado sem fundamento impede a publicação.' using errcode='23514';
  end if;
  if exists(
    select 1 from (
      select o.source_component_id as sid, count(*) as n
        from vertice_private.vertice_equivalence_items i
        join vertice_private.vertice_equivalence_item_sources o on o.item_id = i.id
       where i.set_id = s.id and i.state = 'homologada' and o.source_component_id is not null
       group by 1) q where q.n > 1) then
   raise exception 'Origem consumida em mais de um item homologado do conjunto.' using errcode='23514';
  end if;
  if exists(
    select 1 from (
      select i.target_component_id as tid, count(*) as n,
             bool_and(length(btrim(coalesce(i.conflict_note,''))) >= 3) as noted
        from vertice_private.vertice_equivalence_items i
       where i.set_id = s.id and i.state = 'homologada' and i.target_component_id is not null
       group by 1) q where q.n > 1 and not q.noted) then
   raise exception 'Destino coberto por mais de um item homologado sem conflito registrado.' using errcode='23514';
  end if;
  update vertice_private.vertice_equivalence_sets
     set status = 'archived', updated_at = now()
   where source_matrix_id = s.source_matrix_id and target_matrix_id = s.target_matrix_id
     and purpose = s.purpose and status = 'published' and id <> s.id;
  update vertice_private.vertice_equivalence_sets
     set status = 'published', published_by = uid, published_at = now(), updated_at = now()
   where id = s.id returning * into s;
  return jsonb_build_object('setId', s.id, 'status', s.status, 'version', s.version,
                            'homologatedCount', v_count);
 end if;

 if p_action = 'archive_set' then
  if s.id is null then raise exception 'Informe o conjunto.' using errcode='22023'; end if;
  if s.status = 'archived' then
   raise exception 'Conjunto já está arquivado.' using errcode='23514';
  end if;
  update vertice_private.vertice_equivalence_sets
     set status = 'archived', updated_at = now() where id = s.id returning * into s;
  return jsonb_build_object('setId', s.id, 'status', s.status, 'version', s.version);
 end if;

 if p_action = 'new_version' then
  if s.id is null then raise exception 'Informe o conjunto.' using errcode='22023'; end if;
  insert into vertice_private.vertice_equivalence_sets(
    institution_id, purpose, source_matrix_id, target_matrix_id, status, version, policy, created_by)
  values (s.institution_id, s.purpose, s.source_matrix_id, s.target_matrix_id, 'draft',
    coalesce((select max(x.version) from vertice_private.vertice_equivalence_sets x
               where x.source_matrix_id = s.source_matrix_id
                 and x.target_matrix_id = s.target_matrix_id
                 and x.purpose = s.purpose), s.version) + 1,
    s.policy, uid)
  returning * into s;
  -- Cópia dos itens vigentes (homologadas/candidatas) como ponto de partida;
  -- revogadas ficam só no histórico da versão anterior.
  for v_existing in
    select i.* from vertice_private.vertice_equivalence_items i
     where i.set_id = (p_payload->>'setId')::uuid and i.state <> 'revogada'
     order by i.created_at
  loop
   insert into vertice_private.vertice_equivalence_items(
     set_id, target_component_id, target_group_kind, outcome, hours_recognized,
     complement_hours, complement_description, state, fundamento, evidencia_ref,
     conflict_note, auto_rule, match_kind, confidence, decided_by, decided_at, supersedes_item_id)
   values (s.id, v_existing.target_component_id, v_existing.target_group_kind,
     v_existing.outcome, v_existing.hours_recognized, v_existing.complement_hours,
     v_existing.complement_description, v_existing.state, v_existing.fundamento,
     v_existing.evidencia_ref, v_existing.conflict_note, v_existing.match_kind,
     v_existing.confidence, v_existing.decided_by, v_existing.decided_at, v_existing.id)
   returning id into v_item_id;
   insert into vertice_private.vertice_equivalence_item_sources(
     item_id, source_component_id, source_code_snapshot, source_name_snapshot,
     source_name_norm_snapshot, source_hours_snapshot, source_period_snapshot,
     source_kind_snapshot, role)
   select v_item_id, o.source_component_id, o.source_code_snapshot, o.source_name_snapshot,
          o.source_name_norm_snapshot, o.source_hours_snapshot, o.source_period_snapshot,
          o.source_kind_snapshot, o.role
     from vertice_private.vertice_equivalence_item_sources o where o.item_id = v_existing.id;
  end loop;
  return jsonb_build_object('setId', s.id, 'status', s.status, 'version', s.version);
 end if;

 raise exception 'Operação inválida.' using errcode='22023';
end $$;

revoke all on function public.vertice_curricular_equivalences(uuid,text,jsonb) from public, anon;
grant execute on function public.vertice_curricular_equivalences(uuid,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
