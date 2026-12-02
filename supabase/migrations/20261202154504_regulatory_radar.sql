-- Radar Regulatório: normas, decisões e prazos da regulação da educação superior e da educação básica.
-- Conteúdo público e comum a todas as IES: leitura para usuários autenticados; escrita só pelo Master (ou service_role).
create table if not exists public.vertice_regulatory_radar (
  id uuid primary key default gen_random_uuid(),
  published_on date not null,
  kind text not null check (kind in ('norma','decisao','prazo','artigo')),
  level text not null check (level in ('superior','basica','ambos')),
  issuer text not null,
  title text not null,
  summary text not null,
  impact text,
  modules text[] not null default '{}',
  tags text[] not null default '{}',
  source_url text,
  source_name text,
  deadline_start date,
  deadline_end date,
  relevance smallint not null default 2 check (relevance between 1 and 3),
  origin text not null default 'manual' check (origin in ('manual','diario_de_classe','busca_semanal')),
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create unique index if not exists vertice_regulatory_radar_source_uk on public.vertice_regulatory_radar(source_url) where source_url is not null;
create index if not exists vertice_regulatory_radar_pub_idx on public.vertice_regulatory_radar(published_on desc);

alter table public.vertice_regulatory_radar enable row level security;
revoke all on public.vertice_regulatory_radar from anon;
grant select, insert, update, delete on public.vertice_regulatory_radar to authenticated;

do $$ begin
  if not exists (select 1 from pg_policies where tablename='vertice_regulatory_radar' and policyname='radar_read') then
    create policy radar_read on public.vertice_regulatory_radar for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where tablename='vertice_regulatory_radar' and policyname='radar_master_write') then
    create policy radar_master_write on public.vertice_regulatory_radar for all to authenticated
      using (vertice_private.is_master()) with check (vertice_private.is_master());
  end if;
end $$;
