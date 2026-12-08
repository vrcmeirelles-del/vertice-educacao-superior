-- Central de Sincronização v2
--
-- Introduz:
--   (1) Função RPC agregada `vertice_sync_status(institution_id)` para alimentar os
--       cards de status do novo painel (última sync, pendências, publicados, próximo
--       agendamento). Somente leitura — não altera dados.
--   (2) Tabela `vertice_sync_schedules` para agendamentos automáticos de sincronização
--       (opcional por IES). Sem efeito se nunca populada.
--
-- Esta migração é NÃO DESTRUTIVA e reusa inteiramente o esquema já existente
-- (vertice_source_uploads, vertice_source_links, vertice_source_analyses).
-- As colunas de origem (`source_kind`, `upload_status`) e os estados de análise
-- (`state`) não são alterados.

------------------------------------------------------------------------
-- 1. Tabela de agendamentos (opt-in, uma linha por IES quando ativado)
------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.vertice_sync_schedules (
  institution_id uuid PRIMARY KEY REFERENCES public.vertice_institutions(id) ON DELETE CASCADE,
  frequency text NOT NULL CHECK (frequency IN ('diaria','semanal','mensal')),
  hour_of_day smallint NOT NULL CHECK (hour_of_day BETWEEN 0 AND 23),
  day_of_week smallint CHECK (day_of_week BETWEEN 0 AND 6),
  day_of_month smallint CHECK (day_of_month BETWEEN 1 AND 28),
  notify_email boolean NOT NULL DEFAULT true,
  notify_panel boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  last_run_at timestamptz,
  next_run_at timestamptz,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.vertice_sync_schedules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vertice_sync_schedules FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vertice_sync_schedules TO authenticated;

CREATE POLICY vx_sched_read ON public.vertice_sync_schedules FOR SELECT TO authenticated
  USING (vertice_private.has_role(institution_id, ARRAY['gestor']));

CREATE POLICY vx_sched_write ON public.vertice_sync_schedules FOR INSERT TO authenticated
  WITH CHECK (vertice_private.has_role(institution_id, ARRAY['gestor'])
              AND created_by = (SELECT auth.uid()));

CREATE POLICY vx_sched_update ON public.vertice_sync_schedules FOR UPDATE TO authenticated
  USING (vertice_private.has_role(institution_id, ARRAY['gestor']))
  WITH CHECK (vertice_private.has_role(institution_id, ARRAY['gestor']));

CREATE POLICY vx_sched_delete ON public.vertice_sync_schedules FOR DELETE TO authenticated
  USING (vertice_private.has_role(institution_id, ARRAY['gestor']));

CREATE OR REPLACE FUNCTION vertice_private.vx_sched_touch()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  new.updated_at := now();
  RETURN new;
END; $$;

DROP TRIGGER IF EXISTS vx_sched_touch_tg ON public.vertice_sync_schedules;
CREATE TRIGGER vx_sched_touch_tg BEFORE UPDATE ON public.vertice_sync_schedules
  FOR EACH ROW EXECUTE FUNCTION vertice_private.vx_sched_touch();

------------------------------------------------------------------------
-- 2. RPC agregada para cards de status
------------------------------------------------------------------------
-- Retorna um JSON com:
--   last_sync_at       — maior created_at de uploads recebidos
--   awaiting_curation  — uploads recebidos sem analysis
--   in_analysis        — analyses com state='analisado'
--   awaiting_approval  — analyses com state='submetido'
--   published_sources  — analyses com state='aprovado' (distinct por upload)
--   next_scheduled_at  — do schedule ativo da IES, se houver
--   schedule_active    — bool
--
-- Segurança: SECURITY INVOKER + checagem explícita de papel. Qualquer usuário
-- autenticado sem papel na IES recebe NULL.
CREATE OR REPLACE FUNCTION public.vertice_sync_status(p_institution uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role boolean;
  v_last_sync timestamptz;
  v_awaiting_cur integer;
  v_in_analysis integer;
  v_awaiting_app integer;
  v_published integer;
  v_oldest_pending date;
  v_sched record;
BEGIN
  v_role := vertice_private.has_role(p_institution, ARRAY['gestor']);
  IF NOT v_role THEN
    RETURN NULL;
  END IF;

  SELECT max(created_at) INTO v_last_sync
    FROM public.vertice_source_uploads
   WHERE institution_id = p_institution
     AND upload_status = 'recebido';

  SELECT count(*) INTO v_awaiting_cur
    FROM public.vertice_source_uploads u
   WHERE u.institution_id = p_institution
     AND u.upload_status = 'recebido'
     AND NOT EXISTS (
       SELECT 1 FROM public.vertice_source_analyses a WHERE a.upload_id = u.id
     );

  SELECT count(*) INTO v_in_analysis
    FROM public.vertice_source_analyses
   WHERE institution_id = p_institution
     AND state = 'analisado';

  SELECT count(*) INTO v_awaiting_app
    FROM public.vertice_source_analyses
   WHERE institution_id = p_institution
     AND state = 'submetido';

  SELECT count(DISTINCT upload_id) INTO v_published
    FROM public.vertice_source_analyses
   WHERE institution_id = p_institution
     AND state = 'aprovado';

  SELECT min(created_at)::date INTO v_oldest_pending
    FROM public.vertice_source_uploads u
   WHERE u.institution_id = p_institution
     AND u.upload_status = 'recebido'
     AND NOT EXISTS (
       SELECT 1 FROM public.vertice_source_analyses a WHERE a.upload_id = u.id
     );

  SELECT next_run_at, active, frequency INTO v_sched
    FROM public.vertice_sync_schedules
   WHERE institution_id = p_institution;

  RETURN jsonb_build_object(
    'last_sync_at',       v_last_sync,
    'awaiting_curation',  v_awaiting_cur,
    'in_analysis',        v_in_analysis,
    'awaiting_approval',  v_awaiting_app,
    'published_sources',  v_published,
    'oldest_pending',     v_oldest_pending,
    'next_scheduled_at',  COALESCE(v_sched.next_run_at, NULL),
    'schedule_active',    COALESCE(v_sched.active, false),
    'schedule_frequency', v_sched.frequency
  );
END; $$;

REVOKE ALL ON FUNCTION public.vertice_sync_status(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.vertice_sync_status(uuid) TO authenticated;

COMMENT ON FUNCTION public.vertice_sync_status(uuid) IS
  'Agregado de status da Central de Sincronização da IES. Somente para gestor.';
COMMENT ON TABLE public.vertice_sync_schedules IS
  'Agendamentos opcionais de sincronização automática por IES. Opt-in.';
