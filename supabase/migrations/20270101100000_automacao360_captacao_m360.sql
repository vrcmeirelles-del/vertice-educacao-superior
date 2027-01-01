-- Automação 360° — SLA de captação pelo Matrícula 360° (capture.stale e capture.sla).
--   * Decisão do responsável (01/01/2027): o CRM é o Matrícula 360°; prazo de primeiro atendimento de 2 dias úteis.
--   * O Matrícula 360° calcula, por curso, só contagens (migração 49 de lá, bloco "atendimento" do contrato
--     m360.indicadores.v1). A função vertice-m360-indicadores grava o instantâneo; a fonte estratégica lê o último.
--   * capture.stale = leads ainda em "novo", sem atendimento e com prazo vencido (estoque).
--     capture.sla   = prazos vencidos nos últimos 30 dias sem atendimento no prazo (fluxo).
--   * Instituição sem vínculo não gera entrada; vinculada sem dado gera entrada incompleta (pendência, sem alerta).
--   * Leitura diária agendada às 05h13 (Brasília), antes do executor (05h43). Sem instituição vinculada, não lê nada.
-- Reversão: restaurar a função de 20261125100000, source_status 'pendente' nas duas regras,
--           drop function public.vertice_m360_linked_institutions(); select cron.unschedule('vertice-m360-indicadores-daily');
begin;

-- Instituições vinculadas (só a rotina, com a credencial de serviço).
create or replace function public.vertice_m360_linked_institutions() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(l.institution_id::text order by l.institution_id), '[]'::jsonb)
    from vertice_private.m360_links l join public.vertice_institutions i on i.id = l.institution_id and i.status = 'ativa';
$$;
revoke all on function public.vertice_m360_linked_institutions() from public, anon, authenticated;
grant execute on function public.vertice_m360_linked_institutions() to service_role;

create or replace function public.vertice_automation_source_strategic(p_institution uuid, p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_now timestamptz := date_trunc('second', now()); v_iso text; v_entries jsonb;
  v_at jsonb; v_code text; v_n int; v_sem bigint; v_fora bigint; v_obs timestamptz; v_cap jsonb;
begin
  if not (auth.role() = 'service_role') then raise exception 'acesso negado' using errcode = '42501'; end if;
  v_iso := to_char(v_now at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  select coalesce(jsonb_agg(e order by e->>'module', e->>'id'), '[]'::jsonb) into v_entries from (
    -- Egressos: convites entregues/enviados ainda sem resposta, por pesquisa real e aberta.
    select jsonb_build_object('institutionId', s.institution_id, 'courseId', s.course_id, 'module', 'alumni', 'id', 'survey:' || s.id,
      'revision', left(md5(concat_ws('|', s.status, s.closes_at, count(i.id), count(i.responded_at))), 32),
      'status', 'open', 'observedAt', v_iso, 'complete', true, 'definitionVersion', 'alumni-pending-v1',
      'windowStart', to_char(least(date_trunc('second', s.opens_at), v_now - interval '1 second') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'windowEnd', to_char(least(v_now, coalesce(s.closes_at, v_now)) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'metrics', jsonb_build_object('pendingSurveys', count(i.id) filter (where i.responded_at is null and i.delivery_status in ('enviado','entregue')))) e
    from public.vertice_alumni_surveys s
    left join public.vertice_alumni_survey_invitations i on i.survey_id = s.id
    where s.institution_id = p_institution and s.course_id is not distinct from p_course
      and s.status = 'ativa' and not coalesce(s.is_synthetic, false) and s.opens_at < v_now
      and (s.closes_at is null or s.closes_at > s.opens_at)
    group by s.id
    union all
    -- Concorrência: achados aprovados por pessoa (status approved) e ainda sem ação 5W2H vinculada.
    select jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'competition',
      'id', 'competition:' || coalesce(p_course::text, 'ies'),
      'revision', left(md5(coalesce(string_agg(f.id::text || ':' || f.status || ':' || coalesce(f.action_id::text, ''), ',' order by f.id), '')), 32),
      'status', 'validated', 'observedAt', v_iso, 'complete', true, 'definitionVersion', 'competition-approved-v1',
      'windowStart', to_char(least(date_trunc('second', min(f.created_at)), v_now - interval '1 second') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'windowEnd', v_iso, 'verified', true,
      'reviewId', 'findings:' || left(md5(coalesce(string_agg(f.id::text, ',' order by f.id) filter (where f.status = 'approved'), 'nenhum')), 16),
      'metrics', jsonb_build_object('confirmedChanges', count(f.id) filter (where f.status = 'approved' and f.action_id is null)))
    from vertice_planning.competitive_findings f
    where f.institution_id = p_institution and f.course_id is not distinct from p_course
    having count(f.id) > 0
  ) x;
  -- Captação (Matrícula 360°, migração 49 de lá): bloco "atendimento" do último instantâneo lido.
  -- Só para instituição vinculada. Sem instantâneo, sem bloco ou curso sem código correspondente, a entrada sai
  -- incompleta (o motor registra a pendência e não alerta): ausência de dado não vira zero.
  if exists (select 1 from vertice_private.m360_links l where l.institution_id = p_institution) then
    select s.payload->'atendimento' into v_at from public.vertice_m360_snapshots s
     where s.institution_id = p_institution order by s.fetched_at desc limit 1;
    if v_at is not null and jsonb_typeof(v_at->'totais') = 'object' and (v_at->'politica'->>'versao') ~ '^captacao-sla-v1-([1-9]|10)du$' then
      v_obs := (v_at->>'gerado_em')::timestamptz;
      if p_course is null then
        v_n := 1; v_sem := (v_at->'totais'->>'sem_atendimento')::bigint; v_fora := (v_at->'totais'->>'fora_do_prazo')::bigint;
      else
        select nullif(btrim(c.code), '') into v_code from public.vertice_courses c where c.id = p_course and c.institution_id = p_institution;
        -- Vários cursos do Matrícula 360° (campus, turno) podem apontar para o mesmo curso da Vértice: somam.
        select count(*), sum((x->>'sem_atendimento')::bigint), sum((x->>'fora_do_prazo')::bigint) into v_n, v_sem, v_fora
          from jsonb_array_elements(coalesce(v_at->'cursos', '[]'::jsonb)) x
         where v_code is not null and lower(btrim(x->>'codigo_vertice')) = lower(v_code);
      end if;
    end if;
    if coalesce(v_n, 0) > 0 and v_obs is not null and v_obs <= v_now and v_sem is not null and v_fora is not null then
      v_cap := jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'capture',
        'id', 'capture:m360:' || coalesce(p_course::text, 'ies'),
        'revision', left(md5(concat_ws('|', v_at->'politica'->>'versao', v_sem, v_fora)), 32),
        'status', 'open', 'complete', true, 'definitionVersion', 'm360-atendimento-v1', 'policyVersion', v_at->'politica'->>'versao',
        'observedAt', to_char(date_trunc('second', v_obs) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'windowStart', to_char(date_trunc('second', v_obs) at time zone 'utc' - interval '30 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'windowEnd', to_char(date_trunc('second', v_obs) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'metrics', jsonb_build_object('unattendedLeads', v_sem, 'slaBreaches', v_fora));
    else
      v_cap := jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'capture',
        'id', 'capture:m360:' || coalesce(p_course::text, 'ies'), 'revision', 'indisponivel', 'status', 'open', 'complete', false,
        'observedAt', v_iso, 'definitionVersion', 'm360-atendimento-v1', 'metrics', '{}'::jsonb);
    end if;
    v_entries := v_entries || jsonb_build_array(v_cap);
  end if;
  return jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'id', 'strategic-v1', 'observedAt', v_iso, 'complete', true, 'entries', v_entries);
end $$;

revoke all on function public.vertice_automation_source_strategic(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vertice_automation_source_strategic(uuid, uuid) to service_role;

update vertice_automation.rules set source_status = 'identificada' where id in ('capture.stale', 'capture.sla') and source_status = 'pendente';

select cron.unschedule(jobid) from cron.job where jobname = 'vertice-m360-indicadores-daily';
select cron.schedule('vertice-m360-indicadores-daily', '13 8 * * *', $cron$
select net.http_post(
  url := 'https://qvetbbmviatxxatzzuzc.supabase.co/functions/v1/vertice-m360-indicadores',
  headers := jsonb_build_object('Content-Type','application/json',
    'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'espelho_cron_secret')),
  body := '{}'::jsonb,
  timeout_milliseconds := 150000);
$cron$);
commit;
