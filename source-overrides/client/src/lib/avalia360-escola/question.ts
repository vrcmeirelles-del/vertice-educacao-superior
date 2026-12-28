/**
 * Avalia 360° Escolar — modelo de questão do estúdio (Etapa 1).
 * Espelha o contrato do caderno do superior (snapshot validado no servidor),
 * trocando curso/semestre/competência por etapa, ano letivo, período
 * avaliativo e habilidade BNCC (opcional, chave estável hab:).
 * Preparação local: nada aqui publica, aplica ou corrige avaliações.
 */
import type {PendingQuestionImage} from '../avalia360/QuestionImageField';
import type {UploadedImageReceipt} from '../avalia360/private-image-upload';

export type EscolaQuestionKind = 'objetiva' | 'discursiva';
export type EscolaPurpose = 'diagnostica' | 'formativa' | 'somativa';
export type EscolaDraftStatus = 'draft' | 'submitted' | 'validated' | 'archived';

export const TERM_PERIODS = [
  ['bimestre_1', '1º bimestre'], ['bimestre_2', '2º bimestre'], ['bimestre_3', '3º bimestre'], ['bimestre_4', '4º bimestre'],
  ['trimestre_1', '1º trimestre'], ['trimestre_2', '2º trimestre'], ['trimestre_3', '3º trimestre'],
  ['semestre_1', '1º semestre'], ['semestre_2', '2º semestre'], ['anual', 'Anual'],
] as const;
export type TermPeriod = typeof TERM_PERIODS[number][0];
export const termPeriodLabel = (value: string) =>
  TERM_PERIODS.find(([code]) => code === value)?.[1] ?? value;
export const PURPOSE_LABELS: Record<EscolaPurpose, string> = {
  diagnostica: 'Diagnóstica', formativa: 'Formativa', somativa: 'Somativa',
};
export const DRAFT_STATUS_LABELS: Record<EscolaDraftStatus, string> = {
  draft: 'rascunho', submitted: 'aguardando validação', validated: 'validada', archived: 'arquivada',
};

export interface EscolaSkill { code: string; title: string; }
export interface EscolaAnswerOption { id: string; text: string; }
export interface EscolaRubricCriterion { id: string; label: string; points: number; }

export interface EscolaQuestion {
  id: string;
  disciplineId: string;
  kind: EscolaQuestionKind;
  statement: string;
  options: EscolaAnswerOption[];
  correctOptionId: string;
  /** Fundamentação de quem elaborou; nunca impressa no caderno do estudante. */
  answerJustification?: string;
  /** Erro conceitual que cada alternativa errada revela (id da alternativa → descrição curta). */
  distractorNotes?: Record<string, string>;
  rubric: string;
  /** Rubrica estruturada da discursiva: a soma dos critérios deve igualar a pontuação. */
  rubricCriteria?: EscolaRubricCriterion[];
  /** Número de pautas com espaçamento 1,5 no caderno (3–60). */
  answerLines?: number;
  /** Resposta-modelo de quem elaborou: referência de correção, não texto do estudante. */
  expectedAnswer?: string;
  /** Habilidade BNCC opcional; quando presente, a chave estável hab: acompanha a questão. */
  skill?: EscolaSkill;
  skillKey?: string;
  purpose: EscolaPurpose[];
  estimatedDifficulty: 1 | 2 | 3 | 4 | 5;
  points: number;
  /** Nível de Bloom definido por quem elaborou (1 Lembrar … 6 Criar); prevalece sobre a sugestão por verbo. */
  bloomLevel?: number;
  images: PendingQuestionImage[];
  /** Origem no Banco de Questões Escolar, para a estatística observada voltar ao item. */
  sourceBankId?: string;
  spreadsheetMetadata?: {
    topic: string; keywords: string;
    fileName: string; imagePosition: string; caption: string; altText: string;
  };
}

/** Normalização idêntica à do servidor (vertice_private.avalia_discipline): apara e colapsa espaços. */
export const normalizeSkillPart = (value: string) => value.trim().replace(/\s+/g, ' ');
/** Chave estável da habilidade, mesmo algoritmo do banco no servidor: hab:<código>|<título>. */
export function skillKeyOf(skill: EscolaSkill): string {
  return 'hab:' + normalizeSkillPart(skill.code) + '|' + normalizeSkillPart(skill.title);
}
export function withSkillKey(q: EscolaQuestion): EscolaQuestion {
  if (!q.skill || !normalizeSkillPart(q.skill.code) || !normalizeSkillPart(q.skill.title)) {
    const {skill: _skill, skillKey: _key, ...rest} = q;
    return rest as EscolaQuestion;
  }
  const skill = {code: normalizeSkillPart(q.skill.code), title: normalizeSkillPart(q.skill.title)};
  return {...q, skill, skillKey: skillKeyOf(skill)};
}

const OPTION_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
export function newEscolaQuestion(disciplineId: string): EscolaQuestion {
  return {
    id: crypto.randomUUID(), disciplineId, kind: 'objetiva', statement: '',
    options: OPTION_IDS.slice(0, 5).map(id => ({id, text: ''})), correctOptionId: '',
    answerJustification: '', rubric: '', expectedAnswer: '', answerLines: 8,
    purpose: ['formativa'], estimatedDifficulty: 3, points: 1, images: [],
  };
}

export interface EscolaQuestionIssue { field: string; code: string; message: string; }
export function validateEscolaQuestion(draft: EscolaQuestion): EscolaQuestionIssue[] {
  const issues: EscolaQuestionIssue[] = [];
  const add = (field: string, code: string, message: string) => issues.push({field, code, message});
  if (!draft.id.trim()) add('id', 'ID_REQUIRED', 'Identificador da questão é obrigatório.');
  if (!draft.disciplineId.trim()) add('disciplineId', 'DISCIPLINE_REQUIRED', 'Informe a disciplina.');
  if (draft.statement.trim().length < 10) add('statement', 'STATEMENT_REQUIRED', 'Informe o enunciado com pelo menos 10 caracteres.');
  if (!['objetiva', 'discursiva'].includes(draft.kind)) add('kind', 'INVALID_KIND', 'Tipo inválido.');
  if (!Number.isFinite(draft.points) || draft.points <= 0)
    add('points', 'INVALID_POINTS', 'A pontuação deve ser positiva.');
  if (![1, 2, 3, 4, 5].includes(draft.estimatedDifficulty))
    add('estimatedDifficulty', 'INVALID_DIFFICULTY', 'Selecione a dificuldade de 1 a 5.');
  if (!draft.purpose.length || draft.purpose.some(p => !['diagnostica', 'formativa', 'somativa'].includes(p)))
    add('purpose', 'INVALID_PURPOSE', 'Indique pelo menos uma finalidade pedagógica válida.');
  if (draft.skill) {
    const code = normalizeSkillPart(draft.skill.code), title = normalizeSkillPart(draft.skill.title);
    if (!code || !title) add('skill', 'INCOMPLETE_SKILL', 'Informe código e título da habilidade BNCC, ou deixe os dois em branco.');
    else {
      if (code.length > 40) add('skill', 'SKILL_CODE_TOO_LONG', 'Código da habilidade com no máximo 40 caracteres.');
      if (title.length > 200) add('skill', 'SKILL_TITLE_TOO_LONG', 'Título da habilidade com no máximo 200 caracteres.');
    }
  }
  if (draft.kind === 'objetiva') {
    if (draft.options.length < 2 || draft.options.length > 8)
      add('options', 'INVALID_OPTIONS_COUNT', 'Use de 2 a 8 alternativas.');
    const identifiers = new Set(draft.options.map(x => x.id));
    if (identifiers.size !== draft.options.length || draft.options.some(x => !x.id.trim() || !x.text.trim()))
      add('options', 'INVALID_OPTIONS', 'As alternativas precisam de identificadores distintos e texto.');
    if (!draft.answerJustification?.trim())
      add('answerJustification', 'MISSING_JUSTIFICATION', 'Justifique a alternativa correta para a curadoria.');
    if (!identifiers.has(draft.correctOptionId))
      add('correctOptionId', 'INVALID_KEY', 'Selecione o gabarito da questão.');
  } else {
    if (!Number.isInteger(draft.answerLines ?? 8) || (draft.answerLines ?? 8) < 3 || (draft.answerLines ?? 8) > 60)
      add('answerLines', 'INVALID_RESPONSE_LINES', 'Informe entre 3 e 60 linhas de resposta.');
    if (!draft.rubric.trim() && !draft.rubricCriteria?.length)
      add('rubric', 'MISSING_RUBRIC', 'Questão discursiva exige rubrica de correção.');
    if (draft.rubricCriteria?.length) {
      if (draft.rubricCriteria.some(c => !c.label.trim() || !(c.points > 0)))
        add('rubricCriteria', 'INVALID_RUBRIC_CRITERION', 'Critério da rubrica sem descrição ou sem pontos.');
      const total = Math.round(draft.rubricCriteria.reduce((s, c) => s + (Number(c.points) || 0), 0) * 100) / 100;
      if (Math.abs(total - draft.points) > 0.001)
        add('rubricCriteria', 'RUBRIC_SUM_MISMATCH', 'A soma dos critérios da rubrica deve ser igual à pontuação da questão.');
    }
    if (!draft.expectedAnswer?.trim())
      add('expectedAnswer', 'MISSING_EXPECTED_ANSWER', 'Informe o padrão de resposta esperado para orientar a correção.');
  }
  if (draft.images.length > 12) add('images', 'TOO_MANY_IMAGES', 'Máximo de 12 figuras por questão.');
  for (const im of draft.images) {
    if (!im.file || im.file.size <= 0 || im.file.size > 10 * 1024 * 1024 ||
        !['image/png', 'image/jpeg', 'image/webp'].includes(im.file.type))
      add('images', 'INVALID_FILE', 'Formato ou tamanho da imagem inválido.');
    if (!im.altText.trim()) add('images', 'MISSING_ALT_TEXT', 'Descreva a imagem para acessibilidade.');
    if (!im.rightsStatus || im.rightsStatus === 'nao_informado')
      add('images', 'MISSING_RIGHTS', 'Confirme os direitos de uso da imagem.');
    if (im.placement === 'alternativa' && (draft.kind !== 'objetiva' ||
        !draft.options.some(x => x.id === im.alternativeId)))
      add('images', 'INVALID_ALTERNATIVE_REFERENCE', 'A figura deve referenciar uma alternativa válida.');
  }
  return issues;
}

/** Só alternativas erradas existentes, texto aparado e curto (mapa de erros). */
export function cleanEscolaDistractorNotes(q: Pick<EscolaQuestion, 'options' | 'correctOptionId' | 'distractorNotes'>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const o of q.options) {
    const note = (q.distractorNotes?.[o.id] || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    if (o.id !== q.correctOptionId && note) out[o.id] = note;
  }
  return out;
}

export type EscolaUploadedImages = Record<string, Array<{localId: string; receipt: UploadedImageReceipt}>>;
/**
 * Forma gravada no snapshot: metadados de mídia só a partir de comprovante de
 * upload privado confirmado; File e IDs locais nunca são serializados.
 */
export function sanitizeEscolaQuestion(q: EscolaQuestion, uploaded?: EscolaUploadedImages) {
  const matched = uploaded?.[q.id] || [];
  if (q.images.length !== matched.length || matched.some(item => !q.images.some(i => i.localId === item.localId)))
    throw new Error('IMAGE_UPLOAD_REQUIRED');
  const imageMetadata = q.images.map((image, order) => {
    const receipt = matched.find(item => item.localId === image.localId)?.receipt;
    if (!receipt?.imageId || !receipt.path || !receipt.sha256) throw new Error('IMAGE_UPLOAD_REQUIRED');
    return {imageId: receipt.imageId, path: receipt.path, sha256: receipt.sha256,
      mime: receipt.mime, sizeBytes: receipt.sizeBytes, altText: image.altText,
      caption: image.caption, placement: image.placement,
      ...(image.alternativeId ? {alternativeId: image.alternativeId} : {}),
      rightsStatus: image.rightsStatus, order};
  });
  const normalized = withSkillKey(q);
  return {
    id: q.id, disciplineId: q.disciplineId, kind: q.kind, statement: q.statement,
    options: q.options, correctOptionId: q.correctOptionId, rubric: q.rubric,
    answerJustification: q.kind === 'objetiva' ? (q.answerJustification || '') : undefined,
    answerLines: q.kind === 'discursiva' ? (q.answerLines ?? 8) : undefined,
    expectedAnswer: q.kind === 'discursiva' ? (q.expectedAnswer || '') : undefined,
    purpose: q.purpose, estimatedDifficulty: q.estimatedDifficulty, points: q.points,
    ...(normalized.skill ? {skill: normalized.skill, skillKey: normalized.skillKey} : {}),
    ...(q.spreadsheetMetadata ? {spreadsheetMetadata: q.spreadsheetMetadata} : {}),
    ...(q.sourceBankId ? {sourceBankId: q.sourceBankId} : {}),
    ...(q.kind === 'objetiva' ? {distractorNotes: cleanEscolaDistractorNotes(q)} : {}),
    ...(q.bloomLevel && q.bloomLevel >= 1 && q.bloomLevel <= 6 ? {bloomLevel: q.bloomLevel} : {}),
    ...(q.kind === 'discursiva' && q.rubricCriteria?.length
      ? {rubricCriteria: q.rubricCriteria.map(c => ({id: c.id, label: c.label.trim().slice(0, 200), points: c.points}))} : {}),
    pendingImageCount: q.images.length, images: imageMetadata,
  };
}

const strings = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
type Placement = EscolaQuestion['images'][number]['placement'];
type Rights = EscolaQuestion['images'][number]['rightsStatus'];
export interface EscolaRestoredImage { file: File; receipt: UploadedImageReceipt; questionId: string; }
/**
 * Reconstrói as questões editáveis de um snapshot salvo. As imagens são
 * religadas aos arquivos recuperados do armazenamento privado (`restored`,
 * por imageId), preservando o comprovante para não reenviar o arquivo.
 * Se faltar alguma imagem, retorna null e o caderno fica em modo de consulta.
 */
export function escolaQuestionsFromSnapshot(
  snapshot: {questions: Array<Record<string, unknown>>},
  restored?: Map<string, EscolaRestoredImage>,
  newLocalId: () => string = () => crypto.randomUUID(),
): {questions: EscolaQuestion[]; receipts: Array<{localId: string; file: File; receipt: UploadedImageReceipt; questionId: string}>} | null {
  const out: EscolaQuestion[] = [];
  const receipts: Array<{localId: string; file: File; receipt: UploadedImageReceipt; questionId: string}> = [];
  for (const raw of snapshot.questions) {
    const images: EscolaQuestion['images'] = [];
    if (Array.isArray(raw.images)) {
      const sorted = [...(raw.images as Array<Record<string, unknown>>)].sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
      for (const im of sorted) {
        const found = typeof im.imageId === 'string' ? restored?.get(im.imageId) : undefined;
        if (!found || found.questionId !== raw.id) return null;
        const localId = newLocalId();
        const placement = (['enunciado', 'alternativa', 'apoio'].includes(String(im.placement)) ? im.placement : 'enunciado') as Placement;
        images.push({localId, file: found.file, altText: typeof im.altText === 'string' ? im.altText : '',
          caption: typeof im.caption === 'string' ? im.caption : '', placement,
          ...(placement === 'alternativa' && typeof im.alternativeId === 'string' ? {alternativeId: im.alternativeId} : {}),
          rightsStatus: (['autoral', 'licenciado', 'uso_autorizado'].includes(String(im.rightsStatus)) ? im.rightsStatus : 'nao_informado') as Rights});
        receipts.push({localId, file: found.file, receipt: found.receipt, questionId: raw.id as string});
      }
    }
    if (typeof raw.id !== 'string' || typeof raw.statement !== 'string' || (raw.kind !== 'objetiva' && raw.kind !== 'discursiva')) return null;
    const options = Array.isArray(raw.options) ? (raw.options as Array<{id?: unknown; text?: unknown}>)
      .filter(o => typeof o.id === 'string' && typeof o.text === 'string').map(o => ({id: o.id as string, text: o.text as string})) : [];
    const skill = raw.skill && typeof raw.skill === 'object'
      && typeof (raw.skill as {code?: unknown}).code === 'string' && typeof (raw.skill as {title?: unknown}).title === 'string'
      ? {code: (raw.skill as {code: string}).code, title: (raw.skill as {title: string}).title} : undefined;
    out.push({
      id: raw.id, disciplineId: typeof raw.disciplineId === 'string' ? raw.disciplineId : '', kind: raw.kind, statement: raw.statement,
      options, correctOptionId: typeof raw.correctOptionId === 'string' ? raw.correctOptionId : '',
      answerJustification: typeof raw.answerJustification === 'string' ? raw.answerJustification : '',
      rubric: typeof raw.rubric === 'string' ? raw.rubric : '',
      answerLines: typeof raw.answerLines === 'number' ? raw.answerLines : 8,
      expectedAnswer: typeof raw.expectedAnswer === 'string' ? raw.expectedAnswer : '',
      ...(skill ? {skill, skillKey: typeof raw.skillKey === 'string' ? raw.skillKey : skillKeyOf(skill)} : {}),
      purpose: strings(raw.purpose) as EscolaQuestion['purpose'],
      estimatedDifficulty: (typeof raw.estimatedDifficulty === 'number' ? raw.estimatedDifficulty : 3) as EscolaQuestion['estimatedDifficulty'],
      points: typeof raw.points === 'number' ? raw.points : 1, images,
      ...(typeof raw.sourceBankId === 'string' && raw.sourceBankId ? {sourceBankId: raw.sourceBankId} : {}),
      ...(typeof raw.bloomLevel === 'number' ? {bloomLevel: raw.bloomLevel} : {}),
      ...(Array.isArray(raw.rubricCriteria) ? {rubricCriteria: (raw.rubricCriteria as Array<Record<string, unknown>>)
        .filter(c => typeof c.id === 'string' && typeof c.label === 'string' && typeof c.points === 'number')
        .map(c => ({id: c.id as string, label: c.label as string, points: c.points as number}))} : {}),
      ...(raw.distractorNotes && typeof raw.distractorNotes === 'object' ? {distractorNotes: Object.fromEntries(Object.entries(raw.distractorNotes as Record<string, unknown>)
        .filter((e): e is [string, string] => typeof e[1] === 'string'))} : {}),
      ...(raw.spreadsheetMetadata && typeof raw.spreadsheetMetadata === 'object'
        ? {spreadsheetMetadata: raw.spreadsheetMetadata as EscolaQuestion['spreadsheetMetadata']} : {}),
    });
  }
  return {questions: out, receipts};
}

export const escolaSnapshotHasImages = (snapshot: {questions: Array<Record<string, unknown>>}) =>
  snapshot.questions.some(q => Array.isArray(q.images) && q.images.length > 0);
