-- Testes do vínculo com o Matrícula 360° (migração 20261203120000). Todas as fixtures são revertidas (rollback).
begin;
insert into auth.users(id,email,email_confirmed_at) values
('19000000-0000-4000-8000-000000000001','t-m360-master@example.invalid',now()),
('19000000-0000-4000-8000-000000000002','t-m360-gestor@example.invalid',now()),
('19000000-0000-4000-8000-000000000003','t-m360-equipe@example.invalid',now());
insert into public.vertice_admins(user_id) values ('19000000-0000-4000-8000-000000000001');
insert into public.vertice_institutions(id,name) values
('29000000-0000-4000-8000-00000000000a','IES M360 A (teste)'),('29000000-0000-4000-8000-00000000000b','IES M360 B (teste)');
insert into public.vertice_memberships(user_id,institution_id,role) values
('19000000-0000-4000-8000-000000000002','29000000-0000-4000-8000-00000000000a','gestor'),
('19000000-0000-4000-8000-000000000003','29000000-0000-4000-8000-00000000000a','equipe');

create function pg_temp.as_user(u text, aal text default 'aal2') returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'aal',aal,'role','authenticated')::text, true) $$;
create function pg_temp.ok(p boolean, label text) returns void language plpgsql as $$
begin if p is distinct from true then raise exception 'FAIL %', label; end if; end $$;
create function pg_temp.fails(sql text, code text, label text) returns void language plpgsql as $$
begin
 begin execute sql; exception when others then if sqlstate = code then return; end if;
  raise exception 'FAIL %: esperado %, obtido % (%)', label, code, sqlstate, sqlerrm; end;
 raise exception 'FAIL %: operação permitida', label;
end $$;
grant execute on function pg_temp.as_user(text,text), pg_temp.ok(boolean,text), pg_temp.fails(text,text,text) to authenticated, service_role;

set local role authenticated;
select pg_temp.as_user('19000000-0000-4000-8000-000000000002');
select pg_temp.fails($q$select public.vertice_m360_configure('29000000-0000-4000-8000-00000000000a','https://abcdefghijklmnopqrst.supabase.co','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('ab',32))$q$,'42501','gestor não vincula');
select pg_temp.ok((public.vertice_m360_status('29000000-0000-4000-8000-00000000000a')->>'configured')::boolean = false,'gestor vê o status sem vínculo');
select pg_temp.fails($q$select public.vertice_m360_status('29000000-0000-4000-8000-00000000000b')$q$,'42501','gestor não vê outra instituição');
select pg_temp.fails($q$select public.vertice_m360_credentials('29000000-0000-4000-8000-00000000000a')$q$,'42501','sessão comum não lê a credencial');
select pg_temp.as_user('19000000-0000-4000-8000-000000000003');
select pg_temp.fails($q$select public.vertice_m360_status('29000000-0000-4000-8000-00000000000a')$q$,'42501','equipe não vê');
select pg_temp.as_user('19000000-0000-4000-8000-000000000001','aal1');
select pg_temp.fails($q$select public.vertice_m360_configure('29000000-0000-4000-8000-00000000000a','https://abcdefghijklmnopqrst.supabase.co','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('ab',32))$q$,'42501','Master sem segundo fator não vincula');
select pg_temp.as_user('19000000-0000-4000-8000-000000000001');
select pg_temp.fails($q$select public.vertice_m360_configure('29000000-0000-4000-8000-00000000000a','https://exemplo.invalid','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('ab',32))$q$,'22023','endpoint fora do supabase.co');
select pg_temp.fails($q$select public.vertice_m360_configure('29000000-0000-4000-8000-00000000000a','https://abcdefghijklmnopqrst.supabase.co','sb_secret_ficticia_0123456789abcdef','m360_'||repeat('ab',32))$q$,'22023','chave secreta no lugar da publicável');
select pg_temp.fails($q$select public.vertice_m360_configure('29000000-0000-4000-8000-00000000000a','https://abcdefghijklmnopqrst.supabase.co','sb_publishable_ficticia_0123456789abcdef','m360_123')$q$,'22023','chave de integração inválida');
select pg_temp.ok((r->>'configured')::boolean and r->>'project' = 'abcdefghijklmnopqrst' and r->>'key_prefix' = 'm360_abababa' and r::text not like '%'||repeat('ab',20)||'%','Master vincula; o status não traz a chave')
  from (select public.vertice_m360_configure('29000000-0000-4000-8000-00000000000a','https://abcdefghijklmnopqrst.supabase.co/','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('ab',32)) r) x;
select public.vertice_m360_configure('29000000-0000-4000-8000-00000000000a','https://abcdefghijklmnopqrst.supabase.co','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('cd',32));
reset role;
select pg_temp.ok((select count(*) = 1 from vault.secrets where name = 'm360_indicadores_29000000-0000-4000-8000-00000000000a'),'a troca de chave reaproveita o segredo do cofre');
select pg_temp.ok((select count(*) = 2 from public.vertice_audit where table_name = 'vertice_m360_links' and record_id = '29000000-0000-4000-8000-00000000000a'),'vínculo auditado');
set local role service_role;
select pg_temp.ok((public.vertice_m360_credentials('29000000-0000-4000-8000-00000000000a')->>'key') = 'm360_'||repeat('cd',32),'a função de borda lê a credencial');
insert into public.vertice_m360_snapshots(institution_id,payload) select '29000000-0000-4000-8000-00000000000a',jsonb_build_object('contrato','m360.indicadores.v1','n',g) from generate_series(1,62) g;
select pg_temp.fails($q$insert into public.vertice_m360_snapshots(institution_id,payload) values ('29000000-0000-4000-8000-00000000000a','{"contrato":"outro"}')$q$,'23514','instantâneo fora do contrato');
reset role;
select pg_temp.ok((select count(*) = 60 from public.vertice_m360_snapshots where institution_id = '29000000-0000-4000-8000-00000000000a'),'guarda só os 60 instantâneos mais recentes');
set local role authenticated;
select pg_temp.as_user('19000000-0000-4000-8000-000000000002');
select pg_temp.ok((select count(*) = 60 from public.vertice_m360_snapshots where institution_id = '29000000-0000-4000-8000-00000000000a'),'gestor lê os instantâneos da instituição');
select pg_temp.fails($q$insert into public.vertice_m360_snapshots(institution_id,payload) values ('29000000-0000-4000-8000-00000000000a','{"contrato":"m360.indicadores.v1"}')$q$,'42501','gestor não grava instantâneo');
select pg_temp.as_user('19000000-0000-4000-8000-000000000003');
select pg_temp.ok((select count(*) = 0 from public.vertice_m360_snapshots where institution_id = '29000000-0000-4000-8000-00000000000a'),'equipe não lê instantâneos');
select pg_temp.as_user('19000000-0000-4000-8000-000000000001');
select public.vertice_m360_disconnect('29000000-0000-4000-8000-00000000000a');
reset role;
select pg_temp.ok((select count(*) = 0 from vault.secrets where name = 'm360_indicadores_29000000-0000-4000-8000-00000000000a'),'desvincular apaga a chave do cofre');
select 'matricula360_indicadores: todos os testes passaram' as resultado;
rollback;
