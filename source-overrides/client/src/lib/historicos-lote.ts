/** Atualização de leitura em lote — classificação e orquestração (só cliente).
 *
 * O fluxo individual de recuperação de leitura (PR #399, ações
 * 'refresh_preview'/'refresh_apply' da RPC vertice_student_transcripts)
 * resolve UM histórico por vez: importar o PDF, conferir a prévia,
 * aplicar. Para os cursos com centenas de históricos afetados pelo
 * leitor antigo (código fatiado), um a um não escala — esta lib é a
 * camada de lote sobre as MESMAS ações de servidor, sem nenhuma ação
 * nova: ela só classifica os arquivos lidos, monta o input de cada
 * prévia e orquestra as aplicações em sequência.
 *
 * Garantias herdadas do fluxo individual e NÃO contornadas aqui:
 * - a atualização é sempre contra o histórico JÁ GRAVADO da matrícula
 *   (nunca cria histórico novo nem duplica registro);
 * - linha com decisão humana (validado/rejeitado) nunca é tocada e
 *   linha gravada não reencontrada nunca é apagada — quem decide é o
 *   servidor, no refresh_apply;
 * - item com missing > 0 (gravadas não reencontradas na leitura nova)
 *   NÃO é aplicado pelo lote: fica listado como bloqueado para
 *   conferência individual, exatamente como no fluxo um a um.
 *
 * Só tipos importados das camadas de parser/API (import type, sem
 * acoplamento em runtime): as funções recebem as leituras e os resumos
 * já carregados e devolvem dados — testáveis sem rede nem DOM. */
import type { ParsedTranscript } from '@/lib/historicos-aluno';
import type {
  TranscriptRefreshInput, TranscriptRefreshPreview, TranscriptRefreshResult, TranscriptSummary,
} from '@/lib/historicos-aluno-api';

/** Leitura de um arquivo do lote: o PDF lido pelo parser atual
 * (readTranscriptPdf) ou a falha de leitura, com o motivo. */
export type BatchFileRead =
  | { ok: true; parsed: ParsedTranscript; sha256: string }
  | { ok: false; message: string };

export interface BatchFileInput { filename: string; read: BatchFileRead }

/** Classificação de um arquivo do lote contra os históricos gravados
 * da instituição (resumos da ação 'list'):
 * - erro_leitura: o PDF não pôde ser lido ou não traz matrícula —
 *   sem matrícula não há como localizar o histórico;
 * - sem_historico: nenhum histórico gravado com esta matrícula —
 *   o caminho é a importação normal, o lote não cria registros;
 * - ambiguo: mais de um histórico com a mesma matrícula (matrizes
 *   diferentes) — a escolha da matriz é humana, no fluxo individual;
 * - duplicado_lote: outro arquivo do MESMO lote já resolveu para este
 *   histórico — aplicar os dois usaria uma prévia velha no segundo;
 * - unico: exatamente um histórico — é o único caso que segue para a
 *   prévia do refresh. */
export type BatchClassification =
  | { kind: 'erro_leitura'; filename: string; enrollment: string; message: string }
  | { kind: 'sem_historico'; filename: string; enrollment: string }
  | { kind: 'ambiguo'; filename: string; enrollment: string; count: number }
  | { kind: 'duplicado_lote'; filename: string; enrollment: string }
  | { kind: 'unico'; filename: string; enrollment: string;
      transcript: TranscriptSummary; input: TranscriptRefreshInput };

/** Input do refresh (prévia e aplicação) a partir da leitura nova —
 * os MESMOS campos que o fluxo individual monta na tela: snapshots do
 * PDF (ingresso, CH declarada, média, reprovações, vínculo) e as
 * disciplinas lidas. transcriptId/enrollment vêm do histórico
 * gravado, nunca do nome do arquivo. */
export function buildRefreshInput(transcript: TranscriptSummary, parsed: ParsedTranscript,
  filename: string, sha256: string): TranscriptRefreshInput {
  return {
    transcriptId: transcript.id, enrollment: transcript.enrollment,
    entrySemester: parsed.entrySemester || undefined,
    entryMode: parsed.entryMode || undefined,
    declaredCompletedHours: parsed.declaredCompletedHours,
    overallAverage: parsed.overallAverage, failureCount: parsed.failureCount,
    enrollmentSemesters: parsed.enrollmentSemesters,
    sourceFilename: filename, sourceSha256: sha256, entries: parsed.entries,
  };
}

/** Classifica todos os arquivos do lote de uma vez (a detecção de
 * duplicado é entre arquivos, por isso não é arquivo a arquivo):
 * a ordem dos arquivos é preservada e o PRIMEIRO arquivo que resolve
 * para um histórico fica 'unico'; os seguintes, 'duplicado_lote'. */
export function classifyBatchFiles(files: readonly BatchFileInput[],
  transcripts: readonly TranscriptSummary[]): BatchClassification[] {
  const claimed = new Set<string>();
  return files.map(({ filename, read }) => {
    if (!read.ok) return { kind: 'erro_leitura', filename, enrollment: '', message: read.message };
    const enrollment = read.parsed.enrollment.trim();
    if (!enrollment) {
      return { kind: 'erro_leitura', filename, enrollment: '',
        message: 'Matrícula não localizada no PDF — sem ela não é possível localizar o histórico gravado.' };
    }
    const matches = transcripts.filter(t => t.enrollment.trim() === enrollment);
    if (matches.length === 0) return { kind: 'sem_historico', filename, enrollment };
    if (matches.length > 1) return { kind: 'ambiguo', filename, enrollment, count: matches.length };
    const transcript = matches[0];
    if (claimed.has(transcript.id)) return { kind: 'duplicado_lote', filename, enrollment };
    claimed.add(transcript.id);
    return { kind: 'unico', filename, enrollment, transcript,
      input: buildRefreshInput(transcript, read.parsed, filename, read.sha256) };
  });
}

/** Situação de um item após a prévia do servidor:
 * - bloqueado: missing > 0 — há disciplina gravada que a leitura nova
 *   não reencontrou; o lote NUNCA aplica (a linha não seria apagada,
 *   mas a divergência é de conferência individual, não de lote);
 * - ja_atualizado: nada entra e nenhum código é corrigido — a leitura
 *   gravada já é a do parser atual; o item é só listado;
 * - aplicavel: missing = 0 e há novidade (entra disciplina ou código
 *   corrigido) — único caso que o "Aplicar lote" executa. */
export type BatchPreviewStatus = 'aplicavel' | 'ja_atualizado' | 'bloqueado';

export function classifyRefreshPreview(
  preview: Pick<TranscriptRefreshPreview, 'added' | 'codeCorrections' | 'missing'>,
): BatchPreviewStatus {
  if (preview.missing > 0) return 'bloqueado';
  if (preview.added === 0 && preview.codeCorrections === 0) return 'ja_atualizado';
  return 'aplicavel';
}

/** Resumo consolidado da prévia do lote (o topo da tabela na tela). */
export interface BatchSummary {
  totalArquivos: number;
  aplicaveis: number; jaAtualizados: number; bloqueados: number;
  semHistorico: number; ambiguos: number; duplicadosNoLote: number; errosLeitura: number;
  /** Soma das disciplinas que entram nos itens APLICÁVEIS. */
  disciplinasRecuperadas: number;
  /** Soma dos códigos corrigidos nos itens APLICÁVEIS. */
  codigosCorrigidos: number;
}

/** Um item do lote já com a prévia resolvida (ou com o motivo de não
 * ter prévia). previewStatus só existe para itens 'unico' com prévia. */
export interface BatchPreviewItem {
  classification: BatchClassification;
  preview?: TranscriptRefreshPreview;
  previewStatus?: BatchPreviewStatus;
}

export function summarizeBatch(items: readonly BatchPreviewItem[]): BatchSummary {
  const s: BatchSummary = {
    totalArquivos: items.length, aplicaveis: 0, jaAtualizados: 0, bloqueados: 0,
    semHistorico: 0, ambiguos: 0, duplicadosNoLote: 0, errosLeitura: 0,
    disciplinasRecuperadas: 0, codigosCorrigidos: 0,
  };
  for (const item of items) {
    switch (item.classification.kind) {
      case 'erro_leitura': s.errosLeitura += 1; break;
      case 'sem_historico': s.semHistorico += 1; break;
      case 'ambiguo': s.ambiguos += 1; break;
      case 'duplicado_lote': s.duplicadosNoLote += 1; break;
      case 'unico':
        if (item.previewStatus === 'aplicavel') {
          s.aplicaveis += 1;
          s.disciplinasRecuperadas += item.preview?.added ?? 0;
          s.codigosCorrigidos += item.preview?.codeCorrections ?? 0;
        } else if (item.previewStatus === 'ja_atualizado') s.jaAtualizados += 1;
        else if (item.previewStatus === 'bloqueado') s.bloqueados += 1;
        break;
    }
  }
  return s;
}

/** Resultado da aplicação de um item do lote. 'pulado' cobre tudo o
 * que não é aplicável — o motivo vai em message, para a tela mostrar
 * item a item por que não entrou. */
export interface BatchApplyOutcome {
  status: 'aplicado' | 'falhou' | 'pulado';
  message?: string;
  result?: TranscriptRefreshResult;
}

const SKIP_REASON: Record<Exclude<BatchPreviewStatus, 'aplicavel'>, string> = {
  bloqueado: 'Pulado: há disciplina(s) gravada(s) não reencontrada(s) nesta leitura (missing > 0) — conferir individualmente.',
  ja_atualizado: 'Pulado: a leitura gravada já está atualizada — nada a recuperar.',
};

/** Aplica o lote EM SEQUÊNCIA via refresh_apply, só nos itens
 * aplicáveis. A falha de um item é registrada nele e NÃO interrompe
 * os seguintes (cada aplicação é uma transação própria no servidor).
 * onStart/onSettled/onProgress avisam a tela para mostrar o progresso
 * n de N e o resultado linha a linha, conforme cada item conclui. */
export async function runBatchApply(
  items: readonly BatchPreviewItem[],
  applyOne: (item: BatchPreviewItem & { classification: Extract<BatchClassification, { kind: 'unico' }> }) =>
    Promise<TranscriptRefreshResult>,
  hooks?: { onStart?: (index: number) => void;
    onSettled?: (index: number, outcome: BatchApplyOutcome) => void;
    onProgress?: (done: number, total: number) => void },
): Promise<BatchApplyOutcome[]> {
  const outcomes: BatchApplyOutcome[] = new Array(items.length);
  let done = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    hooks?.onStart?.(i);
    if (item.classification.kind !== 'unico') {
      outcomes[i] = { status: 'pulado', message: 'Pulado: sem histórico único para atualizar.' };
    } else if (item.previewStatus !== 'aplicavel') {
      outcomes[i] = { status: 'pulado',
        message: item.previewStatus ? SKIP_REASON[item.previewStatus]
          : 'Pulado: prévia não calculada.' };
    } else {
      try {
        const result = await applyOne(item as BatchPreviewItem &
          { classification: Extract<BatchClassification, { kind: 'unico' }> });
        outcomes[i] = { status: 'aplicado', result };
      } catch (e) {
        outcomes[i] = { status: 'falhou',
          message: e instanceof Error ? e.message : 'Operação recusada pelo servidor.' };
      }
    }
    done += 1;
    hooks?.onSettled?.(i, outcomes[i]);
    hooks?.onProgress?.(done, items.length);
  }
  return outcomes;
}
