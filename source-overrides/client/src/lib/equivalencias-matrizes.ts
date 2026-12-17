/**
 * Matrizes e Integralização 360° — etapa 3a: ajuste de matrizes por equivalências.
 *
 * Motor puro e testável de candidatos entre duas matrizes HOSPEDADAS.
 * Regra do Virgilio (17/12/2026): o que for lógico faz o casamento sem
 * revisão humana; o que for divergente fica como pendência. Casamento lógico
 * = determinístico e sem ambiguidade (código exato, ou nome normalizado exato
 * + mesma CH + período compatível, candidato único, sem conflito) — aplicado
 * automaticamente com registro de auditoria e reversível. Todo o resto nasce
 * como pendência de validação humana com evidência e estado.
 * Semântica herdada de inteligencia-curricular.ts (razão de carga e cobertura
 * de tópicos), estendida com código, nome, período, tipo e classe — as grades
 * importadas não têm tópicos nem código oficial.
 */
import { normalizeName, type ComponentKind } from '@/lib/matrizes-integralizacao';

export interface EqComponent {
  id?: string;
  code: string;
  name: string;
  nameNorm?: string;
  period: number;
  kind: ComponentKind;
  classCode?: string;
  hoursTotal: number;
  repeatable: boolean;
  topics?: string[];
}

export interface EqAlias {
  nameNormOrigem: string;
  targetCode: string;
}

export interface EqPolicy {
  /** Confiança mínima para propor candidata (abaixo: só busca manual). */
  minConfidence: number;
  /** Confiança de candidata forte (com CH compatível). */
  strongConfidence: number;
  /** Razão de CH mínima p/ integral homologável com fundamento. */
  integralMinRatio: number;
  /** Razão de CH mínima p/ parcial com complementação em 1→1. */
  partialMinRatio: number;
}

export const DEFAULT_EQ_POLICY: EqPolicy = {
  minConfidence: 0.6,
  strongConfidence: 0.9,
  integralMinRatio: 0.75,
  partialMinRatio: 0.5,
};

export type EqMatchKind = 'codigo_exato' | 'nome_exato' | 'alias' | 'similaridade' | 'conjunto' | 'grupo';
export type EqOutcome = 'integral' | 'parcial_complementacao' | 'grupo_ch';

export interface EqCandidate {
  targetCode: string;
  sourceCodes: string[];
  matchKind: EqMatchKind;
  confidence: number;
  /** Razão CH origem(s)/destino (sem teto; >1 é excedente). */
  hoursRatio: number;
  outcome: EqOutcome;
  /** Casamento lógico: determinístico, sem ambiguidade, aplicado sem revisão. */
  exact: boolean;
  /** Regra do casamento automático (auditoria), quando exact. */
  autoRule?: string;
  /** N→1 e grupo sempre exigem revisão humana item a item. */
  needsReview: boolean;
  evidence: string[];
}

export interface EqConflict {
  targetCode: string;
  sourceCodes: string[];
  reason: string;
}

export interface EqExistingItem {
  targetCode: string | null;
  sourceCodes: string[];
  state: 'candidata' | 'homologada' | 'indeferida' | 'revogada';
}

const STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'as', 'os', 'em', 'para', 'com', 'ao', 'à']);
const ROMAN: Record<string, number> = {
  i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12,
};

/** Códigos gerados na importação (CMP-001) não são identidade oficial. */
export function isGeneratedCode(code: string): boolean {
  return /^CMP-\d+$/i.test(code.trim());
}

function tokens(name: string): string[] {
  return normalizeName(name).split(' ').filter(t => t && !STOPWORDS.has(t));
}

/** Numeral de sequência ao fim do nome (I, II, 1, 2…), quando houver. */
export function sequenceNumber(name: string): number | null {
  const parts = normalizeName(name).split(' ').filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last) return null;
  if (/^\d{1,2}$/.test(last)) return Number(last);
  return ROMAN[last] ?? null;
}

/**
 * Compatibilidade de tipo: estágio/TCC/AC/extensão nunca equivalem a
 * componente teórica (obrigatória/optativa) e vice-versa.
 */
export function kindsCompatible(source: ComponentKind, target: ComponentKind): boolean {
  const theoretical = (k: ComponentKind) => k === 'obrigatoria' || k === 'optativa';
  if (theoretical(source) && theoretical(target)) return true;
  return source === target;
}

export function hoursOutcome(ratio: number, policy: EqPolicy = DEFAULT_EQ_POLICY): EqOutcome | null {
  if (ratio >= policy.integralMinRatio) return 'integral';
  if (ratio >= policy.partialMinRatio) return 'parcial_complementacao';
  return null;
}

function nameSimilarity(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  const inter = [...ta].filter(t => tb.has(t)).length;
  const jaccard = inter / new Set([...ta, ...tb]).size;
  const containment = inter / Math.min(ta.size, tb.size);
  return Math.max(jaccard, containment * 0.9);
}

function topicCoverage(source: EqComponent, target: EqComponent): number | null {
  if (!target.topics?.length || !source.topics?.length) return null;
  const targetTopics = [...new Set(target.topics.map(t => normalizeName(t)))];
  const sourceTopics = new Set(source.topics.map(t => normalizeName(t)));
  return targetTopics.filter(t => sourceTopics.has(t)).length / targetTopics.length;
}

interface Scored {
  candidate: EqCandidate;
}

function scorePair(
  source: EqComponent,
  target: EqComponent,
  aliases: EqAlias[],
  policy: EqPolicy,
): Scored | null {
  if (!kindsCompatible(source.kind, target.kind)) return null;
  const seqSource = sequenceNumber(source.name);
  const seqTarget = sequenceNumber(target.name);
  if (seqSource !== null && seqTarget !== null && seqSource !== seqTarget) return null;
  if (source.repeatable !== target.repeatable && source.kind !== target.kind) return null;
  if (!target.hoursTotal || target.hoursTotal <= 0) return null;

  const ratio = source.hoursTotal / target.hoursTotal;
  const outcome = hoursOutcome(ratio, policy);
  if (!outcome) return null; // CH < 50% em 1→1 nunca é proposta sozinha.

  const sourceNorm = source.nameNorm ?? normalizeName(source.name);
  const targetNorm = target.nameNorm ?? normalizeName(target.name);
  const evidence: string[] = [];
  let matchKind: EqMatchKind;
  let confidence: number;

  const codeExact =
    source.code.trim().toLowerCase() === target.code.trim().toLowerCase() &&
    (!isGeneratedCode(source.code) || sourceNorm === targetNorm);
  const aliasHit = aliases.some(
    a => a.nameNormOrigem === sourceNorm && a.targetCode.toLowerCase() === target.code.toLowerCase(),
  );

  if (codeExact && sourceNorm === targetNorm) {
    matchKind = 'codigo_exato';
    confidence = 1;
    evidence.push(`código e nome idênticos (${source.code})`);
  } else if (codeExact) {
    matchKind = 'codigo_exato';
    confidence = 0.97;
    evidence.push(`código oficial idêntico (${source.code})`);
  } else if (sourceNorm === targetNorm) {
    matchKind = 'nome_exato';
    confidence = 0.98;
    evidence.push('nome normalizado idêntico');
  } else if (aliasHit) {
    matchKind = 'alias';
    confidence = 0.95;
    evidence.push('alias aprendido de confirmação anterior');
  } else {
    matchKind = 'similaridade';
    const name = nameSimilarity(source.name, target.name);
    if (name <= 0) return null;
    const periodScore = Math.max(0, 1 - Math.abs(source.period - target.period) / 4);
    const kindScore = source.kind === target.kind ? 1 : 0.7;
    const classScore =
      source.classCode && target.classCode
        ? source.classCode.trim().toUpperCase() === target.classCode.trim().toUpperCase() ? 1 : 0.4
        : 0.7;
    const topics = topicCoverage(source, target);
    confidence =
      name * 0.6 +
      Math.min(1, ratio) * 0.18 +
      periodScore * 0.1 +
      kindScore * 0.06 +
      classScore * 0.06;
    if (topics !== null) {
      confidence = confidence * 0.8 + topics * 0.2;
      evidence.push(`cobertura de tópicos ${Math.round(topics * 100)}%`);
    }
    evidence.push(`similaridade de nome ${Math.round(name * 100)}%`);
  }

  evidence.push(`CH ${source.hoursTotal}h × ${target.hoursTotal}h (${Math.round(ratio * 100)}%)`);
  if (source.period !== target.period) evidence.push(`período ${source.period}º × ${target.period}º`);
  if (outcome === 'parcial_complementacao') evidence.push('CH parcial: exige complementação descrita');
  if (ratio > 1.25) evidence.push('excedente de CH não vira crédito automático');

  if (confidence < policy.minConfidence) return null;
  // Casamento lógico: identidade (código ou nome exato) + mesma CH + período
  // compatível (igual ou adjacente). Unicidade e ausência de conflito são
  // conferidas em generateCandidates, que pode rebaixar para pendência.
  const exact =
    (matchKind === 'codigo_exato' || matchKind === 'nome_exato') &&
    ratio === 1 &&
    Math.abs(source.period - target.period) <= 1;
  return {
    candidate: {
      targetCode: target.code,
      sourceCodes: [source.code],
      matchKind,
      confidence: Math.round(confidence * 1000) / 1000,
      hoursRatio: Math.round(ratio * 1000) / 1000,
      outcome,
      exact,
      autoRule: exact
        ? matchKind === 'codigo_exato'
          ? 'código exato + mesma CH + período compatível'
          : 'nome normalizado exato + mesma CH + período compatível'
        : undefined,
      needsReview: !exact,
      evidence,
    },
  };
}

/**
 * Candidatos por componente de destino (até 3, melhores primeiro), mais
 * conflitos com itens já homologados. Origem consumida ou destino coberto
 * nunca viram proposta nova: viram conflito para a fila de revisão.
 */
export function generateCandidates(
  source: EqComponent[],
  target: EqComponent[],
  aliases: EqAlias[] = [],
  policy: EqPolicy = DEFAULT_EQ_POLICY,
  existing: EqExistingItem[] = [],
): { candidates: EqCandidate[]; conflicts: EqConflict[] } {
  const homologated = existing.filter(i => i.state === 'homologada');
  const consumedSources = new Set(homologated.flatMap(i => i.sourceCodes.map(c => c.toLowerCase())));
  const coveredTargets = new Set(
    homologated.map(i => i.targetCode?.toLowerCase()).filter((c): c is string => Boolean(c)),
  );

  const candidates: EqCandidate[] = [];
  const conflicts: EqConflict[] = [];

  for (const t of target) {
    const scored: EqCandidate[] = [];
    for (const s of source) {
      const result = scorePair(s, t, aliases, policy);
      if (!result) continue;
      const c = result.candidate;
      if (coveredTargets.has(t.code.toLowerCase())) {
        conflicts.push({
          targetCode: t.code,
          sourceCodes: c.sourceCodes,
          reason: 'Destino já coberto por item homologado neste conjunto.',
        });
        continue;
      }
      if (c.sourceCodes.some(code => consumedSources.has(code.toLowerCase()))) {
        conflicts.push({
          targetCode: t.code,
          sourceCodes: c.sourceCodes,
          reason: 'Origem já consumida por item homologado neste conjunto.',
        });
        continue;
      }
      scored.push(c);
    }
    scored.sort((a, b) => b.confidence - a.confidence || b.hoursRatio - a.hoursRatio);
    const top = scored.slice(0, 3);
    candidates.push(...top);

    // N→1: só quando nenhum 1→1 forte cobre o destino. Sempre revisão humana.
    const hasStrong = top.some(c => c.confidence >= policy.strongConfidence && c.outcome === 'integral');
    if (!hasStrong && !coveredTargets.has(t.code.toLowerCase()) && t.hoursTotal > 0) {
      const pool = source
        .filter(s => kindsCompatible(s.kind, t.kind))
        .filter(s => !consumedSources.has(s.code.toLowerCase()))
        .filter(s => nameSimilarity(s.name, t.name) > 0)
        .filter(s => {
          const a = sequenceNumber(s.name);
          const b = sequenceNumber(t.name);
          return a === null || b === null || a === b;
        })
        .slice(0, 12);
      let bestPair: EqCandidate | null = null;
      for (let i = 0; i < pool.length; i += 1) {
        for (let j = i + 1; j < pool.length; j += 1) {
          const pair = [pool[i], pool[j]];
          const hours = pair.reduce((sum, s) => sum + s.hoursTotal, 0);
          const ratio = hours / t.hoursTotal;
          if (ratio < policy.integralMinRatio || ratio > 1.6) continue;
          const unionName = pair.map(s => s.name).join(' ');
          const name = nameSimilarity(unionName, t.name);
          if (name < 0.5) continue;
          const confidence = Math.min(0.89, name * 0.7 + Math.min(1, ratio) * 0.3);
          if (confidence < policy.minConfidence) continue;
          const candidate: EqCandidate = {
            targetCode: t.code,
            sourceCodes: pair.map(s => s.code),
            matchKind: 'conjunto',
            confidence: Math.round(confidence * 1000) / 1000,
            hoursRatio: Math.round(ratio * 1000) / 1000,
            outcome: 'integral',
            exact: false,
            needsReview: true,
            evidence: [
              `conjunto de ${pair.length} origens soma ${hours}h × ${t.hoursTotal}h (${Math.round(ratio * 100)}%)`,
              `cobertura de nome do conjunto ${Math.round(name * 100)}%`,
              'N→1 sempre exige revisão item a item',
            ],
          };
          if (!bestPair || candidate.confidence > bestPair.confidence) bestPair = candidate;
        }
      }
      if (bestPair) candidates.push(bestPair);
    }
  }

  // Unicidade do casamento lógico: se um destino tem mais de um candidato
  // exato, ou uma origem casa exato com mais de um destino, há ambiguidade —
  // rebaixa para pendência de validação humana, nunca casa sozinho.
  const exactPerTarget = new Map<string, number>();
  const exactPerSource = new Map<string, number>();
  for (const c of candidates) {
    if (!c.exact) continue;
    exactPerTarget.set(c.targetCode, (exactPerTarget.get(c.targetCode) ?? 0) + 1);
    for (const code of c.sourceCodes) {
      exactPerSource.set(code, (exactPerSource.get(code) ?? 0) + 1);
    }
  }
  for (const c of candidates) {
    if (!c.exact) continue;
    const ambiguous =
      (exactPerTarget.get(c.targetCode) ?? 0) > 1 ||
      c.sourceCodes.some(code => (exactPerSource.get(code) ?? 0) > 1);
    if (ambiguous) {
      c.exact = false;
      c.autoRule = undefined;
      c.needsReview = true;
      c.evidence = [...c.evidence, 'ambiguidade: mais de um casamento exato possível — pendência de validação'];
    }
  }

  return { candidates, conflicts };
}

/** Casamentos lógicos: aplicados automaticamente, com auditoria e reversíveis. */
export function logicalMatches(candidates: EqCandidate[]): EqCandidate[] {
  const byTarget = new Map<string, EqCandidate>();
  for (const c of candidates) {
    if (!c.exact) continue;
    const current = byTarget.get(c.targetCode);
    if (!current || c.confidence > current.confidence) byTarget.set(c.targetCode, c);
  }
  return [...byTarget.values()].sort((a, b) => a.targetCode.localeCompare(b.targetCode));
}

/** Fundamento de auditoria gravado no item casado automaticamente. */
export function autoMatchFundamento(candidate: EqCandidate): string {
  return `Casamento automático — regra: ${candidate.autoRule ?? 'casamento lógico determinístico'}; evidência: ${candidate.evidence.join('; ')}. Reversível por decisão humana registrada.`;
}

export interface EqSimulationItem {
  targetCode: string | null;
  targetGroupKind?: string | null;
  sourceCodes: string[];
  outcome: EqOutcome;
  state: 'candidata' | 'homologada' | 'indeferida' | 'revogada';
  hoursRecognized?: number;
}

export interface EqSimulation {
  coveredTargets: number;
  totalTargets: number;
  hoursRecognized: number;
  hoursPending: number;
  residualSourceHours: number;
  residualSources: string[];
  coveragePercent: number;
}

/** Simulação de impacto sem gravar: o que os itens homologados aproveitam. */
export function simulateEquivalence(
  source: EqComponent[],
  target: EqComponent[],
  items: EqSimulationItem[],
): EqSimulation {
  const targetByCode = new Map(target.map(t => [t.code.toLowerCase(), t]));
  const sourceByCode = new Map(source.map(s => [s.code.toLowerCase(), s]));
  const approved = items.filter(i => i.state === 'homologada');
  const covered = new Set<string>();
  const usedSources = new Set<string>();
  let hoursRecognized = 0;
  for (const item of approved) {
    for (const code of item.sourceCodes) usedSources.add(code.toLowerCase());
    if (item.targetCode) {
      const t = targetByCode.get(item.targetCode.toLowerCase());
      if (t && !covered.has(t.code.toLowerCase())) {
        covered.add(t.code.toLowerCase());
        hoursRecognized += Math.min(item.hoursRecognized ?? t.hoursTotal, t.hoursTotal);
      }
    } else if (item.hoursRecognized) {
      hoursRecognized += item.hoursRecognized;
    }
  }
  const totalTargetHours = target.reduce((sum, t) => sum + t.hoursTotal, 0);
  const residual = source.filter(s => !usedSources.has(s.code.toLowerCase()));
  return {
    coveredTargets: covered.size,
    totalTargets: target.length,
    hoursRecognized,
    hoursPending: Math.max(0, totalTargetHours - hoursRecognized),
    residualSourceHours: residual.reduce((sum, s) => sum + s.hoursTotal, 0),
    residualSources: residual.map(s => s.code),
    coveragePercent: target.length ? Math.round((covered.size / target.length) * 1000) / 10 : 0,
  };
}

export { normalizeName };
