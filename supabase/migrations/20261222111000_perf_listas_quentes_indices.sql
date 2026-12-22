-- perf(listas): índices compostos para as listas quentes por instituição
-- Sintoma (produção, 2026-12-22, Query Performance/pg_stat_statements, 24 h):
-- o custo do banco é volume × latência em listas PostgREST filtradas por
-- institution_id com ORDER BY created_at + LIMIT/OFFSET:
--   vertice_repository_requests  100.980 chamadas, média 269 ms (34,7% do tempo)
--   v_goals_with_auto_measure     39.600 chamadas, média 255 ms
--   vertice_repository_files      53.574 chamadas, média 188 ms
--   vertice_goals                ~53.500 chamadas, média 200–260 ms
--   vertice_goal_measurements     53.535 chamadas, média 106 ms
--   vertice_courses               53.662 chamadas, média 37 ms (ORDER BY name)
-- As tabelas têm, no máximo, índice só de institution_id (em requests,
-- (institution_id, goal_id)): o filtro usa o índice, mas a ordenação por
-- created_at vira sort a cada página, e o OFFSET repete esse custo.
--
-- Correção: índices compostos (institution_id, created_at, id) nas listas
-- ordenadas por created_at e (institution_id, name) em courses, para a
-- leitura virar varredura ordenada por índice. Nenhuma mudança de dados,
-- de retorno ou de permissão. Idempotente (IF NOT EXISTS).
--
-- Fora do escopo, de propósito:
-- - vertice_academic_reports: a listagem sem filtro do Master ordena por
--   source_report_at desc, id e já é coberta por
--   vertice_academic_reports_report_order_idx (migração 20261221160000);
--   a média de 434 ms vem do payload jsonb (select *), não da ordenação.
-- - v_goals_with_auto_measure é view: não aceita índice; ela se beneficia
--   indiretamente dos índices de vertice_goals e vertice_goal_measurements.
--
-- Reversão:
--   drop index if exists public.vertice_repo_files_inst_created_idx;
--   drop index if exists public.vertice_repo_requests_inst_created_idx;
--   drop index if exists public.vertice_goals_inst_created_idx;
--   drop index if exists public.vertice_measurements_inst_created_idx;
--   drop index if exists public.vertice_courses_inst_name_idx;
begin;

-- 1) Arquivos do repositório: WHERE institution_id ORDER BY created_at, id
create index if not exists vertice_repo_files_inst_created_idx
  on public.vertice_repository_files (institution_id, created_at, id);

-- 2) Solicitações do repositório: idem (o índice atual é (institution_id, goal_id),
--    que serve ao vínculo com a meta, não à ordenação da lista)
create index if not exists vertice_repo_requests_inst_created_idx
  on public.vertice_repository_requests (institution_id, created_at, id);

-- 3) Metas: idem (o índice atual é só institution_id)
create index if not exists vertice_goals_inst_created_idx
  on public.vertice_goals (institution_id, created_at, id);

-- 4) Medições de metas: a lista por instituição filtra institution_id e ordena
--    por created_at; o índice atual (goal_id, measured_on) serve ao detalhe
--    da meta, não a essa lista
create index if not exists vertice_measurements_inst_created_idx
  on public.vertice_goal_measurements (institution_id, created_at, id);

-- 5) Cursos: WHERE institution_id ORDER BY name (o vertice_courses_name_order_idx
--    existente é (name, id), global, e não cobre o par filtro + ordenação
--    por instituição)
create index if not exists vertice_courses_inst_name_idx
  on public.vertice_courses (institution_id, name);

commit;
