/**
 * Avalia 360° Escolar — cliente de upload privado por ticket assinado.
 * Espelha o fluxo do superior (prepare/confirm/read) no serviço
 * vertice-avalia-escola-media e no bucket avalia360-escola-private:
 * o servidor autoriza escola/etapa/gestão, gera o caminho e confirma o
 * SHA-256 contra os bytes armazenados. Nunca confiar em metadado do cliente.
 */
import {supabase} from '@/lib/supabase';
import {inspectLocalImage} from '../avalia360/image-inspection';
import type {UploadedImageReceipt} from '../avalia360/private-image-upload';

export type {UploadedImageReceipt};
const BUCKET = 'avalia360-escola-private';
export type EscolaUploadContext = {
  institutionId: string; segmentId: string; disciplineId: string; questionId: string;
};
type MediaResponse = {path?: string; token?: string; imageId?: string; sha256?: string; mime?: string; sizeBytes?: number};
function assertResponse(v: unknown): MediaResponse {
  if (!v || typeof v !== 'object') throw new Error('INVALID_MEDIA_RESPONSE');
  return v as MediaResponse;
}
export async function uploadEscolaQuestionImage(file: File, ctx: EscolaUploadContext): Promise<UploadedImageReceipt> {
  if (!ctx.institutionId || !ctx.segmentId || !ctx.disciplineId || !ctx.questionId)
    throw new Error('INVALID_UPLOAD_SCOPE');
  const inspection = await inspectLocalImage(file);
  const claim = {...ctx, sha256: inspection.sha256, mime: inspection.mime, sizeBytes: inspection.sizeBytes};
  const prepared = await supabase.functions.invoke('vertice-avalia-escola-media', {
    body: {action: 'prepare', ...claim},
  });
  if (prepared.error) throw new Error('UPLOAD_PREPARATION_FAILED');
  const ticket = assertResponse(prepared.data);
  if (!ticket.path || !ticket.token || !ticket.imageId ||
      !ticket.path.startsWith(ctx.institutionId + '/' + ctx.segmentId + '/'))
    throw new Error('INVALID_UPLOAD_TICKET');
  const {error: uploadError} = await supabase.storage.from(BUCKET)
    .uploadToSignedUrl(ticket.path, ticket.token, file, {contentType: inspection.mime, upsert: false});
  if (uploadError) throw new Error('UPLOAD_STORAGE_FAILED');
  const confirmed = await supabase.functions.invoke('vertice-avalia-escola-media', {
    body: {action: 'confirm', ...claim, path: ticket.path, imageId: ticket.imageId},
  });
  if (confirmed.error) throw new Error('UPLOAD_CONFIRMATION_FAILED');
  const data = assertResponse(confirmed.data);
  if (data.imageId !== ticket.imageId || data.path !== ticket.path ||
      data.sha256 !== inspection.sha256 || data.mime !== inspection.mime ||
      data.sizeBytes !== inspection.sizeBytes) throw new Error('UPLOAD_INTEGRITY_MISMATCH');
  return {imageId: data.imageId, path: data.path, sha256: data.sha256,
    mime: data.mime, sizeBytes: data.sizeBytes};
}

export type EscolaRestoredImage = {file: File; receipt: UploadedImageReceipt; questionId: string};
type ReadRow = {questionId?: unknown; imageId?: unknown; path?: unknown; sha256?: unknown; mime?: unknown; sizeBytes?: unknown; url?: unknown};
/**
 * Recupera as imagens de um caderno salvo para reabrir em edição.
 * URLs curtas emitidas pelo servidor; cada arquivo é conferido localmente
 * (SHA-256, assinatura e tamanho) antes de ser aceito.
 */
export async function downloadEscolaDraftImages(
  ctx: {institutionId: string; segmentId: string; disciplineId: string; draftId: string},
  fetcher: typeof fetch = fetch,
): Promise<Map<string, EscolaRestoredImage>> {
  const res = await supabase.functions.invoke('vertice-avalia-escola-media', {body: {action: 'read', ...ctx}});
  if (res.error) throw new Error('IMAGE_READ_FAILED');
  const rows = (res.data as {images?: unknown})?.images;
  if (!Array.isArray(rows)) throw new Error('INVALID_MEDIA_RESPONSE');
  const out = new Map<string, EscolaRestoredImage>();
  for (const raw of rows as ReadRow[]) {
    if (typeof raw.imageId !== 'string' || typeof raw.path !== 'string' || typeof raw.sha256 !== 'string' ||
        typeof raw.mime !== 'string' || typeof raw.sizeBytes !== 'number' || typeof raw.url !== 'string' || typeof raw.questionId !== 'string' ||
        !raw.path.startsWith(ctx.institutionId + '/' + ctx.segmentId + '/'))
      throw new Error('INVALID_MEDIA_RESPONSE');
    const response = await fetcher(raw.url);
    if (!response.ok) throw new Error('IMAGE_DOWNLOAD_FAILED');
    const blob = await response.blob();
    const file = new File([blob], raw.path.split('/').pop() || raw.imageId, {type: raw.mime});
    const inspection = await inspectLocalImage(file);
    if (inspection.sha256 !== raw.sha256 || inspection.sizeBytes !== raw.sizeBytes || inspection.mime !== raw.mime)
      throw new Error('UPLOAD_INTEGRITY_MISMATCH');
    out.set(raw.imageId, {file, questionId: raw.questionId,
      receipt: {imageId: raw.imageId, path: raw.path, sha256: raw.sha256, mime: raw.mime, sizeBytes: raw.sizeBytes}});
  }
  return out;
}

/** Recibos de mídia são capacidades de escopo curto: não reutilizar fora da escola/etapa/disciplina/questão. */
export interface ScopedEscolaReceipt { receipt: UploadedImageReceipt; file: File; scopeKey: string; }
export const escolaReceiptScopeKey = (context: EscolaUploadContext): string =>
  JSON.stringify([context.institutionId, context.segmentId, context.disciplineId, context.questionId]);
export function reusableEscolaReceipt(
  stored: ScopedEscolaReceipt | undefined, file: File, context: EscolaUploadContext,
): UploadedImageReceipt | null {
  if (!stored || stored.file !== file || stored.scopeKey !== escolaReceiptScopeKey(context)) return null;
  const prefix = context.institutionId + '/' + context.segmentId + '/';
  if (!stored.receipt.path.startsWith(prefix)) return null;
  return stored.receipt;
}
