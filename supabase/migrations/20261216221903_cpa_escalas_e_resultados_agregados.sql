-- PROPOSTA NÃO APLICADA: homologar fora de produção antes de registrar a migração.
-- CPA: resultados por escala (1–5 e 1–6), supressão de grupos pequenos e acesso institucional.
-- As campanhas reais permanecem em rascunho até a homologação da coleta.
CREATE OR REPLACE FUNCTION public.vertice_cpa_campaign_results(p_campaign_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_campaign public.vertice_cpa_campaigns%ROWTYPE;
  v_result jsonb;
BEGIN
  SELECT * INTO v_campaign FROM public.vertice_cpa_campaigns WHERE id = p_campaign_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF current_user <> 'service_role' AND (
    auth.uid() IS NULL OR NOT (
      COALESCE(vertice_private.can_read_institution(v_campaign.institution_id),false)
      OR EXISTS (SELECT 1 FROM public.vertice_admins a WHERE a.user_id=auth.uid())
    )
  ) THEN
    RETURN jsonb_build_object('error','not_found');
  END IF;

  WITH eligible_responses AS (
    SELECT r.id FROM public.vertice_cpa_responses r
    WHERE r.campaign_id=p_campaign_id AND r.instrument_id=v_campaign.instrument_id
      AND r.status IN ('concluido','revisado') AND r.completed_at IS NOT NULL
  ),
  questions AS (
    SELECT q.*,
      CASE WHEN q.question_type='likert' AND q.scale_config->>'max' IN ('5','6')
           THEN (q.scale_config->>'max')::integer
           WHEN q.question_type='likert' AND q.scale_config IS NULL THEN 5
           ELSE NULL END AS scale_max
    FROM public.vertice_cpa_questions q WHERE q.instrument_id=v_campaign.instrument_id
  ),
  answers_once AS (
    SELECT DISTINCT ON (a.response_id,a.question_id) a.*
    FROM public.vertice_cpa_answers a
    JOIN eligible_responses r ON r.id=a.response_id
    JOIN questions q ON q.id=a.question_id
    ORDER BY a.response_id,a.question_id,a.answered_at DESC NULLS LAST,a.id DESC
  ),
  normalized AS (
    SELECT q.id AS question_id, q.scale_max, a.id AS answer_id,
      COALESCE(a.is_na,false) AS na, COALESCE(a.is_dk,false) AS dk,
      CASE WHEN q.scale_max IS NOT NULL AND NOT COALESCE(a.is_na,false)
            AND NOT COALESCE(a.is_dk,false) AND NOT COALESCE(a.is_pnr,false)
            AND a.answer_value ~ '^[1-6]$'
           THEN CASE WHEN a.answer_value::int BETWEEN 1 AND q.scale_max
                     THEN a.answer_value::int END END AS score
    FROM questions q LEFT JOIN answers_once a ON a.question_id=q.id
  ),
  stats AS (
    SELECT q.id AS question_id, q.stable_code, q.question_text,q.question_type,
      q.sinaes_axis,q.sinaes_dimension,q.segment,q.sort_order,q.scale_max,
      count(n.score)::int AS valid_count,
      count(n.answer_id) FILTER (WHERE n.na)::int AS na_count,
      count(n.answer_id) FILTER (WHERE n.dk)::int AS dk_count,
      count(n.answer_id)::int AS total_answers,
      round(avg(n.score),2) AS avg_score,
      round(stddev_samp(n.score),2) AS stddev_score,
      count(n.score) FILTER (WHERE n.score >= q.scale_max-1)::int AS top2_count,
      count(n.score) FILTER (WHERE n.score <= 2)::int AS bottom2_count
    FROM questions q LEFT JOIN normalized n ON q.id=n.question_id
    GROUP BY q.id,q.stable_code,q.question_text,q.question_type,q.sinaes_axis,q.sinaes_dimension,q.segment,q.sort_order,q.scale_max
  ),
  visible_stats AS (
    SELECT s.* FROM stats s WHERE s.question_type='likert' AND s.valid_count >= 5
  ),
  safe_questions AS (
    SELECT s.question_id,s.stable_code,s.question_text,s.question_type,s.sinaes_axis,s.sinaes_dimension,s.segment,s.sort_order,s.scale_max,
      s.question_type='likert' AND s.valid_count<5 AS suppressed,
      CASE WHEN s.valid_count>=5 THEN s.valid_count END AS valid_count,
      CASE WHEN s.valid_count>=5 THEN s.na_count END AS na_count,
      CASE WHEN s.valid_count>=5 THEN s.dk_count END AS dk_count,
      CASE WHEN s.valid_count>=5 THEN s.total_answers END AS total_answers,
      CASE WHEN s.valid_count>=5 THEN s.avg_score END AS avg_score,
      CASE WHEN s.valid_count>=5 THEN s.stddev_score END AS stddev_score,
      CASE WHEN s.valid_count>=5 THEN s.top2_count END AS top2_count,
      CASE WHEN s.valid_count>=5 THEN s.bottom2_count END AS bottom2_count,
      CASE WHEN s.valid_count>=5 THEN round(100.0*s.top2_count / nullif(s.valid_count,0),1) END AS favorability_pct,
      CASE WHEN s.valid_count>=5 THEN round(100.0*s.bottom2_count / nullif(s.valid_count,0),1) END AS criticality_pct,
      CASE WHEN s.valid_count>=5 THEN round(100.0*(s.valid_count-s.top2_count-s.bottom2_count) / nullif(s.valid_count,0),1) END AS intermediate_pct,
      NULL::jsonb AS open_answers
    FROM stats s
  ),
  axis_stats AS (
    SELECT sinaes_axis AS axis,
      CASE WHEN count(DISTINCT scale_max)=1 THEN max(scale_max) END AS scale_max,
      CASE WHEN count(DISTINCT scale_max)=1 THEN round(avg(avg_score),2) END AS avg_score,
      sum(valid_count) AS total_valid,sum(top2_count) AS top2_total,
      sum(valid_count+na_count+dk_count) AS total_all
    FROM visible_stats WHERE sinaes_axis IS NOT NULL GROUP BY sinaes_axis
  ),
  dimension_stats AS (
    SELECT sinaes_dimension AS dimension,sinaes_axis AS axis,
      CASE WHEN count(DISTINCT scale_max)=1 THEN max(scale_max) END AS scale_max,
      CASE WHEN count(DISTINCT scale_max)=1 THEN round(avg(avg_score),2) END AS avg_score,
      sum(valid_count) AS total_valid,sum(top2_count) AS top2_total
    FROM visible_stats WHERE sinaes_dimension IS NOT NULL GROUP BY sinaes_dimension,sinaes_axis
  )
  SELECT jsonb_build_object(
    'campaign_id',p_campaign_id,'campaign_title',v_campaign.title,'target_audience',v_campaign.target_audience,
    'total_responses',(SELECT count(*) FROM eligible_responses),
    'scale_max',(SELECT CASE WHEN count(DISTINCT scale_max)=1 THEN max(scale_max) END FROM visible_stats),
    'institutional_avg',(SELECT CASE WHEN count(DISTINCT scale_max)=1 THEN round(avg(avg_score),2) END FROM visible_stats),
    'top2_pct',(SELECT round(100.0*sum(top2_count)/nullif(sum(valid_count),0),1) FROM visible_stats),
    'suppressed_items',(SELECT count(*) FROM stats WHERE question_type='likert' AND valid_count<5),
    'questions',COALESCE((SELECT jsonb_agg(to_jsonb(q) ORDER BY sort_order) FROM safe_questions q),'[]'::jsonb),
    'by_axis',COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY axis) FROM axis_stats a),'[]'::jsonb),
    'by_dimension',COALESCE((SELECT jsonb_agg(to_jsonb(d) ORDER BY axis,dimension) FROM dimension_stats d),'[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.vertice_cpa_campaign_results(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vertice_cpa_campaign_results(uuid) TO authenticated, service_role;

-- Comentários abertos não são devolvidos por esta RPC de indicadores.
-- A análise restrita e tratada de comentários exige fluxo próprio e homologado.
