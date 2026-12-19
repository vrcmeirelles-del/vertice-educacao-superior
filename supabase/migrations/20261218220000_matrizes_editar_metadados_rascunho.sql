-- Matrizes e Integralização 360° — EDIÇÃO DE METADADOS de matriz em
-- RASCUNHO (rótulo, turno, modalidade e vigências) pela nova ação
-- 'update_metadata' da RPC public.vertice_curricular_matrices.
--
-- Problema (verificado em produção em 2026-12-18): rascunho salvo sem
-- turno/vigência NÃO pode ser publicado — a ação 'publish' exige
-- "rótulo, turno, modalidade e vigência inicial" — e não existia
-- caminho na interface para preencher esses campos num rascunho já
-- salvo: o cartão do rascunho só oferece Conferir/Publicar/Arquivar
-- ("Nova versão" só existe em Publicada/Arquivada) e o painel de
-- conferência não tem nenhum campo editável. A matriz ficava presa em
-- rascunho para sempre. Atinge os dois rascunhos importados do e-ORBIT
-- salvos sem turno/vigência: Administração grade 06 e Direito grade 01.
--
-- O que esta migração faz (diff mínimo sobre a função vigente, da
-- migração 20261218210000):
--   * a lista de ações aceitas ganha 'update_metadata';
--   * a nova ação atualiza SOMENTE label, shift, modality,
--     valid_from_semester e valid_to_semester de matriz em RASCUNHO,
--     com as mesmas validações do 'save_draft' (rótulo de 1 a 80
--     caracteres; vigência no formato AAAA/1 ou AAAA/2) e grava o
--     evento de auditoria 'update_metadata' com antes/depois;
--   * matriz publicada ou arquivada é recusada (23514), como no
--     'save_draft': publicada/arquivada é imutável, correção abre
--     nova versão;
--   * NADA muda na publicação: sem rótulo/turno/modalidade/vigência
--     inicial, o 'publish' continua bloqueando com a mesma mensagem.
-- A ação NÃO toca componentes, grupos de requisitos, CH declarada nem
-- os campos de fonte (source_filename/source_sha256/source_kind) —
-- diferente de reusar o 'save_draft' para isto, que substituiria
-- todos os componentes do rascunho a cada salvamento.
--
-- Aplicação: manual na Supabase após o merge, registrando a versão do
-- nome do arquivo em supabase_migrations.schema_migrations (ver
-- supabase/MIGRACOES.md). NÃO aplicada por este PR.
-- Idempotente: a função é create or replace; reaplicar não muda dados.
--
-- Pré-checagem (esperado: false — a função vigente ainda não conhece
-- a ação):
--   select position('update_metadata' in pg_get_functiondef(
--     'public.vertice_curricular_matrices(uuid,uuid,text,jsonb)'::regprocedure)) > 0;
-- Pós-checagem (esperado: true nos dois — ação nova presente e a trava
-- de publicação intacta):
--   select position('update_metadata' in pg_get_functiondef(
--     'public.vertice_curricular_matrices(uuid,uuid,text,jsonb)'::regprocedure)) > 0;
--   select position('Antes de publicar, informe rótulo, turno, modalidade e vigência inicial.' in pg_get_functiondef(
--     'public.vertice_curricular_matrices(uuid,uuid,text,jsonb)'::regprocedure)) > 0;
--
-- Rollback (manual): reaplicar a função da migração 20261218210000.
-- (Nenhum dado é alterado pela simples troca da função; edições de
-- metadados já gravadas permanecem — são curadoria legítima.)

begin;

do $$
begin
 if to_regclass('vertice_private.vertice_curricular_matrices') is null then
  raise exception 'Pré-requisito ausente: tabelas de matrizes (migração 20261217190000).';
 end if;
 if to_regprocedure('public.vertice_curricular_matrices(uuid,uuid,text,jsonb)') is null then
  raise exception 'Pré-requisito ausente: RPC de matrizes (migração 20261217190000).';
 end if;
end $$;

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
 v_duplicate_codes text[] := '{}';
 v_source_kind text;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 if p_institution is null then raise exception 'Instituição obrigatória.' using errcode='22023'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then
  raise exception 'Acesso institucional ou verificação de segurança (MFA) pendente.' using errcode='42501';
 end if;
 if p_action not in ('list','get','save_draft','update_metadata','publish','archive','new_version') then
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
     'publishedAt', m.published_at, 'updatedAt', m.updated_at),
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
   v_new_ac := v_ac_hours + v_diff;
   v_cap := greatest(200, ceil(m.total_hours_declared * 0.10)::integer);
   if v_new_ac <= 0 then
    raise exception 'A divergência de %h não cabe nas Atividades Complementares (%h): o ajuste deixaria as AC em %h. Corrija na curadoria.',
      -v_diff, v_ac_hours, v_new_ac using errcode='23514';
   end if;
   if v_new_ac > v_cap then
    raise exception 'A divergência de %h levaria as Atividades Complementares de %h para %h, acima do teto de plausibilidade de %h (10%% da CH declarada). A causa é outra: corrija na curadoria, sem forçar as AC.',
      -v_diff, v_ac_hours, v_new_ac, v_cap using errcode='23514';
   end if;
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
  if v_hours <> m.total_hours_declared then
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
    'sourceKind', m.source_kind, 'duplicateCodes', v_duplicate_codes));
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
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version,
                            'componentCount', v_count, 'hoursSum', v_hours,
                            'adjustment', v_adjustment,
                            'duplicateCodes', v_duplicate_codes);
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
