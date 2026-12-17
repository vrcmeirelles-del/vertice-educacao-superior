import type { Row } from "./area";
import { repositorySummary } from "./repository";

/**
 * platform-kpis.ts — fonte única das agregações exibidas na visão geral
 * Master, no Financeiro e no BI Vértice.
 *
 * Contexto (conferência de 17/12/2026): as três telas divergiam porque cada
 * uma agregava de um jeito — o MasterHub selecionava a coluna inexistente
 * `package` de vertice_contracts (a real é `package_code`), a consulta falhava
 * inteira e os contadores zeravam em silêncio; o BI fixava o MRR como
 * "Não calculado" mesmo existindo a visão financeira v_mrr_by_tier; e
 * documentos/achados do BI vinham da view legada v_doc_health
 * (vertice_documents), enquanto as páginas de instituição contam exigências
 * do repositório (validados/total) e achados de vertice_diagnosis_items.
 */

export interface ContractLike {
  institution_id?: unknown;
  status?: unknown;
  student_count?: unknown;
}

const norm = (value: unknown) => String(value ?? "").trim().toLowerCase();

export function isActiveContractStatus(status: unknown) {
  return ["active", "ativo"].includes(norm(status));
}

export function isTrialContractStatus(status: unknown) {
  return norm(status) === "trial";
}

export interface ContractCounts {
  active: number;
  trials: number;
  /** Alunos em contratos ativos + trial (mesma base do card do Financeiro). */
  students: number;
}

export function countContracts(
  contracts: ContractLike[],
  institutionIds?: ReadonlySet<string>,
): ContractCounts {
  let active = 0;
  let trials = 0;
  let students = 0;
  for (const contract of contracts) {
    if (institutionIds && !institutionIds.has(String(contract.institution_id)))
      continue;
    const isActive = isActiveContractStatus(contract.status);
    const isTrial = isTrialContractStatus(contract.status);
    if (isActive) active++;
    if (isTrial) trials++;
    if (isActive || isTrial)
      students += Number(contract.student_count ?? 0) || 0;
  }
  return { active, trials, students };
}

/** MRR por tier a partir de v_mrr_by_tier (fonte da visão financeira). */
export function mrrByTier(
  rows: { tier?: unknown; mrr?: unknown }[] | null | undefined,
) {
  const find = (tier: string) =>
    Number(rows?.find((row) => norm(row.tier) === tier)?.mrr ?? 0) || 0;
  return { superior: find("superior"), escolas: find("escolas") };
}

/** Ticket médio só existe com contrato ativo; sem base, não é zero. */
export function avgTicket(mrr: number, activeContracts: number) {
  return activeContracts > 0 ? mrr / activeContracts : null;
}

/**
 * Seções de reconhecimento excluídas do KPI documental da instituição
 * (mesmo recorte do Workspace): o KPI conta as exigências do instrumento.
 */
export const RECOGNITION_SECTIONS = [
  "recredenciamento_2017",
  "novo_instrumento_2026_institucional",
  "novo_instrumento_2026_curso",
] as const;

export interface InstitutionDocHealth {
  /** Exigências documentais aplicáveis (total do KPI da instituição). */
  total: number;
  validated: number;
  /** Exigências vencidas sem documento validado. */
  late: number;
  returned: number;
  /** Achados do diagnóstico ainda não resolvidos. */
  openFindings: number;
}

/**
 * Documentos e achados de uma instituição com exatamente a mesma definição
 * da página da instituição (Workspace): repositorySummary sobre as
 * exigências fora das seções de reconhecimento e achados de
 * vertice_diagnosis_items com status diferente de "resolvido".
 */
export function institutionDocHealth(
  institutionId: string,
  requests: Row[],
  files: Row[],
  diagnosis: Row[],
  date?: string,
): InstitutionDocHealth {
  const scopedRequests = requests.filter(
    (request) =>
      String(request.institution_id) === institutionId &&
      !(RECOGNITION_SECTIONS as readonly string[]).includes(
        String(request.repository_section ?? ""),
      ),
  );
  const requestIds = new Set(scopedRequests.map((request) => String(request.id)));
  const scopedFiles = files.filter((file) =>
    requestIds.has(String(file.request_id)),
  );
  const summary = repositorySummary(scopedRequests, scopedFiles, date);
  const openFindings = diagnosis.filter(
    (item) =>
      String(item.institution_id) === institutionId &&
      norm(item.status) !== "resolvido",
  ).length;
  return {
    total: summary.total,
    validated: summary.validated,
    late: summary.late,
    returned: summary.returned,
    openFindings,
  };
}

export function platformDocTotals(
  health: Iterable<InstitutionDocHealth>,
): InstitutionDocHealth {
  const totals: InstitutionDocHealth = {
    total: 0,
    validated: 0,
    late: 0,
    returned: 0,
    openFindings: 0,
  };
  for (const item of health) {
    totals.total += item.total;
    totals.validated += item.validated;
    totals.late += item.late;
    totals.returned += item.returned;
    totals.openFindings += item.openFindings;
  }
  return totals;
}
