-- Banco descartável. Sem dados pessoais reais; testa o contrato de conclusão separado.
\set ON_ERROR_STOP on
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create schema extensions;
create extension pgcrypto with schema extensions;
create schema auth;
create schema vertice_private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('fixture.uid',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('aal',current_setting('fixture.aal',true)) $$;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create table public.vertice_courses(id uuid primary key,institution_id uuid,name text);
create table public.vertice_cpa_campaigns(id uuid primary key,closes_at timestamptz);
create table public.vertice_memberships(user_id uuid,institution_id uuid);
create table public.vertice_course_staff_functions(institution_id uuid,course_id uuid,user_id uuid,active boolean,course_role text);
create table public.vertice_cpa_student_eligibility(campaign_id uuid,participant_id uuid default gen_random_uuid(),credential_hash text,course_label text,token_hash text,token_expires_at timestamptz,consumed boolean default false);
create function vertice_private.course_function(inst uuid,course uuid) returns text language sql stable as $$
 select course_role from public.vertice_course_staff_functions where institution_id=inst and course_id=course and user_id=auth.uid() and active
$$;
create function public.vertice_cpa_roster_secret() returns text language sql stable as $$ select repeat('a',64) $$;
-- Contrato do RPC existente: aceita somente payload sintético válido e consome a sessão.
-- O RPC real e suas validações continuam cobertos pelo fixture cpa_student_access_fixture.sql.
create function public.vertice_cpa_student_access(p_action text,p_campaign uuid,p_payload jsonb) returns jsonb language plpgsql as $$
begin
 if p_action<>'submit' or p_payload->>'valid'<>'yes' then return '{"ok":false,"code":"invalid_answers"}'; end if;
 update public.vertice_cpa_student_eligibility set consumed=true,token_hash=null where campaign_id=p_campaign and token_hash=p_payload->>'token_hash' and not consumed;
 return jsonb_build_object('ok',found);
end $$;
\ir ../migrations_nao_aplicadas/20261218132000_cpa_unitop_declaracao_ac.sql

do $test$
declare inst uuid:='1f5fd5b4-93c6-4626-834d-136884915587'; a uuid:='0f075661-4566-4292-88db-9be11fd95972'; e uuid:='acae7184-3644-461a-b42a-6f12caada147'; t uuid:='c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a';
 c uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); person uuid:=gen_random_uuid(); source jsonb; outcome jsonb; declaration uuid;
begin
 insert into public.vertice_courses values(c,inst,'CURSO A'),(other,inst,'CURSO B');
 insert into public.vertice_course_staff_functions values(inst,c,person,true,'coordenador');
 select jsonb_agg(jsonb_build_object('enrollment',g::text,'full_name','SINTÉTICO '||g,'course_label','CURSO A','course_id',c))
 into source from generate_series(1,3365) g;
 insert into public.vertice_cpa_student_eligibility(campaign_id,credential_hash,course_label,token_hash,token_expires_at)
 select a,encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',a::text,g::text,'CURSO A'),repeat('a',64),'sha256'),'hex'),'CURSO A',case when g=1 then repeat('a',64) end,now()+interval '1 day' from generate_series(1,3365) g;
 insert into public.vertice_cpa_student_eligibility(campaign_id,credential_hash,course_label,token_hash,token_expires_at)
 select e,encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',e::text,g::text,'CURSO A'),repeat('a',64),'sha256'),'hex'),'CURSO A',case when g=1 then repeat('b',64) end,now()+interval '1 day' from generate_series(1,713) g;
 insert into public.vertice_cpa_student_eligibility(campaign_id,credential_hash,course_label,token_hash,token_expires_at)
 select t,encode(extensions.digest(concat_ws(chr(10),'cpa-teaching-v1',t::text,encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',a::text,g::text,'CURSO A'),repeat('a',64),'sha256'),'hex')),'sha256'),'hex'),'CURSO A',case when g=1 then repeat('c',64) end,now()+interval '1 day' from generate_series(1,3201) g;
 if public.vertice_cpa_unitop_ac_ready() then raise exception 'base vazia habilitada'; end if;
 if public.vertice_cpa_unitop_ac_import(source)<>3365 then raise exception 'importação incompleta'; end if;
 if not public.vertice_cpa_unitop_ac_ready() then raise exception 'base não habilitada'; end if;
 outcome:=public.vertice_cpa_unitop_ac_submit(a,jsonb_build_object('token_hash',repeat('a',64),'valid','yes'),'invalido');
 if outcome->>'code'<>'invalid_email' then raise exception 'e-mail inválido aceito'; end if;
 outcome:=public.vertice_cpa_unitop_ac_submit(a,jsonb_build_object('token_hash',repeat('a',64),'valid','no'),'fixture@example.invalid');
 if outcome->>'code'<>'invalid_answers' then raise exception 'resposta inválida aceita'; end if;
 outcome:=public.vertice_cpa_unitop_ac_submit(a,jsonb_build_object('token_hash',repeat('a',64),'valid','yes'),'fixture@example.invalid');
 if outcome->>'ac_status'<>'pending' or outcome ? 'ac_delivery' then raise exception 'declaração prematura'; end if;
 outcome:=public.vertice_cpa_unitop_ac_submit(e,jsonb_build_object('token_hash',repeat('b',64),'valid','yes'),'fixture@example.invalid');
 if outcome->>'ac_status'<>'pending' then raise exception 'docência ainda pendente'; end if;
 outcome:=public.vertice_cpa_unitop_ac_submit(t,jsonb_build_object('token_hash',repeat('c',64),'valid','yes'),'fixture@example.invalid');
 if outcome->>'ac_status'<>'issued' then raise exception 'declaração não emitida'; end if;
 declaration:=(outcome->'ac_delivery'->>'id')::uuid;
 if declaration is null then raise exception 'identificador ausente'; end if;
 outcome:=public.vertice_cpa_unitop_ac_submit(t,jsonb_build_object('token_hash',repeat('c',64),'valid','yes'),'fixture@example.invalid');
 if (outcome->>'ok')::boolean then raise exception 'duplicidade aceita'; end if;
 if (select count(*) from vertice_private.cpa_unitop_ac_roster where declaration_id is not null)<>1 then raise exception 'concessão duplicada'; end if;
 perform public.vertice_cpa_unitop_ac_mail_accepted(declaration);
 if exists(select 1 from vertice_private.cpa_unitop_ac_roster where declaration_id=declaration and delivery_email is not null) then raise exception 'e-mail retido após aceitação'; end if;
 if has_function_privilege('anon','public.vertice_cpa_unitop_ac_submit(uuid,jsonb,text)','EXECUTE') or has_function_privilege('authenticated','public.vertice_cpa_unitop_ac_import(jsonb)','EXECUTE') then raise exception 'RPC público indevido'; end if;
 perform set_config('fixture.uid',person::text,true);
 perform set_config('fixture.aal','aal1',true);
 if exists(select 1 from public.vertice_cpa_unitop_ac_list()) then raise exception 'MFA não aplicado'; end if;
 perform set_config('fixture.aal','aal2',true);
 if (select count(*) from public.vertice_cpa_unitop_ac_list())<>1 then raise exception 'lista restrita indisponível'; end if;
 perform set_config('fixture.uid',gen_random_uuid()::text,true);
 if exists(select 1 from public.vertice_cpa_unitop_ac_list()) then raise exception 'vazamento entre usuários'; end if;
 raise notice 'CPA AC: teste sintético passou';
end
$test$;
