-- CPA: validação de elegibilidade discente. NÃO aplicar antes da homologação.
-- Matrícula e CPF não autenticam acesso a prontuários ou demais módulos.
begin;

create table public.vertice_cpa_student_access_config (
 campaign_id uuid primary key references public.vertice_cpa_campaigns(id) on delete cascade,
 institution_id uuid not null references public.vertice_institutions(id),
 academic_semester text not null check (academic_semester ~ '^[0-9]{4}/[12]$'),
 source_reference text not null check (length(btrim(source_reference)) > 0),
 expected_count integer not null check(expected_count > 0),
 approved_at timestamptz,
 enabled boolean not null default false,
 check(not enabled or approved_at is not null)
);
create table public.vertice_cpa_student_eligibility (
 campaign_id uuid not null references public.vertice_cpa_student_access_config(campaign_id) on delete cascade,
 participant_id uuid not null default gen_random_uuid(),
 credential_hash text not null check(credential_hash ~ '^[a-f0-9]{64}
 token_hash text unique check(token_hash is null or token_hash ~ '^[a-f0-9]{64}$'),
 token_expires_at timestamptz,
 revision_hash text,
 consumed boolean not null default false,
 primary key(campaign_id,participant_id),
 unique(campaign_id,credential_hash),
 unique(campaign_id,person_hash),
 check(not consumed or (token_hash is null and token_expires_at is null and revision_hash is null))
);
alter table public.vertice_cpa_student_access_config enable row level security;
alter table public.vertice_cpa_student_eligibility enable row level security;
revoke all on public.vertice_cpa_student_access_config,public.vertice_cpa_student_eligibility from public,anon,authenticated;
grant select,insert,update,delete on public.vertice_cpa_student_access_config,public.vertice_cpa_student_eligibility to service_role;

-- Discentes não podem contornar a validação via PostgREST. A função é limitada à
-- classificação de campanhas; é necessária pois RLS pode ocultar o instrumento.
create function public.vertice_cpa_nonstudent_submission_allowed(p_campaign uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.vertice_cpa_campaigns c
 join public.vertice_cpa_instruments i on i.id=c.instrument_id
 where c.id=p_campaign and c.target_audience not in ('estudante','todos')
 and i.target_audience not in ('estudante','todos'));
$$;
revoke all on function public.vertice_cpa_nonstudent_submission_allowed(uuid) from public;
grant execute on function public.vertice_cpa_nonstudent_submission_allowed(uuid) to anon,authenticated;
create policy cpa_student_response_via_service on public.vertice_cpa_responses
 as restrictive for insert to anon,authenticated with check (
 public.vertice_cpa_nonstudent_submission_allowed(campaign_id)
);
create policy cpa_student_answer_via_service on public.vertice_cpa_answers
 as restrictive for insert to anon,authenticated with check (
 exists(select 1 from public.vertice_cpa_responses r
 where r.id=response_id and public.vertice_cpa_nonstudent_submission_allowed(r.campaign_id))
);

-- A campanha discente não pode ser ativada ou agendada antes da lista aprovada.
create function public.vertice_cpa_guard_student_campaign()
returns trigger language plpgsql security definer set search_path='' as $
declare audience text;
begin
 select target_audience into audience from public.vertice_cpa_instruments where id=new.instrument_id;
 if new.status in ('ativa','agendada') and (new.target_audience='estudante' or audience='estudante') then
   if new.target_audience<>'estudante' or audience<>'estudante' or new.channels is distinct from array['portal']::text[]
      or new.complementary_hours_enabled or not exists(
        select 1 from public.vertice_cpa_student_access_config cfg where cfg.campaign_id=new.id
        and cfg.institution_id=new.institution_id and cfg.enabled and cfg.approved_at is not null
        and cfg.expected_count=(select count(*) from public.vertice_cpa_student_eligibility e where e.campaign_id=new.id)
      ) then raise exception 'Campanha discente exige lista oficial aprovada e canal Portal' using errcode='23514'; end if;
 end if;
 return new;
end;
$;
revoke all on function public.vertice_cpa_guard_student_campaign() from public,anon,authenticated;
create trigger cpa_guard_student_campaign before insert or update of status,target_audience,instrument_id,institution_id,channels,complementary_hours_enabled
on public.vertice_cpa_campaigns for each row execute function public.vertice_cpa_guard_student_campaign();

create or replace function public.vertice_cpa_student_access(p_action text,p_campaign uuid,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.vertice_cpa_campaigns%rowtype;
 i public.vertice_cpa_instruments%rowtype;
 cfg public.vertice_cpa_student_access_config%rowtype;
 participant public.vertice_cpa_student_eligibility%rowtype;
 q public.vertice_cpa_questions%rowtype;
 question_list jsonb;
 rev text;
 token text;
 a jsonb;
 val text;
 comment_text text;
 na boolean;
 dk boolean;
 answer_rows jsonb := '[]'::jsonb;
 rid uuid;
 day_stamp timestamptz := date_trunc('day',now(),'UTC');
 n integer;
 eligible_rows integer;
 unavailable constant jsonb := '{"ok":false,"code":"unavailable"}';
 refused constant jsonb := '{"ok":false,"code":"invalid_credentials"}';
 invalid_answer constant jsonb := '{"ok":false,"code":"invalid_answers"}';
begin
 if p_action is null or p_action not in ('info','login','submit') or jsonb_typeof(p_payload) is distinct from 'object' then return unavailable; end if;
 select * into c from public.vertice_cpa_campaigns where id=p_campaign for share;
 if not found or c.status <> 'ativa' or now() < c.opens_at or now() >= c.closes_at then return unavailable; end if;
 select * into i from public.vertice_cpa_instruments where id=c.instrument_id for update;
 if not found then return unavailable; end if;
 if c.target_audience not in ('estudante','todos') and i.target_audience not in ('estudante','todos') then
   if p_action='info' then return '{"ok":true,"mode":"legacy"}'; end if;
   return unavailable;
 end if;
 if i.target_audience <> 'estudante' or c.target_audience <> 'estudante' or i.institution_id is distinct from c.institution_id
    or i.status <> 'publicado' or c.complementary_hours_enabled
    or c.channels is distinct from array['portal']::text[] then return unavailable; end if;

 select * into cfg from public.vertice_cpa_student_access_config where campaign_id=c.id and institution_id=c.institution_id for share;
 if not found or not cfg.enabled or cfg.approved_at is null then return unavailable; end if;
 -- Lista exclusiva, compilada da fonte oficial da Secretaria, por campanha.
 -- CPF e matrícula não são gravados: HMAC por campanha, com chave fora do banco.
 select count(*), count(*) filter(where
   (coalesce(cardinality(c.target_courses),0)=0 or e.course_id=any(c.target_courses)) and
   (i.course_id is null or i.course_id=e.course_id) and
   (e.course_id is null or exists(select 1 from public.vertice_courses vc
      where vc.id=e.course_id and vc.institution_id=c.institution_id)))
 into n,eligible_rows
 from public.vertice_cpa_student_eligibility e where e.campaign_id=c.id;
 if n<>cfg.expected_count or eligible_rows<>n then return unavailable; end if;

 -- Bloqueie alterações nas perguntas existentes durante a transação.
 perform 1 from public.vertice_cpa_questions where instrument_id=i.id for share;
 -- Apenas os tipos homologáveis pelo formulário expresso. Nada de publicar perguntas que o portal não renderiza.
 if exists(select 1 from public.vertice_cpa_questions x where x.instrument_id=i.id and
   (x.question_type not in ('likert','text','boolean') or x.depends_on is not null or
    (x.question_type='likert' and (
      coalesce(x.scale_config->>'min','') <> '1' or
      coalesce(x.scale_config->>'max','') not in ('5','6') or
      case when jsonb_typeof(x.scale_config->'labels')='array'
        then jsonb_array_length(x.scale_config->'labels')::text is distinct from x.scale_config->>'max'
        else true end
    )))) then return unavailable; end if;
 select jsonb_agg(jsonb_build_object('id',x.id,'stable_code',x.stable_code,'sort_order',x.sort_order,
 'question_text',x.question_text,'question_type',x.question_type,'scale_config',x.scale_config,'required',x.required)
 order by x.sort_order,x.id) into question_list from public.vertice_cpa_questions x where x.instrument_id=i.id;
 if question_list is null or jsonb_array_length(question_list)>100 then return unavailable; end if;
 rev:=encode(extensions.digest(question_list::text,'sha256'),'hex');
 if p_action='info' then return jsonb_build_object('ok',true,'mode','student','title',c.title); end if;

 token:=p_payload->>'token_hash';
 if token is null or token !~ '^[a-f0-9]{64}$' then return refused; end if;
 if p_action='login' then
   if coalesce(p_payload->>'credential_hash','') !~ '^[a-f0-9]{64}$' then return refused; end if;
   update public.vertice_cpa_student_eligibility
     set token_hash=token,token_expires_at=least(now()+interval '30 minutes',c.closes_at),revision_hash=rev
     where campaign_id=c.id and credential_hash=p_payload->>'credential_hash' and not consumed;
   if not found then return refused; end if;
   return jsonb_build_object('ok',true,'mode','student',
     'campaign',jsonb_build_object('id',c.id,'title',c.title,'target_audience',c.target_audience,
      'status',c.status,'opens_at',c.opens_at,'closes_at',c.closes_at,'instrument_id',i.id,'institution_id',c.institution_id),
     'institution_name',(select name from public.vertice_institutions where id=c.institution_id),'questions',question_list);
 end if;

 select * into participant from public.vertice_cpa_student_eligibility
 where campaign_id=c.id and token_hash=token and not consumed and token_expires_at>now() for update;
 if not found then return refused; end if;
 if participant.revision_hash is distinct from rev then return jsonb_build_object('ok',false,'code','questionnaire_changed'); end if;
 if jsonb_typeof(p_payload->'answers') is distinct from 'array' then return invalid_answer; end if;
 if jsonb_array_length(p_payload->'answers')>jsonb_array_length(question_list) then return invalid_answer; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'answers') j where jsonb_typeof(j)<>'object'
    or not exists(select 1 from public.vertice_cpa_questions x where x.instrument_id=i.id and x.id::text=j->>'question_id'))
    or (select count(*) from jsonb_array_elements(p_payload->'answers')) <>
       (select count(distinct j->>'question_id') from jsonb_array_elements(p_payload->'answers') j)
 then return invalid_answer; end if;

 for q in select * from public.vertice_cpa_questions where instrument_id=i.id order by sort_order,id loop
   select j into a from jsonb_array_elements(p_payload->'answers') j where j->>'question_id'=q.id::text;
   if a is null then if q.required then return invalid_answer; end if; continue; end if;
   if jsonb_typeof(a->'value') not in ('string','null') or jsonb_typeof(a->'text') not in ('string','null')
      or jsonb_typeof(a->'is_na') is distinct from 'boolean' or jsonb_typeof(a->'is_dk') is distinct from 'boolean'
   then return invalid_answer; end if;
   val:=nullif(a->>'value','');
   comment_text:=nullif(btrim(a->>'text'),'');
   na:=(a->>'is_na')::boolean; dk:=(a->>'is_dk')::boolean;
   if val is null and comment_text is null and not na and not dk then if q.required then return invalid_answer; end if; continue; end if;
   if q.question_type='likert' then
     if comment_text is not null or (na and dk) or
       (na and (val is not null or q.scale_config->'allow_na' is distinct from 'true'::jsonb)) or
       (dk and (val is not null or q.scale_config->'allow_dk' is distinct from 'true'::jsonb))
       or (not na and not dk and (val is null or val !~ '^[1-6]$'))
     then return invalid_answer; end if;
     if val is not null and val::integer>(q.scale_config->>'max')::integer then return invalid_answer; end if;
   elsif q.question_type='text' then
     if val is not null or na or dk or comment_text is null or length(comment_text)>2000 then return invalid_answer; end if;
   elsif q.question_type='boolean' then
     if comment_text is not null or na or dk or val is null or val not in ('Sim','Não') then return invalid_answer; end if;
   else return invalid_answer; end if;
   answer_rows:=answer_rows||jsonb_build_array(jsonb_build_object('question_id',q.id,
      'answer_value',val,'answer_text',comment_text,'is_na',na,'is_dk',dk));
 end loop;
 -- Consumo e gravação numa só transação; sem convite, aluno, matrícula, CPF, curso-pessoal ou token na resposta.
 -- Timestamps apenas do dia, para reduzir correlação temporal. Não há histórico individual de horário de envio.
 insert into public.vertice_cpa_responses(campaign_id,instrument_id,invitation_id,status,channel_used,
    progress_pct,started_at,completed_at,created_at,updated_at)
 values(c.id,i.id,null,'concluido','portal',100,day_stamp,day_stamp,day_stamp,day_stamp)
 returning id into rid;
 insert into public.vertice_cpa_answers(response_id,question_id,answer_value,answer_text,is_na,is_dk,is_pnr,answered_at,answered_via)
 select rid,x.question_id,x.answer_value,x.answer_text,x.is_na,x.is_dk,false,day_stamp,'portal'
 from jsonb_to_recordset(answer_rows) x(question_id uuid,answer_value text,answer_text text,is_na boolean,is_dk boolean);
 update public.vertice_cpa_student_eligibility set consumed=true,token_hash=null,token_expires_at=null,revision_hash=null
 where campaign_id=c.id and participant_id=participant.participant_id;
 return '{"ok":true}';
end;
$$;
revoke all on function public.vertice_cpa_student_access(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.vertice_cpa_student_access(text,uuid,jsonb) to service_role;
commit;
),
 person_hash text not null check(person_hash ~ '^[a-f0-9]{64}
 token_hash text unique check(token_hash is null or token_hash ~ '^[a-f0-9]{64}$'),
 token_expires_at timestamptz,
 revision_hash text,
 consumed boolean not null default false,
 primary key(campaign_id,student_id),
 check(not consumed or (token_hash is null and token_expires_at is null and revision_hash is null))
);
alter table public.vertice_cpa_student_access_config enable row level security;
alter table public.vertice_cpa_student_eligibility enable row level security;
revoke all on public.vertice_cpa_student_access_config,public.vertice_cpa_student_eligibility from public,anon,authenticated;
grant select,insert,update,delete on public.vertice_cpa_student_access_config,public.vertice_cpa_student_eligibility to service_role;

-- Discentes não podem contornar a validação via PostgREST. A função é limitada à
-- classificação de campanhas; é necessária pois RLS pode ocultar o instrumento.
create function public.vertice_cpa_nonstudent_submission_allowed(p_campaign uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.vertice_cpa_campaigns c
 join public.vertice_cpa_instruments i on i.id=c.instrument_id
 where c.id=p_campaign and c.target_audience not in ('estudante','todos')
 and i.target_audience not in ('estudante','todos'));
$$;
revoke all on function public.vertice_cpa_nonstudent_submission_allowed(uuid) from public;
grant execute on function public.vertice_cpa_nonstudent_submission_allowed(uuid) to anon,authenticated;
create policy cpa_student_response_via_service on public.vertice_cpa_responses
 as restrictive for insert to anon,authenticated with check (
 public.vertice_cpa_nonstudent_submission_allowed(campaign_id)
);
create policy cpa_student_answer_via_service on public.vertice_cpa_answers
 as restrictive for insert to anon,authenticated with check (
 exists(select 1 from public.vertice_cpa_responses r
 where r.id=response_id and public.vertice_cpa_nonstudent_submission_allowed(r.campaign_id))
);

create or replace function public.vertice_cpa_student_access(p_action text,p_campaign uuid,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.vertice_cpa_campaigns%rowtype;
 i public.vertice_cpa_instruments%rowtype;
 cfg public.vertice_cpa_student_access_config%rowtype;
 participant public.vertice_cpa_student_eligibility%rowtype;
 q public.vertice_cpa_questions%rowtype;
 student uuid;
 question_list jsonb;
 rev text;
 token text;
 a jsonb;
 val text;
 comment_text text;
 na boolean;
 dk boolean;
 answer_rows jsonb := '[]'::jsonb;
 rid uuid;
 day_stamp timestamptz := date_trunc('day',now(),'UTC');
 n integer;
 eligible_rows integer;
 unique_people integer;
 unavailable constant jsonb := '{"ok":false,"code":"unavailable"}';
 refused constant jsonb := '{"ok":false,"code":"invalid_credentials"}';
 invalid_answer constant jsonb := '{"ok":false,"code":"invalid_answers"}';
begin
 if p_action is null or p_action not in ('info','login','submit') or jsonb_typeof(p_payload) is distinct from 'object' then return unavailable; end if;
 select * into c from public.vertice_cpa_campaigns where id=p_campaign for share;
 if not found or c.status <> 'ativa' or now() < c.opens_at or now() >= c.closes_at then return unavailable; end if;
 select * into i from public.vertice_cpa_instruments where id=c.instrument_id for update;
 if not found then return unavailable; end if;
 if c.target_audience not in ('estudante','todos') and i.target_audience not in ('estudante','todos') then
   if p_action='info' then return '{"ok":true,"mode":"legacy"}'; end if;
   return unavailable;
 end if;
 if i.target_audience <> 'estudante' or c.target_audience <> 'estudante' or i.institution_id is distinct from c.institution_id
    or i.status <> 'publicado' or c.complementary_hours_enabled
    or c.channels is distinct from array['portal']::text[] then return unavailable; end if;

 select * into cfg from public.vertice_cpa_student_access_config where campaign_id=c.id and institution_id=c.institution_id for share;
 if not found or not cfg.enabled or cfg.approved_at is null then return unavailable; end if;
 -- A lista é específica para cada campanha (inclusive turma/docente/modalidade, se houver).
 -- A habilitação exige conciliação integral da fonte oficial; nunca confiar em cadastros não verificados.
 select count(*), count(*) filter(where s.verified is true and s.academic_status='active' and
   s.institution_id=c.institution_id and s.cpf_hash ~ '^[a-f0-9]{64}$' and
   (coalesce(cardinality(c.target_courses),0)=0 or s.course_id=any(c.target_courses)) and
   (i.course_id is null or i.course_id=s.course_id)), count(distinct s.cpf_hash)
 into n,eligible_rows,unique_people
 from public.vertice_cpa_student_eligibility e
 join public.vertice_student_registry s on s.id=e.student_id
 where e.campaign_id=c.id;
 if n<>cfg.expected_count or eligible_rows<>n or unique_people<>n then return unavailable; end if;

 -- Bloqueie alterações nas perguntas existentes durante a transação.
 perform 1 from public.vertice_cpa_questions where instrument_id=i.id for share;
 -- Apenas os tipos homologáveis pelo formulário expresso. Nada de publicar perguntas que o portal não renderiza.
 if exists(select 1 from public.vertice_cpa_questions x where x.instrument_id=i.id and
   (x.question_type not in ('likert','text','boolean') or x.depends_on is not null or
    (x.question_type='likert' and (
      coalesce(x.scale_config->>'min','') <> '1' or
      coalesce(x.scale_config->>'max','') not in ('5','6') or
      case when jsonb_typeof(x.scale_config->'labels')='array'
        then jsonb_array_length(x.scale_config->'labels')::text is distinct from x.scale_config->>'max'
        else true end
    )))) then return unavailable; end if;
 select jsonb_agg(jsonb_build_object('id',x.id,'stable_code',x.stable_code,'sort_order',x.sort_order,
 'question_text',x.question_text,'question_type',x.question_type,'scale_config',x.scale_config,'required',x.required)
 order by x.sort_order,x.id) into question_list from public.vertice_cpa_questions x where x.instrument_id=i.id;
 if question_list is null or jsonb_array_length(question_list)>100 then return unavailable; end if;
 rev:=encode(extensions.digest(question_list::text,'sha256'),'hex');
 if p_action='info' then return jsonb_build_object('ok',true,'mode','student','title',c.title); end if;

 token:=p_payload->>'token_hash';
 if token is null or token !~ '^[a-f0-9]{64}$' then return refused; end if;
 if p_action='login' then
   if coalesce(p_payload->>'enrollment','')='' or length(p_payload->>'enrollment')>60 or
      coalesce(p_payload->>'cpf_hash','') !~ '^[a-f0-9]{64}$' then return refused; end if;
   select s.id into student from public.vertice_student_registry s
   join public.vertice_cpa_student_eligibility e on e.student_id=s.id and e.campaign_id=c.id
   where s.institution_id=c.institution_id and s.enrollment_code=p_payload->>'enrollment'
      and s.cpf_hash=p_payload->>'cpf_hash' and s.verified is true and s.academic_status='active';
   if not found then return refused; end if;
   update public.vertice_cpa_student_eligibility
     set token_hash=token,token_expires_at=least(now()+interval '30 minutes',c.closes_at),revision_hash=rev
     where campaign_id=c.id and student_id=student and not consumed;
   if not found then return refused; end if;
   return jsonb_build_object('ok',true,'mode','student',
     'campaign',jsonb_build_object('id',c.id,'title',c.title,'target_audience',c.target_audience,
      'status',c.status,'opens_at',c.opens_at,'closes_at',c.closes_at,'instrument_id',i.id,'institution_id',c.institution_id),
     'institution_name',(select name from public.vertice_institutions where id=c.institution_id),'questions',question_list);
 end if;

 select * into participant from public.vertice_cpa_student_eligibility
 where campaign_id=c.id and token_hash=token and not consumed and token_expires_at>now() for update;
 if not found then return refused; end if;
 if participant.revision_hash is distinct from rev then return jsonb_build_object('ok',false,'code','questionnaire_changed'); end if;
 if jsonb_typeof(p_payload->'answers') is distinct from 'array' then return invalid_answer; end if;
 if jsonb_array_length(p_payload->'answers')>jsonb_array_length(question_list) then return invalid_answer; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'answers') j where jsonb_typeof(j)<>'object'
    or not exists(select 1 from public.vertice_cpa_questions x where x.instrument_id=i.id and x.id::text=j->>'question_id'))
    or (select count(*) from jsonb_array_elements(p_payload->'answers')) <>
       (select count(distinct j->>'question_id') from jsonb_array_elements(p_payload->'answers') j)
 then return invalid_answer; end if;

 for q in select * from public.vertice_cpa_questions where instrument_id=i.id order by sort_order,id loop
   select j into a from jsonb_array_elements(p_payload->'answers') j where j->>'question_id'=q.id::text;
   if a is null then if q.required then return invalid_answer; end if; continue; end if;
   if jsonb_typeof(a->'value') not in ('string','null') or jsonb_typeof(a->'text') not in ('string','null')
      or jsonb_typeof(a->'is_na') is distinct from 'boolean' or jsonb_typeof(a->'is_dk') is distinct from 'boolean'
   then return invalid_answer; end if;
   val:=nullif(a->>'value','');
   comment_text:=nullif(btrim(a->>'text'),'');
   na:=(a->>'is_na')::boolean; dk:=(a->>'is_dk')::boolean;
   if val is null and comment_text is null and not na and not dk then if q.required then return invalid_answer; end if; continue; end if;
   if q.question_type='likert' then
     if comment_text is not null or (na and dk) or
       (na and (val is not null or q.scale_config->'allow_na' is distinct from 'true'::jsonb)) or
       (dk and (val is not null or q.scale_config->'allow_dk' is distinct from 'true'::jsonb))
       or (not na and not dk and (val is null or val !~ '^[1-6]$'))
     then return invalid_answer; end if;
     if val is not null and val::integer>(q.scale_config->>'max')::integer then return invalid_answer; end if;
   elsif q.question_type='text' then
     if val is not null or na or dk or comment_text is null or length(comment_text)>2000 then return invalid_answer; end if;
   elsif q.question_type='boolean' then
     if comment_text is not null or na or dk or val is null or val not in ('Sim','Não') then return invalid_answer; end if;
   else return invalid_answer; end if;
   answer_rows:=answer_rows||jsonb_build_array(jsonb_build_object('question_id',q.id,
      'answer_value',val,'answer_text',comment_text,'is_na',na,'is_dk',dk));
 end loop;
 -- Consumo e gravação numa só transação; sem convite, aluno, matrícula, CPF, curso-pessoal ou token na resposta.
 -- Timestamps apenas do dia, para reduzir correlação temporal. Não há histórico individual de horário de envio.
 insert into public.vertice_cpa_responses(campaign_id,instrument_id,invitation_id,status,channel_used,
    progress_pct,started_at,completed_at,created_at,updated_at)
 values(c.id,i.id,null,'concluido','portal',100,day_stamp,day_stamp,day_stamp,day_stamp)
 returning id into rid;
 insert into public.vertice_cpa_answers(response_id,question_id,answer_value,answer_text,is_na,is_dk,is_pnr,answered_at,answered_via)
 select rid,x.question_id,x.answer_value,x.answer_text,x.is_na,x.is_dk,false,day_stamp,'portal'
 from jsonb_to_recordset(answer_rows) x(question_id uuid,answer_value text,answer_text text,is_na boolean,is_dk boolean);
 update public.vertice_cpa_student_eligibility set consumed=true,token_hash=null,token_expires_at=null,revision_hash=null
 where campaign_id=c.id and student_id=participant.student_id;
 return '{"ok":true}';
end;
$$;
revoke all on function public.vertice_cpa_student_access(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.vertice_cpa_student_access(text,uuid,jsonb) to service_role;
commit;
),
 course_id uuid references public.vertice_courses(id),
 token_hash text unique check(token_hash is null or token_hash ~ '^[a-f0-9]{64}$'),
 token_expires_at timestamptz,
 revision_hash text,
 consumed boolean not null default false,
 primary key(campaign_id,student_id),
 check(not consumed or (token_hash is null and token_expires_at is null and revision_hash is null))
);
alter table public.vertice_cpa_student_access_config enable row level security;
alter table public.vertice_cpa_student_eligibility enable row level security;
revoke all on public.vertice_cpa_student_access_config,public.vertice_cpa_student_eligibility from public,anon,authenticated;
grant select,insert,update,delete on public.vertice_cpa_student_access_config,public.vertice_cpa_student_eligibility to service_role;

-- Discentes não podem contornar a validação via PostgREST. A função é limitada à
-- classificação de campanhas; é necessária pois RLS pode ocultar o instrumento.
create function public.vertice_cpa_nonstudent_submission_allowed(p_campaign uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.vertice_cpa_campaigns c
 join public.vertice_cpa_instruments i on i.id=c.instrument_id
 where c.id=p_campaign and c.target_audience not in ('estudante','todos')
 and i.target_audience not in ('estudante','todos'));
$$;
revoke all on function public.vertice_cpa_nonstudent_submission_allowed(uuid) from public;
grant execute on function public.vertice_cpa_nonstudent_submission_allowed(uuid) to anon,authenticated;
create policy cpa_student_response_via_service on public.vertice_cpa_responses
 as restrictive for insert to anon,authenticated with check (
 public.vertice_cpa_nonstudent_submission_allowed(campaign_id)
);
create policy cpa_student_answer_via_service on public.vertice_cpa_answers
 as restrictive for insert to anon,authenticated with check (
 exists(select 1 from public.vertice_cpa_responses r
 where r.id=response_id and public.vertice_cpa_nonstudent_submission_allowed(r.campaign_id))
);

create or replace function public.vertice_cpa_student_access(p_action text,p_campaign uuid,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 c public.vertice_cpa_campaigns%rowtype;
 i public.vertice_cpa_instruments%rowtype;
 cfg public.vertice_cpa_student_access_config%rowtype;
 participant public.vertice_cpa_student_eligibility%rowtype;
 q public.vertice_cpa_questions%rowtype;
 student uuid;
 question_list jsonb;
 rev text;
 token text;
 a jsonb;
 val text;
 comment_text text;
 na boolean;
 dk boolean;
 answer_rows jsonb := '[]'::jsonb;
 rid uuid;
 day_stamp timestamptz := date_trunc('day',now(),'UTC');
 n integer;
 eligible_rows integer;
 unique_people integer;
 unavailable constant jsonb := '{"ok":false,"code":"unavailable"}';
 refused constant jsonb := '{"ok":false,"code":"invalid_credentials"}';
 invalid_answer constant jsonb := '{"ok":false,"code":"invalid_answers"}';
begin
 if p_action is null or p_action not in ('info','login','submit') or jsonb_typeof(p_payload) is distinct from 'object' then return unavailable; end if;
 select * into c from public.vertice_cpa_campaigns where id=p_campaign for share;
 if not found or c.status <> 'ativa' or now() < c.opens_at or now() >= c.closes_at then return unavailable; end if;
 select * into i from public.vertice_cpa_instruments where id=c.instrument_id for update;
 if not found then return unavailable; end if;
 if c.target_audience not in ('estudante','todos') and i.target_audience not in ('estudante','todos') then
   if p_action='info' then return '{"ok":true,"mode":"legacy"}'; end if;
   return unavailable;
 end if;
 if i.target_audience <> 'estudante' or c.target_audience <> 'estudante' or i.institution_id is distinct from c.institution_id
    or i.status <> 'publicado' or c.complementary_hours_enabled
    or c.channels is distinct from array['portal']::text[] then return unavailable; end if;

 select * into cfg from public.vertice_cpa_student_access_config where campaign_id=c.id and institution_id=c.institution_id for share;
 if not found or not cfg.enabled or cfg.approved_at is null then return unavailable; end if;
 -- A lista é específica para cada campanha (inclusive turma/docente/modalidade, se houver).
 -- A habilitação exige conciliação integral da fonte oficial; nunca confiar em cadastros não verificados.
 select count(*), count(*) filter(where s.verified is true and s.academic_status='active' and
   s.institution_id=c.institution_id and s.cpf_hash ~ '^[a-f0-9]{64}$' and
   (coalesce(cardinality(c.target_courses),0)=0 or s.course_id=any(c.target_courses)) and
   (i.course_id is null or i.course_id=s.course_id)), count(distinct s.cpf_hash)
 into n,eligible_rows,unique_people
 from public.vertice_cpa_student_eligibility e
 join public.vertice_student_registry s on s.id=e.student_id
 where e.campaign_id=c.id;
 if n<>cfg.expected_count or eligible_rows<>n or unique_people<>n then return unavailable; end if;

 -- Bloqueie alterações nas perguntas existentes durante a transação.
 perform 1 from public.vertice_cpa_questions where instrument_id=i.id for share;
 -- Apenas os tipos homologáveis pelo formulário expresso. Nada de publicar perguntas que o portal não renderiza.
 if exists(select 1 from public.vertice_cpa_questions x where x.instrument_id=i.id and
   (x.question_type not in ('likert','text','boolean') or x.depends_on is not null or
    (x.question_type='likert' and (
      coalesce(x.scale_config->>'min','') <> '1' or
      coalesce(x.scale_config->>'max','') not in ('5','6') or
      case when jsonb_typeof(x.scale_config->'labels')='array'
        then jsonb_array_length(x.scale_config->'labels')::text is distinct from x.scale_config->>'max'
        else true end
    )))) then return unavailable; end if;
 select jsonb_agg(jsonb_build_object('id',x.id,'stable_code',x.stable_code,'sort_order',x.sort_order,
 'question_text',x.question_text,'question_type',x.question_type,'scale_config',x.scale_config,'required',x.required)
 order by x.sort_order,x.id) into question_list from public.vertice_cpa_questions x where x.instrument_id=i.id;
 if question_list is null or jsonb_array_length(question_list)>100 then return unavailable; end if;
 rev:=encode(extensions.digest(question_list::text,'sha256'),'hex');
 if p_action='info' then return jsonb_build_object('ok',true,'mode','student','title',c.title); end if;

 token:=p_payload->>'token_hash';
 if token is null or token !~ '^[a-f0-9]{64}$' then return refused; end if;
 if p_action='login' then
   if coalesce(p_payload->>'enrollment','')='' or length(p_payload->>'enrollment')>60 or
      coalesce(p_payload->>'cpf_hash','') !~ '^[a-f0-9]{64}$' then return refused; end if;
   select s.id into student from public.vertice_student_registry s
   join public.vertice_cpa_student_eligibility e on e.student_id=s.id and e.campaign_id=c.id
   where s.institution_id=c.institution_id and s.enrollment_code=p_payload->>'enrollment'
      and s.cpf_hash=p_payload->>'cpf_hash' and s.verified is true and s.academic_status='active';
   if not found then return refused; end if;
   update public.vertice_cpa_student_eligibility
     set token_hash=token,token_expires_at=least(now()+interval '30 minutes',c.closes_at),revision_hash=rev
     where campaign_id=c.id and student_id=student and not consumed;
   if not found then return refused; end if;
   return jsonb_build_object('ok',true,'mode','student',
     'campaign',jsonb_build_object('id',c.id,'title',c.title,'target_audience',c.target_audience,
      'status',c.status,'opens_at',c.opens_at,'closes_at',c.closes_at,'instrument_id',i.id,'institution_id',c.institution_id),
     'institution_name',(select name from public.vertice_institutions where id=c.institution_id),'questions',question_list);
 end if;

 select * into participant from public.vertice_cpa_student_eligibility
 where campaign_id=c.id and token_hash=token and not consumed and token_expires_at>now() for update;
 if not found then return refused; end if;
 if participant.revision_hash is distinct from rev then return jsonb_build_object('ok',false,'code','questionnaire_changed'); end if;
 if jsonb_typeof(p_payload->'answers') is distinct from 'array' then return invalid_answer; end if;
 if jsonb_array_length(p_payload->'answers')>jsonb_array_length(question_list) then return invalid_answer; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'answers') j where jsonb_typeof(j)<>'object'
    or not exists(select 1 from public.vertice_cpa_questions x where x.instrument_id=i.id and x.id::text=j->>'question_id'))
    or (select count(*) from jsonb_array_elements(p_payload->'answers')) <>
       (select count(distinct j->>'question_id') from jsonb_array_elements(p_payload->'answers') j)
 then return invalid_answer; end if;

 for q in select * from public.vertice_cpa_questions where instrument_id=i.id order by sort_order,id loop
   select j into a from jsonb_array_elements(p_payload->'answers') j where j->>'question_id'=q.id::text;
   if a is null then if q.required then return invalid_answer; end if; continue; end if;
   if jsonb_typeof(a->'value') not in ('string','null') or jsonb_typeof(a->'text') not in ('string','null')
      or jsonb_typeof(a->'is_na') is distinct from 'boolean' or jsonb_typeof(a->'is_dk') is distinct from 'boolean'
   then return invalid_answer; end if;
   val:=nullif(a->>'value','');
   comment_text:=nullif(btrim(a->>'text'),'');
   na:=(a->>'is_na')::boolean; dk:=(a->>'is_dk')::boolean;
   if val is null and comment_text is null and not na and not dk then if q.required then return invalid_answer; end if; continue; end if;
   if q.question_type='likert' then
     if comment_text is not null or (na and dk) or
       (na and (val is not null or q.scale_config->'allow_na' is distinct from 'true'::jsonb)) or
       (dk and (val is not null or q.scale_config->'allow_dk' is distinct from 'true'::jsonb))
       or (not na and not dk and (val is null or val !~ '^[1-6]$'))
     then return invalid_answer; end if;
     if val is not null and val::integer>(q.scale_config->>'max')::integer then return invalid_answer; end if;
   elsif q.question_type='text' then
     if val is not null or na or dk or comment_text is null or length(comment_text)>2000 then return invalid_answer; end if;
   elsif q.question_type='boolean' then
     if comment_text is not null or na or dk or val is null or val not in ('Sim','Não') then return invalid_answer; end if;
   else return invalid_answer; end if;
   answer_rows:=answer_rows||jsonb_build_array(jsonb_build_object('question_id',q.id,
      'answer_value',val,'answer_text',comment_text,'is_na',na,'is_dk',dk));
 end loop;
 -- Consumo e gravação numa só transação; sem convite, aluno, matrícula, CPF, curso-pessoal ou token na resposta.
 -- Timestamps apenas do dia, para reduzir correlação temporal. Não há histórico individual de horário de envio.
 insert into public.vertice_cpa_responses(campaign_id,instrument_id,invitation_id,status,channel_used,
    progress_pct,started_at,completed_at,created_at,updated_at)
 values(c.id,i.id,null,'concluido','portal',100,day_stamp,day_stamp,day_stamp,day_stamp)
 returning id into rid;
 insert into public.vertice_cpa_answers(response_id,question_id,answer_value,answer_text,is_na,is_dk,is_pnr,answered_at,answered_via)
 select rid,x.question_id,x.answer_value,x.answer_text,x.is_na,x.is_dk,false,day_stamp,'portal'
 from jsonb_to_recordset(answer_rows) x(question_id uuid,answer_value text,answer_text text,is_na boolean,is_dk boolean);
 update public.vertice_cpa_student_eligibility set consumed=true,token_hash=null,token_expires_at=null,revision_hash=null
 where campaign_id=c.id and student_id=participant.student_id;
 return '{"ok":true}';
end;
$$;
revoke all on function public.vertice_cpa_student_access(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.vertice_cpa_student_access(text,uuid,jsonb) to service_role;
commit;
