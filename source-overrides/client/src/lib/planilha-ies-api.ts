/** Importação de planilhas (modelo IES) — RPC vertice_planilha_ies
 * (MFA, escopo institucional e de curso). Sem a migração
 * 20261227120000 aplicada, o servidor responde "Operação inválida."/
 * função inexistente e a tela degrada com a mensagem, sem alterar
 * nada — mesmo padrão dos demais módulos. A leitura do arquivo é
 * 100% no navegador (xlsx-preview); o servidor recebe as linhas já
 * validadas, resolve cursos, calcula a prévia (preview, nada grava)
 * e só grava no apply, de forma idempotente e auditada. */
import { supabase } from '@/lib/supabase';
import { SUPABASE_REQUEST_TIMEOUT_MS } from '@/lib/fetch-timeout';
import { XlsxArchive, readXlsxSheet, xlsxSheets } from '@/lib/xlsx-preview';
import {
  parsePlanilhaSheets, studentNamesByEnrollment, teachersForAllocations,
  type ParsedPlanilhaFile, type PlanilhaSetKey, type PlanilhaSheetInput,
} from '@/lib/planilha-ies';

export type PlanilhaOutcome = 'promovido' | 'staging' | 'pendencia';
export interface PlanilhaRowOutcome {
  key: string; outcome: PlanilhaOutcome; reason: string | null;
  courseId: string | null; evidence: Record<string, unknown> | null;
}
export interface PlanilhaSetPlan {
  set: PlanilhaSetKey; rows: number;
  promovido: number; staging: number; pendencia: number;
  outcomes: PlanilhaRowOutcome[];
  issues: { kind: string;[k: string]: unknown }[];
}
export interface PlanilhaSetResult extends PlanilhaSetPlan {
  batchId: string; replacedRows: number;
}
export interface PlanilhaImportBatch {
  id: string; set: PlanilhaSetKey;
  sourceFilename: string | null; sourceSha256: string | null;
  summary: { rows: number; promovido: number; staging: number; pendencia: number };
  createdAt: string;
}
export interface PlanilhaImportsOverview {
  canWrite: boolean;
  batches: PlanilhaImportBatch[];
  sets: { set: PlanilhaSetKey; rows: number; promovido: number; staging: number; pendencia: number }[];
}

function isAbortLikeError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const name = (e as { name?: unknown }).name;
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  const message = (e as { message?: unknown }).message;
  return typeof message === 'string' && /abort/i.test(message);
}

async function call<T>(institutionId: string, action: string,
  payload: Record<string, unknown>): Promise<T> {
  let data: unknown; let error: unknown;
  try {
    ({ data, error } = await supabase.rpc('vertice_planilha_ies', {
      p_institution: institutionId, p_course: null, p_action: action, p_payload: payload }));
  } catch (e) {
    if (isAbortLikeError(e)) {
      throw new Error(`Tempo esgotado (${Math.round(SUPABASE_REQUEST_TIMEOUT_MS / 1000)} s) — resultado desconhecido no servidor; confira as importações antes de reaplicar.`);
    }
    throw e;
  }
  if (error) {
    if (isAbortLikeError(error)) {
      throw new Error(`Tempo esgotado (${Math.round(SUPABASE_REQUEST_TIMEOUT_MS / 1000)} s) — resultado desconhecido no servidor; confira as importações antes de reaplicar.`);
    }
    const message = (error as { message?: unknown }).message;
    throw new Error(typeof message === 'string' && message ? message : 'Operação recusada pelo servidor.');
  }
  return data as T;
}

/** Payload de um conjunto, montado da leitura do arquivo inteiro:
 * matrizes levam as declarações da aba de cursos (CH declarada por
 * grade vigente); alocações levam os docentes da aba de professores;
 * frequência leva o nome dos alunos da aba de alunos. */
export function buildSetPayload(
  set: PlanilhaSetKey, parsed: ParsedPlanilhaFile,
  file: { filename: string; sha256: string },
): Record<string, unknown> {
  const base = { set, sourceFilename: file.filename, sourceSha256: file.sha256 };
  switch (set) {
    case 'cursos': return { ...base, rows: parsed.cursos?.inputs ?? [] };
    case 'alunos': return { ...base, rows: parsed.alunos?.inputs ?? [] };
    case 'historicos': return {
      ...base, rows: parsed.historicos?.inputs ?? [],
      // A aba de históricos não traz o curso: ele vem da aba de alunos
      // do mesmo arquivo (matrícula → curso), para o servidor calcular
      // o casamento com as matrizes publicadas como evidência.
      enrollmentCourses: Object.fromEntries(
        (parsed.alunos?.inputs ?? []).map(a => [a.enrollment, a.courseName])),
    };
    case 'matrizes': return {
      ...base, rows: parsed.matrizes?.inputs ?? [],
      courseDeclarations: (parsed.cursos?.inputs ?? []).map(c => ({
        courseName: c.name, grade: c.currentGrade,
        totalHoursDeclared: c.totalHoursDeclared,
        modality: c.modality, shift: c.shift, referenceSemester: c.referenceSemester,
      })),
    };
    case 'professores': return { ...base, rows: parsed.professores?.inputs ?? [] };
    case 'alocacoes': return {
      ...base, rows: parsed.alocacoes?.inputs ?? [],
      teachers: teachersForAllocations(parsed),
    };
    case 'frequencia': return {
      ...base, rows: parsed.frequencia?.inputs ?? [],
      studentNames: studentNamesByEnrollment(parsed),
    };
  }
}

export const previewPlanilhaSet = (institutionId: string, payload: Record<string, unknown>) =>
  call<{ canWrite: boolean; plan: PlanilhaSetPlan }>(institutionId, 'import_preview', payload)
    .then(r => r.plan);
export const applyPlanilhaSet = (institutionId: string, payload: Record<string, unknown>) =>
  call<PlanilhaSetResult>(institutionId, 'import_apply', payload);
export const listPlanilhaImports = (institutionId: string) =>
  call<PlanilhaImportsOverview>(institutionId, 'list_imports', {});

/** Lê o .xlsx do modelo no navegador e devolve a leitura validada +
 * SHA-256. Nada vai ao servidor nesta etapa. */
export async function readPlanilhaIesFile(file: File):
  Promise<{ parsed: ParsedPlanilhaFile; sha256: string }> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Selecione a planilha do modelo IES em .xlsx.');
  const buffer = await file.arrayBuffer();
  const archive = new XlsxArchive(buffer);
  const sheets: PlanilhaSheetInput[] = [];
  for (const sheet of await xlsxSheets(archive)) {
    // A leitura separa cabeçalho e linhas: aba só com cabeçalho é um
    // conjunto vazio (0 linhas), não uma aba ilegível. Quando a
    // leitura falha, o MOTIVO REAL segue com a aba (ex.: teto de
    // linhas) — engolir o erro aqui fazia a tela concluir "faltam
    // colunas" para uma aba íntegra acima do teto antigo.
    let rows: Record<string, unknown>[] | null = null;
    let header: string[] | null = null;
    let error: string | null = null;
    try {
      const data = await readXlsxSheet(archive, sheet);
      rows = data.rows; header = data.header;
    } catch (e) {
      error = e instanceof Error ? e.message : 'Não foi possível ler a aba.';
    }
    sheets.push({ name: sheet.name, rows, header, error });
  }
  const parsed = parsePlanilhaSheets(sheets);
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const sha256 = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  return { parsed, sha256 };
}
