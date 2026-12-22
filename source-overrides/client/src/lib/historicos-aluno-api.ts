/** Históricos do aluno — RPC vertice_student_transcripts (MFA, escopo institucional). */
import { supabase } from '@/lib/supabase';
import { SUPABASE_REQUEST_TIMEOUT_MS } from '@/lib/fetch-timeout';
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
/** Tempo esgotado numa chamada à RPC. O cliente aborta cada requisição
 * ao Supabase no limite de SUPABASE_REQUEST_TIMEOUT_MS (lib/fetch-timeout)
 * e o aborto NÃO garante cancelamento no servidor: a operação pode ter
 * sido aplicada mesmo sem resposta ao cliente. Por isso a mensagem é
 * honesta sobre a incerteza — diferente de um erro comum, em que o
 * servidor recusou e nada foi gravado — e a orientação é conferir a
 * prévia/lista antes de reaplicar, nunca reaplicar às cegas. O `name`
 * estável permite à camada de lote reconhecer o timeout sem depender
 * do texto da mensagem. */
export class RequestTimeoutError extends Error {
  constructor() {
    super(`Tempo esgotado (${Math.round(SUPABASE_REQUEST_TIMEOUT_MS / 1000)} s) — resultado desconhecido no servidor; confira a prévia antes de reaplicar.`);
    this.name = 'RequestTimeoutError';
  }
}

/** O aborto do fetch chega em formatos variados conforme a camada que o
 * embrulha (DOMException AbortError do navegador, erro do PostgREST com
 * a mensagem do aborto embutida): reconhece pelo nome ou pela mensagem. */
function isAbortLikeError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const name = (e as { name?: unknown }).name;
  if (name === 'AbortError' || name === 'TimeoutError') return true;
  const message = (e as { message?: unknown }).message;
  return typeof message === 'string' && /abort/i.test(message);
}

async function call<T>(institutionId: string, action: string, payload: Record<string, unknown>): Promise<T> {
  let data: unknown; let error: unknown;
  try {
    ({ data, error } = await supabase.rpc('vertice_student_transcripts', {
      p_institution: institutionId, p_action: action, p_payload: payload }));
  } catch (e) {
    if (isAbortLikeError(e)) throw new RequestTimeoutError();
    throw e;
  }
  if (error) {
    if (isAbortLikeError(error)) throw new RequestTimeoutError();
    const message = (error as { message?: unknown }).message;
    throw new Error(typeof message === 'string' && message ? message : 'Operação recusada pelo servidor.');
  }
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
/** Resumo do curso para o Raio-X: agregados dos históricos importados,
 * calculados no servidor pela ação 'course_summary' da mesma RPC
 * (migração 20261220210000). Fonte única do bloco "Indicadores acadêmicos
 * — Históricos importados (e-ORBIT)": substitui a extração avulsa de
 * 07/12/2026 (vertice_eorbit_direito_raio_x) e os agregados de risco de
 * v_course_raio_x nos cursos com históricos importados. */
export interface CourseTranscriptSummary {
  courseId: string; courseName: string;
  /** Históricos importados do curso = matrículas analisadas. */
  transcripts: number; totalEntries: number;
  automaticEntries: number; validatedEntries: number; rejectedEntries: number;
  pendingEntries: number; studentsWithPending: number;
  /** Disciplinas sem casamento com a matriz (component_id nulo). */
  unmatchedEntries: number;
  /** Reprovações separadas como gravadas na importação: RF = por falta,
   * RN = por nota (o RA do e-ORBIT entra como RN). */
  failuresRf: number; failuresRn: number; studentsWithFailures: number;
  /** Média das médias globais dos alunos com nota; null sem nenhuma nota. */
  avgOverall: number | null; studentsWithAverage: number;
  studentsNoAverage: number; studentsZeroAverage: number;
  /** Jubilamento por aluno: vínculo × duração regular da matriz (limite
   * × 1,5, parâmetro a confirmar pelo regimento). null defensivo. */
  jubilamento: { regular: number; lastYear: number; exceeded: number; noData: number } | null;
  coverageByPeriod: { period: number; entries: number; students: number }[];
  /** Só disciplinas COM casamento com a matriz publicada. students,
   * approved e failureRate vêm da migração 20261221090000 (reprovações
   * por disciplina); enquanto ela não é aplicada, o servidor devolve a
   * lista no formato anterior, sem esses campos — por isso opcionais:
   * a tabela do Raio-X cai para o formato compacto, sem erro. */
  disciplines: { code: string; name: string; period: number; entries: number;
    graded: number; avgGrade: number | null; rf: number; rn: number;
    /** Alunos distintos que cursaram o componente. */
    students?: number;
    /** Registros aprovados (AD/AF/AC/EQ/TR). */
    approved?: number;
    /** (RF + RN) / registros × 100, uma casa decimal. */
    failureRate?: number | null }[];
  latestImportAt: string | null;
}
/** null quando a leitura falha — em especial enquanto a migração
 * 20261220210000 não é aplicada e o servidor recusa a ação nova: o
 * Raio-X mantém exatamente o comportamento anterior. */
export async function getCourseTranscriptSummary(institutionId: string, courseId: string):
  Promise<CourseTranscriptSummary | null> {
  try { return await call<CourseTranscriptSummary>(institutionId, 'course_summary', { courseId }); }
  catch { return null; }
}
/** Ensalamento — demanda e dimensionamento (Etapa 1): ação
 * 'course_demand' da mesma RPC (migração 20261221100000). Por matriz
 * PUBLICADA do curso com históricos importados: alunos da matriz e,
 * por componente, quantos já aprovaram (disciplina casada em situação
 * AD/AF/AC/EQ), quantos reprovaram sem aprovar (RF/RN casado e nenhuma
 * aprovação), quantos não cursaram, a demanda (alunos − aprovaram) e
 * as turmas necessárias ao tamanho ideal. Atividades Complementares
 * não formam turma: vêm à parte em `complementary`, fora dos totais de
 * turmas. É demanda POTENCIAL derivada dos históricos — não é a
 * oferta oficial do semestre. */
export interface CourseDemandComponent {
  componentId: string; code: string; name: string; period: number; kind: string;
  hoursTotal: number; approved: number; failed: number; notTaken: number;
  demand: number; classesNeeded: number;
}
export interface CourseDemandComplementary {
  componentId: string; code: string; name: string; period: number;
  hoursTotal: number; approved: number;
}
export interface CourseDemandMatrixTotals {
  approved: number; failed: number; notTaken: number;
  demand: number; classesNeeded: number;
}
export interface CourseDemandMatrix {
  matrixId: string; matrixLabel: string; matrixVersion: number; students: number;
  components: CourseDemandComponent[];
  complementary: CourseDemandComplementary[];
  totals: CourseDemandMatrixTotals;
}
export interface CourseDemand {
  courseId: string; courseName: string;
  /** Tamanho ideal aplicado PELO SERVIDOR nesta leitura (o do payload
   * ou o padrão documentado de 35). A tela recalcula as turmas com o
   * parâmetro exibido, pela mesma fórmula (lib ensalamento-demanda). */
  idealClassSize: number;
  matrices: CourseDemandMatrix[];
  totals: { students: number; demand: number; classesNeeded: number };
}
/** null quando a leitura falha — em especial enquanto a migração
 * 20261221100000 não é aplicada e o servidor recusa a ação nova: a aba
 * Ensalamento mostra indisponibilidade, sem quebrar o módulo. */
export async function getCourseDemand(institutionId: string, courseId: string, idealClassSize?: number):
  Promise<CourseDemand | null> {
  try {
    return await call<CourseDemand>(institutionId, 'course_demand',
      idealClassSize === undefined ? { courseId } : { courseId, idealClassSize });
  } catch { return null; }
}
export const decidePendency = (institutionId: string, entryId: string, componentId: string | null, justification: string) =>
  call<{ ok: boolean }>(institutionId, 'decide_pendency', { entryId, componentId, justification });
export const revertMatch = (institutionId: string, entryId: string, justification: string) =>
  call<{ ok: boolean }>(institutionId, 'revert_match', { entryId, justification });

/** Recasamento de pendências por matriz (ações 'rematch_preview' e
 * 'rematch_apply' da mesma RPC, migrações 20261220230000, 20261220233000,
 * 20261220236000 e 20261222210000): reprocessa SÓ as disciplinas em
 * pendência dos históricos da matriz publicada, com as regras
 * codigo_exato → equivalencia_publicada → code_period → code_name →
 * name_cross_code (código ausente na matriz; nome + mesma CH + mesmo
 * período). equivalencia_publicada (20261222210000): o código do
 * histórico é origem de item homologado de conjunto de equivalências
 * PUBLICADO com destino nesta matriz — o mapeamento humano supera as
 * regras por nome e nunca sobrescreve o código exato; conflito entre
 * conjuntos publicados (mesmo código, destinos diferentes) não
 * resolve por esta regra e a prévia o conta em equivalenceConflicts.
 * Nas regras de nome (code_name e name_cross_code), a comparação
 * ignora todos os espaços dos dois lados — o parser do hisd funde
 * palavras do nome gravado. A prévia é dry-run (nada é gravado); a
 * aplicação grava auditoria por disciplina (a da regra de
 * equivalência carrega o conjunto/versão/item) e pode ser desfeita
 * disciplina a disciplina pelo revertMatch existente. As ações de
 * migração e re-vinculação NÃO leem conjuntos: os tipos delas seguem
 * com RematchRule (4 regras). */
export type RematchRule = 'codigo_exato' | 'code_period' | 'code_name' | 'name_cross_code';
export type RematchRuleFull = RematchRule | 'equivalencia_publicada';
export interface RematchSample {
  enrollment: string; studentName: string;
  entryCode: string; entryName: string; entryPeriod: number; entryHours: number;
  componentCode: string; componentName: string; componentPeriod: number; componentHours: number;
  /** Só nas amostras da regra equivalencia_publicada. */
  equivalenceSetId?: string; equivalenceSetVersion?: number;
}
export interface RematchPreview {
  matrixId: string; courseId: string; courseName: string;
  matrixLabel: string; matrixVersion: number;
  totalPending: number; resolvable: number; stillPending: number;
  byRule: Record<RematchRuleFull, number>;
  /** Pendências cujo código tem mapeamentos publicados divergentes. */
  equivalenceConflicts: number;
  samples: Record<RematchRuleFull, RematchSample[]>;
}
export interface RematchResult {
  matrixId: string; matched: number;
  byRule: Record<RematchRuleFull, number>;
  proposals: number; stillPending: number;
}
export const previewRematch = (institutionId: string, matrixId: string) =>
  call<RematchPreview>(institutionId, 'rematch_preview', { matrixId });
export const applyRematch = (institutionId: string, matrixId: string) =>
  call<RematchResult>(institutionId, 'rematch_apply', { matrixId });

/** Migração de históricos entre versões da mesma grade (ações
 * 'migrate_preview' e 'migrate_apply' da mesma RPC, migração
 * 20261221210000): re-vincula os históricos da versão de ORIGEM
 * (tipicamente arquivada) à versão de DESTINO publicada e refaz o
 * casamento NO LUGAR — nenhum registro novo de histórico é criado.
 * Validações humanas são preservadas (validado remapeado mantém a
 * decisão; validado sem correspondente volta a pendência com a decisão
 * anterior registrada na auditoria; rejeitado não é tocado). Histórico
 * cuja matrícula já tem registro no destino é pulado e contado em
 * conflicts/conflictsSkipped. A prévia é dry-run. Sem a migração
 * aplicada no servidor, as chamadas recebem "Operação inválida." e a
 * tela mostra a mensagem, sem alterar nada. */
export interface MatrixMigrationPreview {
  fromMatrixId: string; fromVersion: number;
  toMatrixId: string; toVersion: number;
  courseId: string; courseName: string; matrixLabel: string;
  /** Históricos na origem; conflicts = pulados (matrícula já no destino). */
  transcripts: number; conflicts: number; migratable: number;
  automaticKept: number; automaticUnmatched: number;
  validatedKept: number; validatedUnmatched: number;
  rejectedPreserved: number;
  pendingBefore: number; pendingResolved: number; pendingAfter: number;
  byRule: Record<RematchRule, number>;
  samples: Record<RematchRule, RematchSample[]>;
}
export interface MatrixMigrationResult {
  fromMatrixId: string; fromVersion: number;
  toMatrixId: string; toVersion: number;
  transcriptsMigrated: number; conflictsSkipped: number;
  automaticKept: number; automaticUnmatched: number;
  validatedKept: number; validatedUnmatched: number;
  matched: number; byRule: Record<RematchRule, number>;
  proposals: number; stillPending: number;
}
export const previewMatrixMigration = (institutionId: string, fromMatrixId: string, toMatrixId: string) =>
  call<MatrixMigrationPreview>(institutionId, 'migrate_preview', { fromMatrixId, toMatrixId });
export const applyMatrixMigration = (institutionId: string, fromMatrixId: string, toMatrixId: string) =>
  call<MatrixMigrationResult>(institutionId, 'migrate_apply', { fromMatrixId, toMatrixId });

/** Re-vinculação direta de históricos a OUTRA matriz do mesmo curso
 * (ações 'relink_preview' e 'relink_apply' da mesma RPC, migração
 * 20261222200000): corrige ERRO DE VÍNCULO de grade — o aluno está
 * vinculado à GRADE 01, mas as disciplinas do histórico são as da
 * GRADE 02 publicada do mesmo curso. Diferente da migração entre
 * versões (mesmo curso E mesmo rótulo) e do conjunto de equivalências
 * (aproveitamento entre currículos), aqui o rótulo é livre: só o
 * curso precisa ser o mesmo e o destino precisa estar publicado.
 * Re-vincula NO LUGAR e refaz o casamento contra o destino, com o
 * mesmo tratamento da migração entre versões: pendência resolvida
 * vira automática; automático/validado remapeado mantém o status (a
 * decisão humana fica intacta); validado sem correspondente vira
 * pendência SINALIZADA, com a decisão anterior preservada na
 * auditoria; rejeitado não é tocado; disciplina não reencontrada
 * NUNCA é apagada. Histórico cuja matrícula já tem registro no
 * destino é pulado e contado em conflicts (no lote) ou recusa a
 * aplicação (no modo individual, com transcriptId). A prévia é
 * dry-run e traz o detalhe por histórico (só matrícula e contadores)
 * e a projeção das pendências do curso inteiro. Sem a migração
 * aplicada no servidor, as chamadas recebem "Operação inválida." e a
 * tela mostra a mensagem, sem alterar nada. */
export interface TranscriptRelinkDetailRow {
  transcriptId: string; enrollment: string;
  /** Matrícula já tem histórico no destino: fora da re-vinculação. */
  conflict: boolean;
  entries: number; matched: number; stillPending: number;
  validatedKept: number; validatedUnmatched: number; rejectedPreserved: number;
}
export interface TranscriptRelinkPreview {
  fromMatrixId: string; fromVersion: number; fromLabel: string;
  toMatrixId: string; toVersion: number; toLabel: string;
  courseId: string; courseName: string;
  /** Históricos na origem (1 no modo individual); conflicts = pulados
   * (matrícula já no destino); relinkable = os que a aplicação move. */
  transcripts: number; conflicts: number; relinkable: number;
  automaticKept: number; automaticUnmatched: number;
  validatedKept: number; validatedUnmatched: number;
  rejectedPreserved: number;
  pendingBefore: number; pendingResolved: number; pendingAfter: number;
  byRule: Record<RematchRule, number>;
  samples: Record<RematchRule, RematchSample[]>;
  transcriptsDetail: TranscriptRelinkDetailRow[];
  /** Pendências de TODO o curso (todas as matrizes): hoje × projetadas. */
  coursePendingBefore: number; coursePendingAfter: number;
}
export interface TranscriptRelinkResult {
  fromMatrixId: string; fromVersion: number; fromLabel: string;
  toMatrixId: string; toVersion: number; toLabel: string;
  transcriptsRelinked: number; conflictsSkipped: number;
  automaticKept: number; automaticUnmatched: number;
  validatedKept: number; validatedUnmatched: number;
  matched: number; byRule: Record<RematchRule, number>;
  proposals: number; stillPending: number;
  /** Pendências de TODO o curso depois da aplicação (contagem real). */
  coursePendingAfter: number;
}
export const previewTranscriptRelink = (institutionId: string, fromMatrixId: string, toMatrixId: string,
    transcriptId?: string) =>
  call<TranscriptRelinkPreview>(institutionId, 'relink_preview',
    transcriptId ? { fromMatrixId, toMatrixId, transcriptId } : { fromMatrixId, toMatrixId });
export const applyTranscriptRelink = (institutionId: string, fromMatrixId: string, toMatrixId: string,
    transcriptId?: string) =>
  call<TranscriptRelinkResult>(institutionId, 'relink_apply',
    transcriptId ? { fromMatrixId, toMatrixId, transcriptId } : { fromMatrixId, toMatrixId });

/** Recuperação de leitura de histórico já importado (ações
 * 'refresh_preview' e 'refresh_apply' da mesma RPC, migração
 * 20261221230000): o cliente relê o PDF com o parser atual (PR #398 —
 * código fatiado) e manda as disciplinas lidas; o servidor confronta
 * com as linhas JÁ GRAVADAS deste histórico. Disciplina descartada
 * pela leitura antiga entra como nova DESTE histórico (adicionada);
 * disciplina gravada é mantida no mesmo id com leitura e casamento
 * recalculados; disciplina com decisão humana (validado/rejeitado) é
 * preservada intocada; gravada não reencontrada NUNCA é apagada (só
 * contada em missing). É a via segura que o recasamento não cobre
 * (ele só reprocessa pendências gravadas) e que a reimportação
 * simples destruiria (o import_confirm apaga todas as linhas do
 * histórico, inclusive as validações humanas). A prévia é dry-run.
 * Sem a migração aplicada no servidor, as chamadas recebem
 * "Operação inválida." e a tela mostra a mensagem, sem alterar nada. */
export interface TranscriptRefreshAddedSample {
  code: string; name: string; period: number; semester: string | null;
  hours: number; rule: 'codigo_exato' | 'nome_ch' | null;
}
export interface TranscriptRefreshCorrectedSample {
  fromCode: string; toCode: string; name: string; period: number;
}
export interface TranscriptRefreshMissingSample {
  code: string; name: string; period: number; semester: string | null;
}
export interface TranscriptRefreshPreview {
  transcriptId: string; enrollment: string; studentName: string;
  courseId: string; courseName: string;
  matrixId: string; matrixLabel: string; matrixVersion: number;
  existing: number; read: number; kept: number; preservedHuman: number;
  added: number; addedAutomatic: number; addedPending: number;
  codeCorrections: number; missing: number;
  samples: { added: TranscriptRefreshAddedSample[];
    corrected: TranscriptRefreshCorrectedSample[];
    missing: TranscriptRefreshMissingSample[] };
}
export interface TranscriptRefreshResult {
  transcriptId: string; existing: number; read: number; kept: number;
  updated: number; codeCorrections: number; preservedHuman: number;
  added: number; addedAutomatic: number; addedPending: number;
  missing: number; proposals: number;
}
export interface TranscriptRefreshInput {
  transcriptId: string; enrollment: string;
  entrySemester?: string; entryMode?: string;
  declaredCompletedHours?: number | null;
  overallAverage?: number | null; failureCount?: number;
  enrollmentSemesters?: number | null;
  sourceFilename: string; sourceSha256: string;
  entries: TranscriptEntryInput[];
}
export const previewTranscriptRefresh = (institutionId: string, input: TranscriptRefreshInput) =>
  call<TranscriptRefreshPreview>(institutionId, 'refresh_preview', { ...input });
export const applyTranscriptRefresh = (institutionId: string, input: TranscriptRefreshInput) =>
  call<TranscriptRefreshResult>(institutionId, 'refresh_apply', { ...input });

/** Lê o PDF no navegador: pré-visualização + SHA-256. Nada vai ao servidor aqui. */
export async function readTranscriptPdf(file: File): Promise<{ parsed: ParsedTranscript; sha256: string }> {
  if (!/\.pdf$/i.test(file.name)) throw new Error('Selecione o histórico em PDF.');
  const buffer = await file.arrayBuffer();
  const parsed = parseTranscriptText(await extractPdfText(buffer));
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const sha256 = Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
  return { parsed, sha256 };
}
