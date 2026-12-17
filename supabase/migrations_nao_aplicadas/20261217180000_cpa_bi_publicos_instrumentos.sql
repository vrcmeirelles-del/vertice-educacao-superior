-- Proposta aditiva — homologar no banco de testes antes de aplicar.
-- Não altera campanhas, elegibilidade, respostas, ACL das tabelas ou funções existentes.
-- A função privilegiada não fica em schema exposto. O wrapper público é invoker.
CREATE OR REPLACE FUNCTION vertice_private.cpa_bi_participation(p_campaign uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  c public.vertice_cpa_campaigns%ROWTYPE;
  cfg public.vertice_cpa_student_access_config%ROWTYPE;
  roster_count bigint;
  target_count bigint;
  submissions bigint;
  completed_count bigint;
  participating_count bigint;
  roster_valid boolean := false;
  courses jsonb := '[]'::jsonb;
  daily jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO c FROM public.vertice_cpa_campaigns WHERE id = p_campaign;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF current_setting('role',true) IS DISTINCT FROM 'service_role' AND (
    auth.uid() IS NULL OR NOT (
      COALESCE(vertice_private.can_read_institution(c.institution_id),false)
      OR EXISTS (SELECT 1 FROM public.vertice_admins a WHERE a.user_id=auth.uid())
    )
  ) THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF c.status='cancelada' THEN RETURN jsonb_build_object('error','not_found'); END IF;

  SELECT * INTO cfg FROM public.vertice_cpa_student_access_config
    WHERE campaign_id=c.id AND institution_id=c.institution_id;
  SELECT count(*) INTO roster_count FROM public.vertice_cpa_student_eligibility e WHERE e.campaign_id=c.id;
  roster_valid := COALESCE(cfg.approved_at IS NOT NULL AND cfg.expected_count=roster_count AND roster_count>0,false);
  SELECT count(*) INTO target_count FROM public.vertice_cpa_teacher_targets t WHERE t.campaign_id=c.id;
  SELECT count(*) INTO submissions FROM public.vertice_cpa_responses r
    WHERE r.campaign_id=c.id AND r.instrument_id=c.instrument_id
      AND r.status IN ('concluido','revisado') AND r.completed_at IS NOT NULL;

  IF roster_valid THEN
    WITH people_with_progress AS (
      SELECT DISTINCT participant_id FROM public.vertice_cpa_teacher_progress WHERE campaign_id=c.id
    )
    SELECT count(*) FILTER (WHERE e.consumed),
           count(*) FILTER (WHERE e.consumed OR p.participant_id IS NOT NULL)
      INTO completed_count,participating_count
      FROM public.vertice_cpa_student_eligibility e
      LEFT JOIN people_with_progress p ON p.participant_id=e.participant_id
      WHERE e.campaign_id=c.id;

    IF c.target_audience='estudante' THEN
      WITH progress AS (
        SELECT participant_id,count(*) AS submitted
        FROM public.vertice_cpa_teacher_progress WHERE campaign_id=c.id GROUP BY participant_id
      ),
      by_course AS (
        SELECT COALESCE(NULLIF(btrim(e.course_label),''),'Curso não informado') AS label,
          count(*) AS n, count(*) FILTER (WHERE e.consumed) AS done,
          count(*) FILTER (WHERE e.consumed OR p.participant_id IS NOT NULL) AS participating,
          COALESCE(sum(p.submitted),0) AS teacher_submissions
        FROM public.vertice_cpa_student_eligibility e LEFT JOIN progress p ON p.participant_id=e.participant_id
        WHERE e.campaign_id=c.id GROUP BY 1
      ), grouped AS (
        SELECT CASE WHEN n<5 THEN 'Outros cursos (grupos pequenos)' ELSE label END AS label,
               sum(n) AS n,sum(done) AS done,sum(participating) AS participating,sum(teacher_submissions) AS teacher_submissions
          FROM by_course GROUP BY 1
      )
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'course_label',label,'eligible',n,'completed',CASE WHEN n>=5 THEN done END,
        'participating',CASE WHEN n>=5 THEN participating END,
        'teacher_submissions',CASE WHEN n>=5 AND target_count>0 THEN teacher_submissions END
      ) ORDER BY done/nullif(n,0),n DESC,label),'[]'::jsonb) INTO courses FROM grouped;
    END IF;
  END IF;

  -- Série de formulários concluídos, não pessoas. Datas UTC, valores baixos suprimidos.
  WITH by_day AS (
    SELECT (r.completed_at AT TIME ZONE 'UTC')::date AS day,count(*) AS n
      FROM public.vertice_cpa_responses r
      WHERE r.campaign_id=c.id AND r.instrument_id=c.instrument_id
        AND r.status IN ('concluido','revisado') AND r.completed_at IS NOT NULL
      GROUP BY 1
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('day',day,'submissions',CASE WHEN n>=5 THEN n END) ORDER BY day),'[]'::jsonb)
    INTO daily FROM by_day;
  RETURN jsonb_build_object(
    'campaign_id',c.id,'as_of',statement_timestamp(),
    'eligible',CASE WHEN roster_valid THEN roster_count END,
    'roster_status',CASE WHEN roster_valid THEN 'approved' WHEN cfg.approved_at IS NOT NULL THEN 'inconsistent' ELSE 'unavailable' END,
    'participating',participating_count,'completed',completed_count,
    'submissions',submissions,'teacher_targets',target_count,'courses',courses,'daily',daily
  );
END;
$$;
REVOKE ALL ON FUNCTION vertice_private.cpa_bi_participation(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION vertice_private.cpa_bi_participation(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.vertice_cpa_bi_participation(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT vertice_private.cpa_bi_participation(p_campaign); $$;
REVOKE ALL ON FUNCTION public.vertice_cpa_bi_participation(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vertice_cpa_bi_participation(uuid) TO authenticated,service_role;
