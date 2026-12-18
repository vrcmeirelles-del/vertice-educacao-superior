-- SQL para homologação isolada; não aplicar antes de validar o mapa de cursos e a base nominal.
begin;
create table vertice_private.cpa_unitop_ac_roster (
  enrollment text primary key, full_name text not null, course_label text not null,
  course_id uuid not null references public.vertice_courses(id),
  primary_participant uuid not null unique, ead_participant uuid unique, teaching_participant uuid unique,
  declaration_id uuid unique, completed_at timestamptz, delivery_email text, mail_accepted boolean not null default false,
  check ((declaration_id is null) = (completed_at is null))
);
alter table vertice_private.cpa_unitop_ac_roster enable row level security;
revoke all on vertice_private.cpa_unitop_ac_roster from public,anon,authenticated;
-- Importação privada e transacional: receber a planilha autorizada e IDs de curso homologados.
-- Não inclui nomes nem matrículas no código-fonte.
create function public.vertice_cpa_unitop_ac_import(p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer; secret text;
begin
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)<>3365 then raise exception 'Base incompleta'; end if;
 if exists(select 1 from vertice_private.cpa_unitop_ac_roster) then raise exception 'Base já importada'; end if;
 secret:= public.vertice_cpa_roster_secret();
 if secret is null then raise exception 'Chave indisponível'; end if;
 insert into vertice_private.cpa_unitop_ac_roster(enrollment,full_name,course_label,course_id,primary_participant,ead_participant,teaching_participant)
 select upper(btrim(r.enrollment)),btrim(r.full_name),upper(normalize(btrim(r.course_label),NFC)),c.id,a.participant_id,e.participant_id,t.participant_id
 from jsonb_to_recordset(p_rows) r(enrollment text,full_name text,course_label text,course_id uuid)
 join public.vertice_courses c on c.id=r.course_id and c.institution_id='1f5fd5b4-93c6-4626-834d-136884915587'
 join public.vertice_cpa_student_eligibility a on a.campaign_id='0f075661-4566-4292-88db-9be11fd95972'
   and a.course_label=upper(normalize(btrim(r.course_label),NFC))
   and a.credential_hash=encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',a.campaign_id::text,upper(btrim(r.enrollment)),a.course_label),secret,'sha256'),'hex')
 left join public.vertice_cpa_student_eligibility e on e.campaign_id='acae7184-3644-461a-b42a-6f12caada147'
   and e.course_label=a.course_label and e.credential_hash=encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',e.campaign_id::text,upper(btrim(r.enrollment)),a.course_label),secret,'sha256'),'hex')
 left join public.vertice_cpa_student_eligibility t on t.campaign_id='c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a'
   and t.course_label=a.course_label and t.credential_hash=encode(extensions.digest(concat_ws(chr(10),'cpa-teaching-v1',t.campaign_id::text,a.credential_hash),'sha256'),'hex')
 where length(btrim(r.full_name))>0;
 get diagnostics n=row_count;
 if n<>3365 or (select count(ead_participant) from vertice_private.cpa_unitop_ac_roster)<>713
 or (select count(teaching_participant) from vertice_private.cpa_unitop_ac_roster)<>3201 then
   raise exception 'Cobertura não coincide com as três listas homologadas'; end if;
 perform public.vertice_cpa_unitop_ac_reconcile();
 return n;
end $$;
revoke all on function public.vertice_cpa_unitop_ac_import(jsonb) from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_import(jsonb) to service_role;

create function public.vertice_cpa_unitop_ac_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select count(*)=3365 and count(ead_participant)=713 and count(teaching_participant)=3201
 from vertice_private.cpa_unitop_ac_roster
$$;
revoke all on function public.vertice_cpa_unitop_ac_ready() from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_ready() to service_role;

-- Em uma mesma transação, envolver o envio original sem gravar identidade nas respostas.
create function public.vertice_cpa_unitop_ac_submit(p_campaign uuid,p_payload jsonb,p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r vertice_private.cpa_unitop_ac_roster%rowtype; pid uuid; result jsonb; done boolean;
begin
 if not public.vertice_cpa_unitop_ac_ready() then return jsonb_build_object('ok',false,'code','unavailable'); end if;
 if p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
   return jsonb_build_object('ok',false,'code','invalid_email');
 end if;
 select e.participant_id into pid from public.vertice_cpa_student_eligibility e
 where e.campaign_id=p_campaign and e.token_hash=p_payload->>'token_hash' and not e.consumed and e.token_expires_at>now();
 if not found then return jsonb_build_object('ok',false,'code','invalid_credentials'); end if;
 select * into r from vertice_private.cpa_unitop_ac_roster x where
 (p_campaign='0f075661-4566-4292-88db-9be11fd95972' and x.primary_participant=pid)
 or (p_campaign='acae7184-3644-461a-b42a-6f12caada147' and x.ead_participant=pid)
 or (p_campaign='c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a' and x.teaching_participant=pid)
 for update;
 if not found then return jsonb_build_object('ok',false,'code','invalid_credentials'); end if;
 result:=public.vertice_cpa_student_access('submit',p_campaign,p_payload);
 if not coalesce((result->>'ok')::boolean,false) then return result; end if;
 select
 exists(select 1 from public.vertice_cpa_student_eligibility e where e.campaign_id='0f075661-4566-4292-88db-9be11fd95972' and e.participant_id=r.primary_participant and e.consumed)
 and (r.ead_participant is null or exists(select 1 from public.vertice_cpa_student_eligibility e where e.campaign_id='acae7184-3644-461a-b42a-6f12caada147' and e.participant_id=r.ead_participant and e.consumed))
 and (r.teaching_participant is null or exists(select 1 from public.vertice_cpa_student_eligibility e where e.campaign_id='c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a' and e.participant_id=r.teaching_participant and e.consumed)) into done;
 if not done then return result||jsonb_build_object('ac_status','pending'); end if;
 if r.declaration_id is not null then return result||jsonb_build_object('ac_status','issued'); end if;
 update vertice_private.cpa_unitop_ac_roster set declaration_id=gen_random_uuid(), completed_at=now(),delivery_email=lower(btrim(p_email))
 where enrollment=r.enrollment returning * into r;
 -- Dados exclusivamente para o servidor de e-mail (nunca devolver ao navegador).
 return result||jsonb_build_object('ac_status','issued','ac_delivery',jsonb_build_object('id',r.declaration_id,'email',r.delivery_email,'name',r.full_name,'enrollment',r.enrollment,'course',r.course_label,'course_id',r.course_id,'completed_at',r.completed_at));
end $$;
revoke all on function public.vertice_cpa_unitop_ac_submit(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_submit(uuid,jsonb,text) to service_role;

create function public.vertice_cpa_unitop_ac_mail_accepted(p_id uuid) returns void
language sql security definer set search_path='' as $$
 update vertice_private.cpa_unitop_ac_roster set mail_accepted=true,delivery_email=null where declaration_id=p_id
$$;
revoke all on function public.vertice_cpa_unitop_ac_mail_accepted(uuid) from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_mail_accepted(uuid) to service_role;

-- Somente coordenação com vínculo pedagógico ativo no curso e MFA. Sem e-mail, hashes ou respostas.
create function public.vertice_cpa_unitop_ac_list() returns table(full_name text,enrollment text,course_label text,hours integer,completed_at timestamptz,declaration_id uuid)
language sql stable security definer set search_path='' as $$
 select r.full_name,r.enrollment,r.course_label,3,r.completed_at,r.declaration_id
 from vertice_private.cpa_unitop_ac_roster r
 where auth.uid() is not null and auth.jwt()->>'aal'='aal2' and r.declaration_id is not null
 and vertice_private.course_function('1f5fd5b4-93c6-4626-834d-136884915587',r.course_id)='coordenador'
 order by r.course_label,r.full_name,r.enrollment
$$;
revoke all on function public.vertice_cpa_unitop_ac_list() from public,anon;
grant execute on function public.vertice_cpa_unitop_ac_list() to authenticated;
-- Relações de encerramento: destino derivado de vínculo ativo + conta confirmada.
-- Nenhuma lista segue para endereço fornecido no formulário discente.
create table vertice_private.cpa_unitop_ac_course_delivery (
 id uuid primary key, course_id uuid not null, user_id uuid not null, state text not null check(state in ('accepted','pending_review')),
 processed_at timestamptz not null default now()
);
alter table vertice_private.cpa_unitop_ac_course_delivery enable row level security;
revoke all on vertice_private.cpa_unitop_ac_course_delivery from public,anon,authenticated;
create function public.vertice_cpa_unitop_ac_dispatch_list() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (
 select md5('unitop-cpa-2026-2:'||f.course_id::text||':'||f.user_id::text)::uuid id,
 f.course_id,f.user_id,u.email,c.name course,
 (select coalesce(jsonb_agg(jsonb_build_object('name',r.full_name,'enrollment',r.enrollment) order by r.full_name,r.enrollment),'[]'::jsonb)
 from vertice_private.cpa_unitop_ac_roster r where r.course_id=f.course_id and r.declaration_id is not null) students
 from public.vertice_course_staff_functions f
 join public.vertice_courses c on c.id=f.course_id and c.institution_id=f.institution_id
 join public.vertice_memberships m on m.user_id=f.user_id and m.institution_id=f.institution_id
 join auth.users u on u.id=f.user_id
 where f.institution_id='1f5fd5b4-93c6-4626-834d-136884915587' and f.active and f.course_role='coordenador'
 and u.email_confirmed_at is not null and lower(u.email) like '%@unitop.edu.br'
 and public.vertice_cpa_unitop_ac_ready()
 and now()>=timestamptz '2026-12-30 00:00:00-03'
 and not exists(select 1 from public.vertice_cpa_campaigns a where a.id in ('0f075661-4566-4292-88db-9be11fd95972','acae7184-3644-461a-b42a-6f12caada147','c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a') and a.closes_at>now())
 and exists(select 1 from vertice_private.cpa_unitop_ac_roster r where r.course_id=f.course_id)
 and not exists(select 1 from vertice_private.cpa_unitop_ac_course_delivery d where d.id=md5('unitop-cpa-2026-2:'||f.course_id::text||':'||f.user_id::text)::uuid)
 order by f.course_id,f.user_id limit 5
 ) x
$$;
revoke all on function public.vertice_cpa_unitop_ac_dispatch_list() from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_dispatch_list() to service_role;
create function public.vertice_cpa_unitop_ac_dispatch_finish(p_id uuid,p_course uuid,p_user uuid,p_state text) returns void
language sql security definer set search_path='' as $$
 insert into vertice_private.cpa_unitop_ac_course_delivery(id,course_id,user_id,state)
 values(p_id,p_course,p_user,p_state) on conflict(id) do nothing
$$;
revoke all on function public.vertice_cpa_unitop_ac_dispatch_finish(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_dispatch_finish(uuid,uuid,uuid,text) to service_role;
-- Reconciliação retroativa sem inventar endereço ou data da resposta: completed_at é o instante de reconhecimento do direito.
create function public.vertice_cpa_unitop_ac_reconcile() returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not public.vertice_cpa_unitop_ac_ready() then return 0; end if;
 update vertice_private.cpa_unitop_ac_roster r set declaration_id=gen_random_uuid(),completed_at=now()
 where r.declaration_id is null
 and exists(select 1 from public.vertice_cpa_student_eligibility e where e.campaign_id='0f075661-4566-4292-88db-9be11fd95972' and e.participant_id=r.primary_participant and e.consumed)
 and (r.ead_participant is null or exists(select 1 from public.vertice_cpa_student_eligibility e where e.campaign_id='acae7184-3644-461a-b42a-6f12caada147' and e.participant_id=r.ead_participant and e.consumed))
 and (r.teaching_participant is null or exists(select 1 from public.vertice_cpa_student_eligibility e where e.campaign_id='c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a' and e.participant_id=r.teaching_participant and e.consumed));
 get diagnostics n=row_count; return n;
end $$;
revoke all on function public.vertice_cpa_unitop_ac_reconcile() from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_reconcile() to service_role;
commit;
