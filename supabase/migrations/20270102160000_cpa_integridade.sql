-- CPA: integridade das respostas e das questões; gestão por gestor e equipe.
--
-- Decisão do responsável (02/01/2027): criam e editam instrumentos, questões e campanhas o gestor e a equipe
-- da instituição (e o Master), pela regra já usada no módulo de instrumento (vertice_private.instrumento_can_record:
-- papel gestor ou equipe e a regra de MFA da plataforma).
--
--   * respostas (vertice_cpa_responses) e itens respondidos (vertice_cpa_answers) deixam de aceitar alteração e
--     exclusão pela API; a leitura da gestão continua igual e o envio dos respondentes não muda;
--   * questões de instrumento que já tem respostas ficam travadas (incluir, alterar ou excluir): para mudar,
--     cria-se nova versão do instrumento;
--   * instrumentos, questões e campanhas: leitura como antes; escrita por instrumento_can_record.
--   * saem as políticas *_master dessas cinco tabelas: consultavam vertice_admins, que authenticated não enxerga
--     (RLS sem política), e por isso nunca liberavam nada; o Master segue pela regra comum (is_master com MFA).
--
-- Reversão: recriar as políticas FOR ALL cpa_responses_gestor, cpa_answers_gestor, cpa_questions_gestor,
-- vertice_cpa_instruments_gestor, vertice_cpa_campaigns_gestor (com can_read_institution) e as *_master
-- (EXISTS em vertice_admins) dessas cinco tabelas; apagar as políticas *_ler e *_gravar criadas aqui; drop do
-- gatilho trg_cpa_questions_lock e da função vertice_private.cpa_questions_lock(); devolver update/delete
-- de vertice_cpa_responses e vertice_cpa_answers a authenticated.

begin;

-- 1) Respostas e itens respondidos: imutáveis pela API.
drop policy if exists cpa_responses_gestor on public.vertice_cpa_responses;
drop policy if exists vertice_cpa_responses_master on public.vertice_cpa_responses;
create policy cpa_responses_gestao_ler on public.vertice_cpa_responses for select
  using (exists (select 1 from public.vertice_cpa_campaigns c
                 where c.id = vertice_cpa_responses.campaign_id and vertice_private.can_read_institution(c.institution_id)));

drop policy if exists cpa_answers_gestor on public.vertice_cpa_answers;
drop policy if exists vertice_cpa_answers_master on public.vertice_cpa_answers;
create policy cpa_answers_gestao_ler on public.vertice_cpa_answers for select
  using (exists (select 1 from public.vertice_cpa_responses r join public.vertice_cpa_campaigns c on c.id = r.campaign_id
                 where r.id = vertice_cpa_answers.response_id and vertice_private.can_read_institution(c.institution_id)));

revoke update, delete, truncate on public.vertice_cpa_responses, public.vertice_cpa_answers from anon, authenticated;

-- 2) Questões de instrumento já respondido: travadas.
create or replace function vertice_private.cpa_questions_lock()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare alvo uuid[];
begin
  if current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  alvo := case tg_op when 'INSERT' then array[new.instrument_id]
                     when 'DELETE' then array[old.instrument_id]
                     else array[old.instrument_id, new.instrument_id] end;
  if vertice_private.cpa_instrument_has_responses(alvo) then
    raise exception 'instrumento_com_respostas: crie nova versão do instrumento para alterar questões' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function vertice_private.cpa_instrument_has_responses(p_instruments uuid[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vertice_cpa_responses r where r.instrument_id = any (p_instruments))
$$;
revoke all on function vertice_private.cpa_instrument_has_responses(uuid[]) from public, anon;
grant execute on function vertice_private.cpa_instrument_has_responses(uuid[]) to authenticated;
revoke all on function vertice_private.cpa_questions_lock() from public, anon, authenticated;

drop trigger if exists trg_cpa_questions_lock on public.vertice_cpa_questions;
create trigger trg_cpa_questions_lock before insert or update or delete on public.vertice_cpa_questions
  for each row execute function vertice_private.cpa_questions_lock();

-- 3) Instrumentos, questões e campanhas: leitura como antes; escrita por gestor e equipe (instrumento_can_record).
drop policy if exists vertice_cpa_instruments_gestor on public.vertice_cpa_instruments;
drop policy if exists vertice_cpa_instruments_master on public.vertice_cpa_instruments;
create policy cpa_instruments_ler on public.vertice_cpa_instruments for select
  using (vertice_private.can_read_institution(institution_id));
create policy cpa_instruments_gravar on public.vertice_cpa_instruments for all to authenticated
  using (vertice_private.instrumento_can_record(institution_id))
  with check (vertice_private.instrumento_can_record(institution_id));

drop policy if exists cpa_questions_gestor on public.vertice_cpa_questions;
drop policy if exists vertice_cpa_questions_master on public.vertice_cpa_questions;
create policy cpa_questions_ler on public.vertice_cpa_questions for select
  using (exists (select 1 from public.vertice_cpa_instruments i
                 where i.id = vertice_cpa_questions.instrument_id and vertice_private.can_read_institution(i.institution_id)));
create policy cpa_questions_gravar on public.vertice_cpa_questions for all to authenticated
  using (exists (select 1 from public.vertice_cpa_instruments i
                 where i.id = vertice_cpa_questions.instrument_id and vertice_private.instrumento_can_record(i.institution_id)))
  with check (exists (select 1 from public.vertice_cpa_instruments i
                 where i.id = vertice_cpa_questions.instrument_id and vertice_private.instrumento_can_record(i.institution_id)));

drop policy if exists vertice_cpa_campaigns_gestor on public.vertice_cpa_campaigns;
drop policy if exists vertice_cpa_campaigns_master on public.vertice_cpa_campaigns;
create policy cpa_campaigns_ler on public.vertice_cpa_campaigns for select
  using (vertice_private.can_read_institution(institution_id));
create policy cpa_campaigns_gravar on public.vertice_cpa_campaigns for all to authenticated
  using (vertice_private.instrumento_can_record(institution_id))
  with check (vertice_private.instrumento_can_record(institution_id));

do $$
begin
  if has_table_privilege('authenticated', 'public.vertice_cpa_answers', 'UPDATE,DELETE')
     or has_table_privilege('authenticated', 'public.vertice_cpa_responses', 'UPDATE,DELETE') then
    raise exception 'authenticated ainda altera ou apaga respostas';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and cmd = 'ALL'
             and tablename in ('vertice_cpa_responses', 'vertice_cpa_answers')) then
    raise exception 'política FOR ALL ainda presente em respostas';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'cpa_answers_respondent_insert')
     or not exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'cpa_student_answer_via_service') then
    raise exception 'políticas de envio dos respondentes foram afetadas';
  end if;
end $$;

commit;
