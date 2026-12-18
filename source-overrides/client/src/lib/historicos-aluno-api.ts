/** Históricos do aluno — RPC vertice_student_transcripts (MFA, escopo institucional). */
import { supabase } from '@/lib/supabase';
import { extractPdfText, parseTranscriptText, type ParsedTranscript, type TranscriptEntryInput } from '@/lib/historicos-aluno';

export interface TranscriptSummary {
  id: string; matrixId: string; courseId: string; courseName: string; matrixLabel: string;
  matrixVersion: number; studentName: string; enrollment: string; entrySemester: string | null;
  entryMode: string | null; declaredCompletedHours: number | null; entryCount: number;
  pendingCount: number; createdAt: string;
  /** Turma/sala do aluno (snapshot opcional): o histórico do e-ORBIT não a
   * traz; a fonte canônica é a relação de alunos/ensalamento
   * (vertice_roster_entries.turma). null enquanto não alimentada. */
  classGroup: string | null;
  /** Snapshot de desempenho gravado na importação (insumo do Raio X):
   * média global das médias finais com nota e nº de reprovações (RF/RN).
   * null em registros anteriores a esta etapa. */
  overallAverage: number | null; failureCount: number | null;
  /** Snapshot de semestres de vínculo gravado na importação: do semestre de
   * ingresso até o semestre da data de emissão do histórico, contando o
   * ingresso como 1º. Tempo CORRIDO, sem desconto de trancamentos (a fonte
   * não traz o histórico de vínculos por semestre). Insumo do controle de
   * jubilamento exibido na trajetória. null em registros anteriores. */
  enrollmentSemesters: number | null;
}
export interface TranscriptDetail {
  canWrite: boolean; transcript: TranscriptSummary;
  entries: (TranscriptEntryInput & { id: string; matchStatus: string; componentId: string | null;
    componentCode: string | null; matchRule: string; evidence: string; decidedBy: string | null })[];
  components: { id: string; code: string; name: string; period: number; kind: string; hoursTotal: number;
    repeatable: boolean; prerequisites: { rawText: string; prerequisiteCode: string | null }[] }[];
  enrichmentProposals: { id: string; componentCode: string | null; field: string; currentValue: string | null;
    proposedValue: string; evidence: string; status: string }[];
  auditEvents: { id: string; action: string; details: Record<string, unknown>; createdAt: string }[];
}
async function call<T>(institutionId: string, action: string, payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc('vertice_student_transcripts', {
    p_institution: institutionId, p_action: action, p_payload: payload });
  if (error) throw new Error(error.message || 'Operação recusada pelo servidor.');
  return data as T;
}
export const listTranscripts = (institutionId: string) =>
  call<{ canWrite: boolean; transcripts: TranscriptSummary[] }>(institutionId, 'list', {});
export const getTranscript = (institutionId: string, transcriptId: string) =>
  call<TranscriptDetail>(institutionId, 'get', { transcriptId });
export const importTranscript = (institutionId: string, input: {
  matrixId: string; studentName: string; enrollment: string; entrySemester?: string; entryMode?: string;
  declaredCompletedHours?: number | null; sourceFilename: string; sourceSha256: string;
  classGroup?: string; overallAverage?: number | null; failureCount?: number;
  enrollmentSemesters?: number | null;
  entries: TranscriptEntryInput[];
}) => call<{ transcriptId: string; automatic: number; pending: number; proposals: number }>(
  institutionId, 'import_confirm', { ...input });
export const decidePendency = (institutionId: string, entryId: string, componentId: string | null, justification: string) =>
  call<{ ok: boolean }>(institutionId, 'decide_pendency', { entryId, componentId, justification });
export const revertMatch = (institutionId: string, entryId: string, justification: string) =>
  call<{ ok: boolean }>(institutionId, 'revert_match', { entryId, justification });

/** Lê o PDF no navegador: pré-visualização + SHA-256. Nada vai ao servidor aqui. */
export async function readTranscriptPdf(file: File): Promise<{ parsed: ParsedTranscript; sha256: string }> {
  if (!/\.pdf$/i.test(file.name)) throw new Error('Selecione o histórico em PDF.');
  const buffer = await file.arrayBuffer();
  const parsed = parseTranscriptText(await extractPdfText(buffer));
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const sha256 = Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
  return { parsed, sha256 };
}
