-- Matrizes e Integralização 360° — etapa 1: hospedagem de matrizes curriculares.
--
-- Escopo: tabelas de matrizes, componentes, pré-requisitos e grupos de exigência,
-- acessíveis somente pela RPC public.vertice_curricular_matrices (security definer,
-- MFA via vertice_private.member_role, papel + escopo de curso). Não cria histórico,
-- confronto, equivalências nem relatório (etapas seguintes) e não altera a
-- Construção Curricular por competências.
--
-- Regras garantidas no servidor (não só na interface):
--   * matriz publicada é imutável: salvar sobre publicada/arquivada é recusado;
--     correção abre nova versão em rascunho (ação new_version);
--   * uma única publicada por (curso, rótulo, turno, modalidade, vigência inicial):
--     Matriz 2 e Matriz 3 coexistem; publicar nova versão da mesma chave arquiva a
--     anterior (mudança de estado, conteúdo preservado);
--   * publicação exige rótulo, turno, modalidade, vigência informada, ao menos um
--     componente e soma de CH igual à CH total declarada (quando declarada);
--   * pré-requisito guarda o texto original da fonte e só é marcado resolvido quando
--     casa com exatamente um componente da própria matriz (por código ou nome).
--
-- Aplicação: manual na Supabase após o merge, registrando a versão do nome do
-- arquivo em supabase_migrations.schema_migrations (ver supabase/MIGRACOES.md).
-- Idempotente: pode ser reaplicada sem duplicar objetos nem dados.
--
-- Rollback (manual, somente se nenhuma matriz real tiver sido cadastrada):
--   drop function if exists public.vertice_curricular_matrices(uuid,uuid,text,jsonb);
--   drop table if exists vertice_private.vertice_curricular_prerequisites;
--   drop table if exists vertice_private.vertice_curricular_requirement_groups;
--   drop table if exists vertice_private.vertice_curricular_components;
--   drop table if exists vertice_private.vertice_curricular_matrices;
--   notify pgrst, 'reload schema';
begin;

-- Guardas de pré-requisito: falhar alto e claro em vez de criar objetos órfãos.
do $$
begin
 if to_regnamespace('vertice_private') is null then
  raise exception 'Pré-requisito ausente: schema vertice_private.';
 end if;
 if to_regclass('public.vertice_institutions') is null
    or to_regclass('public.vertice_courses') is null
    or to_regclass('public.vertice_learning_staff_scope') is null then
  raise exception 'Pré-requisito ausente: tabelas do portal (instituições/cursos/vínculo de curso).';
 end if;
 if to_regprocedure('vertice_private.member_role(uuid)') is null then
  raise exception 'Pré-requisito ausente: vertice_private.member_role(uuid) (papel + MFA).';
 end if;
end $$;

create table if not exists vertice_private.vertice_curricular_matrices (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 course_id uuid not null references public.vertice_courses(id),
 label text not null,
 shift text not null default '',
 modality text not null default '',
 valid_from_semester text,
 valid_to_semester text,
 status text not null default 'draft' check (status in ('draft','published','archived')),
 version integer not null default 1 check (version >= 1),
 total_hours_declared integer check (total_hours_declared is null or total_hours_declared > 0),
 source_filename text,
 source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
 created_by uuid,
 published_by uuid,
 published_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (length(btrim(label)) between 1 and 80),
 check (valid_from_semester is null or valid_from_semester ~ '^\d{4}/[12]$'),
 check (valid_to_semester is null or valid_to_semester ~ '^\d{4}/[12]$'),
 check (status <> 'published' or (published_by is not null and published_at is not null
        and valid_from_semester is not null and length(btrim(shift)) > 0
        and length(btrim(modality)) > 0))
);

create table if not exists vertice_private.vertice_curricular_components (
 id uuid primary key default gen_random_uuid(),
 matrix_id uuid not null references vertice_private.vertice_curricular_matrices(id) on delete cascade,
 code text not null,
 name text not null,
 name_norm text not null,
 period smallint not null check (period between 1 and 12),
 kind text not null default 'obrigatoria'
   check (kind in ('obrigatoria','optativa','atividades_complementares','estagio','tcc','extensao')),
 class_code text,
 hours_total integer not null default 0 check (hours_total >= 0),
 hours_theory integer check (hours_theory is null or hours_theory >= 0),
 hours_practice integer check (hours_practice is null or hours_practice >= 0),
 hours_extension integer check (hours_extension is null or hours_extension >= 0),
 repeatable boolean not null default false,
 sort_order integer not null default 0,
 check (length(btrim(code)) between 1 and 40),
 check (length(btrim(name)) between 1 and 300),
 unique (matrix_id, code)
);

create table if not exists vertice_private.vertice_curricular_prerequisites (
 id uuid primary key default gen_random_uuid(),
 component_id uuid not null references vertice_private.vertice_curricular_components(id) on delete cascade,
 prerequisite_component_id uuid references vertice_private.vertice_curricular_components(id) on delete set null,
 raw_text text not null,
 kind text not null default 'pre' check (kind in ('pre','co')),
 resolved boolean not null default false,
 check (length(btrim(raw_text)) between 1 and 500),
 check (resolved = (prerequisite_component_id is not null)),
 unique (component_id, kind, raw_text)
);

create table if not exists vertice_private.vertice_curricular_requirement_groups (
 id uuid primary key default gen_random_uuid(),
 matrix_id uuid not null references vertice_private.vertice_curricular_matrices(id) on delete cascade,
 kind text not null check (kind in ('optativas','atividades_complementares','extensao')),
 min_hours integer check (min_hours is null or min_hours >= 0),
 min_components integer check (min_components is null or min_components >= 0),
 check (min_hours is not null or min_components is not null),
 unique (matrix_id, kind)
);

-- Uma publicada por chave; rótulos distintos (Matriz 2 × Matriz 3) coexistem.
create unique index if not exists vertice_curricular_matrices_published_key
 on vertice_private.vertice_curricular_matrices
    (course_id, lower(btrim(label)), lower(btrim(shift)), lower(btrim(modality)), valid_from_semester)
 where status = 'published';
create unique index if not exists vertice_curricular_matrices_version_key
 on vertice_private.vertice_curricular_matrices
    (course_id, lower(btrim(label)), lower(btrim(shift)), lower(btrim(modality)),
     coalesce(valid_from_semester,''), version);
create index if not exists vertice_curricular_matrices_institution_course
 on vertice_private.vertice_curricular_matrices (institution_id, course_id, status);
create index if not exists vertice_curricular_components_matrix
 on vertice_private.vertice_curricular_components (matrix_id, period, sort_order);
create index if not exists vertice_curricular_components_name_norm
 on vertice_private.vertice_curricular_components (matrix_id, name_norm);

-- Fora do alcance direto do navegador: sem grants e com RLS sem políticas.
alter table vertice_private.vertice_curricular_matrices enable row level security;
alter table vertice_private.vertice_curricular_components enable row level security;
alter table vertice_private.vertice_curricular_prerequisites enable row level security;
alter table vertice_private.vertice_curricular_requirement_groups enable row level security;
revoke all on vertice_private.vertice_curricular_matrices,
              vertice_private.vertice_curricular_components,
              vertice_private.vertice_curricular_prerequisites,
              vertice_private.vertice_curricular_requirement_groups
 from public, anon, authenticated;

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
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 if p_institution is null then raise exception 'Instituição obrigatória.' using errcode='22023'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then
  raise exception 'Acesso institucional ou verificação de segurança (MFA) pendente.' using errcode='42501';
 end if;
 if p_action not in ('list','get','save_draft','publish','archive','new_version') then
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
     'sourceSha256', m.source_sha256, 'publishedAt', m.published_at, 'updatedAt', m.updated_at),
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
  if (select count(distinct lower(btrim(coalesce(c->>'code',''))))
        from jsonb_array_elements(p_payload->'components') c
       where btrim(coalesce(c->>'code','')) <> '')
     <> (select count(*) from jsonb_array_elements(p_payload->'components') c
          where btrim(coalesce(c->>'code','')) <> '') then
   raise exception 'Códigos de componente repetidos na matriz.' using errcode='22023';
  end if;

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
     updated_at = now()
   where id = m.id returning * into m;
  else
   insert into vertice_private.vertice_curricular_matrices(
     institution_id, course_id, label, shift, modality, valid_from_semester,
     valid_to_semester, status, version, total_hours_declared, source_filename,
     source_sha256, created_by)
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

 if p_action = 'publish' then
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  if m.status <> 'draft' then
   raise exception 'Somente matriz em rascunho pode ser publicada.' using errcode='23514';
  end if;
  if length(btrim(m.label)) = 0 or length(btrim(m.shift)) = 0
     or length(btrim(m.modality)) = 0 or m.valid_from_semester is null then
   raise exception 'Antes de publicar, informe rótulo, turno, modalidade e vigência inicial.' using errcode='23514';
  end if;
  select count(*), coalesce(sum(hours_total),0) into v_count, v_hours
    from vertice_private.vertice_curricular_components where matrix_id = m.id;
  if v_count = 0 then
   raise exception 'Inclua ao menos um componente antes de publicar.' using errcode='23514';
  end if;
  if m.total_hours_declared is not null and v_hours <> m.total_hours_declared then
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
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version,
                            'componentCount', v_count, 'hoursSum', v_hours);
 end if;

 if p_action = 'archive' then
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  if m.status = 'archived' then
   raise exception 'Matriz já está arquivada.' using errcode='23514';
  end if;
  update vertice_private.vertice_curricular_matrices
     set status = 'archived', updated_at = now() where id = m.id returning * into m;
  return jsonb_build_object('matrixId', m.id, 'status', m.status, 'version', m.version);
 end if;

 if p_action = 'new_version' then
  if m.id is null then raise exception 'Informe a matriz.' using errcode='22023'; end if;
  insert into vertice_private.vertice_curricular_matrices(
    institution_id, course_id, label, shift, modality, valid_from_semester,
    valid_to_semester, status, version, total_hours_declared, source_filename,
    source_sha256, created_by)
  values (m.institution_id, m.course_id, m.label, m.shift, m.modality,
    m.valid_from_semester, m.valid_to_semester, 'draft',
    coalesce((select max(x.version) from vertice_private.vertice_curricular_matrices x
               where x.course_id = m.course_id
                 and lower(btrim(x.label)) = lower(btrim(m.label))
                 and lower(btrim(x.shift)) = lower(btrim(m.shift))
                 and lower(btrim(x.modality)) = lower(btrim(m.modality))
                 and coalesce(x.valid_from_semester,'') = coalesce(m.valid_from_semester,'')), m.version) + 1,
    m.total_hours_declared, m.source_filename, m.source_sha256, uid)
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
