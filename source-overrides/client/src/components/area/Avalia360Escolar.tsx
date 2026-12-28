/**
 * Avalia360Escolar.tsx — Avalia 360° para Escolas (Etapa 1: estúdio).
 *
 * Estúdio de cadernos e banco de questões do tier escolas sobre as RPCs
 * próprias da fundação (vertice_avalia_escola_*): lista com filtros, editor
 * de questões objetivas e discursivas com habilidade BNCC opcional, imagem
 * privada (prepare/confirm), importação por planilha-modelo, banco com
 * curadoria simples e checklist técnico das regras puras do Avalia.
 * Nada do ensino superior é usado ou alterado por esta tela.
 */
import {useEffect, useMemo, useRef, useState} from 'react';
import {supabase} from '@/lib/supabase';
import {schoolSegmentLabel, type SchoolSnapshot} from '@/lib/school-operations';
import '../../lib/avalia360/avalia-wizard.css';
import EscolaQuestionEditor from '@/lib/avalia360-escola/EscolaQuestionEditor';
import EscolaBankPanel from '@/lib/avalia360-escola/EscolaBankPanel';
import EscolaSpreadsheetImport from '@/lib/avalia360-escola/EscolaSpreadsheetImport';
import EscolaChecklistPanel from '@/lib/avalia360-escola/EscolaChecklistPanel';
import EscolaReviewPanel from '@/lib/avalia360-escola/EscolaReviewPanel';
import EscolaApplicationPanel from '@/lib/avalia360-escola/EscolaApplicationPanel';
import EscolaBnccCatalogPanel from '@/lib/avalia360-escola/EscolaBnccCatalogPanel';
import {searchEscolaBnccSkills} from '@/lib/avalia360-escola/bncc-api';
import {stageForSegment, type EscolaBnccSkill} from '@/lib/avalia360-escola/bncc';
import {checkEscolaAssessment} from '@/lib/avalia360-escola/checklist';
import {submitEscolaForReview} from '@/lib/avalia360-escola/review-api';
import {checklistSummary} from '@/lib/avalia360-escola/review';
import {
  deleteEscolaDraft, duplicateEscolaDraft, listEscolaDrafts, loadEscolaDraft, saveEscolaDraft,
  type EscolaDraftMeta, type EscolaDraftReceipt, type EscolaDraftSummary, type StoredEscolaDraft,
} from '@/lib/avalia360-escola/draft-api';
import {
  downloadEscolaDraftImages, escolaReceiptScopeKey, reusableEscolaReceipt, uploadEscolaQuestionImage,
  type ScopedEscolaReceipt,
} from '@/lib/avalia360-escola/media-upload';
import {
  DRAFT_STATUS_LABELS, PURPOSE_LABELS, TERM_PERIODS, escolaQuestionsFromSnapshot, escolaSnapshotHasImages,
  newEscolaQuestion, termPeriodLabel, validateEscolaQuestion,
  type EscolaDraftStatus, type EscolaPurpose, type EscolaQuestion, type TermPeriod,
} from '@/lib/avalia360-escola/question';
import type {EscolaHeaderValues} from '@/lib/avalia360-escola/question-template';
import type {EscolaBankQuestion} from '@/lib/avalia360-escola/bank';

interface Props { institutionId: string; }

const blue = '#164B92', line = '#DCE7F4';
const labelStyle = {display: 'grid', gap: 5, fontWeight: 600, fontSize: 13} as const;
const inputStyle = {padding: '10px 12px', border: '1px solid ' + line, borderRadius: 8, minWidth: 0, width: '100%', background: '#fff'} as const;
const cardStyle = {background: '#fff', border: '1px solid ' + line, borderRadius: 14, padding: 18, marginBottom: 16} as const;
const btn = (primary: boolean) => ({padding: '10px 16px', borderRadius: 9, border: '1px solid ' + blue,
  background: primary ? blue : '#fff', color: primary ? '#fff' : blue, fontWeight: 700, cursor: 'pointer'} as const);

const ETAPAS: {titulo: string; descricao: string; estado: string}[] = [
  {titulo: 'Etapa 0 — Fundação escolar do Avalia', descricao: 'Base de dados própria do tier escolas: cadernos, revisões, banco de questões e mídia privada, com acesso restrito à direção e à coordenação pedagógica (com segundo fator).', estado: 'Concluída'},
  {titulo: 'Etapa 1 — Estúdio escolar: cadernos e banco', descricao: 'Editor de questões objetivas e discursivas, importação por planilha-modelo com etapa e habilidade BNCC, banco de questões com curadoria simples e checklist técnico.', estado: 'Concluída'},
  {titulo: 'Etapa 2 — Validação e aplicação', descricao: 'Validação pela coordenação pedagógica, lista de alunos da turma escolar (ou importada por planilha), cadernos com QR e planilha de resultados.', estado: 'Nesta entrega'},
  {titulo: 'Etapa 3 — Análises: itens, erros, recuperação, diagnóstico por habilidade', descricao: 'Análise de itens (TCT), mapa de erros, plano de recuperação e diagnóstico por habilidade (chave hab:) com recorte por etapa, turma e disciplina.', estado: 'Planejada'},
  {titulo: 'Etapa 4 — Qualidade: dupla correção e justiça entre versões', descricao: 'Dupla correção cega de discursivas e justiça entre versões de cadernos.', estado: 'Planejada'},
  {titulo: 'Etapa 5 — BI escolar e fechamento', descricao: 'Volume por ano letivo e período avaliativo, desempenho por etapa, turma e disciplina no BI do módulo.', estado: 'Planejada'},
];

const statusOptions: Array<{value: EscolaDraftStatus | ''; label: string}> = [
  {value: '', label: 'Todas as situações'},
  {value: 'draft', label: 'Rascunho'}, {value: 'submitted', label: 'Aguardando validação'},
  {value: 'validated', label: 'Validada'}, {value: 'archived', label: 'Arquivada'},
];

function fingerprintOf(v: {questions: EscolaQuestion[]; title: string; schoolYear: number; termPeriod: string; purpose: string;
  instructions: string; teacherName: string; segmentId: string; discipline: string}) {
  return JSON.stringify({...v, title: v.title.trim(), discipline: v.discipline.trim(),
    questions: v.questions.map(q => ({...q, images: q.images.map(({file: _file, ...meta}) => meta)}))});
}

export default function Avalia360Escolar({institutionId}: Props) {
  const [segments, setSegments] = useState<SchoolSnapshot['segments']>([]);
  const [classes, setClasses] = useState<SchoolSnapshot['classes']>([]);
  const [segmentsError, setSegmentsError] = useState('');
  const [view, setView] = useState<'lista' | 'editor' | 'consulta' | 'aplicar'>('lista');
  const [showReview, setShowReview] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [catalogSkills, setCatalogSkills] = useState<EscolaBnccSkill[]>([]);
  const [applying, setApplying] = useState<{draft: EscolaDraftSummary; meta: EscolaDraftMeta; questions: EscolaQuestion[]} | null>(null);
  // Filtros da lista
  const [fSegment, setFSegment] = useState('');
  const [fDiscipline, setFDiscipline] = useState('');
  const [fStatus, setFStatus] = useState<EscolaDraftStatus | ''>('');
  const [fYear, setFYear] = useState('');
  const [fPeriod, setFPeriod] = useState<TermPeriod | ''>('');
  const [fMine, setFMine] = useState(false);
  const [drafts, setDrafts] = useState<EscolaDraftSummary[] | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Caderno em edição
  const [segmentId, setSegmentId] = useState('');
  const [discipline, setDiscipline] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [accountName, setAccountName] = useState('');
  const [editedTeacherName, setEditedTeacherName] = useState<string | null>(null);
  const teacherName = editedTeacherName ?? accountName;
  const [schoolYear, setSchoolYear] = useState(new Date().getFullYear());
  const [termPeriod, setTermPeriod] = useState<TermPeriod>('bimestre_1');
  const [purpose, setPurpose] = useState<EscolaPurpose>('formativa');
  const [questions, setQuestions] = useState<EscolaQuestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [receipt, setReceipt] = useState<EscolaDraftReceipt | null>(null);
  const [savedFingerprint, setSavedFingerprint] = useState<string | null>(null);
  const [consultSnapshot, setConsultSnapshot] = useState<StoredEscolaDraft | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const uploads = useRef(new Map<string, ScopedEscolaReceipt>());

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const {data, error} = await supabase.rpc('vertice_school_operations', {p_institution_id: institutionId, p_action: 'overview', p_payload: {}});
        if (!active) return;
        if (error) { setSegmentsError(error.message || 'Não foi possível carregar as etapas da escola.'); return; }
        const snapshot = data as SchoolSnapshot;
        setSegments(snapshot?.segments ?? []);
        setClasses(snapshot?.classes ?? []);
        if (snapshot?.segments?.length) setSegmentId(current => current || snapshot.segments[0].id);
      } catch { if (active) setSegmentsError('Não foi possível carregar as etapas da escola.'); }
    })();
    return () => { active = false; };
  }, [institutionId]);
  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({data}) => {
      if (!active) return;
      const metadata = data.user?.user_metadata;
      const name = [metadata?.full_name, metadata?.name].find(value => typeof value === 'string' && value.trim());
      if (typeof name === 'string') setAccountName(name.trim());
    }).catch(() => { /* O campo continua disponível para preenchimento manual. */ });
    return () => { active = false; };
  }, []);

  const segmentLabel = (id: string) => {
    const found = segments.find(s => s.id === id);
    return found ? schoolSegmentLabel(found.segment) : 'Etapa';
  };
  // Catálogo BNCC publicado: fonte da escolha de habilidade no editor.
  const editorStage = stageForSegment(segments.find(s => s.id === segmentId)?.segment ?? '');
  useEffect(() => {
    if (view !== 'editor') return;
    let active = true;
    void searchEscolaBnccSkills(institutionId, {stage: editorStage}).then(list => {
      if (active) setCatalogSkills(list);
    });
    return () => { active = false; };
  }, [institutionId, view, segmentId, editorStage]);
  const editorCatalogSkills = useMemo(() => {
    const disc = discipline.trim().toLowerCase();
    const pool = disc ? catalogSkills.filter(s => s.component.toLowerCase() === disc) : catalogSkills;
    return (pool.length ? pool : catalogSkills).map(s => ({code: s.code, title: s.title, description: s.description ?? ''}));
  }, [catalogSkills, discipline]);
  const currentFingerprint = () => fingerprintOf({questions, title, schoolYear, termPeriod, purpose, instructions, teacherName, segmentId, discipline});
  const dirty = receipt ? savedFingerprint !== currentFingerprint() : Boolean(title.trim() || questions.length || instructions.trim());
  const checklist = useMemo(() => checkEscolaAssessment(questions, purpose), [questions, purpose]);
  const totalPoints = questions.reduce((s, x) => s + (Number(x.points) || 0), 0);
  const q = questions[activeIndex];

  const refreshList = async () => {
    setBusy(true); setErrors([]);
    const found = await listEscolaDrafts(institutionId, {
      ...(fSegment ? {segmentId: fSegment} : {}),
      ...(fDiscipline.trim() ? {discipline: fDiscipline} : {}),
      ...(fStatus ? {status: fStatus} : {}),
      ...(fYear ? {schoolYear: Number(fYear)} : {}),
      ...(fPeriod ? {termPeriod: fPeriod} : {}),
      ...(fMine ? {mineOnly: true} : {}),
    });
    if (found.ok) { setDrafts(found.value); setStatus(found.value.length ? found.value.length + ' avaliação(ões) encontrada(s).' : 'Nenhuma avaliação encontrada neste recorte.'); }
    else { setStatus('Não foi possível listar.'); setErrors([found.error.message]); }
    setBusy(false);
  };
  useEffect(() => { void refreshList(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [institutionId]);

  const resetEditor = (scope?: {segmentId?: string; discipline?: string}) => {
    setTitle(''); setInstructions(''); setEditedTeacherName(null); setQuestions([]); setActiveIndex(0);
    setReceipt(null); setSavedFingerprint(null); setConsultSnapshot(null); setErrors([]); setStatus('');
    uploads.current.clear();
    if (scope?.segmentId) setSegmentId(scope.segmentId);
    if (scope?.discipline !== undefined) setDiscipline(scope.discipline);
  };
  const startNew = () => {
    if (dirty && !window.confirm('Iniciar uma nova avaliação e descartar as alterações que ainda não foram salvas?')) return;
    resetEditor({segmentId: fSegment || segmentId, discipline: fDiscipline});
    setView('editor');
  };
  const changeScope = (next: {segmentId?: string; discipline?: string}) => {
    if (next.segmentId !== undefined) setSegmentId(next.segmentId);
    if (next.discipline !== undefined) {
      setDiscipline(next.discipline);
      setQuestions(all => all.map(item => ({...item, disciplineId: next.discipline!.trim()})));
    }
    // Etapa e disciplina identificam o caderno no servidor: trocar o escopo
    // desvincula o recibo; o próximo salvamento cria um novo caderno.
    if (receipt) { setReceipt(null); setSavedFingerprint(null); }
  };
  const updateQuestion = (change: EscolaQuestion) =>
    setQuestions(all => all.map((item, i) => i === activeIndex ? change : item));
  const addQuestion = () => {
    const created = newEscolaQuestion(discipline.trim());
    setQuestions(all => [...all, created]);
    setActiveIndex(questions.length);
    setErrors([]);
  };
  const removeQuestion = (index: number) => {
    setQuestions(all => all.filter((_, i) => i !== index));
    setActiveIndex(0);
    setErrors([]);
  };
  const applySheetHeader = (h: EscolaHeaderValues): string[] => {
    const notes: string[] = [], applied: string[] = [];
    const norm = (v: string) => v.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (h['Etapa']) {
      const match = segments.find(s => norm(schoolSegmentLabel(s.segment)) === norm(h['Etapa']!) || norm(s.segment) === norm(h['Etapa']!));
      if (match) { changeScope({segmentId: match.id}); applied.push('etapa'); }
      else notes.push(`Etapa da planilha: “${h['Etapa']}”. Selecione a etapa na tela.`);
    }
    if (h['Disciplina']) {
      if (!discipline.trim()) { changeScope({discipline: h['Disciplina']}); applied.push('disciplina'); }
      else if (norm(discipline) !== norm(h['Disciplina'])) notes.push(`A disciplina da planilha (“${h['Disciplina']}”) difere da informada (“${discipline}”); foi mantida a informada.`);
    }
    if (h['Ano letivo']) {
      const year = Number(h['Ano letivo']);
      if (Number.isInteger(year) && year >= 2000 && year <= 2100) { setSchoolYear(year); applied.push('ano letivo'); }
      else notes.push(`Ano letivo “${h['Ano letivo']}” ignorado: informe um ano válido.`);
    }
    if (h['Período avaliativo']) {
      const found = TERM_PERIODS.find(([code, label]) => norm(label) === norm(h['Período avaliativo']!) || code === h['Período avaliativo']);
      if (found) { setTermPeriod(found[0]); applied.push('período'); }
      else notes.push(`Período “${h['Período avaliativo']}” ignorado: use um dos períodos da lista (bimestres, trimestres, semestres ou anual).`);
    }
    const p = h['Finalidade predominante'];
    if (p) {
      const v = norm(p);
      if (v === 'diagnostica' || v === 'formativa' || v === 'somativa') { setPurpose(v); applied.push('finalidade'); }
      else notes.push(`Finalidade “${p}” ignorada.`);
    }
    if (h['Título da avaliação']) { setTitle(h['Título da avaliação']); applied.push('título'); }
    if (h['Nome do professor']) { setEditedTeacherName(h['Nome do professor']); applied.push('nome no caderno'); }
    if (h['Instruções da avaliação']) { setInstructions(h['Instruções da avaliação']); applied.push('instruções'); }
    if (applied.length) notes.unshift(`Cabeçalho aplicado da planilha: ${applied.join(', ')}.`);
    return notes;
  };
  const importQuestions = (imported: EscolaQuestion[], header: EscolaHeaderValues) => {
    const notes = applySheetHeader(header);
    const disc = discipline.trim() || header['Disciplina'] || '';
    const adjusted = imported.map(item => ({...item, disciplineId: disc}));
    setQuestions(all => [...all, ...adjusted]);
    if (adjusted.length) setActiveIndex(questions.length);
    setStatus(notes.join(' '));
    setErrors([]);
  };
  const reuseFromBank = (copy: EscolaQuestion, _record: EscolaBankQuestion) => {
    setQuestions(all => [...all, copy]);
    setActiveIndex(questions.length);
  };

  const save = async () => {
    if (!segmentId) { setErrors(['Selecione a etapa da avaliação.']); return; }
    if (!discipline.trim()) { setErrors(['Informe a disciplina.']); return; }
    if (title.trim().length < 3) { setErrors(['Informe um título com pelo menos 3 caracteres.']); return; }
    const issues: string[] = [];
    questions.forEach((item, i) => validateEscolaQuestion(item).forEach(issue =>
      issues.push('Questão ' + (i + 1) + ': ' + issue.message)));
    if (!questions.length) issues.unshift('Inclua ao menos uma questão.');
    if (issues.length) { setErrors(issues); return; }
    const fingerprintAtSave = currentFingerprint();
    setBusy(true); setErrors([]); setStatus('Preparando o caderno…');
    try {
      const grouped: Record<string, Array<{localId: string; receipt: ScopedEscolaReceipt['receipt']}>> = {};
      for (const question of questions) {
        grouped[question.id] = [];
        for (const image of question.images) {
          const context = {institutionId, segmentId, disciplineId: discipline.trim(), questionId: question.id};
          const cached = reusableEscolaReceipt(uploads.current.get(image.localId), image.file, context);
          setStatus('Verificando anexo da questão ' + question.id.slice(0, 8) + '…');
          const actual = cached || await uploadEscolaQuestionImage(image.file, context);
          if (!cached) uploads.current.set(image.localId, {file: image.file, receipt: actual, scopeKey: escolaReceiptScopeKey(context)});
          grouped[question.id].push({localId: image.localId, receipt: actual});
        }
      }
      setStatus('Salvando a versão no servidor…');
      const out = await saveEscolaDraft({institutionId, segmentId, discipline: discipline.trim(),
        ...(receipt ? {draftId: receipt.id, expectedRevision: receipt.revision} : {}),
        questions, uploadedImages: grouped,
        meta: {title: title.trim(), schoolYear, termPeriod, purpose,
          ...(teacherName.trim() ? {teacherName: teacherName.trim()} : {}),
          ...(instructions.trim() ? {instructions: instructions.trim()} : {})}});
      if (!out.ok) { setStatus('Falha no salvamento.'); setErrors([out.error.message]); return; }
      setReceipt(out.value);
      setSavedFingerprint(fingerprintAtSave);
      setStatus('Caderno salvo na versão ' + out.value.revision + '.');
    } catch (e) {
      setStatus('Salvamento não concluído.');
      setErrors([e instanceof Error ? e.message : 'Falha ao conectar ao armazenamento privado.']);
    } finally { setBusy(false); }
  };

  const openDraft = async (summary: EscolaDraftSummary) => {
    setBusy(true); setErrors([]); setStatus('Abrindo o caderno…');
    const found = await loadEscolaDraft({institutionId, segmentId: summary.segmentId, discipline: summary.discipline, draftId: summary.id});
    if (!found.ok) { setBusy(false); setStatus('Não foi possível abrir.'); setErrors([found.error.message]); return; }
    const stored = found.value;
    setSegmentId(summary.segmentId);
    setDiscipline(summary.discipline);
    if (stored.status !== 'draft') {
      setBusy(false);
      setConsultSnapshot(stored);
      setView('consulta');
      setStatus('Caderno aberto em modo de consulta.');
      return;
    }
    let restored: Map<string, {file: File; receipt: ScopedEscolaReceipt['receipt']; questionId: string}> | undefined;
    if (escolaSnapshotHasImages(stored.snapshot)) {
      setStatus('Recuperando e conferindo as imagens do armazenamento privado…');
      try {
        restored = await downloadEscolaDraftImages({institutionId, segmentId: summary.segmentId, disciplineId: summary.discipline, draftId: summary.id});
      } catch {
        setBusy(false);
        setConsultSnapshot(stored);
        setView('consulta');
        setStatus('Caderno aberto em modo de consulta.');
        setErrors(['Não foi possível recuperar as imagens com integridade conferida. Tente novamente; o caderno salvo não foi alterado.']);
        return;
      }
    }
    const rebuilt = escolaQuestionsFromSnapshot(stored.snapshot, restored);
    if (!rebuilt) {
      setBusy(false);
      setConsultSnapshot(stored);
      setView('consulta');
      setStatus('Caderno aberto em modo de consulta.');
      setErrors(['Alguma imagem citada no caderno não está mais disponível no armazenamento privado.']);
      return;
    }
    uploads.current.clear();
    for (const r of rebuilt.receipts) uploads.current.set(r.localId, {file: r.file, receipt: r.receipt,
      scopeKey: escolaReceiptScopeKey({institutionId, segmentId: summary.segmentId, disciplineId: summary.discipline, questionId: r.questionId})});
    const meta: Partial<EscolaDraftMeta> = stored.snapshot.meta ?? {};
    setQuestions(rebuilt.questions);
    setActiveIndex(0);
    setTitle(meta.title || summary.title);
    setSchoolYear(meta.schoolYear || summary.schoolYear);
    setTermPeriod(meta.termPeriod || summary.termPeriod);
    if (meta.purpose === 'diagnostica' || meta.purpose === 'formativa' || meta.purpose === 'somativa') setPurpose(meta.purpose);
    setInstructions(meta.instructions || '');
    if (meta.teacherName) setEditedTeacherName(meta.teacherName);
    const receiptValue: EscolaDraftReceipt = {id: stored.id, revision: stored.revision, status: stored.status};
    setReceipt(receiptValue);
    setSavedFingerprint(fingerprintOf({questions: rebuilt.questions, title: meta.title || summary.title,
      schoolYear: meta.schoolYear || summary.schoolYear, termPeriod: meta.termPeriod || summary.termPeriod,
      purpose: (meta.purpose as EscolaPurpose) || summary.purpose, instructions: meta.instructions || '',
      teacherName: meta.teacherName || teacherName, segmentId: summary.segmentId, discipline: summary.discipline}));
    setConsultSnapshot(null);
    setBusy(false);
    setView('editor');
    setStatus('Caderno carregado na versão ' + stored.revision + '. Ao salvar, será gravada a versão ' + (stored.revision + 1) + '.');
  };

  const duplicate = async (summary: EscolaDraftSummary) => {
    setBusy(true); setErrors([]);
    const out = await duplicateEscolaDraft({institutionId, segmentId: summary.segmentId, discipline: summary.discipline, draftId: summary.id});
    if (out.ok) { setStatus('Avaliação duplicada: a cópia entrou como rascunho novo.'); await refreshList(); }
    else { setStatus('Não foi possível duplicar.'); setErrors([out.error.message]); }
    setBusy(false);
  };
  const remove = async (summary: EscolaDraftSummary) => {
    setBusy(true); setErrors([]);
    const out = await deleteEscolaDraft({institutionId, segmentId: summary.segmentId, discipline: summary.discipline, draftId: summary.id});
    if (out.ok) {
      setConfirmDeleteId(null);
      setDrafts(all => all ? all.filter(d => d.id !== summary.id) : all);
      if (receipt?.id === summary.id) { setReceipt(null); setSavedFingerprint(null); }
      setStatus('Avaliação excluída.');
    } else { setStatus('Não foi possível excluir.'); setErrors([out.error.message]); }
    setBusy(false);
  };

  const submitForReview = async (summary: EscolaDraftSummary) => {
    setBusy(true); setErrors([]);
    // O resumo do checklist é só leitura: quem decide os bloqueios é o servidor.
    let summaryChecklist: ReturnType<typeof checklistSummary> | undefined;
    const found = await loadEscolaDraft({institutionId, segmentId: summary.segmentId, discipline: summary.discipline, draftId: summary.id});
    if (found.ok) {
      const rebuilt = escolaQuestionsFromSnapshot(found.value.snapshot);
      if (rebuilt) summaryChecklist = checklistSummary(checkEscolaAssessment(rebuilt.questions, summary.purpose));
    }
    const out = await submitEscolaForReview(institutionId, {
      draftId: summary.id, expectedRevision: summary.revision,
      ...(summaryChecklist ? {checklist: summaryChecklist} : {}),
    });
    if (out.ok) {
      setStatus('Avaliação enviada para validação da coordenação pedagógica.');
      if (receipt?.id === summary.id) setReceipt({...receipt, status: 'submitted'});
      await refreshList();
    } else { setStatus('Não foi possível enviar.'); setErrors([out.error.message]); }
    setBusy(false);
  };
  const submitCurrentForReview = async () => {
    if (!receipt) return;
    setBusy(true); setErrors([]);
    const out = await submitEscolaForReview(institutionId, {
      draftId: receipt.id, expectedRevision: receipt.revision,
      checklist: checklistSummary(checklist),
    });
    if (out.ok) {
      setReceipt({...receipt, status: 'submitted'});
      setStatus('Avaliação enviada para validação da coordenação pedagógica.');
      setView('lista');
      await refreshList();
    } else { setStatus('Não foi possível enviar.'); setErrors([out.error.message]); }
    setBusy(false);
  };
  const openApply = async (summary: EscolaDraftSummary) => {
    setBusy(true); setErrors([]); setStatus('Preparando a aplicação…');
    const found = await loadEscolaDraft({institutionId, segmentId: summary.segmentId, discipline: summary.discipline, draftId: summary.id});
    if (!found.ok) { setBusy(false); setStatus('Não foi possível abrir.'); setErrors([found.error.message]); return; }
    const stored = found.value;
    let restored: Map<string, {file: File; receipt: ScopedEscolaReceipt['receipt']; questionId: string}> | undefined;
    if (escolaSnapshotHasImages(stored.snapshot)) {
      try {
        restored = await downloadEscolaDraftImages({institutionId, segmentId: summary.segmentId, disciplineId: summary.discipline, draftId: summary.id});
      } catch {
        setBusy(false); setStatus('Não foi possível preparar a aplicação.');
        setErrors(['Não foi possível recuperar as imagens do caderno com integridade conferida.']);
        return;
      }
    }
    const rebuilt = escolaQuestionsFromSnapshot(stored.snapshot, restored);
    if (!rebuilt) {
      setBusy(false); setStatus('Não foi possível preparar a aplicação.');
      setErrors(['Alguma imagem citada no caderno não está mais disponível no armazenamento privado.']);
      return;
    }
    const meta: Partial<EscolaDraftMeta> = stored.snapshot.meta ?? {};
    setApplying({
      draft: summary,
      meta: {title: meta.title || summary.title, schoolYear: meta.schoolYear || summary.schoolYear,
        termPeriod: meta.termPeriod || summary.termPeriod, purpose: meta.purpose || summary.purpose,
        ...(meta.teacherName ? {teacherName: meta.teacherName} : {}),
        ...(meta.instructions ? {instructions: meta.instructions} : {})},
      questions: rebuilt.questions,
    });
    setBusy(false);
    setStatus('');
    setView('aplicar');
  };

  const navigation = <nav className="avalia-view-nav" aria-label="Navegação do Avalia 360° Escolar">
    <button type="button" style={btn(view === 'lista')} aria-pressed={view === 'lista'}
      onClick={() => { setView('lista'); setStatus(''); setErrors([]); }}>Minhas avaliações</button>
    <button type="button" style={btn(view === 'editor')} aria-pressed={view === 'editor'} onClick={startNew}>Nova avaliação</button>
    <button type="button" style={btn(showReview && view === 'lista')} aria-pressed={showReview && view === 'lista'}
      onClick={() => { setView('lista'); setShowReview(v => !v); setErrors([]); }}>Validação pedagógica</button>
    <button type="button" style={btn(showCatalog && view === 'lista')} aria-pressed={showCatalog && view === 'lista'}
      onClick={() => { setView('lista'); setShowCatalog(v => !v); setErrors([]); }}>Catálogo BNCC</button>
  </nav>;

  if (!segments.length && !segmentsError) {
    return <section className="avalia-wizard" aria-label="Avalia 360° Escolar">
      <p role="status">Carregando as etapas da escola…</p>
    </section>;
  }
  if (!segments.length) {
    return <section className="avalia-wizard" aria-label="Avalia 360° Escolar">
      <div style={cardStyle}>
        <h2>Avalia 360° Escolar</h2>
        {segmentsError
          ? <p role="alert" style={{color: '#982F2F'}}>{segmentsError}</p>
          : <p>Esta escola ainda não tem <strong>etapas</strong> cadastradas. Cadastre as etapas em <strong>Gestão Escolar</strong> (cadastro da escola) para começar a montar avaliações: os cadernos e o banco de questões são organizados por etapa, disciplina e habilidade BNCC.</p>}
      </div>
    </section>;
  }

  if (view === 'consulta' && consultSnapshot) {
    const meta: Partial<EscolaDraftMeta> = consultSnapshot.snapshot.meta ?? {};
    return <section className="avalia-wizard" aria-label="Caderno em modo de consulta">
      {navigation}
      <div style={cardStyle}>
        <h2>{meta.title || 'Avaliação'} <small style={{color: '#64748b'}}>· {DRAFT_STATUS_LABELS[consultSnapshot.status]} · versão {consultSnapshot.revision} · modo de consulta</small></h2>
        <p style={{fontSize: 13}}>{segmentLabel(segmentId)} · {discipline} · {meta.schoolYear ?? ''} · {meta.termPeriod ? termPeriodLabel(meta.termPeriod) : ''}</p>
        {errors.length > 0 && <div role="alert" style={{color: '#982F2F'}}><ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
        <ol style={{display: 'grid', gap: 8}}>
          {consultSnapshot.snapshot.questions.map((item, i) => <li key={i}>
            <strong>{item.kind === 'discursiva' ? 'Discursiva' : 'Objetiva'}</strong> · {String(item.statement ?? '')}
          </li>)}
        </ol>
        <button type="button" style={btn(false)} onClick={() => { setView('lista'); setConsultSnapshot(null); setErrors([]); }}>Voltar às minhas avaliações</button>
      </div>
    </section>;
  }

  if (view === 'aplicar' && applying) return <section className="avalia-wizard" aria-label="Aplicação — Avalia 360° Escolar">
    {navigation}
    <EscolaApplicationPanel institutionId={institutionId} institutionName="" segmentLabel={segmentLabel(applying.draft.segmentId)}
      draft={applying.draft} meta={applying.meta} questions={applying.questions} classes={classes}
      onBack={() => { setView('lista'); setApplying(null); void refreshList(); }} />
  </section>;

  if (view === 'lista') return <section className="avalia-wizard" aria-label="Minhas avaliações — Avalia 360° Escolar">
    {navigation}
    {showReview && <EscolaReviewPanel institutionId={institutionId} segments={segments}
      onOpenDraft={d => void openDraft(d)} onChanged={() => void refreshList()} />}
    {showCatalog && <EscolaBnccCatalogPanel institutionId={institutionId} />}
    <div style={cardStyle}>
      <div className="avalia-list-heading" style={{display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center'}}>
        <h2 style={{margin: 0}}>Minhas avaliações</h2>
        <button type="button" style={btn(true)} disabled={busy} onClick={startNew}>Criar avaliação</button>
      </div>
      <div className="avalia-list-filters" style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: 12, marginTop: 14}}>
        <label style={labelStyle}>Etapa
          <select style={inputStyle} value={fSegment} disabled={busy} onChange={e => setFSegment(e.target.value)}>
            <option value="">Todas as etapas</option>
            {segments.map(s => <option key={s.id} value={s.id}>{schoolSegmentLabel(s.segment)}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Disciplina
          <input style={inputStyle} value={fDiscipline} disabled={busy} onChange={e => setFDiscipline(e.target.value)} placeholder="Ex.: Matemática" />
        </label>
        <label style={labelStyle}>Situação
          <select style={inputStyle} value={fStatus} disabled={busy} onChange={e => setFStatus(e.target.value as EscolaDraftStatus | '')}>
            {statusOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Ano letivo
          <input style={inputStyle} type="number" min={2000} max={2100} value={fYear} disabled={busy} onChange={e => setFYear(e.target.value)} placeholder="Todos" />
        </label>
        <label style={labelStyle}>Período
          <select style={inputStyle} value={fPeriod} disabled={busy} onChange={e => setFPeriod(e.target.value as TermPeriod | '')}>
            <option value="">Todos os períodos</option>
            {TERM_PERIODS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        <label style={{...labelStyle, alignContent: 'end'}}>
          <span><input type="checkbox" checked={fMine} disabled={busy} onChange={e => setFMine(e.target.checked)} /> Somente minhas</span>
        </label>
      </div>
      <div style={{marginTop: 12}}>
        <button type="button" style={btn(true)} disabled={busy} onClick={() => void refreshList()}>{busy ? 'Consultando…' : 'Buscar avaliações'}</button>
      </div>
      {status && <p role="status" style={{fontSize: 13}}>{status}</p>}
      {errors.length > 0 && <div role="alert" style={{color: '#982F2F'}}><ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      {drafts && drafts.length > 0 && <div style={{display: 'grid', gap: 10, marginTop: 12}}>
        {drafts.map(d => <article key={d.id} style={{border: '1px solid ' + line, borderRadius: 10, padding: 12}}>
          <strong>{d.title}</strong> <small style={{color: '#64748b'}}>· {DRAFT_STATUS_LABELS[d.status]} · versão {d.revision}{d.mine ? ' · minha' : ''}</small>
          <p style={{fontSize: 13, margin: '6px 0'}}>{segmentLabel(d.segmentId)} · {d.discipline} · {d.schoolYear} · {termPeriodLabel(d.termPeriod)} · {PURPOSE_LABELS[d.purpose]} · {d.questionCount} questão(ões) · atualizada em {new Date(d.updatedAt).toLocaleString('pt-BR')}</p>
          <div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
            <button type="button" style={btn(true)} disabled={busy} onClick={() => void openDraft(d)}>Abrir</button>
            <button type="button" style={btn(false)} disabled={busy} onClick={() => void duplicate(d)}>Duplicar</button>
            {d.status === 'draft' && <button type="button" style={btn(false)} disabled={busy} onClick={() => void submitForReview(d)}>Enviar para validação</button>}
            {d.status === 'validated' && <button type="button" style={btn(false)} disabled={busy} onClick={() => void openApply(d)}>Aplicar</button>}
            {confirmDeleteId === d.id
              ? <>
                  <button type="button" style={{...btn(false), borderColor: '#b84a4a', color: '#982f2f'}} disabled={busy} onClick={() => void remove(d)}>Confirmar exclusão</button>
                  <button type="button" style={btn(false)} disabled={busy} onClick={() => setConfirmDeleteId(null)}>Cancelar</button>
                </>
              : <button type="button" style={{...btn(false), borderColor: '#b84a4a', color: '#982f2f'}} disabled={busy || d.status !== 'draft'} onClick={() => setConfirmDeleteId(d.id)}>Excluir</button>}
          </div>
          {d.status !== 'draft' && <p style={{fontSize: 12, color: '#64748b', margin: '6px 0 0'}}>Somente avaliações em rascunho podem ser excluídas.</p>}
        </article>)}
      </div>}
    </div>
    <div style={cardStyle}>
      <h3 style={{marginTop: 0}}>Etapas do módulo</h3>
      <ul style={{margin: 0, paddingLeft: 18}}>
        {ETAPAS.map(e => <li key={e.titulo} style={{marginBottom: 10}}>
          <strong>{e.titulo}</strong> — <em>{e.estado}</em><br />{e.descricao}
        </li>)}
      </ul>
      <p style={{fontSize: 12, color: '#64748b'}}>As próximas etapas serão liberadas nesta mesma aba, sem mudar o endereço do módulo. Questões e gabaritos são sigilosos; dados de estudantes seguem o piso da LGPD e nada individual é exposto fora dos papéis autorizados.</p>
    </div>
  </section>;

  return <section className="avalia-wizard" aria-label="Estúdio de avaliações — Avalia 360° Escolar">
    {navigation}
    <div style={cardStyle}>
      <h2 style={{marginTop: 0}}>{receipt ? 'Editar avaliação' : 'Nova avaliação'}</h2>
      <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,190px),1fr))', gap: 12}}>
        <label style={labelStyle}>Etapa
          <select style={inputStyle} value={segmentId} disabled={busy} onChange={e => changeScope({segmentId: e.target.value})}>
            {segments.map(s => <option key={s.id} value={s.id}>{schoolSegmentLabel(s.segment)}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Disciplina
          <input style={inputStyle} value={discipline} disabled={busy} onChange={e => changeScope({discipline: e.target.value})} placeholder="Ex.: Matemática" />
        </label>
        <label style={labelStyle}>Ano letivo
          <input style={inputStyle} type="number" min={2000} max={2100} value={schoolYear} disabled={busy}
            onChange={e => setSchoolYear(Number(e.target.value))} />
        </label>
        <label style={labelStyle}>Período avaliativo
          <select style={inputStyle} value={termPeriod} disabled={busy} onChange={e => setTermPeriod(e.target.value as TermPeriod)}>
            {TERM_PERIODS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Finalidade
          <select style={inputStyle} value={purpose} disabled={busy} onChange={e => setPurpose(e.target.value as EscolaPurpose)}>
            {(Object.keys(PURPOSE_LABELS) as EscolaPurpose[]).map(p => <option key={p} value={p}>{PURPOSE_LABELS[p]}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Nome no caderno
          <input style={inputStyle} value={teacherName} disabled={busy} onChange={e => setEditedTeacherName(e.target.value)} placeholder="Nome de quem elaborou" />
        </label>
      </div>
      <label style={{...labelStyle, marginTop: 12}}>Título da avaliação
        <input style={inputStyle} value={title} disabled={busy} onChange={e => setTitle(e.target.value)} placeholder="Ex.: Avaliação de Matemática — 1º bimestre" />
      </label>
      <label style={{...labelStyle, marginTop: 12}}>Instruções da avaliação (opcional)
        <textarea style={inputStyle} rows={2} value={instructions} disabled={busy} onChange={e => setInstructions(e.target.value)}
          placeholder="Texto que aparece no início do caderno do estudante." />
      </label>
      {receipt && <p style={{fontSize: 12, color: '#64748b'}}>Versão salva: {receipt.revision} · {DRAFT_STATUS_LABELS[receipt.status]}{dirty ? ' · há alterações não salvas' : ' · sem alterações pendentes'}</p>}
    </div>

    <div style={cardStyle}>
      <div style={{display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center'}}>
        <h3 style={{margin: 0}}>Questões ({questions.length}) · {String(totalPoints).replace('.', ',')} ponto(s)</h3>
        <div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
          <EscolaSpreadsheetImport disciplineId={discipline}
            header={{Etapa: segmentLabel(segmentId), Disciplina: discipline, 'Ano letivo': String(schoolYear),
              'Período avaliativo': termPeriodLabel(termPeriod), 'Finalidade predominante': PURPOSE_LABELS[purpose],
              'Título da avaliação': title, 'Nome do professor': teacherName, 'Instruções da avaliação': instructions}}
            onImport={importQuestions} />
          <button type="button" style={btn(false)} disabled={busy} onClick={addQuestion}>Adicionar questão</button>
        </div>
      </div>
      {status && <p role="status" style={{fontSize: 13}}>{status}</p>}
      {questions.length > 0 && <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', margin: '12px 0'}}>
        {questions.map((item, i) => <span key={item.id} style={{display: 'inline-flex', gap: 6, alignItems: 'center'}}>
          <button type="button" style={btn(i === activeIndex)} aria-pressed={i === activeIndex} onClick={() => setActiveIndex(i)}>
            {i + 1}. {item.kind === 'objetiva' ? 'Objetiva' : 'Discursiva'}
          </button>
          <button type="button" aria-label={'Remover questão ' + (i + 1)} disabled={busy}
            onClick={() => removeQuestion(i)}>×</button>
        </span>)}
      </div>}
      {q
        ? <EscolaQuestionEditor question={q} onChange={updateQuestion} disabled={busy} catalogSkills={editorCatalogSkills} />
        : <p style={{fontSize: 13}}>Nenhuma questão ainda. Adicione a primeira questão ou importe a planilha-modelo.</p>}
      <EscolaBankPanel institutionId={institutionId} segmentId={segmentId} discipline={discipline.trim()}
        currentQuestion={q} onReuse={reuseFromBank} />
      <EscolaChecklistPanel result={checklist} />
      {errors.length > 0 && <div role="alert" style={{color: '#982F2F'}}><ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
      <div style={{display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12}}>
        <button type="button" style={btn(true)} disabled={busy || !questions.length} onClick={() => void save()}>
          {busy ? 'Salvando…' : receipt ? 'Salvar nova versão' : 'Salvar avaliação'}
        </button>
        {receipt?.status === 'draft' && !dirty && <button type="button" style={btn(false)} disabled={busy} onClick={() => void submitCurrentForReview()}>Enviar para validação</button>}
        {receipt?.status === 'draft' && dirty && <span style={{fontSize: 12, color: '#64748b', alignSelf: 'center'}}>Salve as alterações para enviar à validação.</span>}
        <button type="button" style={btn(false)} disabled={busy} onClick={() => { setView('lista'); setErrors([]); }}>Voltar às minhas avaliações</button>
      </div>
    </div>
  </section>;
}
