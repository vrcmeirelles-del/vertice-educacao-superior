-- Atividades Complementares: decisão e lançamento de horas pelo servidor.
--
-- Antes: o portal calculava o crédito no navegador e o avaliador era texto livre; o fluxo de deferimento
-- também não gravava (colunas inexistentes no lançamento e no gatilho de auditoria do livro, que lia
-- new.delta_minutes): produção tem 0 decisões e 0 lançamentos.
--
-- Agora (decisão do responsável, 02/01/2027):
--   * decide quem é gestor da instituição (ou Master) ou tem a função de coordenador do curso da regra;
--     MFA segue opcional;
--   * vertice_ac_decide calcula o crédito no servidor (mesma regra do portal: carga documental x conversão,
--     tetos por item, por categoria e total), grava cálculo, decisão e lançamento com o usuário autenticado;
--   * decisões, lançamentos e cálculos deixam de aceitar escrita direta de authenticated;
--   * regras e categorias só são alteradas por quem decide no curso da regra;
--   * a equipe continua registrando submissões, mas não leva uma submissão a status de decisão sem a função.
--
-- Reversão: drop da função pública, do gatilho e do auxiliar; recriar as políticas ac_decisions_write,
-- ac_calculations_write, ac_rules_write, ac_categories_write (FOR ALL) e ac_ledger_insert (INSERT) com
-- vertice_private.can_read_institution(institution_id) e devolver insert/update/delete a authenticated.
-- A correção de vertice_private.audit_ac_ledger() não precisa ser revertida (a anterior não funcionava).

begin;

alter table public.vertice_ac_decisions add column if not exists decided_by uuid;

-- Auditoria do livro: a versão anterior lia new.delta_minutes (coluna inexistente) e impedia qualquer lançamento.
create or replace function vertice_private.audit_ac_ledger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  insert into public.vertice_ac_audit (institution_id, event_type, aggregate_type, aggregate_id, actor_name, actor_role, payload)
  values (new.institution_id, 'LEDGER_ENTRY', 'ledger', new.id,
    coalesce(c->>'email', 'servico:' || coalesce(c->>'role', current_user)),
    case when c->>'email' is null then 'service' else 'system' end,
    jsonb_build_object('signed_minutes', new.signed_minutes, 'entry_type', new.entry_type, 'student_id', new.student_id,
      'submission_id', new.submission_id, 'decision_id', new.decision_id));
  return new;
end $$;
revoke all on function vertice_private.audit_ac_ledger() from public, anon, authenticated;

create or replace function vertice_private.ac_can_decide(inst uuid, course uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.uid()) is not null
    and (vertice_private.member_role(inst) in ('master','gestor')
         or vertice_private.course_function(inst, course) = 'coordenador'), false)
$$;
revoke all on function vertice_private.ac_can_decide(uuid, uuid) from public, anon;
grant execute on function vertice_private.ac_can_decide(uuid, uuid) to authenticated, service_role;

create or replace function public.vertice_ac_decide(p_institution uuid, p_submission uuid, p_decision text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.vertice_ac_submissions%rowtype;
  r public.vertice_ac_rules%rowtype;
  c public.vertice_ac_categories%rowtype;
  uid uuid := (select auth.uid());
  who text; papel text; motivo text := nullif(btrim(coalesce(p_reason, '')), '');
  converted int := 0; awarded int := 0; cat_used bigint := 0; tot_used bigint := 0;
  cat_rem bigint; tot_rem bigint; lim text[] := '{}'; dec_id uuid; calc_id uuid; novo text; dec text;
begin
  if uid is null then raise exception 'autenticacao_necessaria' using errcode = '42501'; end if;
  if p_decision not in ('approved','denied','adjustments_requested') then raise exception 'decisao_invalida' using errcode = '22023'; end if;
  if p_decision <> 'approved' and (motivo is null or length(motivo) < 10 or length(motivo) > 1000) then
    raise exception 'justificativa_obrigatoria' using errcode = '22023';
  end if;

  select * into s from public.vertice_ac_submissions where id = p_submission and institution_id = p_institution for update;
  if not found then raise exception 'submissao_nao_encontrada' using errcode = 'P0002'; end if;
  select * into r from public.vertice_ac_rules where id = s.rule_id and institution_id = p_institution;
  if not found then raise exception 'regra_nao_encontrada' using errcode = 'P0002'; end if;
  if not vertice_private.ac_can_decide(p_institution, r.course_id) then raise exception 'sem_permissao' using errcode = '42501'; end if;
  if s.teaching_activity_id is not null then raise exception 'atividade_de_ensino_sem_decisao' using errcode = '22023'; end if;
  if s.status not in ('submitted','extracting','suggestion_ready','under_review') then raise exception 'submissao_nao_pendente' using errcode = '22023'; end if;

  papel := coalesce(vertice_private.member_role(p_institution), 'coordenador');
  if papel not in ('master','gestor') then papel := 'coordenador'; end if;
  who := coalesce(nullif(btrim((select auth.jwt()) -> 'user_metadata' ->> 'full_name'), ''), (select auth.jwt()) ->> 'email', uid::text);

  if p_decision = 'approved' then
    if s.category_id is null then raise exception 'submissao_sem_categoria' using errcode = '22023'; end if;
    select * into c from public.vertice_ac_categories where id = s.category_id and rule_id = r.id and institution_id = p_institution;
    if not found then raise exception 'categoria_fora_da_regra' using errcode = '22023'; end if;
    if s.documentary_minutes is null then raise exception 'revisao_manual: carga documental nao comprovada' using errcode = '22023'; end if;
    perform pg_advisory_xact_lock(hashtext('ac:' || s.student_id::text || ':' || r.id::text));

    select coalesce(sum(l.signed_minutes), 0) into cat_used from public.vertice_ac_ledger_entries l
      where l.institution_id = p_institution and l.student_id = s.student_id and l.category_id = c.id;
    select coalesce(sum(l.signed_minutes), 0) into tot_used from public.vertice_ac_ledger_entries l
      join public.vertice_ac_submissions x on x.id = l.submission_id
      where l.institution_id = p_institution and l.student_id = s.student_id and x.rule_id = r.id;

    converted := floor((s.documentary_minutes::numeric * c.conversion_numerator) / c.conversion_denominator)::int;
    cat_rem := greatest(0, coalesce(c.max_category_minutes, 2147483647) - cat_used);
    tot_rem := greatest(0, r.total_required_minutes - tot_used);
    awarded := least(converted, coalesce(c.max_per_item_minutes, converted), cat_rem, tot_rem)::int;
    if c.max_per_item_minutes is not null and c.max_per_item_minutes < converted then lim := array_append(lim, 'item'); end if;
    if cat_rem < converted then lim := array_append(lim, 'category'); end if;
    if tot_rem < converted then lim := array_append(lim, 'total'); end if;

    insert into public.vertice_ac_calculations(institution_id, submission_id, category_id, documentary_minutes, converted_minutes,
      max_per_item_applied, category_remaining_minutes, total_remaining_minutes, awarded_minutes, capped, applied_limits, rule_version, calculation_memo)
    values (p_institution, s.id, c.id, s.documentary_minutes, converted, 'item' = any(lim), least(cat_rem, 2147483647)::int, tot_rem::int,
      awarded, awarded < converted, lim, r.rule_version,
      jsonb_build_object('algoritmo', 'ac-credito-v1', 'conversao', c.conversion_numerator || '/' || c.conversion_denominator,
        'usadoCategoria', cat_used, 'usadoTotal', tot_used))
    returning id into calc_id;
    dec := case when awarded < converted then 'partially_approved' else 'approved' end;
    novo := case when awarded > 0 then 'credited' else dec end;
    motivo := coalesce(motivo, format('Cálculo: %s min convertidos, %s min creditados%s', converted, awarded,
      case when awarded < converted then ' (teto: ' || array_to_string(lim, ', ') || ')' else '' end));
  else
    dec := p_decision; novo := p_decision;
  end if;

  insert into public.vertice_ac_decisions(institution_id, submission_id, decision, awarded_minutes, reviewer_name, reviewer_role, reason, decided_by)
  values (p_institution, s.id, dec, case when p_decision = 'approved' then awarded end, who, papel, motivo, uid)
  returning id into dec_id;

  if awarded > 0 then
    insert into public.vertice_ac_ledger_entries(institution_id, student_id, submission_id, decision_id, category_id, entry_type,
      signed_minutes, validator_name, reason, idempotency_key)
    values (p_institution, s.student_id, s.id, dec_id, c.id, 'credit', awarded, who, motivo, 'decision:' || dec_id::text);
  end if;

  perform set_config('vertice.ac_decisao', 'on', true);
  update public.vertice_ac_submissions set status = novo, updated_at = now() where id = s.id;
  perform set_config('vertice.ac_decisao', '', true);

  return jsonb_build_object('decisionId', dec_id, 'decision', dec, 'status', novo, 'convertedMinutes', converted,
    'awardedMinutes', awarded, 'capped', awarded < converted, 'limits', to_jsonb(lim));
end $$;
revoke all on function public.vertice_ac_decide(uuid, uuid, text, text) from public, anon;
grant execute on function public.vertice_ac_decide(uuid, uuid, text, text) to authenticated;

-- Status de decisão só pela função de decisão (ou pelo servidor com service_role).
create or replace function vertice_private.ac_submission_status_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  -- Invoker: current_user é o papel de quem gravou. A função de decisão (definer) grava como dono da função.
  if new.status in ('approved','partially_approved','denied','credited')
     and (tg_op = 'INSERT' or new.status is distinct from old.status)
     and current_user in ('authenticated', 'anon')
     and coalesce(current_setting('vertice.ac_decisao', true), '') <> 'on' then
    raise exception 'status_de_decisao_so_pela_funcao' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function vertice_private.ac_submission_status_guard() from public, anon, authenticated;
drop trigger if exists trg_ac_submission_status_guard on public.vertice_ac_submissions;
create trigger trg_ac_submission_status_guard before insert or update of status on public.vertice_ac_submissions
  for each row execute function vertice_private.ac_submission_status_guard();

-- Decisões, lançamentos e cálculos: leitura por vínculo; escrita só pela função.
drop policy if exists ac_decisions_write on public.vertice_ac_decisions;
drop policy if exists ac_ledger_insert on public.vertice_ac_ledger_entries;
drop policy if exists ac_calculations_write on public.vertice_ac_calculations;
revoke insert, update, delete, truncate on public.vertice_ac_decisions, public.vertice_ac_ledger_entries, public.vertice_ac_calculations from anon, authenticated;

-- Regras e categorias: escrita só por quem decide no curso da regra.
drop policy if exists ac_rules_write on public.vertice_ac_rules;
create policy ac_rules_insert on public.vertice_ac_rules for insert to authenticated
  with check (vertice_private.ac_can_decide(institution_id, course_id));
create policy ac_rules_update on public.vertice_ac_rules for update to authenticated
  using (vertice_private.ac_can_decide(institution_id, course_id)) with check (vertice_private.ac_can_decide(institution_id, course_id));
create policy ac_rules_delete on public.vertice_ac_rules for delete to authenticated
  using (vertice_private.ac_can_decide(institution_id, course_id));

drop policy if exists ac_categories_write on public.vertice_ac_categories;
create policy ac_categories_insert on public.vertice_ac_categories for insert to authenticated
  with check (exists (select 1 from public.vertice_ac_rules r where r.id = rule_id and r.institution_id = vertice_ac_categories.institution_id
    and vertice_private.ac_can_decide(r.institution_id, r.course_id)));
create policy ac_categories_update on public.vertice_ac_categories for update to authenticated
  using (exists (select 1 from public.vertice_ac_rules r where r.id = rule_id and r.institution_id = vertice_ac_categories.institution_id
    and vertice_private.ac_can_decide(r.institution_id, r.course_id)))
  with check (exists (select 1 from public.vertice_ac_rules r where r.id = rule_id and r.institution_id = vertice_ac_categories.institution_id
    and vertice_private.ac_can_decide(r.institution_id, r.course_id)));
create policy ac_categories_delete on public.vertice_ac_categories for delete to authenticated
  using (exists (select 1 from public.vertice_ac_rules r where r.id = rule_id and r.institution_id = vertice_ac_categories.institution_id
    and vertice_private.ac_can_decide(r.institution_id, r.course_id)));

do $$
begin
  if has_table_privilege('authenticated', 'public.vertice_ac_ledger_entries', 'INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated', 'public.vertice_ac_decisions', 'INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated', 'public.vertice_ac_calculations', 'INSERT,UPDATE,DELETE') then
    raise exception 'authenticated ainda grava decisões, lançamentos ou cálculos';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and policyname in
      ('ac_decisions_write','ac_ledger_insert','ac_calculations_write','ac_rules_write','ac_categories_write')) then
    raise exception 'política antiga de escrita ainda presente';
  end if;
end $$;

commit;
