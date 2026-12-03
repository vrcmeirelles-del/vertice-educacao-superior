// Matrícula 360° → Vértice: leitura dos indicadores agregados (contrato m360.indicadores.v1).
// O navegador nunca recebe a chave de integração: o vínculo fica no cofre, e a leitura passa pela função de borda.
import { supabase } from '@/lib/supabase';

export type Nps = { respostas: number; nps: number | null; suprimido: boolean };
export type CursoM360 = {
  curso_id: number; curso: string; turno: string; modalidade: string; campus: string;
  leads: number; inscritos: number; matriculas: number; ingressantes: number; perdidos: number;
  meta: number | null; atingimento_meta: number | null; conversao: number | null; nps: Nps;
};
export type CoorteM360 = {
  coorte: string;
  totais: { leads: number; inscritos: number; matriculas: number; ingressantes: number; perdidos: number; cancelados: number; meta: number | null; conversao: number | null; nps: Nps };
  custos: { investimento_centavos: number | null; custo_por_lead_centavos: number | null; custo_por_matricula_centavos: number | null };
  cursos: CursoM360[];
};
export type IndicadoresM360 = { contrato: 'm360.indicadores.v1'; instituicao: string; gerado_em: string; coortes: CoorteM360[] };
export type Snapshot = { id: string; fetched_at: string; payload: IndicadoresM360; cached?: boolean };
export type StatusM360 = { configured: boolean; project: string | null; key_prefix: string | null; configured_at: string | null; can_configure: boolean; last_fetched_at: string | null };

export const pct = (v: number | null | undefined) => (v === null || v === undefined ? 'N/D' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
export const reais = (centavos: number | null | undefined) =>
  centavos === null || centavos === undefined ? 'N/D' : (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const int = (v: number | null | undefined) => (v === null || v === undefined ? 'N/D' : v.toLocaleString('pt-BR'));
export const npsTexto = (n: Nps) => (n.nps === null ? (n.respostas < 5 ? `N/D (${n.respostas} resp.)` : 'N/D') : `${n.nps} (${n.respostas} resp.)`);
// Atingimento da meta da coorte: ingressantes ÷ meta somada dos cursos.
export const atingimento = (c: CoorteM360) => (c.totais.meta ? c.totais.ingressantes / c.totais.meta : null);
export const coorteAtual = (s: IndicadoresM360 | null | undefined) => s?.coortes?.[0] ?? null;

export async function statusM360(institutionId: string): Promise<StatusM360> {
  const { data, error } = await supabase.rpc('vertice_m360_status', { target: institutionId });
  if (error) throw error;
  return data as StatusM360;
}

export async function ultimoSnapshot(institutionId: string): Promise<Snapshot | null> {
  const { data, error } = await supabase.from('vertice_m360_snapshots').select('id,fetched_at,payload')
    .eq('institution_id', institutionId).order('fetched_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return (data as Snapshot | null) ?? null;
}

export async function atualizarM360(institutionId: string): Promise<Snapshot> {
  const { data, error } = await supabase.functions.invoke('vertice-m360-indicadores', { body: { institutionId } });
  if (error) {
    let message = 'Não foi possível ler o Matrícula 360° agora.';
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) message = body.error; } catch { /* mantém a mensagem padrão */ }
    throw new Error(message);
  }
  return data as Snapshot;
}

export async function vincularM360(institutionId: string, endpoint: string, publishable: string, key: string): Promise<StatusM360> {
  const { data, error } = await supabase.rpc('vertice_m360_configure', { target: institutionId, p_endpoint: endpoint, p_publishable: publishable, p_key: key });
  if (error) {
    const map: Record<string, string> = {
      invalid_endpoint: 'Endereço inválido: use https://<projeto>.supabase.co.',
      invalid_publishable_key: 'Use a chave publicável (sb_publishable_…). Nunca a chave secreta.',
      invalid_integration_key: 'A chave de integração começa com m360_ e tem 64 caracteres depois do prefixo.',
      not_authorized: 'Só o Master, com segundo fator, vincula a instituição.',
    };
    throw new Error(map[error.message] ?? 'Não foi possível salvar o vínculo.');
  }
  return data as StatusM360;
}

export async function desvincularM360(institutionId: string): Promise<void> {
  const { error } = await supabase.rpc('vertice_m360_disconnect', { target: institutionId });
  if (error) throw new Error('Não foi possível desvincular.');
}
