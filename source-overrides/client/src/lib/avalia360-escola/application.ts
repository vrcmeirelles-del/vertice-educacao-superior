/**
 * Avalia 360° Escolar — aplicação: adaptadores puros entre o modelo escolar
 * e os motores compartilhados do Avalia (mapa de versões determinístico,
 * PDF individualizado e planilha de resultados). Nenhuma nota é calculada
 * aqui: os adaptadores só preparam entrada/saída das RPCs escolares.
 */
import {buildVariantMap, snapshotQuestions, type VariantMap} from '../avalia360/answer-entry';
import type {ApplicationDetail} from '../avalia360/application-api';
import type {ShuffleMode} from '../avalia360/exam-variants';
import type {QuestionDraft} from '../avalia360/question-draft';
import type {EscolaQuestion} from './question';
import type {EscolaApplicationDetail} from './application-api';

/** Modo de embaralhamento usado ao abrir aplicações escolares (o mesmo da impressão). */
export const ESCOLA_SHUFFLE_MODE: ShuffleMode = 'ambos';

/** Mapa de versões determinístico, idêntico ao que a impressão reproduz. */
export function escolaVariantMap(questions: EscolaQuestion[], count: number): VariantMap {
  return buildVariantMap(snapshotQuestions(questions as unknown as Array<Record<string, unknown>>), count, ESCOLA_SHUFFLE_MODE);
}

/** Recupera o modo que reproduz um mapa já gravado (para imprimir cadernos emitidos). */
export function escolaMatchingShuffleMode(questions: EscolaQuestion[], count: number, map: VariantMap): ShuffleMode | null {
  const modes: ShuffleMode[] = ['ambos', 'questoes', 'alternativas'];
  for (const mode of modes) {
    try {
      if (JSON.stringify(buildVariantMap(snapshotQuestions(questions as unknown as Array<Record<string, unknown>>), count, mode)) === JSON.stringify(map)) return mode;
    } catch { /* modo incompatível com o caderno */ }
  }
  return null;
}

/** Questão escolar no formato do motor de impressão (habilidades BNCC viram competências). */
export function escolaPrintQuestions(questions: EscolaQuestion[]): QuestionDraft[] {
  return questions.map(q => {
    const {spreadsheetMetadata: _spreadsheetMetadata, ...rest} = q;
    return {
      ...rest,
      purpose: q.purpose as unknown as QuestionDraft['purpose'],
      topicIds: [],
      competencyIds: q.skillKey ? [q.skillKey] : [],
      examTags: [],
    };
  });
}

/** Chave do estudante, idêntica à do servidor: matrícula quando houver, senão o nome. */
export const escolaStudentKey = (label: string, registration?: string | null) =>
  registration?.trim() ? 'matricula:' + registration.trim().toLowerCase() : 'label:' + label.trim().toLowerCase();

/** Detalhe escolar no formato da planilha de resultados compartilhada (sem recalcular notas). */
export function escolaResultsDetail(detail: EscolaApplicationDetail, questions: EscolaQuestion[]): ApplicationDetail {
  const statement = new Map(questions.map(q => [q.id, q.statement]));
  return {
    id: detail.id, draftId: detail.draftId, revision: detail.revision, title: detail.title,
    discipline: detail.discipline, classLabel: detail.classLabel, appliedOn: detail.appliedOn,
    variantCount: detail.variantCount, variantMap: detail.variantMap, status: detail.status,
    questions: detail.questions.map(q => ({id: q.id, kind: q.kind, points: q.points, statement: statement.get(q.id) ?? q.statement})),
    sheets: detail.sheets.map(s => ({
      id: s.id, studentId: null, label: s.label, enrollment: s.registration, variant: s.variant,
      total: s.total, max: s.max, updatedAt: s.updatedAt, items: s.items,
    })),
  };
}

export interface EscolaRosterEntry {
  key: string; label: string; registration?: string; variant: string;
  sheetId?: string; total?: number; max?: number; pendingDiscursive: number;
}

/**
 * Lista de trabalho da aplicação (roster da v1): parte das folhas já lançadas
 * e acrescenta os alunos importados da lista da turma que ainda não têm folha,
 * distribuindo as versões em rodízio. Duplicados (mesma chave) são ignorados.
 */
export function buildEscolaRoster(
  rows: Array<{name: string; registration?: string}>,
  detail: Pick<EscolaApplicationDetail, 'sheets' | 'variantMap'>,
): EscolaRosterEntry[] {
  const codes = Object.keys(detail.variantMap).sort();
  if (!codes.length) throw Error('Aplicação sem versões.');
  const out: EscolaRosterEntry[] = [];
  const seen = new Set<string>();
  for (const s of detail.sheets) {
    const key = escolaStudentKey(s.label, s.registration);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key, label: s.label, ...(s.registration ? {registration: s.registration} : {}), variant: s.variant,
      sheetId: s.id, total: s.total, max: s.max,
      pendingDiscursive: (s.items ?? []).filter(i => i.outcome === 'pending').length,
    });
  }
  let next = 0;
  for (const row of rows) {
    const label = row.name.trim();
    if (!label) continue;
    const key = escolaStudentKey(label, row.registration);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key, label, ...(row.registration?.trim() ? {registration: row.registration.trim()} : {}),
      variant: codes[next++ % codes.length]!, pendingDiscursive: 0,
    });
  }
  return out;
}
