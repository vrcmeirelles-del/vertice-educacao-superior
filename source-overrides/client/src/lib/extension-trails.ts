// Trilhas da Extensão 360: jornada do projeto extensionista em 5 etapas,
// rubrica com 4 critérios (nota 0–10) e pré-avaliação por algoritmo de completude.
// Política do portal: o algoritmo é o padrão; nada aqui chama IA.

export type TrailField = {
  key: string;
  label: string;
  hint: string;
  /** Tamanho mínimo (caracteres) para o campo contar como desenvolvido. */
  min: number;
  /** Orientação mostrada no "Caminho para a excelência" quando o campo está fraco. */
  guidance: string;
  rows?: number;
};

export type TrailStage = {
  key: string;
  order: number;
  title: string;
  subtitle: string;
  icon: string;
  color: string;
  fields: TrailField[];
};

export const TRAIL_STAGES: TrailStage[] = [
  {
    key: 'apresentacao', order: 1, title: 'Uma comunidade, um projeto', subtitle: 'Folha de rosto e equipe', icon: '🧭', color: '#6366f1',
    fields: [
      { key: 'ods_link', label: 'ODS e recorte temático', hint: 'Qual ODS orienta o projeto e qual o recorte do tema?', min: 60,
        guidance: 'Indique o ODS e explique, em uma frase, por que o tema do projeto se conecta a ele.' },
      { key: 'team_roles', label: 'Integrantes e funções', hint: 'Quem faz o quê no grupo (sem repetir funções para a mesma pessoa).', min: 80,
        guidance: 'Liste cada integrante com uma função única e verificável; evite atribuições duplicadas.' },
    ],
  },
  {
    key: 'comunidade', order: 2, title: 'A sua comunidade', subtitle: 'Território e público-alvo', icon: '🏘️', color: '#0ea5e9',
    fields: [
      { key: 'territory', label: 'Território e contexto', hint: 'Onde fica a comunidade (endereço, bairro, entorno) e como ela vive.', min: 150,
        guidance: 'Descreva o território com dados concretos: localização, entorno, serviços públicos próximos e características que tornam o problema urgente.' },
      { key: 'audience', label: 'Caracterização do público-alvo', hint: 'Quem será atendido: perfil, faixa etária, vulnerabilidades.', min: 150,
        guidance: 'Escolha um público principal e mantenha o mesmo nome em todo o projeto; inclua perfil e estimativa de pessoas atendidas.' },
      { key: 'community_images', label: 'Comunidade em imagens e palavras', hint: 'Links para fotos ou registros do território (use a aba Evidências para arquivos).', min: 20,
        guidance: 'Anexe ao menos duas imagens reais do território (não geradas por IA) e descreva o que elas mostram.' },
    ],
  },
  {
    key: 'desafio', order: 3, title: 'Comunidade e desafio', subtitle: 'Problema, causas e barreiras', icon: '🎯', color: '#f59e0b',
    fields: [
      { key: 'central_problem', label: 'Problema central', hint: 'Qual é o problema, em uma frase clara e delimitada?', min: 100,
        guidance: 'Torne o problema de partida específico: troque formulações genéricas por um recorte observável na comunidade.' },
      { key: 'causes', label: 'Causas e barreiras', hint: 'Liste 2 a 4 causas (não consequências) do problema.', min: 150,
        guidance: 'Separe causas de consequências e liste de 2 a 4 causas que explicam o problema (ex.: desinformação, linguagem técnica, barreiras de acesso).' },
      { key: 'challenges', label: 'Principais problemas e desafios', hint: 'O que o grupo precisará enfrentar para agir?', min: 100,
        guidance: 'Aponte os desafios práticos da ação e como o grupo pretende contorná-los.' },
    ],
  },
  {
    key: 'organizacao', order: 4, title: 'Organizando a prestação de serviço', subtitle: 'Plano de trabalho', icon: '🗂️', color: '#8b5cf6',
    fields: [
      { key: 'service_definition', label: 'Definição da prestação de serviço', hint: 'O que será feito: palestra, oficina, roda de conversa, atendimento, material.', min: 150,
        guidance: 'Detalhe a solução em formato de ação concreta: qual produto, para quem, com que frequência e em que formato.' },
      { key: 'learning_goals', label: 'Objetivos pedagógicos (saber / fazer / ser)', hint: 'O que os alunos aprendem com a ação.', min: 120,
        guidance: 'Explicite objetivos de conhecimento, habilidade e atitude ligados ao curso.' },
      { key: 'work_plan', label: 'Plano de trabalho e cronograma', hint: 'Etapas, datas e responsáveis em ordem lógica.', min: 150,
        guidance: 'Organize o cronograma em ordem temporal (diagnóstico → preparação → execução → devolutiva → relatório) e deixe clara a data da ação comunitária.' },
      { key: 'partners_resources', label: 'Parcerias e recursos', hint: 'Parceiros, materiais e recursos necessários.', min: 80,
        guidance: 'Indique parceiros e recursos compatíveis com a natureza do projeto, com a forma de apoio de cada um.' },
      { key: 'ethics', label: 'Cuidados éticos e riscos', hint: 'Sigilo, consentimento, não revitimização, limites de atuação, encaminhamentos.', min: 100,
        guidance: 'Descreva cuidados éticos (sigilo, consentimento, limites de atuação) e como serão feitos os encaminhamentos responsáveis.' },
    ],
  },
  {
    key: 'resultados', order: 5, title: 'Resultados e reflexão', subtitle: 'Execução, impacto e aprendizado', icon: '🏁', color: '#10b981',
    fields: [
      { key: 'activity_log', label: 'Registro de atividades', hint: 'O que foi efetivamente realizado, com datas.', min: 150,
        guidance: 'Registre o que foi efetivamente realizado (atividades e produtos finais), com datas, e não apenas o que estava planejado.' },
      { key: 'evidences', label: 'Evidências', hint: 'Fotos, listas de presença, materiais produzidos (links ou referência à aba Evidências).', min: 60,
        guidance: 'Apresente evidências compatíveis com o plano (fotos, listas, materiais), preservando consentimento e sigilo.' },
      { key: 'results', label: 'Resultados e indicadores', hint: '2 ou 3 indicadores simples: pessoas atendidas, materiais entregues, dúvidas recorrentes.', min: 120,
        guidance: 'Inclua 2 ou 3 indicadores simples: quantas pessoas foram atendidas, quantos materiais foram entregues e quais dúvidas foram mais frequentes.' },
      { key: 'impact', label: 'Avaliação do impacto', hint: 'O que mudou para a comunidade?', min: 120,
        guidance: 'Registre qualitativamente as mudanças observadas no público (ex.: mais clareza sobre direitos, segurança para buscar a rede de proteção) e as limitações.' },
      { key: 'self_assessment', label: 'Autoavaliação e reflexão formativa', hint: 'O que o grupo aprendeu e como isso contribui para a formação.', min: 150,
        guidance: 'Aprofunde a reflexão com 2 exemplos concretos: uma situação marcante (sem identificar pessoas) e uma melhoria para a próxima edição.' },
    ],
  },
];

export const ALL_FIELDS: TrailField[] = TRAIL_STAGES.flatMap(stage => stage.fields);
const FIELD_BY_KEY = new Map(ALL_FIELDS.map(field => [field.key, field]));

export type CriterionKey = 'problema' | 'planejamento' | 'implementacao' | 'reflexao';
export type Criterion = { key: CriterionKey; title: string; fields: string[]; max: number };

/** 4 critérios × 2,5 pontos = nota de 0 a 10. */
export const CRITERIA: Criterion[] = [
  { key: 'problema', title: 'Análise do problema', max: 2.5, fields: ['territory', 'audience', 'central_problem', 'causes', 'challenges'] },
  { key: 'planejamento', title: 'Planejamento da prestação de serviço', max: 2.5, fields: ['service_definition', 'learning_goals', 'work_plan', 'partners_resources', 'ethics', 'team_roles'] },
  { key: 'implementacao', title: 'Implementação da solução', max: 2.5, fields: ['activity_log', 'evidences', 'community_images'] },
  { key: 'reflexao', title: 'Resultados e reflexão', max: 2.5, fields: ['results', 'impact', 'self_assessment'] },
];

export type Answers = Record<string, string>;

export type FieldState = 'vazio' | 'inicial' | 'desenvolvido';
export function fieldState(field: TrailField, value: string | undefined): FieldState {
  const size = (value ?? '').trim().length;
  if (size === 0) return 'vazio';
  return size >= field.min ? 'desenvolvido' : 'inicial';
}
const STATE_WEIGHT: Record<FieldState, number> = { vazio: 0, inicial: 0.5, desenvolvido: 1 };

export function stageProgress(stage: TrailStage, answers: Answers) {
  const done = stage.fields.filter(field => fieldState(field, answers[field.key]) === 'desenvolvido').length;
  return { done, total: stage.fields.length, pct: Math.round((done / stage.fields.length) * 100) };
}

export function trailProgress(answers: Answers) {
  const total = ALL_FIELDS.length;
  const done = ALL_FIELDS.filter(field => fieldState(field, answers[field.key]) === 'desenvolvido').length;
  return { done, total, pct: Math.round((done / total) * 100) };
}

const roundHalf = (value: number) => Math.round(value * 2) / 2;

export type CriterionSuggestion = {
  key: CriterionKey; title: string; max: number; score: number;
  strengths: string[]; excellence: string[];
};
export type PreEvaluation = { criteria: CriterionSuggestion[]; grade: number; comment: string };

/** Pré-avaliação por completude dos campos. Sugestão: o professor confirma ou altera. */
export function preEvaluate(answers: Answers): PreEvaluation {
  const criteria = CRITERIA.map(criterion => {
    const fields = criterion.fields.map(key => FIELD_BY_KEY.get(key)!).filter(Boolean);
    const states = fields.map(field => ({ field, state: fieldState(field, answers[field.key]) }));
    const ratio = states.reduce((sum, item) => sum + STATE_WEIGHT[item.state], 0) / Math.max(states.length, 1);
    return {
      key: criterion.key, title: criterion.title, max: criterion.max,
      score: Math.min(criterion.max, roundHalf(ratio * criterion.max)),
      strengths: states.filter(item => item.state === 'desenvolvido').map(item => item.field.label),
      excellence: states.filter(item => item.state !== 'desenvolvido').map(item =>
        `${item.field.label}${item.state === 'vazio' ? ' (não preenchido)' : ' (pouco desenvolvido)'}: ${item.field.guidance}`),
    };
  });
  const grade = Math.min(10, roundHalf(criteria.reduce((sum, item) => sum + item.score, 0)));
  return { criteria, grade, comment: suggestComment(criteria) };
}

function suggestComment(criteria: CriterionSuggestion[]) {
  const strong = criteria.filter(item => item.score >= item.max * 0.8).map(item => item.title.toLowerCase());
  const weak = criteria.filter(item => item.score < item.max * 0.5).map(item => item.title.toLowerCase());
  const parts: string[] = [];
  if (strong.length) parts.push(`O projeto apresenta bom desenvolvimento em ${joinPt(strong)}.`);
  if (weak.length) parts.push(`O que mais limita a avaliação é ${joinPt(weak)}: ainda faltam registros que permitam reconhecer esse critério.`);
  const steps = criteria.flatMap(item => item.excellence).slice(0, 3);
  if (steps.length) parts.push(`Caminho para a excelência: ${steps.map((step, i) => `(${i + 1}) ${step}`).join(' ')}`);
  if (!parts.length) parts.push('Todos os campos da trilha foram desenvolvidos. Confirme a qualidade do conteúdo na leitura.');
  return parts.join('\n\n');
}

function joinPt(items: string[]) {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

export const TRAIL_STATUS: Record<string, { label: string; color: string }> = {
  em_andamento: { label: 'Em andamento', color: '#6366f1' },
  enviado: { label: 'Enviado para avaliação', color: '#f59e0b' },
  em_avaliacao: { label: 'Em avaliação', color: '#0ea5e9' },
  devolvido: { label: 'Devolvido para ajustes', color: '#ef4444' },
  avaliado: { label: 'Avaliado', color: '#10b981' },
};
