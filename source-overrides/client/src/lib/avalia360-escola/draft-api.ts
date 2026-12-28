/**
 * Avalia 360° Escolar — cliente das RPCs de cadernos (vertice_avalia_escola_*).
 * O servidor define usuário, escola, etapa e permissões pela sessão (MFA e
 * papel de gestão). Dados contendo arquivos File NÃO são serializados em JSON.
 */
import {supabase} from '@/lib/supabase';
import {sanitizeEscolaQuestion, type EscolaDraftStatus, type EscolaPurpose, type EscolaQuestion, type EscolaUploadedImages, type TermPeriod} from './question';

export interface EscolaDraftReceipt { id: string; revision: number; status: EscolaDraftStatus; }
export interface EscolaApiFailure { code: string; message: string; }
export type EscolaApiResult<T> = {ok: true; value: T} | {ok: false; error: EscolaApiFailure};

export interface EscolaDraftMeta {
  title: string; schoolYear: number; termPeriod: TermPeriod; purpose: EscolaPurpose;
  teacherName?: string; instructions?: string;
}
export interface EscolaDraftSummary {
  id: string; revision: number; status: EscolaDraftStatus; title: string;
  segmentId: string; discipline: string; schoolYear: number; termPeriod: TermPeriod;
  purpose: EscolaPurpose; questionCount: number; createdBy: string; mine: boolean; updatedAt: string;
}
export interface EscolaDraftFilters {
  segmentId?: string; discipline?: string; status?: EscolaDraftStatus;
  schoolYear?: number; termPeriod?: TermPeriod; mineOnly?: boolean;
}
export interface StoredEscolaDraft {
  id: string; revision: number; status: EscolaDraftStatus;
  snapshot: {questions: Array<Record<string, unknown>>; meta?: EscolaDraftMeta & Record<string, unknown>};
}

const failure = (error: {code?: string; message?: string} | null, fallback: string): EscolaApiFailure =>
  ({code: error?.code || 'PERSISTENCE_ERROR', message: error?.message || fallback});

async function rpcDraft(institutionId: string, segmentId: string, discipline: string, action: string, payload: Record<string, unknown>) {
  const {data, error} = await supabase.rpc('vertice_avalia_escola_draft', {
    p_institution: institutionId, p_segment: segmentId, p_discipline: discipline, p_action: action, p_payload: payload,
  });
  if (error) throw Object.assign(new Error(error.message), {code: error.code});
  return data as Record<string, unknown>;
}

/** Lista os cadernos da escola com filtros (etapa, disciplina, situação, ano, período, autoria). */
export async function listEscolaDrafts(institutionId: string, filters: EscolaDraftFilters = {}): Promise<EscolaApiResult<EscolaDraftSummary[]>> {
  if (!institutionId) return {ok: false, error: {code: 'INVALID_INPUT', message: 'Selecione a escola.'}};
  try {
    const {data, error} = await supabase.rpc('vertice_avalia_escola_drafts_list', {
      p_institution: institutionId,
      p_payload: {
        ...(filters.segmentId ? {segmentId: filters.segmentId} : {}),
        ...(filters.discipline?.trim() ? {discipline: filters.discipline.trim()} : {}),
        ...(filters.status ? {status: filters.status} : {}),
        ...(filters.schoolYear ? {schoolYear: filters.schoolYear} : {}),
        ...(filters.termPeriod ? {termPeriod: filters.termPeriod} : {}),
        ...(filters.mineOnly ? {mineOnly: true} : {}),
      },
    });
    if (error) return {ok: false, error: failure(error, 'Não foi possível listar as avaliações.')};
    if (!Array.isArray(data)) return {ok: false, error: {code: 'INVALID_RECEIPT', message: 'Lista não confirmada pelo servidor.'}};
    return {ok: true, value: data as EscolaDraftSummary[]};
  } catch (e) {
    return {ok: false, error: {code: 'NETWORK_ERROR', message: e instanceof Error ? e.message : 'Falha de rede.'}};
  }
}

export interface EscolaDraftSaveInput {
  institutionId: string; segmentId: string; discipline: string;
  draftId?: string; expectedRevision?: number;
  questions: EscolaQuestion[]; uploadedImages?: EscolaUploadedImages; meta: EscolaDraftMeta;
}
export async function saveEscolaDraft(input: EscolaDraftSaveInput): Promise<EscolaApiResult<EscolaDraftReceipt>> {
  if (!input.institutionId || !input.segmentId || !input.discipline.trim() || !input.questions.length)
    return {ok: false, error: {code: 'INVALID_INPUT', message: 'Identificação de etapa, disciplina e questões obrigatória.'}};
  if (input.questions.some(q => q.images.length !== (input.uploadedImages?.[q.id]?.length || 0)))
    return {ok: false, error: {code: 'IMAGE_UPLOAD_REQUIRED', message: 'Conclua o upload privado das imagens antes de salvar o caderno.'}};
  if (input.expectedRevision !== undefined && (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1))
    return {ok: false, error: {code: 'INVALID_REVISION', message: 'Versão do caderno inválida.'}};
  try {
    const data = await rpcDraft(input.institutionId, input.segmentId, input.discipline, input.draftId ? 'update' : 'create', {
      ...(input.draftId ? {id: input.draftId} : {}),
      ...(input.expectedRevision ? {expectedRevision: input.expectedRevision} : {}),
      meta: input.meta,
      questions: input.questions.map(q => sanitizeEscolaQuestion(q, input.uploadedImages)),
    });
    if (!data || typeof data.id !== 'string' || typeof data.revision !== 'number')
      return {ok: false, error: {code: 'INVALID_RECEIPT', message: 'Servidor não confirmou o salvamento.'}};
    return {ok: true, value: data as unknown as EscolaDraftReceipt};
  } catch (e) {
    const err = e as {code?: string; message?: string};
    return {ok: false, error: failure(err, 'Não foi possível salvar o caderno.')};
  }
}

export async function loadEscolaDraft(args: {
  institutionId: string; segmentId: string; discipline: string; draftId: string;
}): Promise<EscolaApiResult<StoredEscolaDraft>> {
  if (!args.institutionId || !args.segmentId || !args.discipline.trim() || !args.draftId)
    return {ok: false, error: {code: 'INVALID_INPUT', message: 'Dados da consulta incompletos.'}};
  try {
    const data = await rpcDraft(args.institutionId, args.segmentId, args.discipline, 'get', {id: args.draftId});
    if (!data || typeof data.id !== 'string' || typeof data.revision !== 'number' || !data.snapshot
        || !Array.isArray((data.snapshot as StoredEscolaDraft['snapshot']).questions))
      return {ok: false, error: {code: 'INVALID_SNAPSHOT', message: 'Caderno não confirmado pelo servidor.'}};
    return {ok: true, value: data as unknown as StoredEscolaDraft};
  } catch (e) {
    const err = e as {code?: string; message?: string};
    return {ok: false, error: failure(err, 'Não foi possível abrir o caderno.')};
  }
}

export async function duplicateEscolaDraft(args: {
  institutionId: string; segmentId: string; discipline: string; draftId: string;
}): Promise<EscolaApiResult<EscolaDraftReceipt>> {
  try {
    const data = await rpcDraft(args.institutionId, args.segmentId, args.discipline, 'duplicate', {id: args.draftId});
    if (!data || typeof data.id !== 'string') return {ok: false, error: {code: 'INVALID_RECEIPT', message: 'Servidor não confirmou a duplicação.'}};
    return {ok: true, value: data as unknown as EscolaDraftReceipt};
  } catch (e) {
    const err = e as {code?: string; message?: string};
    return {ok: false, error: failure(err, 'Não foi possível duplicar a avaliação.')};
  }
}

export async function deleteEscolaDraft(args: {
  institutionId: string; segmentId: string; discipline: string; draftId: string;
}): Promise<EscolaApiResult<{id: string; deleted: true}>> {
  try {
    const data = await rpcDraft(args.institutionId, args.segmentId, args.discipline, 'delete', {id: args.draftId});
    if (!data || data.deleted !== true) return {ok: false, error: {code: 'INVALID_RECEIPT', message: 'Servidor não confirmou a exclusão.'}};
    return {ok: true, value: data as {id: string; deleted: true}};
  } catch (e) {
    const err = e as {code?: string; message?: string};
    return {ok: false, error: failure(err, 'Não foi possível excluir a avaliação.')};
  }
}
