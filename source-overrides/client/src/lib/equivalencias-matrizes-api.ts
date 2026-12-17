/**
 * Matrizes e Integralização 360° — etapa 3a: acesso à RPC
 * vertice_curricular_equivalences. Tabelas em vertice_private; a função valida
 * MFA, papel, escopo de curso dos dois lados e as regras de publicação.
 */
import { supabase } from '@/lib/supabase';
import type { EqOutcome, EqPolicy } from '@/lib/equivalencias-matrizes';

export type EquivalencePurpose = 'migracao' | 'aproveitamento' | 'alinhamento';
export type EquivalenceSetStatus = 'draft' | 'published' | 'archived';
export type EquivalenceItemState = 'candidata' | 'homologada' | 'indeferida' | 'revogada';

export interface EquivalenceSetSummary {
  id: string;
  purpose: EquivalencePurpose;
  status: EquivalenceSetStatus;
  version: number;
  policy: Partial<EqPolicy>;
  publishedAt: string | null;
  updatedAt: string;
  sourceMatrixId: string;
  targetMatrixId: string;
  sourceLabel: string;
  sourceStatus: string;
  sourceCourseName: string;
  targetLabel: string;
  targetStatus: string;
  targetCourseName: string;
  itemCounts: Partial<Record<EquivalenceItemState, number>>;
}

export interface EquivalenceItemSource {
  sourceComponentId: string | null;
  code: string;
  name: string;
  nameNorm: string;
  hoursTotal: number;
  period: number | null;
  kind: string | null;
  role: 'principal' | 'complementar';
}

export interface EquivalenceItem {
  id: string;
  targetComponentId: string | null;
  targetCode: string | null;
  targetGroupKind: string | null;
  outcome: EqOutcome;
  hoursRecognized: number | null;
  complementHours: number | null;
  complementDescription: string | null;
  state: EquivalenceItemState;
  fundamento: string | null;
  evidenciaRef: string | null;
  conflictNote: string | null;
  autoRule: string | null;
  matchKind: string | null;
  confidence: number | null;
  decidedAt: string | null;
  supersedesItemId: string | null;
  sources: EquivalenceItemSource[];
}

export interface EquivalenceSetDetail {
  canWrite: boolean;
  set: {
    id: string;
    purpose: EquivalencePurpose;
    status: EquivalenceSetStatus;
    version: number;
    policy: Partial<EqPolicy>;
    publishedAt: string | null;
    updatedAt: string;
    sourceMatrixId: string;
    targetMatrixId: string;
    sourceStatus: string;
    targetStatus: string;
  };
  items: EquivalenceItem[];
  aliases: { nameNormOrigem: string; targetCode: string }[];
}

export interface EquivalenceItemInput {
  targetComponentId?: string;
  targetGroupKind?: string;
  outcome: EqOutcome;
  hoursRecognized?: number;
  complementHours?: number;
  complementDescription?: string;
  state: 'candidata' | 'homologada' | 'indeferida';
  fundamento?: string;
  evidenciaRef?: string;
  conflictNote?: string;
  autoRule?: string;
  matchKind?: string;
  confidence?: number;
  sources: { sourceComponentId: string; role?: 'principal' | 'complementar' }[];
}

async function call<T>(institutionId: string, action: string, payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc('vertice_curricular_equivalences', {
    p_institution: institutionId,
    p_action: action,
    p_payload: payload,
  });
  if (error) throw new Error(error.message || 'Operação recusada pelo servidor.');
  return data as T;
}

export async function listEquivalenceSets(institutionId: string) {
  return call<{ canWrite: boolean; sets: EquivalenceSetSummary[] }>(institutionId, 'list_sets', {});
}

export async function getEquivalenceSet(institutionId: string, setId: string) {
  return call<EquivalenceSetDetail>(institutionId, 'get_set', { setId });
}

export async function saveEquivalenceSet(
  institutionId: string,
  input: {
    setId?: string;
    sourceMatrixId: string;
    targetMatrixId: string;
    purpose: EquivalencePurpose;
    policy: EqPolicy;
    items: EquivalenceItemInput[];
  },
) {
  return call<{ setId: string; status: EquivalenceSetStatus; version: number; homologatedCount: number }>(
    institutionId, 'save_set', { ...input });
}

export async function publishEquivalenceSet(institutionId: string, setId: string) {
  return call<{ setId: string; status: EquivalenceSetStatus; version: number; homologatedCount: number }>(
    institutionId, 'publish_set', { setId });
}

export async function archiveEquivalenceSet(institutionId: string, setId: string) {
  return call<{ setId: string; status: EquivalenceSetStatus; version: number }>(
    institutionId, 'archive_set', { setId });
}

export async function newEquivalenceSetVersion(institutionId: string, setId: string) {
  return call<{ setId: string; status: EquivalenceSetStatus; version: number }>(
    institutionId, 'new_version', { setId });
}
