-- Generalização de elegibilidade CPA; preserva os hashes e sessões discentes.
begin;
alter table public.vertice_cpa_campaigns add column if not exists roster_required boolean not null default false;
alter table public.vertice_cpa_student_access_config add column if not exists access_mode text not null default 'student_course' check (access_mode in ('student_course','employee_id','cpf','invite_code'));
create or replace function public.vertice_cpa_nonstudent_submission_allowed(p_campaign uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.vertice_cpa_campaigns c
 join public.vertice_cpa_instruments i on i.id=c.instrument_id
 where c.id=p_campaign and not c.roster_required and c.target_audience not in ('estudante','todos')
 and i.target_audience not in ('estudante','todos'));
$$;
create or replace function public.vertice_cpa_guard_student_campaign()
returns trigger language plpgsql security definer set search_path='' as $$
declare audience text; inst uuid; published text;
begin
 if tg_op='UPDATE' then
   if old.roster_required and not new.roster_required then raise exception 'Proteção da lista de elegibilidade não pode ser desativada' using errcode='23514'; end if;
 end if;
 select target_audience,institution_id,status into audience,inst,published from public.vertice_cpa_instruments where id=new.instrument_id;
 if new.status in ('ativa','agendada') and (new.roster_required or new.target_audience='estudante' or audience='estudante') then
   if new.target_audience is distinct from audience or inst is distinct from new.institution_id or published<>'publicado'
      or new.channels is distinct from array['portal']::text[] or new.complementary_hours_enabled or not exists(
        select 1 from public.vertice_cpa_student_access_config cfg where cfg.campaign_id=new.id
        and cfg.institution_id=new.institution_id and cfg.enabled and cfg.approved_at is not null
        and ((new.target_audience='estudante' and cfg.access_mode='student_course') or
           (new.roster_required and new.target_audience in ('docente','tecnico') and cfg.access_mode in ('employee_id','cpf','invite_code')) or
           (new.roster_required and new.target_audience='sociedade' and cfg.access_mode='invite_code'))
        and cfg.expected_count=(select count(*) from public.vertice_cpa_student_eligibility e where e.campaign_id=new.id)
      ) then raise exception 'Campanha protegida exige lista oficial aprovada e canal Portal' using errcode='23514'; end if;
 end if;
 return new;
end;
$$;
drop trigger cpa_guard_student_campaign on public.vertice_cpa_campaigns;
create trigger cpa_guard_student_campaign before insert or update of status,target_audience,instrument_id,institution_id,channels,complementary_hours_enabled,roster_required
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
 if not c.roster_required and c.target_audience not in ('estudante','todos') and i.target_audience not in ('estudante','todos') then
   if p_action='info' then return '{"ok":true,"mode":"legacy"}'; end if;
   return unavailable;
 end if;
 if i.target_audience is distinct from c.target_audience or c.target_audience not in ('estudante','docente','tecnico','sociedade') or i.institution_id is distinct from c.institution_id
    or i.status <> 'publicado' or c.complementary_hours_enabled
    or c.channels is distinct from array['portal']::text[] then return unavailable; end if;

 select * into cfg from public.vertice_cpa_student_access_config where campaign_id=c.id and institution_id=c.institution_id for share;
 if not found or not cfg.enabled or cfg.approved_at is null then return unavailable; end if;
 if (c.target_audience='estudante' and cfg.access_mode<>'student_course') or (c.target_audience<>'estudante' and (not c.roster_required or cfg.access_mode='student_course' or (c.target_audience='sociedade' and cfg.access_mode<>'invite_code'))) then return unavailable; end if;
 -- Lista exclusiva, compilada da fonte oficial da Secretaria, por campanha.
 -- A matrícula fica apenas como HMAC por campanha; o rótulo de curso não contém dados nominativos.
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
 if p_action='info' then
   if cfg.access_mode<>'student_course' then return jsonb_build_object('ok',true,'mode','person','identifier_type',cfg.access_mode,'title',c.title); end if;
   return jsonb_build_object('ok',true,'mode','student','title',c.title,
     'courses',(select jsonb_agg(x.course_label order by x.course_label)
       from (select distinct course_label from public.vertice_cpa_student_eligibility where campaign_id=c.id) x));
 end if;

 token:=p_payload->>'token_hash';
 if token is null or token !~ '^[a-f0-9]{64}$' then return refused; end if;
 if p_action='login' then
   if coalesce(p_payload->>'credential_hash','') !~ '^[a-f0-9]{64}$' then return refused; end if;
   update public.vertice_cpa_student_eligibility
     set token_hash=token,token_expires_at=least(now()+interval '30 minutes',c.closes_at),revision_hash=rev
     where campaign_id=c.id and credential_hash=p_payload->>'credential_hash' and not consumed;
   if not found then return refused; end if;
   return jsonb_build_object('ok',true,'mode',case when cfg.access_mode='student_course' then 'student' else 'person' end,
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
 -- Consumo e gravação numa só transação; sem convite, aluno, matrícula, curso-pessoal, HMAC ou token na resposta.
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

-- A RPC não retorna identificadores ou respostas individuais.
create or replace function public.vertice_cpa_participation_by_course(p_campaign uuid)
returns table(course_label text,eligible bigint,completed bigint,pending bigint,completion_pct numeric)
language plpgsql stable security definer set search_path='' as $$
declare inst uuid;
begin
 select c.institution_id into inst from public.vertice_cpa_campaigns c
 join public.vertice_cpa_student_access_config cfg on cfg.campaign_id=c.id and cfg.institution_id=c.institution_id
 where c.id=p_campaign and c.target_audience='estudante' and cfg.enabled and cfg.approved_at is not null and cfg.access_mode='student_course';
 if not found then return; end if;
 if current_setting('role',true) is distinct from 'service_role' then
   if auth.uid() is null or not (coalesce(vertice_private.can_read_institution(inst),false) or exists(select 1 from public.vertice_admins x where x.user_id=auth.uid())) then
     raise exception 'Acesso não autorizado' using errcode='42501';
   end if;
 end if;
 return query
 with counts as (select e.course_label as label,count(*) as n,count(*) filter(where e.consumed) as done
  from public.vertice_cpa_student_eligibility e where e.campaign_id=p_campaign group by e.course_label),
 groups as (select case when n<5 then 'Outros cursos (grupos pequenos)' else label end as label,sum(n)::bigint as n,sum(done)::bigint as done from counts group by 1)
 select g.label,g.n,case when g.n>=5 then g.done end,case when g.n>=5 then g.n-g.done end,
 case when g.n>=5 then round(100.0*g.done/g.n,2) end from groups g order by 5 asc nulls last,4 desc nulls last,1;
end;
$$;
revoke all on function public.vertice_cpa_participation_by_course(uuid) from public,anon;
grant execute on function public.vertice_cpa_participation_by_course(uuid) to authenticated,service_role;
commit;
