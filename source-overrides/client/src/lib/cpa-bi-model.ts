// Métricas de mobilização. Adesão não é favorabilidade; não somar pessoas de instrumentos distintos.
export const CPA_PARTICIPATION_TARGET = 80;
export type ParticipationMetrics = { eligible: number | null; completed: number | null };
export function participationMetrics({ eligible, completed }: ParticipationMetrics, target = CPA_PARTICIPATION_TARGET) {
  if (eligible == null || completed == null || !Number.isInteger(eligible) || !Number.isInteger(completed)
    || eligible <= 0 || completed < 0 || completed > eligible || !Number.isFinite(target) || target < 0 || target > 100) return null;
  const pct = Math.round(10000 * completed / eligible) / 100;
  const targetCount = Math.ceil(eligible * target / 100);
  return { pct, pending: eligible - completed, targetCount, targetGap: Math.max(0, targetCount - completed), attained: completed >= targetCount };
}
export type SafeCpaQuestion = {
  question_type: string; suppressed?: boolean; valid_count?: number | null;
  top2_count?: number | null; bottom2_count?: number | null; na_count?: number | null;
  dk_count?: number | null; stable_code?: string; question_text?: string; favorability_pct?: number | null;
};
export function summarizeQuestions(questions: SafeCpaQuestion[]) {
  const likert = questions.filter(q => q.question_type === 'likert');
  const safe = likert.filter(q => !q.suppressed && q.valid_count != null && q.valid_count >= 5
    && q.top2_count != null && q.bottom2_count != null && q.top2_count >= 0 && q.bottom2_count >= 0
    && q.top2_count + q.bottom2_count <= q.valid_count);
  const valid = safe.reduce((acc, q) => acc + Number(q.valid_count), 0);
  const top2 = safe.reduce((acc, q) => acc + Number(q.top2_count), 0);
  const bottom2 = safe.reduce((acc, q) => acc + Number(q.bottom2_count), 0);
  const accessibility = safe.filter(q => /-ACI-[0-9]+$/.test(q.stable_code || ''));
  const accessN = accessibility.reduce((acc, q) => acc + Number(q.valid_count), 0);
  const accessTop = accessibility.reduce((acc, q) => acc + Number(q.top2_count), 0);
  return { total: likert.length, visible: safe.length, valid,
    favorable: valid ? Math.round(1000 * top2 / valid) / 10 : null,
    critical: valid ? Math.round(1000 * bottom2 / valid) / 10 : null,
    accessibility: accessN ? Math.round(1000 * accessTop / accessN) / 10 : null,
    accessibilityVisible: accessibility.length,
    accessibilityTotal: likert.filter(q => /-ACI-[0-9]+$/.test(q.stable_code || '')).length,
    weakest: [...safe].sort((a, b) => Number(a.top2_count) / Number(a.valid_count) - Number(b.top2_count) / Number(b.valid_count)).slice(0, 3),
  };
}
