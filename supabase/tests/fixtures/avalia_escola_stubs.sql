-- Stubs do Avalia 360° Escolar (Etapa 0). Espelha os corpos de produção de
-- vertice_private.member_role (exige aal2) e vertice_private.avalia_discipline.
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; create schema storage; create schema vertice_private;
create extension if not exists pgcrypto;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims',true)::jsonb->>'sub','')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') $$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table public.vertice_institutions(id uuid primary key,tier text,name text default 'Instituição de teste');
create table public.vertice_school_segments(id uuid primary key,institution_id uuid not null references public.vertice_institutions(id),segment text not null);
create table public.vertice_audit(actor uuid,table_name text,action text,record_id text);
create function vertice_private.audit_change() returns trigger language plpgsql as $$begin insert into public.vertice_audit values(auth.uid(),tg_table_name,tg_op,to_jsonb(new)->>'id'); return new; end$$;
-- Corpo idêntico ao de produção (migração 20261121174942 do Avalia do superior).
create function vertice_private.avalia_discipline(value text) returns text
language sql immutable set search_path='' as $$
 select nullif(regexp_replace(btrim(coalesce(value,'')),'\s+',' ','g'),'')
$$;
-- Papéis por instituição (espelha vertice_private.member_role: exige AAL2).
create table public.role_stub(user_id uuid,inst uuid,role text);
create function vertice_private.member_role(target uuid) returns text language sql stable as $$
 select case when (auth.jwt()->>'aal') is distinct from 'aal2' then null else (select r.role from public.role_stub r where r.user_id=auth.uid() and r.inst=target) end $$;

insert into auth.users values
 ('11111111-1111-1111-1111-111111111111'),
 ('22222222-2222-2222-2222-222222222222'),
 ('33333333-3333-3333-3333-333333333333'),
 ('44444444-4444-4444-4444-444444444444'),
 ('55555555-5555-5555-5555-555555555555');
insert into public.vertice_institutions values
 ('eeeeeeee-0000-0000-0000-000000000001','escolas','Escola de teste'),
 ('eeeeeeee-0000-0000-0000-000000000002','escolas','Outra escola de teste'),
 ('aaaaaaaa-0000-0000-0000-000000000001','superior','IES de teste');
insert into public.vertice_school_segments values
 ('55555555-0000-0000-0000-000000000001','eeeeeeee-0000-0000-0000-000000000001','fundamental_2'),
 ('55555555-0000-0000-0000-000000000002','eeeeeeee-0000-0000-0000-000000000002','fundamental_2');
create table public.vertice_school_classes(id uuid primary key,institution_id uuid not null references public.vertice_institutions(id),segment_id uuid references public.vertice_school_segments(id),name text not null,grade text,shift text,year integer not null,status text not null default 'active');
insert into public.vertice_school_classes values
 ('66666666-0000-0000-0000-000000000001','eeeeeeee-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001','Turma 601','6º ano','Manhã',2029,'active'),
 ('66666666-0000-0000-0000-000000000002','eeeeeeee-0000-0000-0000-000000000002','55555555-0000-0000-0000-000000000002','Turma 601','6º ano','Manhã',2029,'active'),
 ('66666666-0000-0000-0000-000000000003','eeeeeeee-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001','Turma 501','5º ano','Tarde',2028,'active');
insert into public.role_stub values
 ('11111111-1111-1111-1111-111111111111','eeeeeeee-0000-0000-0000-000000000001','diretor_pedagogico'),
 ('22222222-2222-2222-2222-222222222222','eeeeeeee-0000-0000-0000-000000000001','master'),
 ('33333333-3333-3333-3333-333333333333','eeeeeeee-0000-0000-0000-000000000001','leitor'),
 ('55555555-5555-5555-5555-555555555555','aaaaaaaa-0000-0000-0000-000000000001','diretor_geral');
