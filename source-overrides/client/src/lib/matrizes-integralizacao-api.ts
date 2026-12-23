/**
 * Matrizes e Integralização 360° — acesso à RPC vertice_curricular_matrices.
 * Tabelas ficam em vertice_private (sem acesso direto pelo navegador); a função
 * valida MFA, papel na IES e vínculo de curso, e garante matriz publicada imutável.
 */
import { supabase } from '@/lib/supabase';
import { XlsxArchive } from '@/lib/xlsx-preview';
import {
  parseGradesDocxXml,
  type MatrixComponentInput,
  type MatrixStatus,
  type ParsedCourseGrid,
  type RequirementGroupInput,
} from '@/lib/matrizes-integralizacao';
import { extractPdfText, extractPdfTextByPosition } from '@/lib/historicos-aluno';
import { parseEorbitMatrixText } from '@/lib/eorbit-matriz';

/**
 * Origem registrada da matriz (coluna source_kind). 'eorbit' é a matriz
 * oficial importada do e-ORBIT em PDF — só nela código repetido da fonte
 * publica como pendência. 'word' são as grades em Word; 'manual'/null,
 * criação ou edição manual na plataforma: nessas, código repetido segue
 * impedindo a publicação.
 */
export type MatrixSourceKind = 'eorbit' | 'word' | 'manual';

export interface MatrixSummary {
  id: string;
  courseId: string;
  courseName: string;
  label: string;
  shift: string;
  modality: string;
  validFromSemester: string | null;
  validToSemester: string | null;
  status: MatrixStatus;
  version: number;
  totalHoursDeclared: number | null;
  sourceFilename: string | null;
  sourceSha256: string | null;
  sourceKind: MatrixSourceKind | null;
  publishedAt: string | null;
  updatedAt: string;
  componentCount: number;
  hoursSum: number;
  /** Observação de pendência da fonte (registro manual) — só o 'get' devolve. */
  sourceNote?: string | null;
  /** Autor (uuid) da última gravação da observação — só o 'get' devolve. */
  sourceNoteBy?: string | null;
  /** Instante da última gravação da observação — só o 'get' devolve. */
  sourceNoteAt?: string | null;
}

export interface MatrixAuditEvent {
  id: string;
  action: string;
  actorId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface MatrixDetail {
  canWrite: boolean;
  auditEvents?: MatrixAuditEvent[];
  matrix: Omit<MatrixSummary, 'courseName' | 'componentCount' | 'hoursSum'>;
  components: (MatrixComponentInput & { id: string; nameNorm: string })[];
  groups: RequirementGroupInput[];
}

export interface MatrixDraftInput {
  matrixId?: string;
  courseId: string;
  label: string;
  shift: string;
  modality: string;
  validFromSemester?: string;
  validToSemester?: string;
  totalHoursDeclared?: number;
  sourceFilename?: string;
  sourceSha256?: string;
  /** Origem declarada pelo fluxo de importação; omitida na edição manual. */
  sourceKind?: MatrixSourceKind;
  components: MatrixComponentInput[];
  groups: RequirementGroupInput[];
}

async function call<T>(institutionId: string, courseId: string | null, action: string, payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc('vertice_curricular_matrices', {
    p_institution: institutionId,
    p_course: courseId,
    p_action: action,
    p_payload: payload,
  });
  if (error) throw new Error(error.message || 'Operação recusada pelo servidor.');
  return data as T;
}

export async function listMatrices(institutionId: string, courseId?: string) {
  return call<{ canWrite: boolean; matrices: MatrixSummary[] }>(
    institutionId, courseId ?? null, 'list', {});
}

export async function getMatrix(institutionId: string, matrixId: string) {
  return call<MatrixDetail>(institutionId, null, 'get', { matrixId });
}

export async function saveMatrixDraft(institutionId: string, input: MatrixDraftInput) {
  return call<{ matrixId: string; status: MatrixStatus; version: number }>(
    institutionId, input.courseId, 'save_draft', { ...input });
}

export interface PublishMatrixOptions {
  /** Atribui a divergência de CH às Atividades Complementares (validado no servidor). */
  adjustComplementary?: boolean;
  /** Fundamento da atribuição, gravado na auditoria. Obrigatório com ajuste. */
  justification?: string;
  /** CH declarada informada na publicação, só quando ainda não há uma registrada. */
  totalHoursDeclared?: number;
  /**
   * Publica a matriz OFICIAL do e-ORBIT com a divergência de CH
   * registrada como pendência da fonte, sem ajuste nas AC — qualquer
   * que seja o tamanho da divergência: a escolha entre ajustar as AC e
   * registrar a pendência é de quem publica (decisão de Virgilio,
   * 2026-12-19, que amplia a de 2026-12-18, restrita ao que excedia o
   * teto das AC). Validado no servidor; manual/Word seguem bloqueadas.
   */
  registerChDivergencePendency?: boolean;
}

/** Divergência de CH da fonte oficial publicada como pendência. */
export interface PublishChDivergencePendency {
  hoursSum: number;
  totalHoursDeclared: number;
  /** Soma menos declarada (negativo = a soma está abaixo da declarada). */
  divergence: number;
  divergencePercent: number;
  sourceKind: MatrixSourceKind | null;
}

export async function publishMatrix(
  institutionId: string, matrixId: string, options: PublishMatrixOptions = {},
) {
  return call<{
    matrixId: string; status: MatrixStatus; version: number; componentCount: number; hoursSum: number;
    adjustment: {
      adjustment: number; acHoursBefore: number; acHoursAfter: number;
      createdComponentCode: string | null; justification: string;
    } | null;
    /** Códigos repetidos da fonte oficial publicados como pendência (só 'eorbit'). */
    duplicateCodes: string[];
    /** Divergência de CH da fonte oficial publicada como pendência (só 'eorbit'). */
    chDivergencePendency: PublishChDivergencePendency | null;
  }>(institutionId, null, 'publish', { matrixId, ...options });
}

export interface MatrixMetadataInput {
  label: string;
  shift: string;
  modality: string;
  validFromSemester?: string;
  validToSemester?: string;
}

/**
 * Edita SOMENTE os metadados (rótulo, turno, modalidade e vigências) de
 * uma matriz em RASCUNHO — ação 'update_metadata' da RPC (migração
 * 20261218220000). Nasce da trava dos rascunhos importados sem
 * turno/vigência: a publicação os exige e não havia como preenchê-los
 * num rascunho já salvo. O servidor recusa publicada/arquivada
 * (imutável) e grava a edição em auditoria; componentes, CH declarada
 * e fonte não são tocados.
 */
export async function updateMatrixMetadata(
  institutionId: string, matrixId: string, meta: MatrixMetadataInput,
) {
  return call<{ matrixId: string; status: MatrixStatus; version: number }>(
    institutionId, null, 'update_metadata', { matrixId, ...meta });
}

/**
 * Grava a OBSERVAÇÃO DE PENDÊNCIA DA FONTE da matriz — ação
 * 'update_source_note' da RPC (migração 20261223020000). É camada de
 * ANOTAÇÃO: vale para matriz em qualquer estado (inclusive publicada,
 * cuja imutabilidade permanece intacta) e não altera componentes,
 * metadados, CH declarada, fonte nem estado. Uma observação vigente
 * por matriz; a edição substitui o texto e o histórico (antes/depois,
 * autor e data) fica na auditoria da matriz, evento 'source_note'.
 */
export async function updateMatrixSourceNote(
  institutionId: string, matrixId: string, note: string,
) {
  return call<{
    matrixId: string; status: MatrixStatus; version: number;
    sourceNote: string; sourceNoteBy: string | null; sourceNoteAt: string;
  }>(institutionId, null, 'update_source_note', { matrixId, note });
}

export async function archiveMatrix(institutionId: string, matrixId: string) {
  return call<{ matrixId: string; status: MatrixStatus; version: number }>(
    institutionId, null, 'archive', { matrixId });
}

export async function newMatrixVersion(institutionId: string, matrixId: string) {
  return call<{ matrixId: string; status: MatrixStatus; version: number }>(
    institutionId, null, 'new_version', { matrixId });
}

/**
 * Lê um DOCX de grades no próprio navegador (mesmo ZIP conservador das planilhas):
 * devolve a pré-visualização por curso e o SHA-256 do arquivo-fonte. Nada é
 * enviado ao servidor nesta etapa; o salvamento é decisão de curadoria.
 */
export async function readGradesDocx(file: File): Promise<{ courses: ParsedCourseGrid[]; sha256: string }> {
  if (!/\.docx$/i.test(file.name)) {
    throw new Error('Selecione o arquivo de grades em formato Word (.docx).');
  }
  const buffer = await file.arrayBuffer();
  const archive = new XlsxArchive(buffer);
  let documentXml: string;
  try {
    documentXml = await archive.read('word/document.xml');
  } catch {
    throw new Error('Não foi possível ler o documento Word: parte principal ausente ou arquivo inválido.');
  }
  const courses = parseGradesDocxXml(documentXml);
  if (courses.length === 0) {
    throw new Error('Nenhuma grade reconhecida no documento. Confira se há um título por curso e tabelas por período.');
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const sha256 = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  return { courses, sha256 };
}

/**
 * Lê o PDF da matriz oficial do e-ORBIT (impressão de Graduação > Relatórios
 * > Matriz Curricular) no próprio navegador: mesma pré-visualização e mesmo
 * salvamento em rascunho do Word, mas com os códigos reais das disciplinas.
 */
export async function readEorbitMatrixPdf(file: File): Promise<{ courses: ParsedCourseGrid[]; sha256: string }> {
  if (!/\.pdf$/i.test(file.name)) {
    throw new Error('Selecione o PDF da matriz oficial do e-ORBIT.');
  }
  const buffer = await file.arrayBuffer();
  // Leitura principal: reconstrução das linhas pela posição dos fragmentos
  // (Tm/Td). Há impressões do portal cuja ordem bruta do stream não é a
  // ordem visual — os fragmentos saem agrupados por coluna e o "Per." se
  // separa do ponto (matriz de Administração, grade 06) — e a leitura por
  // fluxo não monta linha nenhuma. Se a reconstrução não reconhecer a
  // grade, vale a leitura por fluxo, que atende as demais impressões.
  const positioned = await extractPdfTextByPosition(buffer);
  const byPosition = parseEorbitMatrixText(positioned);
  const byStream = parseEorbitMatrixText(await extractPdfText(buffer));
  // Vale o reconhecimento mais completo; no empate, o da posição (nomes
  // com os espaços das quebras de linha da célula, como na página).
  const grid = byPosition && byStream
    ? (byStream.components.length > byPosition.components.length ? byStream : byPosition)
    : (byPosition ?? byStream);
  if (!grid) {
    throw new Error('Nenhuma matriz do e-ORBIT reconhecida no PDF. Confira se é a impressão de Graduação > Relatórios > Matriz Curricular (imprime.php).');
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const sha256 = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  return { courses: [grid], sha256 };
}
