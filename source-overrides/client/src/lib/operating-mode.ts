// Modo de operação e sistema de origem por instituição (migração 20270101160000).
// Sapiens é o módulo interno de inteligência e cruza os dados em qualquer modo; não é sistema de origem.
export type OperatingMode = 'apoio' | 'oficial';
export type SourceSystem = 'eorbit' | 'outro';
export type OperatingModeHistory = {
  operatingMode: OperatingMode; sourceSystem: SourceSystem | null; sourceSystemLabel: string | null;
  previousMode: OperatingMode | null; previousSourceSystem: SourceSystem | null; note: string; changedAt: string;
};
export type OperatingModeState = {
  institutionId: string; operatingMode: OperatingMode; sourceSystem: SourceSystem | null; sourceSystemLabel: string | null;
  decided: boolean; updatedAt: string | null; canEdit: boolean;
  evidence: { eorbitMapped: boolean; eorbitTranscripts: number };
  history: OperatingModeHistory[];
};
export const MODE_LABEL: Record<OperatingMode, string> = {
  apoio: 'Apoio: dados acadêmicos vêm do sistema da IES',
  oficial: 'Oficial: a Vértice é o sistema acadêmico da IES',
};
export const MODE_SHORT: Record<OperatingMode, string> = { apoio: 'Apoio', oficial: 'Oficial' };

export function sourceLabel(source: SourceSystem | null, label: string | null): string {
  if (source === 'eorbit') return 'e-ORBIT';
  if (source === 'outro') return label?.trim() || 'Outro sistema';
  return 'Não informado';
}

/** Sinal observado no banco, sem decidir pela IES: só sugere conferir a origem quando há dados do e-ORBIT. */
export function evidenceHint(s: Pick<OperatingModeState, 'sourceSystem' | 'evidence'>): string | null {
  const { eorbitMapped, eorbitTranscripts } = s.evidence;
  if (!eorbitMapped && eorbitTranscripts === 0) return null;
  const parts = [eorbitMapped ? 'vínculo com o e-ORBIT' : '', eorbitTranscripts > 0 ? `${eorbitTranscripts.toLocaleString('pt-BR')} histórico(s) importado(s) do e-ORBIT` : ''].filter(Boolean);
  if (s.sourceSystem === 'eorbit') return `Confere com ${parts.join(' e ')}.`;
  return `Há ${parts.join(' e ')}. Confira se o sistema de origem está correto.`;
}

export type OperatingModeDraft = { mode: OperatingMode; source: SourceSystem | ''; label: string; note: string };

/** Mesmas regras da função do banco, para avisar antes de enviar. */
export function validateDraft(d: OperatingModeDraft): string | null {
  if (d.source === 'outro' && (d.label.trim().length < 2 || d.label.trim().length > 80)) return 'Informe o nome do sistema de origem (2 a 80 caracteres).';
  if (d.mode === 'apoio' && !d.source) return 'No modo apoio, informe o sistema acadêmico de origem.';
  const n = d.note.trim().length;
  if (n < 10 || n > 500) return 'Registre a justificativa da decisão (10 a 500 caracteres).';
  return null;
}
