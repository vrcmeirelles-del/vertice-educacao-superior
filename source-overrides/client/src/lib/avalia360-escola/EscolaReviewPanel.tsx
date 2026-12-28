/**
 * EscolaReviewPanel.tsx — fila de validação do Avalia 360° Escolar (Etapa 2).
 * A coordenação pedagógica valida ou devolve (com motivos e justificativa)
 * as avaliações submetidas. Quem elaborou não decide sobre a própria
 * avaliação — o servidor recusa; a tela apenas reflete a fila da RPC.
 */
import {useCallback, useEffect, useState} from 'react';
import {schoolSegmentLabel} from '@/lib/school-operations';
import EscolaChecklistPanel from './EscolaChecklistPanel';
import {checkEscolaAssessment} from './checklist';
import type {EscolaDraftSummary} from './draft-api';
import {loadEscolaDraft} from './draft-api';
import {escolaQuestionsFromSnapshot} from './question';
import {decideEscolaReview, getEscolaReviewIndicators, listEscolaReviewHistory, listEscolaReviewQueue,
  type EscolaReviewEvent, type EscolaReviewIndicators, type EscolaReviewQueueItem} from './review-api';
import {ESCOLA_RETURN_REASONS, escolaReturnReasonLabel, type EscolaReturnReason} from './review';
import {DRAFT_STATUS_LABELS, PURPOSE_LABELS, termPeriodLabel} from './question';

const blue = '#164B92', line = '#DCE7F4';
const labelStyle = {display: 'grid', gap: 5, fontWeight: 600, fontSize: 13} as const;
const inputStyle = {padding: '9px 11px', border: '1px solid ' + line, borderRadius: 8, minWidth: 0, width: '100%', background: '#fff'} as const;
const btn = (primary: boolean) => ({padding: '9px 14px', borderRadius: 9, border: '1px solid ' + blue,
  background: primary ? blue : '#fff', color: primary ? '#fff' : blue, fontWeight: 700, cursor: 'pointer'} as const);

interface Props {
  institutionId: string;
  segments: Array<{id: string; segment: string}>;
  onOpenDraft: (summary: EscolaDraftSummary) => void;
  onChanged: () => void;
}

export default function EscolaReviewPanel({institutionId, segments, onOpenDraft, onChanged}: Props) {
  const [queue, setQueue] = useState<EscolaReviewQueueItem[] | null>(null);
  const [indicators, setIndicators] = useState<EscolaReviewIndicators | null>(null);
  const [fSegment, setFSegment] = useState('');
  const [fDiscipline, setFDiscipline] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<EscolaReviewEvent[] | null>(null);
  const [checklist, setChecklist] = useState<ReturnType<typeof checkEscolaAssessment> | null>(null);
  const [justification, setJustification] = useState('');
  const [reasons, setReasons] = useState<EscolaReturnReason[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setBusy(true); setError('');
    const [q, ind] = await Promise.all([
      listEscolaReviewQueue(institutionId, {segmentId: fSegment || undefined, discipline: fDiscipline || undefined}),
      getEscolaReviewIndicators(institutionId),
    ]);
    if (q.ok) setQueue(q.value); else setError(q.error.message);
    if (ind.ok) setIndicators(ind.value);
    setBusy(false);
  }, [institutionId, fSegment, fDiscipline]);
  useEffect(() => { void refresh(); }, [refresh]);

  const selected = queue?.find(item => item.id === selectedId) ?? null;

  const select = async (item: EscolaReviewQueueItem) => {
    setSelectedId(item.id); setJustification(''); setReasons([]); setHistory(null); setChecklist(null); setError('');
    const [hist, stored] = await Promise.all([
      listEscolaReviewHistory(institutionId, item.id),
      loadEscolaDraft({institutionId, segmentId: item.segmentId, discipline: item.discipline, draftId: item.id}),
    ]);
    if (hist.ok) setHistory(hist.value);
    if (stored.ok) {
      const rebuilt = escolaQuestionsFromSnapshot(stored.value.snapshot);
      if (rebuilt) setChecklist(checkEscolaAssessment(rebuilt.questions, item.purpose));
    }
  };

  const decide = async (decision: 'validate' | 'return') => {
    if (!selected) return;
    if (justification.trim().length < 10) { setError('Justifique a decisão com pelo menos 10 caracteres.'); return; }
    if (decision === 'return' && !reasons.length) { setError('Indique ao menos um motivo da devolução.'); return; }
    setBusy(true); setError('');
    const out = await decideEscolaReview(institutionId, {
      draftId: selected.id, expectedRevision: selected.revision, decision,
      justification: justification.trim(), reasons,
    });
    if (out.ok) {
      setStatus(decision === 'validate' ? 'Avaliação validada.' : 'Avaliação devolvida ao rascunho com os motivos registrados.');
      setSelectedId(null); setHistory(null); setChecklist(null);
      onChanged();
      await refresh();
    } else { setError(out.error.message); }
    setBusy(false);
  };

  const openSelected = (item: EscolaReviewQueueItem) => onOpenDraft({
    id: item.id, revision: item.revision, status: 'submitted', title: item.title, segmentId: item.segmentId,
    discipline: item.discipline, schoolYear: item.schoolYear, termPeriod: item.termPeriod, purpose: item.purpose,
    questionCount: item.questionCount, createdBy: '', mine: item.mine, updatedAt: item.submittedAt ?? '',
  });

  const segmentLabel = (id: string) => {
    const found = segments.find(s => s.id === id);
    return found ? schoolSegmentLabel(found.segment) : 'Etapa';
  };
  const reasonEntries = indicators ? Object.entries(indicators.returnReasons).sort((a, b) => b[1] - a[1]) : [];

  return <section aria-label="Validação pedagógica" style={{background: '#fff', border: '1px solid ' + line, borderRadius: 14, padding: 18, marginBottom: 16}}>
    <h3 style={{marginTop: 0}}>Validação pedagógica</h3>
    {indicators && <p style={{fontSize: 13}}>
      Aguardando decisão: <strong>{indicators.awaiting}</strong> · Validadas: <strong>{indicators.validated}</strong> ({indicators.validatedQuestions} questões) ·
      Decisões registradas: {indicators.decisions} (devoluções: {indicators.returns})
      {indicators.avgReviewHours !== null && <> · Tempo médio de decisão: {String(indicators.avgReviewHours).replace('.', ',')} h</>}
    </p>}
    {reasonEntries.length > 0 && <p style={{fontSize: 13}}>Motivos de devolução mais frequentes: {reasonEntries.map(([code, n]) => escolaReturnReasonLabel(code) + ' (' + n + ')').join(' · ')}</p>}
    <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,180px),1fr))', gap: 12}}>
      <label style={labelStyle}>Etapa
        <select style={inputStyle} value={fSegment} disabled={busy} onChange={e => setFSegment(e.target.value)}>
          <option value="">Todas as etapas</option>
          {segments.map(s => <option key={s.id} value={s.id}>{schoolSegmentLabel(s.segment)}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Disciplina
        <input style={inputStyle} value={fDiscipline} disabled={busy} onChange={e => setFDiscipline(e.target.value)} placeholder="Ex.: Matemática" />
      </label>
      <label style={{...labelStyle, alignContent: 'end'}}>
        <button type="button" style={btn(false)} disabled={busy} onClick={() => void refresh()}>Atualizar fila</button>
      </label>
    </div>
    {status && <p role="status" style={{fontSize: 13}}>{status}</p>}
    {error && <p role="alert" style={{fontSize: 13, color: '#982F2F'}}>{error}</p>}
    {queue && queue.length === 0 && <p style={{fontSize: 13}}>Nenhuma avaliação aguardando validação neste recorte.</p>}
    {queue && queue.length > 0 && <div style={{display: 'grid', gap: 10, marginTop: 12}}>
      {queue.map(item => <article key={item.id} style={{border: '1px solid ' + line, borderRadius: 10, padding: 12,
        background: selectedId === item.id ? '#F4F8FE' : '#fff'}}>
        <strong>{item.title}</strong> <small style={{color: '#64748b'}}>· {DRAFT_STATUS_LABELS.submitted} · versão {item.revision}{item.mine ? ' · elaborada por você' : ''}</small>
        <p style={{fontSize: 13, margin: '6px 0'}}>{segmentLabel(item.segmentId)} · {item.discipline} · {item.schoolYear} · {termPeriodLabel(item.termPeriod)} · {PURPOSE_LABELS[item.purpose]} · {item.questionCount} questão(ões)
          {item.submittedAt && <> · enviada em {new Date(item.submittedAt).toLocaleString('pt-BR')}</>}</p>
        <div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
          <button type="button" style={btn(selectedId === item.id)} disabled={busy} onClick={() => void select(item)}>
            {selectedId === item.id ? 'Decidindo…' : 'Decidir'}
          </button>
          <button type="button" style={btn(false)} disabled={busy} onClick={() => openSelected(item)}>Abrir em consulta</button>
        </div>
        {selectedId === item.id && <div style={{marginTop: 12, borderTop: '1px dashed ' + line, paddingTop: 12}}>
          {checklist && <EscolaChecklistPanel result={checklist} title="Checklist técnico (recalculado agora)" />}
          {item.mine && <p role="alert" style={{fontSize: 13, color: '#982F2F'}}>Você elaborou esta avaliação: a decisão é de outra pessoa da coordenação pedagógica (o servidor recusa a própria validação).</p>}
          <label style={labelStyle}>Justificativa da decisão
            <textarea style={inputStyle} rows={3} value={justification} disabled={busy || item.mine}
              onChange={e => setJustification(e.target.value)} placeholder="Fundamente a validação ou a devolução (mínimo de 10 caracteres)." />
          </label>
          <fieldset style={{border: '1px solid ' + line, borderRadius: 8, margin: '12px 0', padding: 10}} disabled={busy || item.mine}>
            <legend style={{fontSize: 13, fontWeight: 600}}>Motivos da devolução (obrigatório para devolver)</legend>
            <div style={{display: 'flex', gap: 12, flexWrap: 'wrap'}}>
              {ESCOLA_RETURN_REASONS.map(r => <label key={r.code} style={{fontSize: 13}}>
                <input type="checkbox" checked={reasons.includes(r.code)}
                  onChange={e => setReasons(all => e.target.checked ? [...all, r.code] : all.filter(x => x !== r.code))} /> {r.label}
              </label>)}
            </div>
          </fieldset>
          <div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
            <button type="button" style={btn(true)} disabled={busy || item.mine} onClick={() => void decide('validate')}>Validar avaliação</button>
            <button type="button" style={{...btn(false), borderColor: '#b84a4a', color: '#982f2f'}} disabled={busy || item.mine} onClick={() => void decide('return')}>Devolver com motivos</button>
          </div>
          {history && history.length > 0 && <div style={{marginTop: 12}}>
            <h4 style={{margin: '0 0 6px'}}>Histórico</h4>
            <ul style={{margin: 0, paddingLeft: 18, fontSize: 13}}>
              {history.map((ev, i) => <li key={i}>
                {ev.action === 'submitted' ? 'Enviada' : ev.action === 'validated' ? 'Validada' : 'Devolvida'} · versão {ev.revision} · {new Date(ev.createdAt).toLocaleString('pt-BR')}
                {ev.byAuthor ? ' · por quem elaborou' : ' · pela coordenação'}
                {ev.reasons?.length ? ' · motivos: ' + ev.reasons.map(escolaReturnReasonLabel).join(', ') : ''}
                {ev.justification ? ' — “' + ev.justification + '”' : ''}
              </li>)}
            </ul>
          </div>}
        </div>}
      </article>)}
    </div>}
  </section>;
}
