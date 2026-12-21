-- Vértice — Vínculo de professores (FRENTE 2): docentes, cadastros no e-ORBIT,
-- alocações 2026/2 e casamento com os componentes das matrizes publicadas.
--
-- Desenho: ~/workspace/your_files/vertice-professores-vinculo-desenho.md
-- Padrão: tabelas em vertice_private (RLS sem políticas, revoke all), acesso
-- somente pela RPC public.vertice_teachers (security definer, member_role/MFA,
-- papéis e escopo de curso como em public.vertice_curricular_matrices).
-- Casamento NUNCA forçado: nome normalizado (forma sem espaços, como no
-- recasamento dos históricos) + mesmo período + candidato único = automático;
-- qualquer divergência vira pendência com a evidência ao lado.
--
-- AINDA NÃO APLICADA — aguarda PR, merge e aplicação manual no Supabase.
-- Escrita idempotente (if not exists / create or replace) para reaplicação segura.
begin;

-- Guardas de pré-requisito: falhar alto e claro em vez de criar objetos órfãos.
do $$
begin
 if to_regnamespace('vertice_private') is null then
  raise exception 'Pré-requisito ausente: schema vertice_private.';
 end if;
 if to_regclass('public.vertice_institutions') is null
    or to_regclass('public.vertice_courses') is null
    or to_regclass('public.vertice_learning_staff_scope') is null
    or to_regclass('vertice_private.vertice_curricular_matrices') is null
    or to_regclass('vertice_private.vertice_curricular_components') is null then
  raise exception 'Pré-requisito ausente: tabelas do portal (instituições/cursos/vínculo de curso) ou das matrizes curriculares.';
 end if;
 if to_regprocedure('vertice_private.member_role(uuid)') is null then
  raise exception 'Pré-requisito ausente: vertice_private.member_role(uuid) (papel + MFA).';
 end if;
end $$;

-- ---------------------------------------------------------------------------
-- Normalização canônica de nomes.
-- vertice_norm_name é byte a byte a expressão gravada em
-- vertice_curricular_components.name_norm (migração 20261217190000).
-- vertice_norm_key é a forma sem espaços usada no recasamento (PR #383).
-- ---------------------------------------------------------------------------
create or replace function vertice_private.vertice_norm_name(p_name text)
returns text language sql immutable as $$
 select btrim(regexp_replace(lower(translate(btrim(coalesce(p_name,'')),
   'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
   'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')),
   '[^a-z0-9]+', ' ', 'g'));
$$;

create or replace function vertice_private.vertice_norm_key(p_name text)
returns text language sql immutable as $$
 select replace(vertice_private.vertice_norm_name(p_name), ' ', '');
$$;

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table if not exists vertice_private.vertice_teachers (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 name text not null,
 name_norm text not null,
 email text,
 source text not null default 'cadastro' check (source in ('cadastro','allocation_only')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (length(btrim(name)) between 1 and 300),
 unique (institution_id, name_norm)
);

create table if not exists vertice_private.vertice_teacher_registrations (
 id uuid primary key default gen_random_uuid(),
 teacher_id uuid not null references vertice_private.vertice_teachers(id) on delete cascade,
 eorbit_code text not null,
 coordination text,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 check (length(btrim(eorbit_code)) between 1 and 40),
 unique (teacher_id, eorbit_code)
);

create table if not exists vertice_private.vertice_teacher_allocations (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 teacher_id uuid references vertice_private.vertice_teachers(id),
 course_id uuid references public.vertice_courses(id),
 course_name_raw text not null,
 semester text not null check (semester ~ '^\d{4}/[12]$'),
 period smallint check (period is null or period between 1 and 12),
 class_code text,
 discipline_name_raw text not null,
 discipline_name_norm text not null,
 eorbit_allocation_code text not null,
 hours integer check (hours is null or hours >= 0),
 component_id uuid references vertice_private.vertice_curricular_components(id) on delete set null,
 match_status text not null default 'pendencia'
   check (match_status in ('automatico','pendencia','validado','revertido')),
 match_rule text check (match_rule is null or match_rule in ('nome_periodo','nome','manual')),
 match_evidence jsonb,
 pendency_reason text check (pendency_reason is null or pendency_reason in
   ('periodo_divergente','ambiguo','sem_componente','sem_matriz','docente_ambiguo')),
 source text not null default 'base_limpa' check (source in ('base_limpa','corpo_docente')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (length(btrim(discipline_name_raw)) between 1 and 300),
 check (length(btrim(eorbit_allocation_code)) between 1 and 40),
 check (match_status <> 'automatico' or component_id is not null),
 check (match_status <> 'validado' or component_id is not null),
 unique (institution_id, semester, eorbit_allocation_code)
);

create table if not exists vertice_private.vertice_teacher_allocation_audit (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 allocation_id uuid references vertice_private.vertice_teacher_allocations(id) on delete cascade,
 action text not null check (action in ('import','match','decide','revert')),
 actor_id uuid,
 details jsonb,
 created_at timestamptz not null default now()
);

create index if not exists vertice_teacher_allocations_course
 on vertice_private.vertice_teacher_allocations (institution_id, course_id, semester);
create index if not exists vertice_teacher_allocations_component
 on vertice_private.vertice_teacher_allocations (component_id) where component_id is not null;
create index if not exists vertice_teacher_allocations_teacher
 on vertice_private.vertice_teacher_allocations (teacher_id) where teacher_id is not null;
create index if not exists vertice_teacher_allocations_discipline_key
 on vertice_private.vertice_teacher_allocations (institution_id, course_id, discipline_name_norm);

-- Fora do alcance direto do navegador: sem grants e com RLS sem políticas.
alter table vertice_private.vertice_teachers enable row level security;
alter table vertice_private.vertice_teacher_registrations enable row level security;
alter table vertice_private.vertice_teacher_allocations enable row level security;
alter table vertice_private.vertice_teacher_allocation_audit enable row level security;
revoke all on vertice_private.vertice_teachers,
              vertice_private.vertice_teacher_registrations,
              vertice_private.vertice_teacher_allocations,
              vertice_private.vertice_teacher_allocation_audit from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Plano de casamento (compartilhado por import_preview e import_confirm).
-- Não grava nada: devolve, por alocação do payload, o desfecho calculado.
-- ---------------------------------------------------------------------------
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
 v_auto integer := 0; v_pend integer := 0; v_excl integer := 0;
begin
 if v_semester is null or v_semester !~ '^\d{4}/[12]$' then
  raise exception 'Semestre inválido (esperado AAAA/1 ou AAAA/2).' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload->'allocations','[]'::jsonb)) <> 'array' then
  raise exception 'Requisição inválida: allocations deve ser uma lista.' using errcode='22023';
 end if;

 -- Docentes ambíguos no payload: mesmo nome normalizado em 2+ cadastros.
 for t in select value from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) loop
  if (select count(*) from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) e
        where vertice_private.vertice_norm_name(e.value->>'name')
            = vertice_private.vertice_norm_name(t->>'name')) > 1 then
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
  v_teacher_ambiguous := exists(
    select 1 from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) e
     where vertice_private.vertice_norm_name(e.value->>'name') = v_norm
     group by 1 having count(*) > 1);

  -- Candidatos: componentes das matrizes PUBLICADAS do curso, nome na forma
  -- sem espaços (tolerância a espaços do recasamento, PR #383).
  v_key := vertice_private.vertice_norm_key(item->>'disciplineName');
  select count(*), count(*) filter (where k.period = (item->>'period')::smallint)
    into v_cand_total, v_cand_period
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
  elsif v_cand_period = 1 then
   select k.id into v_component
     from vertice_private.vertice_curricular_components k
     join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
    where m.institution_id = p_institution and m.course_id = v_course
      and m.status = 'published' and replace(k.name_norm,' ','') = v_key
      and k.period = (item->>'period')::smallint;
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

  if v_reason in ('ambiguo') then
   v_evidence := jsonb_build_object('candidates', coalesce((
     select jsonb_agg(jsonb_build_object('componentId', k.id, 'code', k.code,
              'name', k.name, 'period', k.period, 'matrixId', m.id))
       from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
      where m.institution_id = p_institution and m.course_id = v_course
        and m.status = 'published' and replace(k.name_norm,' ','') = v_key), '[]'::jsonb));
  end if;

  if v_status = 'automatico' then v_auto := v_auto + 1; else v_pend := v_pend + 1; end if;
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
   'summary', jsonb_build_object('automatic', v_auto, 'pendency', v_pend, 'excluded', v_excl),
   'issues', v_issues,
   'results', v_results);
end $$;

-- ---------------------------------------------------------------------------
-- RPC pública
-- ---------------------------------------------------------------------------
create or replace function public.vertice_teachers(
 p_institution uuid, p_course uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 v_role text;
 v_write_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','coordenador','nde'];
 v_read_roles constant text[] := array['master','gestor','reitor','diretor_geral',
   'diretor_pedagogico','procurador','cpa','coordenador','nde'];
 v_plan jsonb; r jsonb; t jsonb; item jsonb;
 v_teacher_map jsonb := '{}'::jsonb;
 v_teacher uuid; v_alloc uuid; v_course uuid; v_semester text;
 v_persisted_status text;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 if p_institution is null then raise exception 'Instituição obrigatória.' using errcode='22023'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then
  raise exception 'Acesso institucional ou verificação de segurança (MFA) pendente.' using errcode='42501';
 end if;
 if p_action not in ('import_preview','import_confirm','list_course','decide_pendency','revert_match') then
  raise exception 'Operação inválida.' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object' then
  raise exception 'Requisição inválida.' using errcode='22023';
 end if;
 if p_action = 'list_course' and not (v_role = any(v_read_roles)) then
  raise exception 'Seu perfil não acessa os vínculos de docentes.' using errcode='42501';
 end if;
 if p_action <> 'list_course' and not (v_role = any(v_write_roles)) then
  raise exception 'Vínculos de docentes são editados pela gestão, pela coordenação ou pelo NDE.' using errcode='42501';
 end if;

 -- Escopo de curso para coordenador/NDE (quando o curso é conhecido).
 v_course := coalesce(p_course, nullif(p_payload->>'courseId','')::uuid);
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

 if p_action = 'import_preview' then
  return jsonb_build_object('canWrite', v_role = any(v_write_roles),
    'plan', vertice_private.teacher_match_plan(p_institution, p_payload));
 end if;

 if p_action = 'import_confirm' then
  v_plan := vertice_private.teacher_match_plan(p_institution, p_payload);
  v_semester := v_plan->>'semester';

  -- Docentes do payload: upsert por (instituição, nome normalizado).
  for t in select value from jsonb_array_elements(coalesce(p_payload->'teachers','[]'::jsonb)) loop
   insert into vertice_private.vertice_teachers(institution_id, name, name_norm, email, source)
   values (p_institution, btrim(t->>'name'),
           vertice_private.vertice_norm_name(t->>'name'),
           nullif(btrim(coalesce(t->>'email','')),'') , 'cadastro')
   on conflict (institution_id, name_norm) do update
     set email = coalesce(excluded.email, vertice_private.vertice_teachers.email),
         updated_at = now()
   returning id into v_teacher;
   v_teacher_map := v_teacher_map ||
     jsonb_build_object(vertice_private.vertice_norm_name(t->>'name'), v_teacher);
   -- Códigos de cadastro no e-ORBIT (um docente pode ter vários).
   for item in select value from jsonb_array_elements(coalesce(t->'codes','[]'::jsonb)) loop
    insert into vertice_private.vertice_teacher_registrations(teacher_id, eorbit_code, coordination)
    values (v_teacher, btrim(item #>> '{}'), nullif(btrim(coalesce(t->>'coordination','')),''))
    on conflict (teacher_id, eorbit_code) do nothing;
   end loop;
  end loop;

  -- Alocações do plano (excluídas por curso não mapeado não são persistidas).
  for r in select value from jsonb_array_elements(v_plan->'results') loop
   if r->>'outcome' = 'excluida' then continue; end if;
   select a.value into item from jsonb_array_elements(p_payload->'allocations') a
    where a.value->>'allocationCode' = r->>'allocationCode' limit 1;

   v_teacher := nullif(v_teacher_map->>(vertice_private.vertice_norm_name(r->>'teacherName')),'')::uuid;
   if v_teacher is null then
    select id into v_teacher from vertice_private.vertice_teachers
     where institution_id = p_institution
       and name_norm = vertice_private.vertice_norm_name(r->>'teacherName');
   end if;
   if v_teacher is null and (r->>'reason') is distinct from 'docente_ambiguo' then
    -- Nome só aparece nas alocações (não consta no cadastro): cria o docente
    -- sinalizado, sem e-mail — nunca bloqueia a importação por isso.
    insert into vertice_private.vertice_teachers(institution_id, name, name_norm, source)
    values (p_institution, btrim(r->>'teacherName'),
            vertice_private.vertice_norm_name(r->>'teacherName'), 'allocation_only')
    on conflict (institution_id, name_norm) do update set updated_at = now()
    returning id into v_teacher;
   end if;

   insert into vertice_private.vertice_teacher_allocations(
     institution_id, teacher_id, course_id, course_name_raw, semester, period,
     class_code, discipline_name_raw, discipline_name_norm, eorbit_allocation_code,
     component_id, match_status, match_rule, match_evidence, pendency_reason, source)
   values (p_institution, v_teacher, (r->>'courseId')::uuid, r->>'courseName', v_semester,
     nullif(r->>'period','')::smallint, nullif(btrim(coalesce(r->>'classCode','')),''),
     r->>'disciplineName', vertice_private.vertice_norm_name(r->>'disciplineName'),
     r->>'allocationCode', nullif(r->>'componentId','')::uuid,
     r->>'outcome', r->>'rule', r->'evidence',
     case when r->>'outcome' = 'pendencia' then r->>'reason' end,
     coalesce(nullif(item->>'source',''), 'base_limpa'))
   on conflict (institution_id, semester, eorbit_allocation_code) do update
     set teacher_id = excluded.teacher_id,
         course_id = excluded.course_id,
         course_name_raw = excluded.course_name_raw,
         period = excluded.period,
         class_code = excluded.class_code,
         discipline_name_raw = excluded.discipline_name_raw,
         discipline_name_norm = excluded.discipline_name_norm,
         -- Decisão humana é preservada na reimportação: alocação validada
         -- manualmente ou cuja reversão humana está na evidência
         -- ('revertedFrom', gravado pelo revert_match) não é recasada.
         component_id = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.component_id
                             else excluded.component_id end,
         match_status = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.match_status
                             else excluded.match_status end,
         match_rule = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.match_rule
                             else excluded.match_rule end,
         match_evidence = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                               or vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.match_evidence
                             else excluded.match_evidence end,
         pendency_reason = case when vertice_private.vertice_teacher_allocations.match_status = 'validado'
                             then null
                             when vertice_private.vertice_teacher_allocations.match_evidence ? 'revertedFrom'
                             then vertice_private.vertice_teacher_allocations.pendency_reason
                             else excluded.pendency_reason end,
         updated_at = now()
   returning id, match_status into v_alloc, v_persisted_status;

   if r->>'outcome' = 'automatico' and v_persisted_status = 'automatico' then
    insert into vertice_private.vertice_teacher_allocation_audit(
      institution_id, allocation_id, action, actor_id, details)
    values (p_institution, v_alloc, 'match', uid,
      jsonb_build_object('rule', r->>'rule', 'componentId', r->>'componentId',
                         'origin','import_confirm'));
   end if;
  end loop;

  insert into vertice_private.vertice_teacher_allocation_audit(
    institution_id, allocation_id, action, actor_id, details)
  values (p_institution, null, 'import', uid,
    jsonb_build_object('semester', v_semester, 'summary', v_plan->'summary',
                       'issues', v_plan->'issues'));
  return jsonb_build_object('canWrite', true, 'plan', v_plan);
 end if;

 if p_action = 'list_course' then
  if v_course is null then
   raise exception 'Curso obrigatório.' using errcode='22023';
  end if;
  v_semester := nullif(btrim(coalesce(p_payload->>'semester','')),'');
  return jsonb_build_object(
   'canWrite', v_role = any(v_write_roles),
   'courseId', v_course,
   'components', coalesce((
     select jsonb_agg(jsonb_build_object(
       'componentId', k.id, 'matrixId', m.id, 'matrixLabel', m.label,
       'matrixVersion', m.version, 'code', k.code, 'name', k.name,
       'period', k.period, 'hoursTotal', k.hours_total,
       'teachers', coalesce((
         select jsonb_agg(jsonb_build_object(
           'allocationId', a.id, 'teacherId', a.teacher_id,
           'teacherName', t.name, 'classCode', a.class_code,
           'matchStatus', a.match_status)
           order by t.name, a.class_code)
          from vertice_private.vertice_teacher_allocations a
          left join vertice_private.vertice_teachers t on t.id = a.teacher_id
         where a.component_id = k.id
           and (v_semester is null or a.semester = v_semester)), '[]'::jsonb))
       order by k.period, k.sort_order)
      from vertice_private.vertice_curricular_components k
      join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
     where m.institution_id = p_institution and m.course_id = v_course
       and m.status = 'published'), '[]'::jsonb),
   'unmatchedAllocations', coalesce((
     select jsonb_agg(jsonb_build_object(
       'allocationId', a.id, 'disciplineName', a.discipline_name_raw,
       'period', a.period, 'classCode', a.class_code,
       'teacherName', t.name, 'reason', a.pendency_reason,
       'evidence', a.match_evidence)
       order by a.period, a.discipline_name_raw)
      from vertice_private.vertice_teacher_allocations a
      left join vertice_private.vertice_teachers t on t.id = a.teacher_id
     where a.institution_id = p_institution and a.course_id = v_course
       and a.match_status = 'pendencia'
       and (v_semester is null or a.semester = v_semester)), '[]'::jsonb),
   'summary', jsonb_build_object(
     'componentsTotal', (select count(*) from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
       where m.institution_id = p_institution and m.course_id = v_course and m.status = 'published'),
     'componentsWithTeacher', (select count(distinct a.component_id)
       from vertice_private.vertice_teacher_allocations a
       where a.institution_id = p_institution and a.course_id = v_course
         and a.component_id is not null
         and (v_semester is null or a.semester = v_semester)),
     'allocationsPending', (select count(*) from vertice_private.vertice_teacher_allocations a
       where a.institution_id = p_institution and a.course_id = v_course
         and a.match_status = 'pendencia'
         and (v_semester is null or a.semester = v_semester))));
 end if;

 if p_action = 'decide_pendency' then
  declare a_rec vertice_private.vertice_teacher_allocations;
  begin
   select * into a_rec from vertice_private.vertice_teacher_allocations
    where id = (p_payload->>'allocationId')::uuid and institution_id = p_institution;
   if not found then raise exception 'Alocação não encontrada nesta instituição.' using errcode='42501'; end if;
   if a_rec.course_id is not null and v_role in ('coordenador','nde') and not exists(
       select 1 from public.vertice_learning_staff_scope s
        where s.user_id = uid and s.institution_id = p_institution
          and s.course_id = a_rec.course_id and s.active) then
    raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
   end if;
   if not exists(
       select 1 from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
        where k.id = (p_payload->>'componentId')::uuid
          and m.institution_id = p_institution and m.course_id = a_rec.course_id
          and m.status = 'published') then
    raise exception 'Componente não pertence a uma matriz publicada deste curso.' using errcode='22023';
   end if;
   update vertice_private.vertice_teacher_allocations
      set component_id = (p_payload->>'componentId')::uuid,
          match_status = 'validado', match_rule = 'manual',
          pendency_reason = null, updated_at = now()
    where id = a_rec.id;
   insert into vertice_private.vertice_teacher_allocation_audit(
     institution_id, allocation_id, action, actor_id, details)
   values (p_institution, a_rec.id, 'decide', uid,
     jsonb_build_object('componentId', p_payload->>'componentId',
                        'previousComponentId', a_rec.component_id,
                        'previousReason', a_rec.pendency_reason));
   return jsonb_build_object('ok', true, 'allocationId', a_rec.id, 'matchStatus','validado');
  end;
 end if;

 if p_action = 'revert_match' then
  declare a_rec vertice_private.vertice_teacher_allocations;
  begin
   select * into a_rec from vertice_private.vertice_teacher_allocations
    where id = (p_payload->>'allocationId')::uuid and institution_id = p_institution;
   if not found then raise exception 'Alocação não encontrada nesta instituição.' using errcode='42501'; end if;
   if a_rec.course_id is not null and v_role in ('coordenador','nde') and not exists(
       select 1 from public.vertice_learning_staff_scope s
        where s.user_id = uid and s.institution_id = p_institution
          and s.course_id = a_rec.course_id and s.active) then
    raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
   end if;
   update vertice_private.vertice_teacher_allocations
      set component_id = null, match_status = 'pendencia', match_rule = null,
          pendency_reason = null,
          match_evidence = jsonb_build_object('revertedFrom', a_rec.component_id),
          updated_at = now()
    where id = a_rec.id;
   insert into vertice_private.vertice_teacher_allocation_audit(
     institution_id, allocation_id, action, actor_id, details)
   values (p_institution, a_rec.id, 'revert', uid,
     jsonb_build_object('previousComponentId', a_rec.component_id,
                        'previousStatus', a_rec.match_status));
   return jsonb_build_object('ok', true, 'allocationId', a_rec.id, 'matchStatus','pendencia');
  end;
 end if;

 raise exception 'Operação inválida.' using errcode='22023';
end $$;

revoke all on function public.vertice_teachers(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.vertice_teachers(uuid, uuid, text, jsonb) to authenticated;

commit;
