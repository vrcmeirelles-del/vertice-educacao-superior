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

// ---------------------------------------------------------------- acolhida dos alunos efetivados
// Chave de escopo "vertice_alunos" (diferente da de indicadores). O navegador só vê situação e contagens, nunca a chave
// nem dados pessoais; a leitura e os envios acontecem na função de borda vertice-m360-alunos.
export type PendenciaAluno = { m360_id: number; reason: string; updated_at: string };
export type StatusAlunosM360 = {
  configured: boolean; project: string | null; key_prefix: string | null; configured_at: string | null;
  enabled: boolean; welcome_email: boolean; fato_ordem_invite: boolean; read_cursor: number | null; running: boolean;
  last_run_at: string | null; last_run_status: 'ok' | 'parcial' | 'erro' | null; last_run_message: string | null;
  can_configure: boolean;
  totals: { ativos: number; pendentes: number; cancelados: number; removidos: number; boas_vindas: number; convites_fo: number };
  pending: PendenciaAluno[];
};
export type SyncAlunos = { status: 'ok' | 'parcial'; message: string; counts: Record<string, number> };

export const MOTIVO_PENDENCIA: Record<string, string> = {
  curso_sem_codigo: 'Curso sem código da Vértice no Matrícula 360°',
  curso_nao_encontrado: 'Código do curso não existe na Vértice',
  curso_repetido: 'Código do curso repetido na Vértice',
  dados_incompletos: 'Dados incompletos no Matrícula 360° (nome, e-mail, CPF ou matrícula)',
  matricula_em_uso: 'Número de matrícula já usado por outro aluno na Vértice',
  nao_efetivada: 'Matrícula não efetivada no momento da leitura',
  exclusao_bloqueada: 'Exclusão pedida, mas o aluno tem registros acadêmicos na Vértice',
};

const RPC_ERRORS: Record<string, string> = {
  invalid_endpoint: 'Endereço inválido: use https://<projeto>.supabase.co.',
  invalid_publishable_key: 'Use a chave publicável (sb_publishable_…). Nunca a chave secreta.',
  invalid_integration_key: 'A chave de integração começa com m360_ e tem 64 caracteres depois do prefixo.',
  not_authorized: 'Ação reservada (Master para o vínculo; Gestor ou Master para as opções), com segundo fator.',
  not_configured: 'Faça primeiro o vínculo com a chave "vertice_alunos".',
};
const rpcError = (error: { message?: string }, fallback: string) => new Error(RPC_ERRORS[error.message ?? ''] ?? fallback);

export async function statusAlunosM360(institutionId: string): Promise<StatusAlunosM360> {
  const { data, error } = await supabase.rpc('vertice_m360_alunos_status', { target: institutionId });
  if (error) throw error;
  return data as StatusAlunosM360;
}

export async function vincularAlunosM360(institutionId: string, endpoint: string, publishable: string, key: string): Promise<StatusAlunosM360> {
  const { data, error } = await supabase.rpc('vertice_m360_alunos_configure', { target: institutionId, p_endpoint: endpoint, p_publishable: publishable, p_key: key });
  if (error) throw rpcError(error, 'Não foi possível salvar o vínculo.');
  return data as StatusAlunosM360;
}

export async function opcoesAlunosM360(institutionId: string, o: { enabled?: boolean; welcome_email?: boolean; fato_ordem_invite?: boolean }): Promise<StatusAlunosM360> {
  const { data, error } = await supabase.rpc('vertice_m360_alunos_options', { target: institutionId,
    p_enabled: o.enabled ?? null, p_welcome_email: o.welcome_email ?? null, p_fato_ordem_invite: o.fato_ordem_invite ?? null });
  if (error) throw rpcError(error, 'Não foi possível salvar as opções.');
  return data as StatusAlunosM360;
}

export async function reprocessarAlunosM360(institutionId: string): Promise<StatusAlunosM360> {
  const { data, error } = await supabase.rpc('vertice_m360_alunos_reprocess', { target: institutionId });
  if (error) throw rpcError(error, 'Não foi possível marcar o reprocessamento.');
  return data as StatusAlunosM360;
}

export async function desvincularAlunosM360(institutionId: string): Promise<void> {
  const { error } = await supabase.rpc('vertice_m360_alunos_disconnect', { target: institutionId });
  if (error) throw new Error('Não foi possível desvincular.');
}

export async function sincronizarAlunosM360(institutionId: string): Promise<SyncAlunos> {
  const { data, error } = await supabase.functions.invoke('vertice-m360-alunos', { body: { institutionId } });
  if (error) {
    let message = 'Não foi possível ler os alunos do Matrícula 360° agora.';
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) message = body.error; } catch { /* mantém a mensagem padrão */ }
    throw new Error(message);
  }
  return data as SyncAlunos;
}
