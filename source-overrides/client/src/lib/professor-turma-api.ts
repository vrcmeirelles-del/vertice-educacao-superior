/** Professor × turma — RPC vertice_teachers (MFA, escopo institucional e
 * de curso). Sem a migração 20261224150000, 'list_offers' é recusada e a
 * tela mostra a mensagem do servidor, sem alterar nada. */
import { supabase } from '@/lib/supabase';
import { XlsxArchive, readXlsxRows, xlsxSheets } from '@/lib/xlsx-preview';
import {
  isAllocationSheet, isTeacherSheet, parseAllocationRows,
  type CourseBatch, type Offer, type ParsedAllocationFile,
} from '@/lib/professor-turma';

export interface BatchPlan {
  summary: { automatic: number; perMatrix?: number; pendency: number; excluded: number };
  issues: { kind: string; teacherName?: string }[];
}
export interface BatchPreview { plan: BatchPlan; alreadySaved?: number; missingFromFile?: number }

async function call<T>(institutionId: string, courseId: string | null, action: string,
  payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc('vertice_teachers', {
    p_institution: institutionId, p_course: courseId, p_action: action, p_payload: payload });
  if (error) throw new Error(error.message || 'Operação recusada pelo servidor.');
  return data as T;
}
const batchPayload = (semester: string, b: CourseBatch) => ({
  semester, teachers: b.teachers, allocations: b.allocations,
  courseMap: Object.fromEntries(b.courseNames.map(n => [n, b.courseId])),
});
export const previewBatch = (institutionId: string, semester: string, b: CourseBatch) =>
  call<BatchPreview>(institutionId, b.courseId, 'import_preview', batchPayload(semester, b));
/** Idempotente pelo código do vínculo: repetir atualiza, não duplica. */
export const confirmBatch = (institutionId: string, semester: string, b: CourseBatch) =>
  call<{ plan: BatchPlan }>(institutionId, b.courseId, 'import_confirm', batchPayload(semester, b));
export const listOffers = (institutionId: string) =>
  call<{ canWrite: boolean; offers: Offer[] }>(institutionId, null, 'list_offers', {});
export const decideOffer = (institutionId: string, allocationId: string, componentId: string) =>
  call<{ ok: boolean }>(institutionId, null, 'decide_pendency', { allocationId, componentId });
export const revertOffer = (institutionId: string, allocationId: string) =>
  call<{ ok: boolean }>(institutionId, null, 'revert_match', { allocationId });

/** Lê a planilha no navegador. Só as abas de alocação ativa e de docentes
 * são usadas; as demais (inclusive a de alunos) são ignoradas. */
export async function readAllocationFile(file: File): Promise<ParsedAllocationFile> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Selecione a planilha de alocação em .xlsx.');
  const archive = new XlsxArchive(await file.arrayBuffer());
  let allocations: Record<string, unknown>[] | null = null;
  let teachers: Record<string, unknown>[] = [];
  for (const sheet of await xlsxSheets(archive)) {
    let rows: Record<string, unknown>[];
    // Aba de texto livre (ex.: LEIA-ME) não tem cabeçalho de tabela.
    try { rows = await readXlsxRows(archive, sheet); } catch { continue; }
    if (isAllocationSheet(rows)) {
      if (allocations) throw new Error('A planilha tem mais de uma aba de alocação. Deixe só a que vale.');
      allocations = rows;
    } else if (isTeacherSheet(rows)) teachers = rows;
  }
  if (!allocations) throw new Error('Nenhuma aba de alocação encontrada (colunas Curso, Turma, Disciplina, Professor e Cód. vínculo).');
  return parseAllocationRows(allocations, teachers);
}
