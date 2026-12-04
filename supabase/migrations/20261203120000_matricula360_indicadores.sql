-- Matrícula 360° → Vértice: indicadores agregados de captação no BI e na Área da Direção.
--   * O Master vincula a instituição ao Matrícula 360° (endereço do projeto, chave publicável e chave de integração
--     com escopo "indicadores"). A chave de integração fica no cofre (vault), nunca em tabela legível nem no navegador.
--   * A função de borda vertice-m360-indicadores lê a API do Matrícula 360° com a credencial de serviço e grava um
--     instantâneo só com números (contrato m360.indicadores.v1). Gestor da instituição e Master leem os instantâneos.
--   * Nenhum dado pessoal entra: o Matrícula 360° só devolve agregados, e a função ainda filtra campo a campo.
-- Idempotente.

create table if not exists vertice_private.m360_links (
  institution_id uuid primary key references public.vertice_institutions(id) on delete cascade,
  endpoint text not null check (endpoint ~ '^https://[a-z0-9]{20}\.supabase\.co$'),
  publishable_key text not null check (publishable_key ~ '^sb_publishable_[A-Za-z0-9_-]{20,80}$'),
  secret_id uuid not null,
  key_prefix text not null check (key_prefix ~ '^m360_[0-9a-f]{7}$'),
  configured_by uuid not null,
  configured_at timestamptz not null default now()
);
alter table vertice_private.m360_links enable row level security;
revoke all on vertice_private.m360_links from public, anon, authenticated;

create table if not exists public.vertice_m360_snapshots (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  fetched_at timestamptz not null default now(),
  fetched_by uuid,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and payload->>'contrato' = 'm360.indicadores.v1'
                                and pg_column_size(payload) < 262144)
);
create index if not exists vertice_m360_snapshots_inst on public.vertice_m360_snapshots(institution_id, fetched_at desc);
alter table public.vertice_m360_snapshots enable row level security;
revoke all on public.vertice_m360_snapshots from public, anon, authenticated;
grant select on public.vertice_m360_snapshots to authenticated;
grant select, insert, delete on public.vertice_m360_snapshots to service_role;
drop policy if exists vertice_m360_snapshots_read on public.vertice_m360_snapshots;
create policy vertice_m360_snapshots_read on public.vertice_m360_snapshots for select to authenticated
  using (vertice_private.has_role(institution_id, array['gestor']));

-- Guarda só os 60 instantâneos mais recentes por instituição.
create or replace function vertice_private.m360_trim_snapshots() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.vertice_m360_snapshots s where s.institution_id = new.institution_id and s.id in (
    select x.id from public.vertice_m360_snapshots x where x.institution_id = new.institution_id order by x.fetched_at desc offset 60);
  return null;
end $$;
revoke all on function vertice_private.m360_trim_snapshots() from public, anon, authenticated;
drop trigger if exists vertice_m360_snapshots_trim on public.vertice_m360_snapshots;
create trigger vertice_m360_snapshots_trim after insert on public.vertice_m360_snapshots
  for each row execute function vertice_private.m360_trim_snapshots();

-- Quem pode ver e atualizar: Gestor da instituição ou Master (com segundo fator), instituição ativa.
create or replace function public.vertice_m360_access(target uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select auth.uid() is not null
    and vertice_private.has_role(target, array['gestor'])
    and exists (select 1 from public.vertice_institutions i where i.id = target and i.status = 'ativa');
$$;
revoke all on function public.vertice_m360_access(uuid) from public, anon;
grant execute on function public.vertice_m360_access(uuid) to authenticated, service_role;

-- Situação do vínculo, sem a chave.
create or replace function public.vertice_m360_status(target uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l vertice_private.m360_links;
begin
  if not public.vertice_m360_access(target) then raise exception 'not_authorized' using errcode = '42501'; end if;
  select * into l from vertice_private.m360_links where institution_id = target;
  return jsonb_build_object(
    'configured', found,
    'project', case when found then substring(l.endpoint from '^https://([a-z0-9]{20})\.') end,
    'key_prefix', l.key_prefix,
    'configured_at', l.configured_at,
    'can_configure', vertice_private.is_master(),
    'last_fetched_at', (select max(s.fetched_at) from public.vertice_m360_snapshots s where s.institution_id = target));
end $$;
revoke all on function public.vertice_m360_status(uuid) from public, anon;
grant execute on function public.vertice_m360_status(uuid) to authenticated;

-- Vincular ou trocar a chave (só Master). A chave vai para o cofre.
create or replace function public.vertice_m360_configure(target uuid, p_endpoint text, p_publishable text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l vertice_private.m360_links; v_secret uuid; v_name text := 'm360_indicadores_' || target::text;
begin
  if not vertice_private.is_master() then raise exception 'not_authorized' using errcode = '42501'; end if;
  if not exists (select 1 from public.vertice_institutions i where i.id = target) then raise exception 'institution_not_found' using errcode = '22023'; end if;
  p_endpoint := rtrim(btrim(coalesce(p_endpoint, '')), '/'); p_publishable := btrim(coalesce(p_publishable, '')); p_key := btrim(coalesce(p_key, ''));
  if p_endpoint !~ '^https://[a-z0-9]{20}\.supabase\.co$' then raise exception 'invalid_endpoint' using errcode = '22023'; end if;
  if p_publishable !~ '^sb_publishable_[A-Za-z0-9_-]{20,80}$' then raise exception 'invalid_publishable_key' using errcode = '22023'; end if;
  if p_key !~ '^m360_[0-9a-f]{64}$' then raise exception 'invalid_integration_key' using errcode = '22023'; end if;
  select * into l from vertice_private.m360_links where institution_id = target;
  if found and exists (select 1 from vault.secrets s where s.id = l.secret_id) then
    perform vault.update_secret(l.secret_id, p_key, v_name, 'Chave de integração do Matrícula 360° (escopo indicadores)');
    v_secret := l.secret_id;
  else
    delete from vault.secrets where name = v_name;
    v_secret := vault.create_secret(p_key, v_name, 'Chave de integração do Matrícula 360° (escopo indicadores)');
  end if;
  insert into vertice_private.m360_links(institution_id, endpoint, publishable_key, secret_id, key_prefix, configured_by)
  values (target, p_endpoint, p_publishable, v_secret, left(p_key, 12), auth.uid())
  on conflict (institution_id) do update set endpoint = excluded.endpoint, publishable_key = excluded.publishable_key,
    secret_id = excluded.secret_id, key_prefix = excluded.key_prefix, configured_by = excluded.configured_by, configured_at = now();
  insert into public.vertice_audit(actor, table_name, action, record_id) values (auth.uid(), 'vertice_m360_links', 'configure', target::text);
  return public.vertice_m360_status(target);
end $$;
revoke all on function public.vertice_m360_configure(uuid, text, text, text) from public, anon;
grant execute on function public.vertice_m360_configure(uuid, text, text, text) to authenticated;

-- Desvincular (só Master): apaga a chave do cofre. Os instantâneos já gravados continuam até a exclusão da instituição.
create or replace function public.vertice_m360_disconnect(target uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l vertice_private.m360_links;
begin
  if not vertice_private.is_master() then raise exception 'not_authorized' using errcode = '42501'; end if;
  delete from vertice_private.m360_links where institution_id = target returning * into l;
  if found then delete from vault.secrets where id = l.secret_id; end if;
  insert into public.vertice_audit(actor, table_name, action, record_id) values (auth.uid(), 'vertice_m360_links', 'disconnect', target::text);
  return jsonb_build_object('configured', false);
end $$;
revoke all on function public.vertice_m360_disconnect(uuid) from public, anon;
grant execute on function public.vertice_m360_disconnect(uuid) to authenticated;

-- Credencial para a função de borda (só service_role).
create or replace function public.vertice_m360_credentials(target uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('endpoint', l.endpoint, 'publishable_key', l.publishable_key, 'key', d.decrypted_secret)
    from vertice_private.m360_links l join vault.decrypted_secrets d on d.id = l.secret_id
   where l.institution_id = target;
$$;
revoke all on function public.vertice_m360_credentials(uuid) from public, anon, authenticated;
grant execute on function public.vertice_m360_credentials(uuid) to service_role;
