-- Automação 360° — ENADE: a regra enade.gap passa a ler a matriz do exame validada pelo colegiado.
-- Fonte oficial da matriz de Direito: Portaria Inep nº 347/2025 (docs/enade-360/fontes/portarias/).
-- A matriz continua sendo cadastrada por uma pessoa e validada por outra (vertice_avalia_exam_matrix);
-- esta migração só LÊ: exigidas = competências da matriz validada mais recente; cobertas = competências
-- com questão corrigida em aplicação encerrada do curso. Sem matriz validada, a regra se abstém.
-- Recria public.vertice_automation_source_pedagogical (igual a 20261125110000, conferida com a produção,
-- mais o bloco ENADE) e marca a fonte de enade.gap como identificada.
-- Reversão: reaplicar a função de 20261125110000 e voltar enade.gap para source_status 'pendente'.
begin;

create or replace function public.vertice_automation_source_pedagogical(p_institution uuid, p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_now text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'); v_groups jsonb;
begin
  if not (auth.role() = 'service_role') then raise exception 'acesso negado' using errcode = '42501'; end if;
  if p_course is null then raise exception 'escopo de curso obrigatório' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(g order by g->>'ruleId', g->>'id'), '[]'::jsonb) into v_groups from (
    -- Construção Curricular: última matriz publicada do curso.
    select jsonb_build_object('institutionId', b.institution_id, 'courseId', b.course_id, 'ruleId', 'curriculum.gap',
      'id', 'build:' || b.id, 'revision', left(md5(concat_ws('|', b.version, b.updated_at, c.req, c.cov)), 32),
      'status', 'validated', 'provisional', false, 'reviewId', 'build:' || b.id || ':v' || b.version, 'observedAt', v_now,
      'matrixKind', 'curriculum', 'matrixVersion', 'v' || b.version, 'mappingComplete', true,
      'required', coalesce(c.req, '[]'::jsonb), 'covered', coalesce(c.cov, '[]'::jsonb)) g
    from (select distinct on (x.course_id) x.* from vertice_app.curriculum_builds x
          where x.institution_id = p_institution and x.course_id = p_course and x.status = 'published'
          order by x.course_id, x.version desc) b
    cross join lateral (
      select jsonb_agg(k.id::text order by k.id) req,
             jsonb_agg(k.id::text order by k.id) filter (where exists (select 1 from vertice_app.curriculum_discipline_links l where l.competency_id = k.id)) cov
      from vertice_app.curriculum_competencies k where k.build_id = b.id) c
    where c.req is not null
    union all
    -- ENADE 360°: matriz do exame validada pelo colegiado (a mais recente do curso). Exigidas = chaves de
    -- competência de todas as áreas; cobertas = as que têm ao menos uma questão corrigida (não pendente)
    -- numa aplicação encerrada do curso. As chaves saem resumidas (md5), sem texto.
    select jsonb_build_object('institutionId', m.institution_id, 'courseId', m.course_id, 'ruleId', 'enade.gap',
      'id', 'enade:' || m.id, 'revision', left(md5(concat_ws('|', m.id, m.validated_at, m.updated_at, e.req, e.cov)), 32),
      'status', 'validated', 'provisional', false, 'reviewId', 'matrix:' || m.id || ':' || floor(extract(epoch from m.validated_at))::bigint,
      'observedAt', v_now, 'matrixKind', 'enade',
      'matrixVersion', 'ed-' || coalesce(nullif(left(regexp_replace(lower(m.edition), '[^a-z0-9._-]+', '-', 'g'), 60), ''), 'x'),
      'mappingComplete', true, 'required', e.req, 'covered', coalesce(e.cov, '[]'::jsonb)) g
    from (select distinct on (x.course_id) x.* from public.vertice_avalia_exam_matrices x
          where x.institution_id = p_institution and x.course_id = p_course and x.exam = 'enade' and x.status = 'validated'
          order by x.course_id, x.validated_at desc, x.id) m
    cross join lateral (
      select jsonb_agg('k:' || left(md5(k.key), 32) order by k.key) req,
             jsonb_agg('k:' || left(md5(k.key), 32) order by k.key) filter (where k.key in (
               select vertice_private.avalia_competency_key(p_course, c)
               from public.vertice_avalia_applications ap
               join public.vertice_avalia_draft_revisions v on v.draft_id = ap.draft_id and v.revision = ap.revision
               cross join lateral jsonb_array_elements(coalesce(v.snapshot->'meta'->'declaredPedagogy'->'competencies', '[]'::jsonb)) c
               cross join lateral jsonb_array_elements(coalesce(v.snapshot->'questions', '[]'::jsonb)) q
               where ap.institution_id = p_institution and ap.course_id = p_course and ap.status = 'closed'
                 and coalesce(q->'competencyIds', '[]'::jsonb) ? (c->>'id')
                 and exists (select 1 from public.vertice_avalia_item_scores i
                             where i.application_id = ap.id and i.question_id = q->>'id' and i.outcome <> 'pending'))) cov
      from (select distinct k #>> '{}' key from jsonb_array_elements(m.areas) a, jsonb_array_elements(a->'competencies') k) k) e
    where e.req is not null
    union all
    -- Avalia 360°: planos de recuperação ativos, por versão de regra.
    select jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'ruleId', 'avalia.recovery',
      'id', 'recovery:' || r.rules_version, 'revision', left(md5(string_agg(r.id::text || ':' || r.updated_at, ',' order by r.id)), 32),
      'status', 'validated', 'provisional', false, 'reviewId', 'plans:' || left(md5(string_agg(r.id::text, ',' order by r.id)), 16),
      'observedAt', v_now, 'existingEngineVerified', true, 'engineVersion', r.rules_version,
      'pendingRecovery', count(*) filter (where r.status = 'active'))
    from public.vertice_avalia_recovery_plans r
    where r.institution_id = p_institution and r.course_id = p_course and r.rules_version ~ '^[a-zA-Z0-9:._-]{1,150}$'
    group by r.rules_version
    union all
    -- Permanência: alertas triados por pessoa (atribuídos ou em andamento), por versão de regra.
    select jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'ruleId', 'retention.alert',
      'id', 'retention:' || a.rule_version, 'revision', left(md5(string_agg(a.id::text || ':' || a.status, ',' order by a.id)), 32),
      'status', 'validated', 'provisional', false, 'reviewId', 'triage:' || left(md5(string_agg(a.id::text || ':' || a.status, ',' order by a.id)), 16),
      'observedAt', v_now, 'existingEngineVerified', true, 'engineVersion', a.rule_version,
      'confirmedAlerts', count(*) filter (where a.status in ('assigned','in_progress')))
    from vertice_app.alerts a
    where a.institution_id = p_institution and a.course_id = p_course and a.rule_version ~ '^[a-zA-Z0-9:._-]{1,150}$'
    group by a.rule_version
  ) s;
  if jsonb_array_length(v_groups) > 2500 then raise exception 'volume acima do lote: paginar antes de habilitar' using errcode = '54000'; end if;
  return jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'id', 'pedagogical-v1', 'observedAt', v_now, 'complete', true, 'groups', v_groups);
end $$;

revoke all on function public.vertice_automation_source_pedagogical(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vertice_automation_source_pedagogical(uuid, uuid) to service_role;

update vertice_automation.rules set source_status = 'identificada' where id = 'enade.gap' and source_status = 'pendente';

notify pgrst, 'reload schema';
commit;
