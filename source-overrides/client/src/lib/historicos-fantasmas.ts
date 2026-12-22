/**
 * Fantasmas e anomalias — classificação SOMENTE LEITURA dos históricos
 * importados, para a área "Fantasmas e anomalias" do painel de Históricos
 * e trajetória. Nenhuma função aqui altera dado algum: a área só mostra
 * registros sinalizados, com a linguagem do princípio do usuário —
 * categorias de sinal são CANDIDATOS (a confirmação de fantasma exige
 * cruzar frequência e financeiro, fontes que não estão nesta lista) e
 * nada aqui sugere excluir ou corrigir registro.
 *
 * Definições (dossiê de identificação de 2026-12-21, consolidado na
 * relação aprovada de 2026-12-22):
 *  - matricula_anomala: matrícula gravada com tamanho diferente de 8
 *    dígitos. É onde caem os 4 truncados identificados (exibidas 0770021,
 *    1200021, 4700001, 2300021). Anomalia de FORMATO do registro, não
 *    veredito sobre o aluno: o caso 2300021 é o ÚNICO histórico da aluna
 *    (a matrícula real é 23000211) — excluir o registro apagaria o
 *    histórico dela. Cada caso é conferido individualmente, fora daqui.
 *  - sinal_forte (candidato): média global 0,00 e/ou nenhuma disciplina
 *    aprovada e nenhuma em curso. No dossiê: média 0,00 (76) ∪ nenhuma
 *    aprovada e nada em curso (56) = 87 candidatos.
 *  - todas_rf (candidato): subgrupo do sinal forte — TODAS as
 *    disciplinas reprovadas por falta (RF). No dossiê: 10, contidos no
 *    sinal forte.
 *  - sinal_fraco (candidato): nenhuma disciplina aprovada, mas COM
 *    disciplinas em curso — comportamento compatível com aluno
 *    ingressante; baixa prioridade. No dossiê: 20.
 *  - sem_disciplinas: histórico gravado com 0 disciplinas. NÃO é
 *    fantasma: é falha de leitura do documento (o leitor não extraiu
 *    nenhuma linha) — pendência de leitura/reimportação. No dossiê: 5.
 * Um registro pode cair em mais de uma categoria (as categorias se
 * sobrepõem, como na relação aprovada).
 *
 * Cobertura dos dados: o painel carrega RESUMOS por histórico (a RPC
 * 'list' de vertice_student_transcripts devolve metadados e os snapshots
 * de média/reprovações gravados na importação — sem as disciplinas).
 * Desses resumos saem, completas, as categorias matricula_anomala e
 * sem_disciplinas e o ramo "média 0,00" do sinal_forte. Os ramos que
 * dependem das contagens por situação (aprovadas/em curso/RF) só são
 * calculados para registros que tragam `situations` — a análise declara
 * a cobertura em vez de fingir zero: sem nenhuma contagem na lista,
 * todas_rf e sinal_fraco ficam NÃO CALCULÁVEIS e o sinal_forte fica
 * PARCIAL (só o ramo da média). Quando o servidor expuser as contagens
 * por histórico, as mesmas funções passam a valer pela definição cheia,
 * sem mudar a tela.
 *
 * CPF NÃO entra: o documento-fonte traz CPF no cabeçalho, mas ele não é
 * lido para o registro nem devolvido pela RPC — a categoria "mesmo CPF
 * em 2 matrículas" não é computável com os dados que o painel carrega e
 * fica fora desta versão (não se inventa fonte de dados).
 */
import { APPROVED_SITUATIONS, type SituationCode } from './historicos-aluno';
import { paginateTranscripts, type TranscriptPage } from './historicos-lista';

/** Contagens das disciplinas de um histórico por situação, quando a
 * fonte as fornece (detalhe do histórico). `total` é o denominador das
 * categorias por situação; `approved` conta AD/AF/AC/EQ/TR (o vocabulário
 * de aprovadas de historicos-aluno), `inProgress` conta CU (cursando) e
 * `rf` conta só RF (reprovado por falta — RN é por nota e não entra). */
export interface GhostSituationCounts {
  total: number; approved: number; inProgress: number; rf: number;
}

/** Registro mínimo para a classificação: TranscriptSummary
 * (historicos-aluno-api) o satisfaz estruturalmente. `situations` é
 * opcional porque a lista de resumos não o carrega — ver a cobertura no
 * cabeçalho. */
export interface GhostRecordInput {
  id: string; enrollment: string; studentName: string;
  courseId: string; courseName: string;
  matrixId: string; matrixLabel: string; matrixVersion: number;
  entryCount: number;
  overallAverage: number | null;
  /** Snapshot de reprovações RF+RN da importação: contexto exibido na
   * linha, nunca critério sozinho de categoria (RF e RN vêm somados). */
  failureCount: number | null;
  situations?: GhostSituationCounts | null;
}

export type GhostCategoryId =
  | 'matricula_anomala' | 'sinal_forte' | 'todas_rf' | 'sinal_fraco' | 'sem_disciplinas';

export type GhostCategoryKind = 'anomalia' | 'candidato' | 'falha_leitura';

export interface GhostCategoryMeta {
  id: GhostCategoryId;
  label: string;
  kind: GhostCategoryKind;
  description: string;
}

/** Ordem canônica das categorias (resumo, filtro e selos da lista). */
export const GHOST_CATEGORIES: GhostCategoryMeta[] = [
  {
    id: 'matricula_anomala', label: 'Matrícula anômala', kind: 'anomalia',
    description: 'Matrícula gravada com tamanho diferente de 8 dígitos (ex.: truncada na importação). '
      + 'É anomalia do registro, não veredito sobre o aluno: pode ser duplicata de um registro correto '
      + 'ou o único histórico do aluno — cada caso é conferido individualmente, fora desta área.',
  },
  {
    id: 'sinal_forte', label: 'Sinal forte — candidato', kind: 'candidato',
    description: 'Média global 0,00 e/ou nenhuma disciplina aprovada e nenhuma em curso. '
      + 'Candidato a fantasma por inatividade: a confirmação exige frequência e financeiro.',
  },
  {
    id: 'todas_rf', label: 'Todas RF — candidato', kind: 'candidato',
    description: 'Subgrupo mais grave do sinal forte: todas as disciplinas reprovadas por falta.',
  },
  {
    id: 'sinal_fraco', label: 'Sinal fraco — candidato', kind: 'candidato',
    description: 'Nenhuma disciplina aprovada, mas com disciplinas em curso — compatível com aluno '
      + 'ingressante ou em primeira matrícula; baixa prioridade.',
  },
  {
    id: 'sem_disciplinas', label: 'Sem disciplinas lidas — falha de leitura', kind: 'falha_leitura',
    description: 'Histórico gravado com 0 disciplinas: o leitor não extraiu nenhuma linha do documento. '
      + 'Não é fantasma — é pendência de leitura/reimportação.',
  },
];

export const GHOST_CATEGORY_META: Record<GhostCategoryId, GhostCategoryMeta> =
  Object.fromEntries(GHOST_CATEGORIES.map(c => [c.id, c])) as Record<GhostCategoryId, GhostCategoryMeta>;

/** Categorias cuja definição depende das contagens por situação. */
const SITUATION_CATEGORIES: GhostCategoryId[] = ['todas_rf', 'sinal_fraco'];

/** Contagens por situação a partir das disciplinas (detalhe do
 * histórico): aprovadas = AD/AF/AC/EQ/TR; em curso = CU; RF = só RF. */
export function situationCountsFromEntries(
  entries: readonly { situation: string }[],
): GhostSituationCounts {
  let approved = 0; let inProgress = 0; let rf = 0;
  for (const e of entries) {
    if (APPROVED_SITUATIONS.includes(e.situation as SituationCode)) approved += 1;
    else if (e.situation === 'CU') inProgress += 1;
    else if (e.situation === 'RF') rf += 1;
  }
  return { total: entries.length, approved, inProgress, rf };
}

/**
 * Classifica UM registro. Devolve as categorias na ordem canônica
 * (GHOST_CATEGORIES); um registro pode ter várias ou nenhuma.
 * Ramos por situação exigem `situations` com total > 0: histórico sem
 * nenhuma disciplina lida é falha de leitura (sem_disciplinas), nunca
 * sinal de inatividade — sem disciplina, não há comportamento do aluno
 * para medir.
 */
export function classifyGhostRecord(input: GhostRecordInput): GhostCategoryId[] {
  const out: GhostCategoryId[] = [];
  if (input.enrollment.trim().length !== 8) out.push('matricula_anomala');
  const s = input.situations ?? null;
  const hasSituations = s !== null && s.total > 0;
  const noApprovedNoProgress = hasSituations && s.approved === 0 && s.inProgress === 0;
  const mediaZero = input.overallAverage !== null && input.overallAverage === 0;
  if (mediaZero || noApprovedNoProgress) out.push('sinal_forte');
  if (hasSituations && s.rf === s.total) out.push('todas_rf');
  if (hasSituations && s.approved === 0 && s.inProgress > 0) out.push('sinal_fraco');
  if (input.entryCount === 0) out.push('sem_disciplinas');
  return out;
}

export interface GhostFinding {
  id: string; enrollment: string; studentName: string;
  courseId: string; courseName: string;
  matrixId: string; matrixLabel: string; matrixVersion: number;
  entryCount: number; overallAverage: number | null; failureCount: number | null;
  categories: GhostCategoryId[];
}

export interface GhostAnalysis {
  /** Universo analisado (todos os históricos da lista carregada). */
  totalRecords: number;
  /** Contagem por categoria — um registro conta em cada categoria sua. */
  counts: Record<GhostCategoryId, number>;
  /** Registros distintos com ao menos uma categoria. */
  flagged: number;
  findings: GhostFinding[];
  /** Registros que trouxeram contagens por situação. */
  recordsWithSituations: number;
  /** Categorias NÃO calculáveis com os dados carregados: o contador
   * delas é desconhecido, não zero (nenhum registro trouxe contagens). */
  unavailableCategories: GhostCategoryId[];
  /** Categorias calculadas só parcialmente (contagem é piso, não o
   * total da definição): sinal_forte sem o ramo das contagens, ou
   * qualquer categoria por situação quando só parte da lista as traz. */
  partialCategories: GhostCategoryId[];
}

/** Gravidade para ordenar a lista: a categoria mais grave do registro
 * manda (anômala → todas RF → sinal forte → sinal fraco → sem
 * disciplinas); desempate por curso, matriz e matrícula. */
const SEVERITY_RANK: Record<GhostCategoryId, number> = {
  matricula_anomala: 0, todas_rf: 1, sinal_forte: 2, sinal_fraco: 3, sem_disciplinas: 4,
};

export function analyzeGhosts(list: readonly GhostRecordInput[]): GhostAnalysis {
  const counts: Record<GhostCategoryId, number> = {
    matricula_anomala: 0, sinal_forte: 0, todas_rf: 0, sinal_fraco: 0, sem_disciplinas: 0,
  };
  const findings: GhostFinding[] = [];
  let recordsWithSituations = 0;
  for (const t of list) {
    if (t.situations != null && t.situations.total > 0) recordsWithSituations += 1;
    const categories = classifyGhostRecord(t);
    if (!categories.length) continue;
    for (const c of categories) counts[c] += 1;
    findings.push({
      id: t.id, enrollment: t.enrollment, studentName: t.studentName,
      courseId: t.courseId, courseName: t.courseName,
      matrixId: t.matrixId, matrixLabel: t.matrixLabel, matrixVersion: t.matrixVersion,
      entryCount: t.entryCount, overallAverage: t.overallAverage, failureCount: t.failureCount,
      categories,
    });
  }
  findings.sort((a, b) =>
    Math.min(...a.categories.map(c => SEVERITY_RANK[c])) - Math.min(...b.categories.map(c => SEVERITY_RANK[c]))
    || a.courseName.localeCompare(b.courseName, 'pt-BR')
    || a.matrixLabel.localeCompare(b.matrixLabel, 'pt-BR')
    || a.matrixVersion - b.matrixVersion
    || a.enrollment.localeCompare(b.enrollment, 'pt-BR'));
  const unavailableCategories: GhostCategoryId[] = [];
  const partialCategories: GhostCategoryId[] = [];
  if (list.length > 0 && recordsWithSituations === 0) {
    unavailableCategories.push(...SITUATION_CATEGORIES);
    partialCategories.push('sinal_forte');
  } else if (recordsWithSituations < list.length) {
    partialCategories.push('sinal_forte', ...SITUATION_CATEGORIES);
  }
  return {
    totalRecords: list.length, counts, flagged: findings.length, findings,
    recordsWithSituations, unavailableCategories, partialCategories,
  };
}

export interface GhostFilters {
  /** Busca livre: trecho da matrícula ou do nome (sem acento/caixa). */
  query: string;
  /** '' = todas as categorias. */
  category: GhostCategoryId | '';
  courseId: string;
  matrixId: string;
}

export const EMPTY_GHOST_FILTERS: GhostFilters = { query: '', category: '', courseId: '', matrixId: '' };

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
}

export function filterGhostFindings(
  findings: readonly GhostFinding[], filters: GhostFilters,
): GhostFinding[] {
  const query = normalizeText(filters.query);
  return findings.filter(f => {
    if (filters.category && !f.categories.includes(filters.category)) return false;
    if (filters.courseId && f.courseId !== filters.courseId) return false;
    if (filters.matrixId && f.matrixId !== filters.matrixId) return false;
    if (query) {
      const inEnrollment = f.enrollment.toLocaleLowerCase('pt-BR').includes(query);
      if (!inEnrollment && !normalizeText(f.studentName).includes(query)) return false;
    }
    return true;
  });
}

export const GHOST_PAGE_SIZE = 25;

export function paginateGhostFindings(
  findings: readonly GhostFinding[], page: number, pageSize: number = GHOST_PAGE_SIZE,
): TranscriptPage<GhostFinding> {
  return paginateTranscripts(findings, page, pageSize);
}
