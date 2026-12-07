// Simulação determinística da supervisão dos cursos de Medicina pelo Enamed.
// Portaria MEC nº 836/2026 (supervisão) e Portaria SERES/MEC nº 644/2026 (cautelares e dosimetria).
//
// ATENÇÃO: as faixas abaixo vêm de fontes secundárias (imprensa especializada, 04-07/12/2026).
// O texto oficial do DOU ainda não foi conferido. Lacunas ficam explícitas (status 'nao_informado')
// e nunca são preenchidas por suposição. Ao conferir o DOU, atualize as faixas e a versão.

export const ENAMED_PCP_RULES_VERSION = 'seres-644-2026/v0-fonte-secundaria';
export const ENAMED_PCP_RULES_VERIFIED = false;
export const ENAMED_PCP_RULES_SOURCES = [
  'Portaria MEC nº 836, de 02/12/2026 (DOU 03/12/2026): supervisão por Conceito Enamed 1 ou 2',
  'Portaria SERES/MEC nº 644, de 03/12/2026 (DOU extra 04/12/2026): cautelares por faixa de PCP e dosimetria',
];
/** Premissa de limites: cada faixa inclui o limite inferior e exclui o superior. Não conferida no texto oficial. */
export const ENAMED_PCP_BOUNDARY_NOTE = 'Faixas tratadas como "igual ou superior a X e inferior a Y" (premissa não conferida no DOU).';

export type Severity = 'grave' | 'alta' | 'media' | 'nenhuma' | 'nao_informado';

export type Band = {
  min: number; // inclusivo
  max: number | null; // exclusivo; null = sem teto
  label: string;
  severity: Severity;
  vacancyCut: number | null; // fração (0.5 = 50%); null = sem redução ou não informado
  deactivation?: boolean;
  measures: string[];
};

export const CAUTELAR_BANDS: Band[] = [
  { min: 0, max: 30, label: 'PCP abaixo de 30%', severity: 'grave', vacancyCut: null, measures: [
    'Suspensão temporária de novos ingressos',
    'Suspensão de novos contratos do Fies e do bônus do Prouni',
    'Sobrestamento de pedidos de aumento de vagas e de renovação de reconhecimento',
  ] },
  { min: 30, max: 40, label: 'PCP de 30% a 40%', severity: 'alta', vacancyCut: 0.5, measures: ['Redução temporária de 50% das vagas'] },
  { min: 40, max: 50, label: 'PCP de 40% a 50%', severity: 'media', vacancyCut: 0.25, measures: ['Redução temporária de 25% das vagas'] },
  { min: 50, max: 60, label: 'PCP de 50% a 60%', severity: 'nao_informado', vacancyCut: null, measures: ['Medida não informada pelas fontes consultadas: conferir a Portaria SERES nº 644/2026'] },
  { min: 60, max: null, label: 'PCP de 60% ou mais', severity: 'nenhuma', vacancyCut: null, measures: ['Sem medida cautelar; cautelares vigentes são revogadas', 'A supervisão continua até o fim do ciclo'] },
];

export const PENALTY_BANDS: Band[] = [
  { min: 0, max: 30, label: 'Média do ciclo abaixo de 30%', severity: 'grave', vacancyCut: 1, deactivation: true, measures: ['Desativação do curso'] },
  { min: 30, max: 40, label: 'Média do ciclo de 30% a 40%', severity: 'alta', vacancyCut: 0.5, measures: ['Redução de 50% das vagas anuais'] },
  { min: 40, max: 50, label: 'Média do ciclo de 40% a 50%', severity: 'media', vacancyCut: 0.3, measures: ['Redução de 30% das vagas anuais'] },
  { min: 50, max: 60, label: 'Média do ciclo de 50% a 60%', severity: 'media', vacancyCut: 0.2, measures: ['Redução de 20% das vagas anuais'] },
  { min: 60, max: null, label: 'Média do ciclo de 60% ou mais', severity: 'nao_informado', vacancyCut: null, measures: ['Penalidade-base não informada pelas fontes consultadas para esta faixa'] },
];

export const SMALL_COURSE_LIMIT = 20;

export function findBand(bands: Band[], pcp: number): Band {
  const found = bands.find(b => pcp >= b.min && (b.max === null || pcp < b.max));
  if (!found) throw new Error(`PCP fora da escala: ${pcp}`);
  return found;
}

export type SimulationInput = {
  conceito: number | null; // Conceito Enamed 1-5 do último resultado
  pcpUltimo: number | null; // % de concluintes proficientes no último Enamed
  pcpCiclo: (number | null)[]; // PCP dos anos do ciclo (até 3)
  vagasAnuais: number | null;
};

export type VacancyResult = { before: number; after: number; fractional: boolean; small: boolean };

export type SimulationResult = {
  inSupervision: boolean | null;
  cautelar: Band | null;
  cautelarVagas: VacancyResult | null;
  cicloMedia: number | null;
  cicloAnos: number;
  penalidade: Band | null;
  penalidadeVagas: VacancyResult | null;
  alerts: string[];
  errors: string[];
};

const valid = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

function applyCut(vagas: number | null, cut: number | null): VacancyResult | null {
  if (!valid(vagas) || vagas <= 0 || cut === null) return null;
  const after = Math.max(0, vagas * (1 - cut));
  return { before: vagas, after, fractional: !Number.isInteger(after), small: after > 0 && after <= SMALL_COURSE_LIMIT };
}

export function simulateEnamed(input: SimulationInput): SimulationResult {
  const errors: string[] = [];
  const alerts: string[] = [];
  const check = (label: string, v: number | null) => {
    if (valid(v) && (v < 0 || v > 100)) errors.push(`${label} deve estar entre 0 e 100.`);
  };
  check('PCP do último Enamed', input.pcpUltimo);
  input.pcpCiclo.forEach((v, i) => check(`PCP do ano ${i + 1} do ciclo`, v));
  if (valid(input.vagasAnuais) && input.vagasAnuais < 0) errors.push('Vagas anuais não podem ser negativas.');
  if (input.conceito !== null && ![1, 2, 3, 4, 5].includes(input.conceito)) errors.push('Conceito Enamed deve ser de 1 a 5.');

  const empty: SimulationResult = { inSupervision: null, cautelar: null, cautelarVagas: null, cicloMedia: null, cicloAnos: 0, penalidade: null, penalidadeVagas: null, alerts, errors };
  if (errors.length) return empty;

  const inSupervision = input.conceito === null ? null : input.conceito <= 2;
  if (inSupervision === false) {
    alerts.push('Conceito Enamed 3 ou superior: o resultado, isoladamente, não instaura supervisão pela Portaria MEC nº 836/2026.');
    return { ...empty, inSupervision };
  }

  const cautelar = valid(input.pcpUltimo) ? findBand(CAUTELAR_BANDS, input.pcpUltimo) : null;
  const cautelarVagas = cautelar ? applyCut(input.vagasAnuais, cautelar.vacancyCut) : null;

  const ciclo = input.pcpCiclo.filter(valid);
  const cicloMedia = ciclo.length ? Math.round((ciclo.reduce((a, b) => a + b, 0) / ciclo.length) * 100) / 100 : null;
  const penalidade = cicloMedia !== null ? findBand(PENALTY_BANDS, cicloMedia) : null;
  const penalidadeVagas = penalidade && !penalidade.deactivation ? applyCut(input.vagasAnuais, penalidade.vacancyCut) : null;

  if (ciclo.length > 0 && ciclo.length < 3) alerts.push(`Média calculada com ${ciclo.length} de 3 anos do ciclo: a penalidade-base é provisória.`);
  if (penalidade?.deactivation) alerts.push('Média do ciclo abaixo de 30%: a penalidade-base é a desativação do curso.');
  if (penalidadeVagas?.small) alerts.push(`Com a penalidade, o curso fica com ${SMALL_COURSE_LIMIT} vagas anuais ou menos: a SERES pode exigir comprovação de viabilidade econômico-financeira em 60 dias.`);
  if (penalidadeVagas?.fractional || cautelarVagas?.fractional) alerts.push('O número de vagas resultante não é inteiro; a regra de arredondamento não foi informada pelas fontes consultadas.');
  if (penalidade && !penalidade.deactivation) alerts.push('Agravantes e atenuantes da dosimetria não estão modelados; se a redução final chegar a 100%, o curso é desativado.');
  if (cautelar || penalidade) alerts.push('Cabe recurso contra cautelares e penalidades no prazo informado pela portaria (fontes secundárias citam 30 dias).');

  return { inSupervision, cautelar, cautelarVagas, cicloMedia, cicloAnos: ciclo.length, penalidade, penalidadeVagas, alerts, errors };
}

export function isMedicineCourse(name: string | null | undefined): boolean {
  if (!name) return false;
  const n = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  return /\bmedicina\b/.test(n) && !n.includes('veterinaria');
}
