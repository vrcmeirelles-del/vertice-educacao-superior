-- Public anonymous campaign: only the explicitly approved UNITOP society campaign.
-- Disable direct client inserts for that campaign; protected/legacy campaigns retain their existing rules.
create or replace function public.vertice_cpa_nonstudent_submission_allowed(p_campaign uuid)
returns boolean language sql stable security definer set search_path to '' as $$
 select exists(select 1 from public.vertice_cpa_campaigns c
 join public.vertice_cpa_instruments i on i.id=c.instrument_id
 where c.id=p_campaign and c.id<>'ddb4fea0-a6b7-4956-922d-5c335d4174f1'::uuid and not c.roster_required
 and c.target_audience not in ('estudante','todos') and i.target_audience not in ('estudante','todos'));
$$;

create or replace function public.vertice_cpa_public_society(p_action text,p_campaign uuid,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
 c public.vertice_cpa_campaigns%rowtype;
 i public.vertice_cpa_instruments%rowtype;
 q public.vertice_cpa_questions%rowtype;
 question_list jsonb;
 rev text;
 a jsonb;
 val text;
 comment_text text;
 na boolean;
 dk boolean;
 answer_rows jsonb := '[]'::jsonb;
 rid uuid;
 day_stamp timestamptz := date_trunc('day',now(),'UTC');
 unavailable constant jsonb := '{"ok":false,"code":"unavailable"}';
 invalid_answer constant jsonb := '{"ok":false,"code":"invalid_answers"}';
begin
 if p_action is null or p_action not in ('info','submit') or jsonb_typeof(p_payload) is distinct from 'object'
   or p_campaign is distinct from 'ddb4fea0-a6b7-4956-922d-5c335d4174f1'::uuid then return unavailable; end if;
 select * into c from public.vertice_cpa_campaigns where id=p_campaign for share;
 if not found or c.status<>'ativa' or now()<c.opens_at or now()>=c.closes_at
   or c.institution_id<>'1f5fd5b4-93c6-4626-834d-136884915587'::uuid or c.target_audience<>'sociedade'
   or c.roster_required or c.complementary_hours_enabled or c.channels is distinct from array['portal']::text[] then return unavailable; end if;
 select * into i from public.vertice_cpa_instruments where id=c.instrument_id for share;
 if not found or i.institution_id is distinct from c.institution_id or i.target_audience<>'sociedade' or i.status<>'publicado' then return unavailable; end if;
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
  return jsonb_build_object('ok',true,'mode','anonymous','revision',rev,'title',c.title,
    'campaign',jsonb_build_object('id',c.id,'title',c.title,'target_audience',c.target_audience,
      'status',c.status,'opens_at',c.opens_at,'closes_at',c.closes_at,'instrument_id',i.id,'institution_id',c.institution_id),
    'institution_name',(select name from public.vertice_institutions where id=c.institution_id),'questions',question_list);
 end if;
 if p_payload->>'revision' is distinct from rev then return '{"ok":false,"code":"questionnaire_changed"}'; end if;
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
   if coalesce(jsonb_typeof(a->'value'),'missing') not in ('string','null') or coalesce(jsonb_typeof(a->'text'),'missing') not in ('string','null')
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
    progress_pct,started_at,completed_at,created_at,updated_at,teacher_target_id)
 values(c.id,i.id,null,'concluido','portal',100,day_stamp,day_stamp,day_stamp,day_stamp,null)
 returning id into rid;
 insert into public.vertice_cpa_answers(response_id,question_id,answer_value,answer_text,is_na,is_dk,is_pnr,answered_at,answered_via)
 select rid,x.question_id,x.answer_value,x.answer_text,x.is_na,x.is_dk,false,day_stamp,'portal'
 from jsonb_to_recordset(answer_rows) x(question_id uuid,answer_value text,answer_text text,is_na boolean,is_dk boolean);

 return '{"ok":true}';
end;
$function$;
revoke all on function public.vertice_cpa_public_society(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.vertice_cpa_public_society(text,uuid,jsonb) to service_role;
