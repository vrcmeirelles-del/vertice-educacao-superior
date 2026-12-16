-- Executar exclusivamente em banco PostgreSQL descartável, sem dados reais.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema extensions;
create extension pgcrypto with schema extensions;
-- Simulação da interface Vault, sem chave de produção.
create schema vault;
create table vault.secrets(id uuid default gen_random_uuid(), name text unique, secret text);
create view vault.decrypted_secrets as select id,name,secret as decrypted_secret from vault.secrets;
create function vault.create_secret(p_secret text,p_name text,p_description text) returns uuid
language sql as $$ insert into vault.secrets(name,secret) values(p_name,p_secret) returning id $$;
create table public.vertice_institutions(id uuid primary key,name text);
create table public.vertice_courses(id uuid primary key,institution_id uuid);
create table public.vertice_cpa_instruments(id uuid primary key,institution_id uuid,target_audience text,status text,course_id uuid);
create table public.vertice_cpa_campaigns(id uuid primary key,institution_id uuid,instrument_id uuid references public.vertice_cpa_instruments(id),
 title text,target_audience text,status text,opens_at timestamptz,closes_at timestamptz,channels text[],target_courses uuid[],complementary_hours_enabled boolean);
create table public.vertice_cpa_questions(id uuid primary key,instrument_id uuid references public.vertice_cpa_instruments(id),stable_code text,sort_order smallint,question_text text,
 question_type text,scale_config jsonb,required boolean,depends_on uuid);
create table public.vertice_cpa_responses(id uuid primary key default gen_random_uuid(),campaign_id uuid,instrument_id uuid,invitation_id uuid,
 status text,channel_used text,progress_pct smallint,started_at timestamptz,completed_at timestamptz,created_at timestamptz,updated_at timestamptz);
create table public.vertice_cpa_answers(response_id uuid,question_id uuid,answer_value text,answer_text text,is_na boolean,is_dk boolean,is_pnr boolean,answered_at timestamptz,answered_via text,unique(response_id,question_id));
alter table public.vertice_cpa_responses enable row level security;
alter table public.vertice_cpa_answers enable row level security;
grant select on public.vertice_cpa_campaigns,public.vertice_cpa_instruments to authenticated;
grant select,insert on public.vertice_cpa_responses, public.vertice_cpa_answers to authenticated;
create policy responses_old on public.vertice_cpa_responses for all to authenticated using(true) with check(true);
create policy answers_old on public.vertice_cpa_answers for all to authenticated using(true) with check(true);
create table public.vertice_cpa_invitations(id uuid primary key,campaign_id uuid,status text,delivered_at timestamptz);
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create schema vertice_private;
create function vertice_private.can_read_institution(uuid) returns boolean language sql stable as $$ select false $$;
create table public.vertice_admins(user_id uuid);
grant usage on schema auth,vertice_private to authenticated,service_role;
grant select on public.vertice_admins to authenticated;
grant select on public.vertice_admins,public.vertice_cpa_campaigns,public.vertice_cpa_questions,public.vertice_cpa_responses,public.vertice_cpa_answers to service_role;

grant select on public.vertice_cpa_invitations to authenticated,service_role;
\ir ../migrations/20261216221911_cpa_acesso_discente_matricula_curso.sql
grant select on public.v_cpa_campaign_indicators to authenticated,service_role;

do $test$
declare
 inst uuid:=gen_random_uuid(); ins uuid:=gen_random_uuid(); camp uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 q uuid:=gen_random_uuid(); tok text:=repeat('c',64); cred text; wrong_course text; enrollment_key text; result jsonb;
 secret text:=repeat('a',64);
begin
 cred:=encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',camp::text,'00001234','DIREITO'),secret,'sha256'),'hex');
 wrong_course:=encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',camp::text,'00001234','ENFERMAGEM'),secret,'sha256'),'hex');
 enrollment_key:=encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-v2',camp::text,'00001234'),secret,'sha256'),'hex');
 insert into public.vertice_institutions values(inst,'IES sintética');
 insert into public.vertice_cpa_instruments values(ins,inst,'estudante','publicado',null);
 insert into public.vertice_cpa_campaigns values
  (camp,inst,ins,'CPA sintética','estudante','rascunho',now()-interval '1 day',now()+interval '1 day',array['portal'],null,false),
  (other,inst,ins,'Outra campanha','estudante','rascunho',now()-interval '1 day',now()+interval '1 day',array['portal'],null,false);
 insert into public.vertice_cpa_questions values(q,ins,'Q1',1,'Questão sintética','likert','{"min":1,"max":6,"labels":["1","2","3","4","5","6"],"allow_na":true,"allow_dk":true}',true,null);
 if (public.vertice_cpa_student_access('info',camp)->>'ok')::boolean then raise exception 'campanha sem lista acessível'; end if;
 begin
  update public.vertice_cpa_campaigns set status='ativa' where id=camp;
  raise exception 'ativação sem lista aceita';
 exception when check_violation then null;
 end;
 insert into public.vertice_cpa_student_access_config values(camp,inst,'2026/2','Secretaria sintética',1,now(),true);
 insert into public.vertice_cpa_student_eligibility(campaign_id,credential_hash,enrollment_hash,course_label) values(camp,cred,enrollment_key,'DIREITO');
 begin
   insert into public.vertice_cpa_student_eligibility(campaign_id,credential_hash,enrollment_hash,course_label)
     values(camp,wrong_course,enrollment_key,'ENFERMAGEM');
   raise exception 'matrícula repetida com outro curso aceita';
 exception when unique_violation then null;
 end;
 update public.vertice_cpa_campaigns set status='ativa' where id=camp;
 result:=public.vertice_cpa_student_access('info',camp);
 if not (result->>'ok')::boolean or result->'courses' is distinct from '["DIREITO"]'::jsonb or
    result::text like '%'||enrollment_key||'%' or result::text like '%00001234%' then
   raise exception 'campanha válida indisponível ou opções incorretas';
 end if;
 if (public.vertice_cpa_student_access('login',camp,jsonb_build_object('credential_hash',wrong_course,'token_hash',tok))->>'ok')::boolean then
   raise exception 'matrícula existente com curso errado aceita';
 end if;
 if (public.vertice_cpa_student_access('login',camp,jsonb_build_object('credential_hash',repeat('d',64),'token_hash',tok))->>'ok')::boolean then raise exception 'credencial errada aceita'; end if;
 result:=public.vertice_cpa_student_access('login',camp,jsonb_build_object('credential_hash',cred,'token_hash',tok));
 if not (result->>'ok')::boolean or result::text like '%'||cred||'%' then raise exception 'login ou vazamento incorreto'; end if;
 if (public.vertice_cpa_student_access('submit',other,jsonb_build_object('token_hash',tok,'answers','[]'::jsonb))->>'ok')::boolean then raise exception 'token cruzou campanhas'; end if;
 if (public.vertice_cpa_student_access('submit',camp,jsonb_build_object('token_hash',tok,'answers','[]'::jsonb))->>'ok')::boolean then raise exception 'obrigatória vazia aceita'; end if;
 if (public.vertice_cpa_student_access('submit',camp,jsonb_build_object('token_hash',tok,'answers',jsonb_build_array(jsonb_build_object('question_id',q,'value','7','text','','is_na',false,'is_dk',false))))->>'ok')::boolean then raise exception 'escala 7 aceita'; end if;
 if not (public.vertice_cpa_student_access('submit',camp,jsonb_build_object('token_hash',tok,'answers',jsonb_build_array(jsonb_build_object('question_id',q,'value','6','text','','is_na',false,'is_dk',false))))->>'ok')::boolean then raise exception 'escala válida recusada'; end if;
 if (public.vertice_cpa_student_access('login',camp,jsonb_build_object('credential_hash',cred,'token_hash',repeat('e',64)))->>'ok')::boolean then raise exception 'segunda resposta autorizada'; end if;
 if (public.vertice_cpa_student_access('submit',camp,jsonb_build_object('token_hash',tok,'answers','[]'::jsonb))->>'ok')::boolean then raise exception 'replay aceito'; end if;
 if (select count(*) from public.vertice_cpa_responses where campaign_id=camp and invitation_id is null)<>1 then raise exception 'resposta não separada'; end if;
 if (select count(*) from public.vertice_cpa_answers where question_id=q and answer_value='6')<>1 then raise exception 'respostas ausentes'; end if;
 if exists(select 1 from public.vertice_cpa_student_eligibility where campaign_id=camp and (token_hash is not null or not consumed)) then raise exception 'credencial de sessão não consumida'; end if;
 if has_table_privilege('authenticated','public.vertice_cpa_student_eligibility','SELECT') or has_table_privilege('anon','public.vertice_cpa_student_eligibility','SELECT') or has_function_privilege('authenticated','public.vertice_cpa_student_access(text,uuid,jsonb)','EXECUTE') or has_function_privilege('anon','public.vertice_cpa_student_access(text,uuid,jsonb)','EXECUTE') then raise exception 'ACL insegura'; end if;
 if public.vertice_cpa_nonstudent_submission_allowed(camp) then raise exception 'bypass de política'; end if;
 raise notice 'CPA: cenários sintéticos passaram';
end;
$test$;

set role service_role;
do $test$
begin
 if coalesce(public.vertice_cpa_roster_secret(),'') !~ '^[a-f0-9]{64}$' then raise exception 'Chave Vault inválida'; end if;
 if not exists(select 1 from public.v_cpa_campaign_indicators where campaign_title='CPA sintética'
    and total_eligible=1 and total_completed=1 and pct_completion=100) then
   raise exception 'Participação sem convite individual incorreta'; end if;
end;
$test$;
reset role;
set role authenticated;
do $test$
begin
 if exists(select 1 from public.vertice_cpa_campaigns c where public.vertice_cpa_student_eligible_count(c.id) is not null) then raise exception 'Lista CPA revelada a usuário sem vínculo'; end if;
 if has_function_privilege('authenticated','public.vertice_cpa_roster_secret()','EXECUTE') or has_function_privilege('anon','public.vertice_cpa_roster_secret()','EXECUTE') then raise exception 'RPC de segredo acessível ao público'; end if;
 begin
  insert into public.vertice_cpa_responses(campaign_id) select id from public.vertice_cpa_campaigns limit 1;
  raise exception 'inserção direta aceita';
 exception when insufficient_privilege then null;
 end;
end;
$test$;
reset role;

-- Resultados: fixture complementar da migração #335, sem dados reais.
alter table public.vertice_cpa_questions add column sinaes_axis text, add column sinaes_dimension text, add column segment text;
alter table public.vertice_cpa_answers add column id uuid not null default gen_random_uuid();
\ir ../migrations/20261216221903_cpa_escalas_e_resultados_agregados.sql

-- Identificadores fixos exclusivamente sintéticos.
insert into public.vertice_institutions values('10000000-0000-0000-0000-000000000001','IES agregação sintética');
insert into public.vertice_cpa_instruments values('10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','docente','publicado',null);
insert into public.vertice_cpa_campaigns values('10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',
  'Agregação sintética','docente','encerrada',now()-interval '2 days',now()-interval '1 day',array['portal'],null,false);
insert into public.vertice_cpa_questions(id,instrument_id,stable_code,sort_order,question_text,question_type,scale_config,required,sinaes_axis,sinaes_dimension)
values
 ('10000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000002','A',1,'Escala 6','likert','{"max":6}',true,'1','1'),
 ('10000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000002','B',2,'Pequeno grupo','likert','{"max":6}',true,'1','1'),
 ('10000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000002','C',3,'Comentário','text',null,false,'1','1');
do $fixture$
declare rid uuid; j int;
begin
 for j in 1..7 loop
  insert into public.vertice_cpa_responses(campaign_id,instrument_id,status,completed_at)
    values('10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002',
      'concluido',now()) returning id into rid;
  insert into public.vertice_cpa_answers(response_id,question_id,answer_value,is_na,is_dk,is_pnr)
    values(rid,'10000000-0000-0000-0000-000000000004',case when j<=5 then '6' else null end,j=6,j=7,false);
  if j<=4 then insert into public.vertice_cpa_answers(response_id,question_id,answer_value,is_na,is_dk,is_pnr)
    values(rid,'10000000-0000-0000-0000-000000000005','1',false,false,false); end if;
  insert into public.vertice_cpa_answers(response_id,question_id,answer_text)
    values(rid,'10000000-0000-0000-0000-000000000006','COMENTARIO_SINTETICO_NAO_EXIBIR');
 end loop;
end;
$fixture$;
set role service_role;
do $test$
declare r jsonb;
begin
 r:=public.vertice_cpa_campaign_results('10000000-0000-0000-0000-000000000003');
 if r->>'error' is not null or r->>'total_responses' is distinct from '7'
 or r->>'suppressed_items' is distinct from '1'
 or r->'questions'->0->>'avg_score' is distinct from '6.00'
 or r->'questions'->0->>'valid_count' is distinct from '5'
 or r->'questions'->0->>'na_count' is distinct from '1'
 or r->'questions'->0->>'dk_count' is distinct from '1'
 or r->'questions'->1->>'suppressed' is distinct from 'true'
 or r->'questions'->1->>'valid_count' is not null
 or r->'questions'->1->>'avg_score' is not null
 or r->'questions'->2->>'open_answers' is not null
 or r::text like '%COMENTARIO_SINTETICO_NAO_EXIBIR%'
 then raise exception 'Agregação, supressão ou exclusão de NS/NA incorreta: %',r; end if;
end;
$test$;
reset role;
set role authenticated;
do $test$
begin
 if public.vertice_cpa_campaign_results('10000000-0000-0000-0000-000000000003')->>'error' is distinct from 'not_found'
 then raise exception 'Consulta sem vínculo institucional aceita'; end if;
end;
$test$;
reset role;

-- Públicos adicionais e participação agregada: apenas dados sintéticos.
\ir ../migrations/20261216224800_cpa_publicos_participacao.sql
do $test$
declare inst uuid:=gen_random_uuid();ins uuid:=gen_random_uuid();camp uuid:=gen_random_uuid();q uuid:=gen_random_uuid(); r jsonb; tok text:=repeat('b',64);
begin
 insert into public.vertice_institutions values(inst,'IES técnica sintética');
 insert into public.vertice_cpa_instruments values(ins,inst,'tecnico','publicado',null);
 insert into public.vertice_cpa_campaigns values(camp,inst,ins,'Técnicos sintéticos','tecnico','rascunho',now()-interval '1 day',now()+interval '1 day',array['portal'],null,false,true);
 insert into public.vertice_cpa_questions(id,instrument_id,stable_code,sort_order,question_text,question_type,scale_config,required) values(q,ins,'Q1',1,'Teste','boolean',null,true);
 begin update public.vertice_cpa_campaigns set status='ativa' where id=camp; raise exception 'Ativação sem lista aceita'; exception when check_violation then null; end;
 begin update public.vertice_cpa_campaigns set roster_required=false where id=camp; raise exception 'Remoção da proteção aceita'; exception when check_violation then null; end;
 if public.vertice_cpa_nonstudent_submission_allowed(camp) then raise exception 'Bypass de público protegido'; end if;
 insert into public.vertice_cpa_student_access_config values(camp,inst,'2026/2','RH sintético',1,now(),true,'cpf');
 insert into public.vertice_cpa_student_eligibility(campaign_id,credential_hash,enrollment_hash,course_label) values(camp,repeat('a',64),repeat('c',64),'SEM RECORTE POR CURSO');
 update public.vertice_cpa_campaigns set status='ativa' where id=camp;
 r:=public.vertice_cpa_student_access('info',camp);
 if r->>'mode' is distinct from 'person' or r->>'identifier_type' is distinct from 'cpf' or r ? 'courses' then raise exception 'Modo de acesso incorreto'; end if;
 if (public.vertice_cpa_student_access('login',camp,jsonb_build_object('credential_hash',repeat('d',64),'token_hash',tok))->>'ok')::boolean then raise exception 'Credencial errada aceita'; end if;
 if not (public.vertice_cpa_student_access('login',camp,jsonb_build_object('credential_hash',repeat('a',64),'token_hash',tok))->>'ok')::boolean then raise exception 'Credencial válida recusada'; end if;
 if not (public.vertice_cpa_student_access('submit',camp,jsonb_build_object('token_hash',tok,'answers',jsonb_build_array(jsonb_build_object('question_id',q,'value','Sim','text','','is_na',false,'is_dk',false))))->>'ok')::boolean then raise exception 'Envio válido recusado'; end if;
 if (public.vertice_cpa_student_access('login',camp,jsonb_build_object('credential_hash',repeat('a',64),'token_hash',tok))->>'ok')::boolean then raise exception 'Segunda conclusão aceita'; end if;
 if (select count(*) from public.vertice_cpa_responses where campaign_id=camp and invitation_id is null)<>1 then raise exception 'Vínculo indevido de resposta'; end if;
end;
$test$;
-- A base discente anterior de um elegível precisa ter conclusão suprimida.
set role service_role;
do $test$
begin
 if not exists(select 1 from public.vertice_cpa_campaigns c cross join lateral public.vertice_cpa_participation_by_course(c.id) p where c.title='CPA sintética' and p.eligible=1 and p.completed is null and p.pending is null and p.completion_pct is null) then raise exception 'Supressão de grupo pequeno incorreta'; end if;
 if exists(select 1 from public.vertice_cpa_campaigns c cross join lateral public.vertice_cpa_participation_by_course(c.id) p where c.target_audience<>'estudante') then raise exception 'Indicador indevido para outro público'; end if;
end;
$test$;
reset role;
set role authenticated;
do $test$
begin
 begin
   perform p.* from public.vertice_cpa_campaigns c cross join lateral public.vertice_cpa_participation_by_course(c.id) p where c.title='CPA sintética';
   raise exception 'Ranking acessível sem vínculo';
 exception when insufficient_privilege then null; end;
 begin
   insert into public.vertice_cpa_responses(campaign_id) select id from public.vertice_cpa_campaigns where title='Técnicos sintéticos';
   raise exception 'Inserção direta em campanha protegida aceita';
 exception when insufficient_privilege then null; end;
end;
$test$;
reset role;
