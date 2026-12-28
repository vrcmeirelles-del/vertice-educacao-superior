/**
 * Avalia 360° Escolar — validação pedagógica (funções puras).
 * Motivos de devolução e resumo do checklist exibidos no painel de validação;
 * a decisão em si é da RPC vertice_avalia_escola_review, que confere papel,
 * segregação autor/validador e bloqueios no servidor.
 */
import type {ChecklistResult} from '../avalia360/item-checklist';

export type EscolaReturnReason =
  | 'enunciado' | 'alternativas' | 'gabarito' | 'rubrica' | 'alinhamento_curricular'
  | 'nivel_dificuldade' | 'acessibilidade' | 'direitos_imagem' | 'outro';

export const ESCOLA_RETURN_REASONS: Array<{code: EscolaReturnReason; label: string}> = [
  {code: 'enunciado', label: 'Enunciado'},
  {code: 'alternativas', label: 'Alternativas'},
  {code: 'gabarito', label: 'Gabarito'},
  {code: 'rubrica', label: 'Rubrica da discursiva'},
  {code: 'alinhamento_curricular', label: 'Alinhamento curricular / BNCC'},
  {code: 'nivel_dificuldade', label: 'Nível de dificuldade'},
  {code: 'acessibilidade', label: 'Acessibilidade'},
  {code: 'direitos_imagem', label: 'Direitos de imagem'},
  {code: 'outro', label: 'Outro'},
];
export const escolaReturnReasonLabel = (code: string) =>
  ESCOLA_RETURN_REASONS.find(r => r.code === code)?.label ?? code;

export interface EscolaChecklistSummary { blocking: number; warnings: number; codes: string[]; }
/** Resumo estável do checklist para acompanhar o envio e a fila de validação. */
export function checklistSummary(result: ChecklistResult): EscolaChecklistSummary {
  return {
    blocking: result.blocking,
    warnings: result.warnings,
    codes: [...new Set(result.issues.map(i => i.code))].sort(),
  };
}
