/** RPC somente leitura vertice_ghost_evidence (migração 20261224090000).
 * Sem a migração, lança e a tela mantém a análise parcial. */
import { supabase } from '@/lib/supabase';
import type { GhostEvidence } from '@/lib/historicos-fantasmas-evidencia';

export async function getGhostEvidence(institutionId: string): Promise<GhostEvidence> {
  const { data, error } = await supabase.rpc('vertice_ghost_evidence', { p_institution: institutionId });
  if (error) throw new Error(error.message || 'Evidência de frequência indisponível.');
  return data as GhostEvidence;
}
