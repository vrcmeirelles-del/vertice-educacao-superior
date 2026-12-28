-- Stub da referência nacional BNCC (public.bncc_items, migração 20261120230000).
-- Aplicar DEPOIS de fixtures/avalia_escola_stubs.sql e ANTES da migração do
-- Catálogo BNCC (a tabela de habilidades do catálogo referencia bncc_items).
-- As descrições abaixo são textos de FIXTURE (ambiente de teste), não são o
-- texto oficial da BNCC — a carga real só entra pelo texto oficial do MEC.
create table public.bncc_items (
  id uuid primary key default gen_random_uuid(),
  stage text not null check (stage in ('EI','EF','EM')),
  kind text not null check (kind in ('competencia_geral','competencia_especifica','habilidade','objetivo_ei')),
  code text not null,
  component text,
  year_label text,
  description text not null,
  source text not null,
  created_at timestamptz not null default now(),
  unique (stage, kind, code)
);
insert into public.bncc_items(id,stage,kind,code,component,year_label,description,source) values
 ('bbbbbbbb-0000-0000-0000-000000000001','EF','habilidade','EF05MA01','Matemática','5º ano','Descrição de fixture da habilidade EF05MA01.','Fixture de teste'),
 ('bbbbbbbb-0000-0000-0000-000000000002','EF','habilidade','EF06MA01','Matemática','6º ano','Descrição de fixture da habilidade EF06MA01.','Fixture de teste'),
 ('bbbbbbbb-0000-0000-0000-000000000003','EF','habilidade','EF05LP01','Língua Portuguesa','5º ano','Descrição de fixture da habilidade EF05LP01.','Fixture de teste');
