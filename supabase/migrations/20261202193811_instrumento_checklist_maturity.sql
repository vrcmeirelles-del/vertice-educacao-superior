-- Escala de desempenho por maturidade (1 a 5) apresentada pelo Inep em 25/11/2026.
-- Coluna aditiva e opcional; não altera a situação de conformidade já registrada.
alter table public.vertice_instrumento_checklist add column if not exists maturity smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='vertice_instrumento_checklist_maturity_check') then
    alter table public.vertice_instrumento_checklist add constraint vertice_instrumento_checklist_maturity_check check (maturity is null or maturity between 1 and 5);
  end if;
end $$;
comment on column public.vertice_instrumento_checklist.maturity is 'Nível de maturidade 1-5 (presença limitada, atendimento inicial, implementação, integração, resultados e melhoria contínua).';
