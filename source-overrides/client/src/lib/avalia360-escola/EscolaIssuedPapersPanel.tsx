/**
 * EscolaIssuedPapersPanel.tsx — cadernos com QR do Avalia 360° Escolar (Etapa 2).
 * Emissão registrada no servidor (só o hash do token fica no banco), PDF
 * individualizado pelo motor compartilhado, leitura por QR/código curto e
 * lançamento de respostas com correção no servidor. A leitura automática
 * por foto (OMR) entra com o motor do Avalia; a CALIBRAÇÃO com cartões
 * reais é etapa própria — confira sempre as marcações antes de salvar.
 */
import {useCallback, useEffect, useMemo, useState} from 'react';
import QrPaperScanner from '../avalia360/QrPaperScanner';
import {objectivePositions, parseAnswerString, snapshotQuestions} from '../avalia360/answer-entry';
import {buildIndividualizedPdf, downloadPdf, registeredIssues, validatePrintAssessment} from '../avalia360/individualized-pdf';
import {normalizeScannedCode} from '../avalia360/papers-api';
import {loadCardPhoto, omrSupported, readCardMarks, variantOmrItems} from '../avalia360/omr-photo';
import type {EscolaQuestion} from './question';
import {
  issueEscolaPapers, listEscolaPapers, saveEscolaPaperAnswers, scanEscolaPaper, voidEscolaPaper,
  type EscolaApplicationDetail, type EscolaIssuedPaper, type EscolaIssuedPaperWithToken,
} from './application-api';
import {escolaMatchingShuffleMode, escolaPrintQuestions} from './application';

const blue = '#164B92', line = '#DCE7F4';
const inputStyle = {padding: '9px 11px', border: '1px solid ' + line, borderRadius: 8, minWidth: 0, background: '#fff'} as const;
const btn = (primary: boolean) => ({padding: '9px 14px', borderRadius: 9, border: '1px solid ' + blue,
  background: primary ? blue : '#fff', color: primary ? '#fff' : blue, fontWeight: 700, cursor: 'pointer'} as const);
const letter = (i: number) => String.fromCharCode(65 + i);
const formatShort = (c: string) => c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c;

interface Props {
  institutionId: string;
  detail: EscolaApplicationDetail;
  questions: EscolaQuestion[];
  students: Array<{label: string; registration?: string; variant: string}>;
  printInfo: {institutionName: string; segmentLabel: string; discipline: string; title: string;
    semester: string; teacherName?: string; instructions?: string};
  onSaved: () => void;
}

export default function EscolaIssuedPapersPanel({institutionId, detail, questions, students, printInfo, onSaved}: Props) {
  const [papers, setPapers] = useState<EscolaIssuedPaper[]>([]);
  const [issuedNow, setIssuedNow] = useState<EscolaIssuedPaperWithToken[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set(students.map((_, i) => i)));
  const [current, setCurrent] = useState<EscolaIssuedPaper | null>(null);
  const [code, setCode] = useState('');
  const [objective, setObjective] = useState<Record<string, string>>({});
  const [discursive, setDiscursive] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const open = detail.status === 'open';
  const shuffleMode = useMemo(
    () => escolaMatchingShuffleMode(questions, detail.variantCount, detail.variantMap), [questions, detail]);
  const questionById = useMemo(() => new Map(questions.map(q => [q.id, q])), [questions]);

  const refreshPapers = useCallback(async () => {
    try { setPapers(await listEscolaPapers(institutionId, detail.id, true)); }
    catch { /* a lista é complementar; erros de emissão/leitura aparecem nas ações */ }
  }, [institutionId, detail.id]);
  useEffect(() => { void refreshPapers(); }, [refreshPapers]);
  useEffect(() => { setSelected(new Set(students.map((_, i) => i))); }, [students]);

  const fail = (e: unknown, fallback: string) => setError(e instanceof Error ? e.message : fallback);

  const issue = async () => {
    const chosen = students.filter((_, i) => selected.has(i));
    if (!chosen.length) { setError('Selecione ao menos um estudante para emitir.'); return; }
    setBusy(true); setError(''); setStatus('Emitindo cadernos…');
    try {
      const out = await issueEscolaPapers(institutionId, detail.id, chosen);
      setIssuedNow(out);
      setStatus(out.length + ' caderno(s) emitido(s). O código de cada caderno só aparece agora: gere o PDF nesta sessão.');
      await refreshPapers();
    } catch (e) { setStatus(''); fail(e, 'Não foi possível emitir os cadernos.'); }
    setBusy(false);
  };

  const printPdf = async () => {
    if (!issuedNow.length) { setError('Emita os cadernos nesta sessão para gerar o PDF (o código do QR não fica guardado).'); return; }
    if (!shuffleMode) { setError('Não foi possível reproduzir o mapa de versões para impressão.'); return; }
    const assessment = {
      institutionName: printInfo.institutionName, courseName: printInfo.segmentLabel, discipline: printInfo.discipline,
      title: printInfo.title, teacherName: printInfo.teacherName, instructions: printInfo.instructions,
      semester: printInfo.semester, classLabel: detail.classLabel,
      questions: escolaPrintQuestions(questions), variantCount: detail.variantCount, shuffleMode,
    };
    const problems = validatePrintAssessment(assessment);
    if (problems.length) { setError(problems.join(' ')); return; }
    setBusy(true); setError('');
    try {
      const issues = registeredIssues(issuedNow.map(p => ({
        paperId: p.paperId, label: p.label, enrollment: p.registration, variant: p.variant,
        qr: p.qr, shortCode: p.shortCode, studentId: null,
      })));
      const bytes = await buildIndividualizedPdf(assessment, issues);
      downloadPdf(bytes, 'cadernos-' + detail.classLabel.replace(/\s+/g, '-').toLowerCase() + '.pdf');
      setStatus('PDF gerado com ' + issues.length + ' caderno(s).');
    } catch (e) { fail(e, 'Não foi possível gerar o PDF.'); }
    setBusy(false);
  };

  const startEntry = (paper: EscolaIssuedPaper) => {
    setCurrent(paper);
    const obj: Record<string, string> = {}, disc: Record<string, string> = {};
    for (const item of paper.sheet?.items ?? []) {
      if (item.kind === 'objetiva' && item.mark) obj[String(item.n)] = item.mark;
      if (item.kind === 'discursiva' && item.score !== null && item.score !== undefined) disc[item.q] = String(item.score);
    }
    setObjective(obj); setDiscursive(disc);
  };

  const doScan = async (raw: string) => {
    const value = normalizeScannedCode(raw);
    if (!value) return;
    setBusy(true); setError('');
    try {
      const paper = await scanEscolaPaper(institutionId, value, detail.id);
      startEntry(paper);
      setStatus('Caderno de ' + paper.label + ' (versão ' + paper.variant + ') pronto para lançamento.');
    } catch (e) { fail(e, 'Não foi possível ler o caderno.'); }
    setBusy(false);
  };

  const readPhoto = async (file: File) => {
    if (!current) return;
    setBusy(true); setError('');
    try {
      const photo = await loadCardPhoto(file);
      if ('error' in photo) { setError(photo.error); return; }
      const snaps = snapshotQuestions(questions as unknown as Array<Record<string, unknown>>);
      const items = variantOmrItems(detail.variantMap, snaps, current.variant);
      if (!omrSupported(items)) { setError('Este caderno não cabe na leitura automática por foto. Lance as respostas manualmente.'); return; }
      const read = readCardMarks(photo, items);
      if (!read.ok) { setError(read.error || 'Não foi possível ler as marcações da foto.'); return; }
      const parsed = parseAnswerString(read.sequence, objectivePositions(detail.variantMap, snaps, current.variant));
      if (parsed.error) { setError(parsed.error); return; }
      setObjective(all => ({...all, ...parsed.answers}));
      setStatus('Marcações lidas da foto. Confira cada resposta antes de salvar — a calibração com cartões reais é uma etapa própria.');
    } catch (e) { fail(e, 'Não foi possível processar a foto.'); }
    setBusy(false);
  };

  const saveCurrent = async () => {
    if (!current) return;
    const disc: Record<string, number> = {};
    for (const [q, v] of Object.entries(discursive)) {
      if (v.trim() === '') continue;
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n)) { setError('Nota discursiva inválida.'); return; }
      disc[q] = n;
    }
    setBusy(true); setError('');
    try {
      const saved = await saveEscolaPaperAnswers(institutionId, current.paperId, objective, disc);
      setCurrent(saved);
      setStatus('Folha de ' + saved.label + ' salva: ' + (saved.sheet ? String(saved.sheet.total).replace('.', ',') + ' de ' + String(saved.sheet.max).replace('.', ',') : 'sem total') + ' (correção do servidor).');
      onSaved();
      await refreshPapers();
    } catch (e) { fail(e, 'Não foi possível salvar a folha.'); }
    setBusy(false);
  };

  const voidOne = async (paper: EscolaIssuedPaper) => {
    setBusy(true); setError('');
    try {
      await voidEscolaPaper(institutionId, paper.paperId);
      if (current?.paperId === paper.paperId) setCurrent(null);
      await refreshPapers();
    } catch (e) { fail(e, 'Não foi possível anular o caderno.'); }
    setBusy(false);
  };

  const entries = current ? (detail.variantMap[current.variant] ?? []) : [];

  return <section aria-label="Cadernos com QR" style={{borderTop: '1px dashed ' + line, marginTop: 16, paddingTop: 14}}>
    <h4 style={{margin: '0 0 8px'}}>Cadernos com QR</h4>
    {status && <p role="status" style={{fontSize: 13}}>{status}</p>}
    {error && <p role="alert" style={{fontSize: 13, color: '#982F2F'}}>{error}</p>}
    {open && students.length > 0 && <div>
      <div style={{display: 'grid', gap: 4, maxHeight: 180, overflow: 'auto', border: '1px solid ' + line, borderRadius: 8, padding: 8}}>
        {students.map((s, i) => <label key={i} style={{fontSize: 13}}>
          <input type="checkbox" checked={selected.has(i)} disabled={busy}
            onChange={e => setSelected(all => { const next = new Set(all); if (e.target.checked) next.add(i); else next.delete(i); return next; })} />
          {' '}{s.label}{s.registration ? ' · ' + s.registration : ''} · versão {s.variant}
        </label>)}
      </div>
      <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10}}>
        <button type="button" style={btn(true)} disabled={busy} onClick={() => void issue()}>Emitir cadernos</button>
        <button type="button" style={btn(false)} disabled={busy || !issuedNow.length} onClick={() => void printPdf()}>Gerar PDF dos emitidos agora</button>
      </div>
      <p style={{fontSize: 12, color: '#64748b'}}>Reemitir um estudante anula o caderno anterior dele. O PDF só pode ser gerado na sessão da emissão: o servidor guarda apenas o resumo (hash) do código do QR.</p>
    </div>}
    {papers.length > 0 && <div style={{display: 'grid', gap: 6, marginTop: 10}}>
      {papers.map(p => <div key={p.paperId} style={{display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 13,
        border: '1px solid ' + line, borderRadius: 8, padding: '7px 10px', opacity: p.status === 'voided' ? 0.55 : 1}}>
        <strong>{p.label}</strong><span>versão {p.variant} · código {formatShort(p.shortCode)}</span>
        <span>{p.status === 'voided' ? 'anulado' : p.sheet ? 'lançado: ' + String(p.sheet.total).replace('.', ',') + ' de ' + String(p.sheet.max).replace('.', ',') : 'aguardando lançamento'}</span>
        {open && p.status === 'issued' && <>
          <button type="button" style={btn(false)} disabled={busy} onClick={() => startEntry(p)}>Lançar respostas</button>
          <button type="button" style={{...btn(false), borderColor: '#b84a4a', color: '#982f2f'}} disabled={busy} onClick={() => void voidOne(p)}>Anular</button>
        </>}
      </div>)}
    </div>}
    <div style={{marginTop: 14}}>
      <h4 style={{margin: '0 0 8px'}}>Ler caderno e lançar respostas</h4>
      <QrPaperScanner disabled={busy || !open} onCode={codeValue => void doScan(codeValue)} />
      <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8}}>
        <input style={{...inputStyle, flex: '1 1 220px'}} value={code} disabled={busy || !open}
          onChange={e => setCode(e.target.value)} placeholder="Ou digite o código curto (ex.: ABCD-1234)" />
        <button type="button" style={btn(false)} disabled={busy || !open || !code.trim()} onClick={() => void doScan(code)}>Buscar caderno</button>
      </div>
    </div>
    {current && <div style={{marginTop: 12, border: '1px solid ' + line, borderRadius: 10, padding: 12}}>
      <strong>{current.label}</strong> <small style={{color: '#64748b'}}>· versão {current.variant} · código {formatShort(current.shortCode)}</small>
      <div style={{display: 'grid', gap: 8, marginTop: 10}}>
        {entries.map((entry, idx) => {
          const n = idx + 1, q = questionById.get(entry.q);
          if (!q) return null;
          if (q.kind === 'discursiva') return <label key={entry.q} style={{display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, flexWrap: 'wrap'}}>
            <span style={{minWidth: 260, flex: '1 1 260px'}}>{n}. Discursiva — {q.statement.slice(0, 80)}…</span>
            <input style={{...inputStyle, width: 110}} inputMode="decimal" value={discursive[entry.q] ?? ''} disabled={busy || !open}
              onChange={e => setDiscursive(all => ({...all, [entry.q]: e.target.value}))} placeholder={'Nota (0–' + String(q.points).replace('.', ',') + ')'} />
          </label>;
          return <label key={entry.q} style={{display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, flexWrap: 'wrap'}}>
            <span style={{minWidth: 260, flex: '1 1 260px'}}>{n}. {q.statement.slice(0, 80)}…</span>
            <select style={{...inputStyle, width: 130}} value={objective[String(n)] ?? ''} disabled={busy || !open}
              onChange={e => setObjective(all => ({...all, [String(n)]: e.target.value}))}>
              <option value="">Sem marcação</option>
              {entry.o.map((_, i) => <option key={i} value={letter(i)}>{letter(i)}</option>)}
              <option value="-">Em branco (-)</option>
              <option value="*">Dupla marcação (*)</option>
            </select>
          </label>;
        })}
      </div>
      <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center'}}>
        <button type="button" style={btn(true)} disabled={busy || !open} onClick={() => void saveCurrent()}>Salvar folha (correção no servidor)</button>
        <label style={{...btn(false), display: 'inline-block'}}>
          Ler foto do cartão (OMR)
          <input type="file" accept="image/*" hidden disabled={busy || !open}
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readPhoto(f); }} />
        </label>
      </div>
      <p style={{fontSize: 12, color: '#64748b'}}>A leitura por foto usa o motor do Avalia e está em calibração: confira as marcações lidas antes de salvar.</p>
    </div>}
  </section>;
}
