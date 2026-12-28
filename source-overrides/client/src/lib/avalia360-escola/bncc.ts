/**
 * Catálogo BNCC das Escolas — regras puras (sem rede, sem React).
 *
 * O catálogo de cada escola versiona habilidades de duas origens:
 * 'nacional' (importadas da referência do produto, public.bncc_items — o
 * conteúdo vem do servidor a partir da referência; a escola não o reescreve)
 * e 'local' (complemento da escola, com código fora da referência nacional).
 * A chave estável da habilidade é a mesma do Avalia Escolar:
 * hab:<código>|<título> (skillKeyOf, em question.ts).
 * A estrutura de etapas/anos/componentes é a da BNCC já usada pelo
 * Planejamento do Professor (lib/teacher-planning) — fonte única.
 */
import {COMPONENTS, STAGES, YEARS, type Stage} from '@/lib/teacher-planning';
import {normalizeSkillPart, skillKeyOf} from './question';

export type BnccStage = Stage;
export type EscolaBnccOrigin = 'nacional' | 'local';

export interface EscolaBnccSkill {
  id?: string;
  code: string;
  title: string;
  description: string;
  stage: BnccStage;
  component: string;
  yearLabel: string;
  origin: EscolaBnccOrigin;
  bnccItemId?: string | null;
  skillKey?: string;
}

export interface EscolaBnccCatalogInfo {
  id: string; version: number; status: 'draft' | 'published' | 'archived';
  referenceNote: string; updatedAt: string;
}

export interface EscolaBnccCatalogData {
  catalog: EscolaBnccCatalogInfo | null;
  skills: EscolaBnccSkill[];
  publishedVersion: number | null;
  /** Quantidade de habilidades na referência nacional do produto (0 enquanto a carga oficial não é feita). */
  referenceCount: number;
  canWrite: boolean;
}

export interface EscolaBnccReferenceItem {
  id: string; code: string; stage: BnccStage; component: string; yearLabel: string; description: string;
}

export const BNCC_CATALOG_RULES = {
  version: 'bncc-catalogo-v1',
  codeMax: 40,
  titleMax: 200,
  descriptionMax: 8000,
  componentMax: 200,
  yearLabelMax: 60,
  referenceNoteMax: 2000,
  skillsMax: 2000,
} as const;

export {STAGES as BNCC_STAGES, YEARS as BNCC_YEARS, COMPONENTS as BNCC_COMPONENTS};
export const BNCC_STAGE_LABELS: Record<BnccStage, string> =
  Object.fromEntries(STAGES.map(s => [s.value, s.label])) as Record<BnccStage, string>;

/**
 * Etapa BNCC correspondente ao segmento da escola (vertice_school_segments).
 * 'eja' atravessa EF e EM — sem correspondência única, devolve null (sem filtro).
 */
export function stageForSegment(segment: string): BnccStage | null {
  switch (segment) {
    case 'infantil': return 'EI';
    case 'fundamental_1':
    case 'fundamental_2': return 'EF';
    case 'medio':
    case 'tecnico': return 'EM';
    default: return null;
  }
}

export function bnccSkillKey(skill: {code: string; title: string}): string {
  return skillKeyOf({code: skill.code, title: skill.title});
}

/** Espelho das validações do servidor (RPC vertice_escola_bncc_catalog, ação save). */
export function validateBnccSkill(skill: EscolaBnccSkill): string | null {
  const code = normalizeSkillPart(skill.code ?? '');
  const title = normalizeSkillPart(skill.title ?? '');
  if (!code || code.length > BNCC_CATALOG_RULES.codeMax) return 'Informe o código da habilidade (até 40 caracteres).';
  if (!title || title.length > BNCC_CATALOG_RULES.titleMax) return 'Informe o título da habilidade (até 200 caracteres).';
  if ((skill.description ?? '').length > BNCC_CATALOG_RULES.descriptionMax) return 'Descrição da habilidade muito longa (até 8.000 caracteres).';
  if (!STAGES.some(s => s.value === skill.stage)) return 'Escolha a etapa BNCC (Educação Infantil, Ensino Fundamental ou Ensino Médio).';
  const component = normalizeSkillPart(skill.component ?? '');
  if (!component || component.length > BNCC_CATALOG_RULES.componentMax) return 'Informe o componente curricular.';
  if ((skill.yearLabel ?? '').length > BNCC_CATALOG_RULES.yearLabelMax) return 'Ano/série muito longo (até 60 caracteres).';
  if (skill.origin === 'nacional' && !skill.bnccItemId) return 'Habilidade de origem nacional precisa vir da referência BNCC (use a importação).';
  if (skill.origin === 'local' && skill.bnccItemId) return 'Complemento local não referencia item da carga nacional.';
  return null;
}

/** Monta o payload da ação save: snapshot completo, normalizado, com a chave hab:. */
export function buildBnccSavePayload(skills: EscolaBnccSkill[], referenceNote: string, catalogId?: string | null) {
  return {
    ...(catalogId ? {catalogId} : {}),
    referenceNote: referenceNote.trim(),
    skills: skills.map(s => ({
      code: normalizeSkillPart(s.code),
      title: normalizeSkillPart(s.title),
      description: (s.description ?? '').trim(),
      stage: s.stage,
      component: normalizeSkillPart(s.component),
      yearLabel: (s.yearLabel ?? '').trim(),
      origin: s.origin,
      ...(s.origin === 'nacional' ? {bnccItemId: s.bnccItemId} : {}),
    })),
  };
}

/** Filtro local da lista (consulta por etapa/componente/ano e busca por código/texto). */
export function filterBnccSkills(skills: EscolaBnccSkill[], filters: {
  stage?: BnccStage | ''; component?: string; yearLabel?: string; query?: string;
}): EscolaBnccSkill[] {
  const q = (filters.query ?? '').trim().toLowerCase();
  return skills.filter(s => {
    if (filters.stage && s.stage !== filters.stage) return false;
    if (filters.component && s.component !== filters.component) return false;
    if (filters.yearLabel && s.yearLabel !== filters.yearLabel) return false;
    if (q && !(s.code.toLowerCase().includes(q) || s.title.toLowerCase().includes(q)
      || (s.description ?? '').toLowerCase().includes(q))) return false;
    return true;
  });
}

/** Opção de habilidade para o seletor do editor de questões do Avalia Escolar. */
export interface EscolaCatalogSkillOption { code: string; title: string; description: string; }
