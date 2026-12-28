/**
 * Avalia 360° Escolar — cliente da RPC do Catálogo BNCC
 * (public.vertice_escola_bncc_catalog). O servidor define usuário, escola e
 * permissões pela sessão (tier escolas + MFA + papel de gestão).
 */
import {supabase} from '@/lib/supabase';
import type {EscolaApiResult} from './draft-api';
import type {
  BnccStage, EscolaBnccCatalogData, EscolaBnccReferenceItem, EscolaBnccSkill,
} from './bncc';
import {buildBnccSavePayload} from './bncc';

const failure = (error: {code?: string; message?: string} | null, fallback: string) =>
  ({code: error?.code || 'PERSISTENCE_ERROR', message: error?.message || fallback});

async function rpcCatalog(institutionId: string, action: string, payload: Record<string, unknown>) {
  const {data, error} = await supabase.rpc('vertice_escola_bncc_catalog', {
    p_institution: institutionId, p_action: action, p_payload: payload,
  });
  if (error) throw Object.assign(new Error(error.message), {code: error.code});
  return data as Record<string, unknown>;
}

function toCatalogData(raw: Record<string, unknown>): EscolaBnccCatalogData {
  const catalog = (raw.catalog ?? null) as EscolaBnccCatalogData['catalog'];
  const skills = Array.isArray(raw.skills) ? (raw.skills as EscolaBnccSkill[]) : [];
  return {
    catalog,
    skills,
    publishedVersion: (raw.publishedVersion as number | null) ?? null,
    referenceCount: Number(raw.referenceCount ?? 0),
    canWrite: raw.canWrite !== false,
  };
}

/** Catálogo vigente da escola (rascunho ou publicado) com as habilidades. */
export async function getEscolaBnccCatalog(institutionId: string): Promise<EscolaApiResult<EscolaBnccCatalogData>> {
  if (!institutionId) return {ok: false, error: {code: 'INVALID_INPUT', message: 'Selecione a escola.'}};
  try {
    return {ok: true, value: toCatalogData(await rpcCatalog(institutionId, 'get', {}))};
  } catch (e) {
    return {ok: false, error: failure(e as {code?: string; message?: string}, 'Não foi possível carregar o Catálogo BNCC.')};
  }
}

/** Salva o rascunho do catálogo (snapshot completo). Devolve o catálogo atualizado. */
export async function saveEscolaBnccCatalog(
  institutionId: string, skills: EscolaBnccSkill[], referenceNote: string, catalogId?: string | null,
): Promise<EscolaApiResult<EscolaBnccCatalogData>> {
  try {
    const raw = await rpcCatalog(institutionId, 'save', buildBnccSavePayload(skills, referenceNote, catalogId) as Record<string, unknown>);
    return {ok: true, value: toCatalogData(raw)};
  } catch (e) {
    return {ok: false, error: failure(e as {code?: string; message?: string}, 'Não foi possível salvar o catálogo.')};
  }
}

/** Publica o rascunho vigente (arquiva o publicado anterior). */
export async function publishEscolaBnccCatalog(
  institutionId: string, catalogId?: string | null,
): Promise<EscolaApiResult<EscolaBnccCatalogData>> {
  try {
    const raw = await rpcCatalog(institutionId, 'publish', catalogId ? {catalogId} : {});
    return {ok: true, value: toCatalogData(raw)};
  } catch (e) {
    return {ok: false, error: failure(e as {code?: string; message?: string}, 'Não foi possível publicar o catálogo.')};
  }
}

/** Busca na referência nacional do produto (bncc_items, kind='habilidade'). */
export async function searchEscolaBnccReference(
  institutionId: string, filters: {stage?: BnccStage | ''; component?: string; query?: string} = {},
): Promise<EscolaApiResult<{total: number; items: EscolaBnccReferenceItem[]}>> {
  try {
    const raw = await rpcCatalog(institutionId, 'reference', {
      ...(filters.stage ? {stage: filters.stage} : {}),
      ...(filters.component?.trim() ? {component: filters.component.trim()} : {}),
      ...(filters.query?.trim() ? {query: filters.query.trim()} : {}),
    });
    return {ok: true, value: {total: Number(raw.total ?? 0), items: Array.isArray(raw.items) ? (raw.items as EscolaBnccReferenceItem[]) : []}};
  } catch (e) {
    return {ok: false, error: failure(e as {code?: string; message?: string}, 'Não foi possível consultar a referência nacional.')};
  }
}

/** Importa itens da referência para o rascunho do catálogo (códigos já presentes são ignorados). */
export async function importEscolaBnccReference(
  institutionId: string, itemIds: string[],
): Promise<EscolaApiResult<EscolaBnccCatalogData & {imported: number; skipped: number}>> {
  try {
    const raw = await rpcCatalog(institutionId, 'import_reference', {itemIds});
    return {ok: true, value: {...toCatalogData(raw), imported: Number(raw.imported ?? 0), skipped: Number(raw.skipped ?? 0)}};
  } catch (e) {
    return {ok: false, error: failure(e as {code?: string; message?: string}, 'Não foi possível importar da referência nacional.')};
  }
}

/**
 * Leitura do Avalia Escolar: habilidades do catálogo PUBLICADO desta escola.
 * Sem catálogo publicado, devolve lista vazia — o editor mantém o código livre.
 */
export async function searchEscolaBnccSkills(
  institutionId: string, filters: {stage?: BnccStage | null; component?: string; query?: string} = {},
): Promise<EscolaBnccSkill[]> {
  if (!institutionId) return [];
  try {
    const {data, error} = await supabase.rpc('vertice_escola_bncc_catalog', {
      p_institution: institutionId, p_action: 'search',
      p_payload: {
        ...(filters.stage ? {stage: filters.stage} : {}),
        ...(filters.component?.trim() ? {component: filters.component.trim()} : {}),
        ...(filters.query?.trim() ? {query: filters.query.trim()} : {}),
        limit: 200,
      },
    });
    if (error || !Array.isArray(data)) return [];
    return data as EscolaBnccSkill[];
  } catch { return []; }
}
