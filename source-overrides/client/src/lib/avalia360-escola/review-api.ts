/**
 * Avalia 360° Escolar — cliente da validação pedagógica (vertice_avalia_escola_review).
 * Fluxo: rascunho → submetido → validado (ou devolvido ao rascunho com motivos).
 * O servidor confere papel de gestão com MFA, impede o autor de validar a
 * própria avaliação e reaplica os bloqueios do checklist na decisão.
 */
import {supabase} from '@/lib/supabase';
import type {EscolaApiResult} from './draft-api';
import type {EscolaDraftStatus, EscolaPurpose, TermPeriod} from './question';
import type {EscolaChecklistSummary} from './review';

export interface EscolaReviewQueueItem {
  id: string; revision: number; title: string; segmentId: string; discipline: string;
  schoolYear: number; termPeriod: TermPeriod; purpose: EscolaPurpose;
  questionCount: number; mine: boolean; submittedAt: string | null;
}
export interface EscolaReviewIndicators {
  drafts: number; inDraft: number; awaiting: number; validated: number; validatedQuestions: number;
  decisions: number; returns: number; avgReviewHours: number | null; returnReasons: Record<string, number>;
}
export interface EscolaReviewEvent {
  action: 'submitted' | 'validated' | 'returned'; revision: number;
  justification: string | null; reasons: string[]; byAuthor: boolean; createdAt: string;
}
export interface EscolaReviewReceipt { id: string; revision: number; status: EscolaDraftStatus; }

const failure = (error: {code?: string; message?: string} | null, fallback: string) =>
  ({code: error?.code || 'PERSISTENCE_ERROR', message: error?.message || fallback});

async function rpcReview<T>(institutionId: string, payload: Record<string, unknown>, fallback: string): Promise<EscolaApiResult<T>> {
  if (!institutionId) return {ok: false, error: {code: 'INVALID_INPUT', message: 'Selecione a escola.'}};
  try {
    const {data, error} = await supabase.rpc('vertice_avalia_escola_review', {p_institution: institutionId, p_payload: payload});
    if (error) return {ok: false, error: failure(error, fallback)};
    return {ok: true, value: data as T};
  } catch (e) {
    return {ok: false, error: {code: 'NETWORK_ERROR', message: e instanceof Error ? e.message : 'Falha de rede.'}};
  }
}

/** Fila de avaliações aguardando decisão da coordenação pedagógica. */
export const listEscolaReviewQueue = (institutionId: string, filters: {segmentId?: string; discipline?: string} = {}) =>
  rpcReview<EscolaReviewQueueItem[]>(institutionId, {
    action: 'queue',
    ...(filters.segmentId ? {segmentId: filters.segmentId} : {}),
    ...(filters.discipline?.trim() ? {discipline: filters.discipline.trim()} : {}),
  }, 'Não foi possível carregar a fila de validação.');

/** Indicadores da validação: volumes, tempo médio de decisão e motivos de devolução. */
export const getEscolaReviewIndicators = (institutionId: string) =>
  rpcReview<EscolaReviewIndicators>(institutionId, {action: 'indicators'}, 'Não foi possível carregar os indicadores.');

/** Histórico de envios e decisões de uma avaliação. */
export const listEscolaReviewHistory = (institutionId: string, draftId: string) =>
  rpcReview<EscolaReviewEvent[]>(institutionId, {action: 'history', id: draftId}, 'Não foi possível carregar o histórico.');

/** Envia o rascunho para validação. O resumo do checklist acompanha o envio (só leitura: o servidor recalcula os bloqueios). */
export const submitEscolaForReview = (institutionId: string, args: {
  draftId: string; expectedRevision: number; checklist?: EscolaChecklistSummary;
}) => rpcReview<EscolaReviewReceipt>(institutionId, {
  action: 'submit', id: args.draftId, expectedRevision: args.expectedRevision,
  ...(args.checklist ? {checklist: args.checklist} : {}),
}, 'Não foi possível enviar para validação.');

/** Valida ou devolve uma avaliação submetida. Devolução exige ao menos um motivo. */
export const decideEscolaReview = (institutionId: string, args: {
  draftId: string; expectedRevision: number; decision: 'validate' | 'return';
  justification: string; reasons?: string[];
}) => rpcReview<EscolaReviewReceipt>(institutionId, {
  action: args.decision, id: args.draftId, expectedRevision: args.expectedRevision,
  justification: args.justification,
  ...(args.decision === 'return' ? {reasons: args.reasons ?? []} : {}),
}, 'Não foi possível registrar a decisão.');
