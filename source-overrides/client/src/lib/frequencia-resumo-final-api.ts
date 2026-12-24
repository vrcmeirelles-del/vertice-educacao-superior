/** Frequência consolidada (Resumo final do e-ORBIT) — RPC
 * vertice_student_attendance (MFA, escopo institucional e de curso).
 * Sem a migração 20261223120000 aplicada, o servidor responde
 * "Operação inválida."/função inexistente e as telas degradam com a
 * mensagem, sem alterar nada — mesmo padrão dos demais módulos. */
import { supabase } from '@/lib/supabase';
import { SUPABASE_REQUEST_TIMEOUT_MS } from '@/lib/fetch-timeout';
import { extractPdfText } from '@/lib/historicos-aluno';
import {
  htmlToText, parseAttendanceSummaryText,
  type AttendanceEntryInput, type ParsedAttendanceSummary,
} from '@/lib/frequencia-resumo-final';

export interface AttendanceImportInput {
  semester: string;
  disciplineCode: string; disciplineName: string;
  teacherName?: string; classCode?: string;
  lessonsTotal?: number | null;
  sourceFilename: string; sourceSha256: string;
  entries: AttendanceEntryInput[];
}
export interface AttendanceMatch {
  status: 'automatico' | 'pendencia';
  rule: 'codigo_exato' | 'nome' | null;
  componentId: string | null; componentCode: string | null;
  componentName: string | null; componentHours: number | null;
  matrixLabel: string | null; matrixVersion: number | null;
  /** Motivo da pendência ('ambiguo' | 'sem_componente') quando pendente. */
  reason: string | null;
  candidates: number;
}
/** Casamento por aluno, pela matriz do histórico de cada um (migração
 * 20261224120000). Ausente enquanto a migração não for aplicada. */
export interface AttendanceStudentMatch {
  matched: number;
  /** Alunos com histórico cuja disciplina não casou — ver byReason. */
  pending: number;
  withoutTranscript: number;
  byRule: Record<string, number>; byReason: Record<string, number>;
}
export interface AttendanceImportPreview {
  courseId: string; courseName: string; semester: string;
  disciplineCode: string; disciplineName: string;
  teacherName: string | null; classCode: string | null;
  lessonsTotal: number | null;
  students: number; totalAbsences: number;
  bySituation: Record<string, number>;
  match: AttendanceMatch;
  studentMatch?: AttendanceStudentMatch;
  /** Importação já gravada com a mesma chave natural (curso, semestre,
   * disciplina, turma, professor): a confirmação a substitui. */
  existing: { importId: string; students: number; createdAt: string } | null;
  issues: { kind: string; enrollment?: string }[];
}
export interface AttendanceImportResult {
  importId: string; students: number; totalAbsences: number;
  bySituation: Record<string, number>;
  matchStatus: 'automatico' | 'pendencia'; componentId: string | null;
  replaced: boolean;
  studentMatch?: AttendanceStudentMatch;
}
export interface AttendanceImportSummary {
  id: string; semester: string;
  disciplineCode: string; disciplineName: string;
  teacherName: string | null; classCode: string | null;
  lessonsTotal: number | null;
  componentId: string | null; componentCode: string | null;
  componentName: string | null; componentHours: number | null;
  matrixLabel: string | null; matrixVersion: number | null;
  matchStatus: string; matchRule: string | null;
  students: number; totalAbsences: number;
  /** Alunos com componente da própria matriz. */
  matchedStudents?: number;
  bySituation: Record<string, number>;
  sourceFilename: string | null; createdAt: string; updatedAt: string;
}
export interface CourseAttendanceList {
  canWrite: boolean; courseId: string; courseName: string;
  imports: AttendanceImportSummary[];
  summary: { imports: number; students: number; totalAbsences: number };
}
/** Linha da visão por aluno: uma disciplina do Resumo final na
 * trajetória. É a MESMA forma que a fatia seguinte (Fantasmas) vai
 * consumir por matrícula — ver o corpo do PR. */
export interface StudentAttendanceRow {
  importId: string; courseId: string; courseName: string; semester: string;
  disciplineCode: string; disciplineName: string;
  teacherName: string | null; classCode: string | null;
  lessonsTotal: number | null;
  componentId: string | null; componentCode: string | null;
  componentHours: number | null;
  matchRule?: string | null; matchReason?: string | null;
  enrollment: string; studentName: string;
  absences: number | null;
  av1: number | null; av2: number | null; ef: number | null;
  mf: number | null; rfGrade: number | null;
  situation: string;
}
export interface StudentAttendance {
  canWrite: boolean; enrollment: string;
  rows: StudentAttendanceRow[];
}

function isAbortLikeError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const name = (e as { name?: unknown }).name;
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  const message = (e as { message?: unknown }).message;
  return typeof message === 'string' && /abort/i.test(message);
}

async function call<T>(institutionId: string, courseId: string | null, action: string,
  payload: Record<string, unknown>): Promise<T> {
  let data: unknown; let error: unknown;
  try {
    ({ data, error } = await supabase.rpc('vertice_student_attendance', {
      p_institution: institutionId, p_course: courseId, p_action: action, p_payload: payload }));
  } catch (e) {
    if (isAbortLikeError(e)) {
      throw new Error(`Tempo esgotado (${Math.round(SUPABASE_REQUEST_TIMEOUT_MS / 1000)} s) — resultado desconhecido no servidor; confira a lista antes de reaplicar.`);
    }
    throw e;
  }
  if (error) {
    if (isAbortLikeError(error)) {
      throw new Error(`Tempo esgotado (${Math.round(SUPABASE_REQUEST_TIMEOUT_MS / 1000)} s) — resultado desconhecido no servidor; confira a lista antes de reaplicar.`);
    }
    const message = (error as { message?: unknown }).message;
    throw new Error(typeof message === 'string' && message ? message : 'Operação recusada pelo servidor.');
  }
  return data as T;
}

export const previewAttendanceImport = async (institutionId: string, courseId: string, input: AttendanceImportInput) => {
  const r = await call<{ canWrite: boolean; plan: AttendanceImportPreview }>(
    institutionId, courseId, 'import_preview', { ...input });
  return r.plan;
};
export const confirmAttendanceImport = (institutionId: string, courseId: string, input: AttendanceImportInput) =>
  call<AttendanceImportResult>(institutionId, courseId, 'import_confirm', { ...input });
export const listCourseAttendance = (institutionId: string, courseId: string, semester?: string) =>
  call<CourseAttendanceList>(institutionId, courseId, 'list_course',
    semester ? { semester } : {});
/** Visão por aluno (trajetória): todas as disciplinas de Resumo final
 * da matrícula na instituição (ou só as de um curso, quando courseId
 * é informado). Lança em erro — a tela decide a mensagem. */
export const getStudentAttendance = (institutionId: string, enrollment: string, courseId?: string) =>
  call<StudentAttendance>(institutionId, courseId ?? null, 'student_view', { enrollment });

/** Lê o arquivo do Resumo final no navegador: PDF da impressão
 * (extractPdfText, como nos históricos) ou o HTML salvo da página
 * (htmlToText). Devolve a leitura + SHA-256. Nada vai ao servidor. */
export async function readAttendanceSummaryFile(file: File):
  Promise<{ parsed: ParsedAttendanceSummary; sha256: string }> {
  const buffer = await file.arrayBuffer();
  let text: string;
  if (/\.pdf$/i.test(file.name)) {
    text = await extractPdfText(buffer);
  } else if (/\.(html?|txt)$/i.test(file.name)) {
    const raw = new TextDecoder('utf-8').decode(buffer);
    text = /\.html?$/i.test(file.name) ? htmlToText(raw) : raw;
  } else {
    throw new Error('Selecione o Resumo final em PDF ou o HTML salvo da página de impressão.');
  }
  const parsed = parseAttendanceSummaryText(text);
  if (!parsed) {
    throw new Error('O arquivo não foi reconhecido como Resumo final do e-ORBIT (faltam as colunas FALTAS/AV1/AV2/EF/MF/RF/SITUAÇÃO ou nenhuma linha de aluno foi lida). Confira se é a página "Imprimir - Resumo final" do diário eletrônico.');
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const sha256 = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  return { parsed, sha256 };
}
