-- perf(master): índices de ordenação para a carga inicial do painel Master
-- Sintoma (produção, 2026-12-21): a lista de instituições do /master retorna
-- "canceling statement due to statement timeout" e a tela mostra "0 instituições".
--
-- Causa (análise do código de OwnerDashboard.load(), source-overrides):
-- a carga inicial baixa, sem recorte de instituição para o Master:
--   1. vertice_enrollment_snapshots INTEIRA, "order by source_report_at desc, id",
--      paginada de 1000 em 1000 via OFFSET (fetchAllSnapshots);
--   2. vertice_academic_reports com select * (inclui o payload jsonb de cada
--      relatório), "order by source_report_at desc, id" (fetchDashboardRows);
--   3. vertice_courses com select *, "order by name, id".
-- As tabelas 1 e 2 só têm índice por institution_id (migrações
-- 20261029162324 e 20261029172605): sem índice na ordenação, cada página é uma
-- varredura + ordenação da tabela inteira, e o OFFSET repete esse custo a cada
-- página. Sob o Disk IO estrangulado (alerta do Supabase de 2026-12-20), uma
-- dessas consultas estoura o statement_timeout; como load() só publica as
-- instituições depois que TODAS as consultas terminam, qualquer falha nelas
-- esvazia a lista inteira ("0 instituições").
--
-- Correção: índices que sustentam exatamente as ordenações usadas, para a
-- leitura virar varredura ordenada por índice. Nenhuma mudança de dados,
-- de retorno ou de permissão. Idempotente (IF NOT EXISTS).
--
-- Reversão:
--   drop index if exists public.vertice_enrollment_snapshots_report_order_idx;
--   drop index if exists public.vertice_enrollment_snapshots_course_report_idx;
--   drop index if exists public.vertice_academic_reports_report_order_idx;
--   drop index if exists public.vertice_courses_name_order_idx;
begin;

-- 1) fetchAllSnapshots() sem recorte: ORDER BY source_report_at DESC, id
create index if not exists vertice_enrollment_snapshots_report_order_idx
  on public.vertice_enrollment_snapshots (source_report_at desc, id);

-- 2) fetchAllSnapshots() com recorte: WHERE course_id IN (...) + mesma ordenação
create index if not exists vertice_enrollment_snapshots_course_report_idx
  on public.vertice_enrollment_snapshots (course_id, source_report_at desc, id);

-- 3) fetchDashboardRows('vertice_academic_reports'): ORDER BY source_report_at DESC, id
create index if not exists vertice_academic_reports_report_order_idx
  on public.vertice_academic_reports (source_report_at desc, id);

-- 4) fetchDashboardRows('vertice_courses'): ORDER BY name, id (Master, sem recorte)
create index if not exists vertice_courses_name_order_idx
  on public.vertice_courses (name, id);

commit;
