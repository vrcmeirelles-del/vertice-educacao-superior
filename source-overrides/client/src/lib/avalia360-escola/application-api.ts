/**
 * Avalia 360° Escolar — aplicações por turma e cadernos emitidos com QR.
 * RPCs vertice_avalia_escola_application e vertice_avalia_escola_papers.
 * A aplicação congela a versão VALIDADA do caderno; respostas e notas são
 * calculadas no servidor a partir do mapa de versões — o navegador nunca
 * informa acerto, erro ou nota de objetiva. O token do QR só é devolvido
 * na emissão; o banco guarda o hash.
 */
import {supabase} from '@/lib/supabase';
import type {VariantMap} from '../avalia360/answer-entry';

export interface EscolaApplicationSummary {
  id: string; draftId: string; revision: number; title: string; segmentId: string; discipline: string;
  classId: string; classLabel: string; appliedOn: string; variantCount: number;
  status: 'open' | 'closed'; sheets: number;
}
export interface EscolaItemScore {
  q: string; n: number; kind: 'objetiva' | 'discursiva'; mark: string | null;
  outcome: 'correct' | 'wrong' | 'blank' | 'multiple' | 'scored' | 'pending';
  score: number | null; max: number;
}
export interface EscolaSheetResult {
  id: string; label: string; registration: string | null; variant: string;
  total: number; max: number; updatedAt: string; items: EscolaItemScore[] | null;
}
export interface EscolaApplicationDetail {
  id: string; draftId: string; revision: number; title: string; segmentId: string; discipline: string;
  classId: string; classLabel: string; appliedOn: string; variantCount: number; variantMap: VariantMap;
  status: 'open' | 'closed';
  questions: Array<{id: string; kind: 'objetiva' | 'discursiva'; points: number; statement: string}>;
  sheets: EscolaSheetResult[];
}
export interface EscolaSheetInput {
  label: string; registration?: string; variant: string;
  objective: Record<string, string>; discursive: Record<string, number>;
}
export interface EscolaIssuedPaper {
  paperId: string; applicationId: string; shortCode: string; variant: string;
  label: string; registration: string | null; status: 'issued' | 'voided'; issuedAt: string;
  sheetId: string | null;
  sheet: {total: number; max: number; updatedAt: string; items: EscolaItemScore[] | null} | null;
  applicationStatus?: 'open' | 'closed';
}
export interface EscolaIssuedPaperWithToken extends EscolaIssuedPaper { token: string; qr: string; }

async function callApp<T>(institutionId: string, action: string, payload: Record<string, unknown>): Promise<T> {
  const {data, error} = await supabase.rpc('vertice_avalia_escola_application', {
    p_institution: institutionId, p_action: action, p_payload: payload,
  });
  if (error) throw Object.assign(new Error(error.message || 'Operação recusada.'), {code: error.code || 'APPLICATION_FAILED'});
  return data as T;
}
async function callPapers<T>(institutionId: string, action: string, payload: Record<string, unknown>): Promise<T> {
  const {data, error} = await supabase.rpc('vertice_avalia_escola_papers', {
    p_institution: institutionId, p_action: action, p_payload: payload,
  });
  if (error) throw Object.assign(new Error(error.message || 'Operação recusada.'), {code: error.code || 'PAPERS_FAILED'});
  return data as T;
}

export const createEscolaApplication = (institutionId: string, args: {
  draftId: string; expectedRevision: number; classId: string; appliedOn: string;
  variantCount: number; variantMap: VariantMap;
}) => callApp<{id: string; status: 'open'}>(institutionId, 'create', {...args});

export const listEscolaApplications = (institutionId: string, draftId?: string) =>
  callApp<EscolaApplicationSummary[]>(institutionId, 'list', {...(draftId ? {draftId} : {})});

export const getEscolaApplication = (institutionId: string, id: string) =>
  callApp<EscolaApplicationDetail>(institutionId, 'get', {id});

export const saveEscolaSheets = (institutionId: string, id: string, sheets: EscolaSheetInput[]) =>
  callApp<{saved: number}>(institutionId, 'save_sheets', {id, sheets});

export const deleteEscolaSheet = (institutionId: string, id: string, sheetId: string) =>
  callApp<{deleted: number}>(institutionId, 'delete_sheet', {id, sheetId});

export const closeEscolaApplication = (institutionId: string, id: string) =>
  callApp<{id: string; status: 'closed'}>(institutionId, 'close', {id});

export const issueEscolaPapers = (institutionId: string, applicationId: string,
  papers: Array<{label: string; registration?: string; variant: string}>) =>
  callPapers<EscolaIssuedPaperWithToken[]>(institutionId, 'issue', {applicationId, papers});

export const listEscolaPapers = (institutionId: string, applicationId: string, includeVoided = false) =>
  callPapers<EscolaIssuedPaper[]>(institutionId, 'list', {applicationId, ...(includeVoided ? {includeVoided: true} : {})});

export const scanEscolaPaper = (institutionId: string, code: string, applicationId?: string) =>
  callPapers<EscolaIssuedPaper>(institutionId, 'scan', {code, ...(applicationId ? {applicationId} : {})});

export const saveEscolaPaperAnswers = (institutionId: string, paperId: string,
  objective: Record<string, string>, discursive: Record<string, number>) =>
  callPapers<EscolaIssuedPaper>(institutionId, 'save', {paperId, objective, discursive});

export const voidEscolaPaper = (institutionId: string, paperId: string) =>
  callPapers<EscolaIssuedPaper>(institutionId, 'void', {paperId});
