/**
 * EscolaApplicationPanel.tsx — aplicação do Avalia 360° Escolar (Etapa 2).
 * Abre a aplicação de uma avaliação VALIDADA numa turma escolar, importa a
 * lista de alunos por planilha (roster da v1), lança respostas digitadas ou
 * por planilha de respostas, emite cadernos com QR e exporta a planilha de
 * resultados. Notas e desfechos são sempre os calculados pelo servidor.
 */
import {useCallback, useEffect, useMemo, useState} from 'react';
import {readSheet} from 'read-excel-file/browser';
import {schoolGradeLabel, type SchoolClass} from '@/lib/school-operations';
import {readClassRosterFile, type RosterImportRow} from '../avalia360/class-roster-spreadsheet';
import {
  objectivePositions, parseAnswerString, parseCsv, parseResponseRows, snapshotQuestions,
} from '../avalia360/answer-entry';
import {resultsFilename, resultsWorkbook} from '../avalia360/results-export';
import type {EscolaDraftMeta, EscolaDraftSummary} from './draft-api';
import type {EscolaQuestion} from './question';
import {termPeriodLabel} from './question';
import {
  closeEscolaApplication, createEscolaApplication, deleteEscolaSheet, getEscolaApplication,
  listEscolaApplications, saveEscolaSheets,
  type EscolaApplicationDetail, type EscolaApplicationSummary, type EscolaSheetInput,
} from './application-api';
import {buildEscolaRoster, escolaResultsDetail, escolaStudentKey, escolaVariantMap} from './application';
import EscolaIssuedPapersPanel from './EscolaIssuedPapersPanel';

const blue = '#164B92', line = '#DCE7F4';
const labelStyle = {display: 'grid', gap: 5, fontWeight: 600, fontSize: 13} as const;
const inputStyle = {padding: '9px 11px', border: '1px solid ' + line, borderRadius: 8, minWidth: 0, width: '100%', background: '#fff'} as const;
const btn = (primary: boolean) => ({padding: '9px 14px', borderRadius: 9, border: '1px solid ' + blue,
  background: primary ? blue : '#fff', color: primary ? '#fff' : blue, fontWeight: 700, cursor: 'pointer'} as const);

interface Props {
  institutionId: string;
  institutionName: string;
  segmentLabel: string;
  draft: EscolaDraftSummary;
  meta: EscolaDraftMeta;
  questions: EscolaQuestion[];
  classes: SchoolClass[];
  onBack: () => void;
}

interface EntryAnswers { seq: string; disc: Record<string, string>; variant: string; }

export default function EscolaApplicationPanel({institutionId, institutionName, segmentLabel, draft, meta, questions, classes, onBack}: Props) {
  const [applications, setApplications] = useState<EscolaApplicationSummary[] | null>(null);
  const [detail, setDetail] = useState<EscolaApplicationDetail | null>(null);
  const [classId, setClassId] = useState('');
  const [appliedOn, setAppliedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [variantCount, setVariantCount] = useState(2);
  const [rosterRows, setRosterRows] = useState<RosterImportRow[]>([]);
  const [manualName, setManualName] = useState('');
  const [manualReg, setManualReg] = useState('');
  const [answers, setAnswers] = useState<Record<string, EntryAnswers>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const snaps = useMemo(() => snapshotQuestions(questions as unknown as Array<Record<string, unknown>>), [questions]);
  const discursiveQuestions = useMemo(() => questions.filter(q => q.kind === 'discursiva'), [questions]);
  const classOptions = useMemo(() => classes.filter(c => !c.segment_id || c.segment_id === draft.segmentId), [classes, draft.segmentId]);
  const selectedClass = classOptions.find(c => c.id === classId);

  const refreshList = useCallback(async () => {
    try { setApplications(await listEscolaApplications(institutionId, draft.id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível listar as aplicações.'); }
  }, [institutionId, draft.id]);
  useEffect(() => { void refreshList(); }, [refreshList]);

  const loadDetail = useCallback(async (id: string) => {
    setBusy(true); setError('');
    try { setDetail(await getEscolaApplication(institutionId, id)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível abrir a aplicação.'); }
    setBusy(false);
  }, [institutionId]);

  const roster = useMemo(() => detail ? buildEscolaRoster(rosterRows, detail) : [], [rosterRows, detail]);

  // Pré-preenche o lançamento com o que o servidor já corrigiu (folhas existentes).
  useEffect(() => {
    if (!detail) { setAnswers({}); return; }
    const next: Record<string, EntryAnswers> = {};
    for (const entry of buildEscolaRoster(rosterRows, detail)) {
      const sheet = detail.sheets.find(s => escolaStudentKey(s.label, s.registration) === entry.key);
      const seq = sheet?.items
        ? objectivePositions(detail.variantMap, snaps, entry.variant)
            .map(n => sheet.items!.find(i => i.n === n)?.mark ?? '-').join('')
        : '';
      const disc: Record<string, string> = {};
      for (const item of sheet?.items ?? []) {
        if (item.kind === 'discursiva' && item.score !== null && item.score !== undefined) disc[item.q] = String(item.score);
      }
      next[entry.key] = {seq: sheet ? seq : '', disc, variant: entry.variant};
    }
    setAnswers(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail]);

  const fail = (e: unknown, fallback: string) => setError(e instanceof Error ? e.message : fallback);

  const create = async () => {
    if (!classId) { setError('Selecione a turma escolar.'); return; }
    setBusy(true); setError('');
    try {
      const out = await createEscolaApplication(institutionId, {
        draftId: draft.id, expectedRevision: draft.revision, classId, appliedOn,
        variantCount, variantMap: escolaVariantMap(questions, variantCount),
      });
      setStatus('Aplicação aberta.');
      await refreshList();
      await loadDetail(out.id);
    } catch (e) { fail(e, 'Não foi possível abrir a aplicação.'); }
    setBusy(false);
  };

  const importRoster = async (file: File) => {
    setBusy(true); setError('');
    try {
      const rows = await readClassRosterFile(file);
      setRosterRows(rows);
      setStatus(rows.length + ' aluno(s) importado(s) da lista da turma. Confira as versões e lance as respostas.');
    } catch (e) { fail(e, 'Não foi possível importar a lista de alunos.'); }
    setBusy(false);
  };

  const addManual = () => {
    const name = manualName.trim();
    if (!name) { setError('Informe o nome do estudante.'); return; }
    setRosterRows(all => [...all, {name, ...(manualReg.trim() ? {registration: manualReg.trim()} : {})}]);
    setManualName(''); setManualReg('');
  };

  const launchTyped = async () => {
    if (!detail) return;
    const sheets: EscolaSheetInput[] = [];
    const problems: string[] = [];
    for (const entry of roster) {
      const a = answers[entry.key];
      if (!a) continue;
      const hasDisc = Object.values(a.disc).some(v => v.trim() !== '');
      if (!a.seq.trim() && !hasDisc && !entry.sheetId) continue;
      const positions = objectivePositions(detail.variantMap, snaps, a.variant);
      const parsed = parseAnswerString(a.seq, positions);
      if (parsed.error) { problems.push(entry.label + ': ' + parsed.error); continue; }
      const discursive: Record<string, number> = {};
      let bad = false;
      for (const q of discursiveQuestions) {
        const raw = (a.disc[q.id] ?? '').trim();
        if (!raw) continue;
        const value = Number(raw.replace(',', '.'));
        if (!Number.isFinite(value) || value < 0 || value > q.points) {
          problems.push(entry.label + ': nota da discursiva "' + q.statement.slice(0, 30) + '…" deve ficar entre 0 e ' + q.points + '.');
          bad = true; break;
        }
        discursive[q.id] = value;
      }
      if (bad) continue;
      sheets.push({label: entry.label, ...(entry.registration ? {registration: entry.registration} : {}),
        variant: a.variant, objective: parsed.answers, discursive});
    }
    if (problems.length) { setError(problems.join(' ')); return; }
    if (!sheets.length) { setError('Digite as respostas de ao menos um estudante (sequência de objetivas ou notas discursivas).'); return; }
    setBusy(true); setError('');
    try {
      let saved = 0;
      for (let i = 0; i < sheets.length; i += 400) {
        const out = await saveEscolaSheets(institutionId, detail.id, sheets.slice(i, i + 400));
        saved += out.saved;
      }
      setStatus(saved + ' folha(s) lançada(s) e corrigida(s) no servidor.');
      await loadDetail(detail.id);
      await refreshList();
    } catch (e) { fail(e, 'Não foi possível lançar as folhas.'); }
    setBusy(false);
  };

  const importResponses = async (file: File) => {
    if (!detail) return;
    setBusy(true); setError('');
    try {
      let rows: unknown[][];
      if (/\.csv$/i.test(file.name)) rows = parseCsv(await file.text());
      else {
        const sheet = await readSheet(file);
        rows = sheet as unknown[][];
      }
      const parsed = parseResponseRows(rows, detail.variantMap, snaps, roster.map(r => ({id: r.key, name: r.label})));
      if (parsed.errors.length) { setError(parsed.errors.join(' ')); return; }
      if (!parsed.sheets.length) { setError('Nenhuma folha reconhecida na planilha.'); return; }
      const byKey = new Map(roster.map(r => [r.key, r]));
      const sheets: EscolaSheetInput[] = parsed.sheets.map(s => {
        const entry = s.studentId ? byKey.get(s.studentId) : roster.find(r => r.label.trim().toLowerCase() === s.label.trim().toLowerCase());
        return {label: s.label, ...(entry?.registration ? {registration: entry.registration} : {}),
          variant: s.variant, objective: s.objective, discursive: s.discursive};
      });
      const out = await saveEscolaSheets(institutionId, detail.id, sheets);
      setStatus(out.saved + ' folha(s) importada(s) da planilha de respostas e corrigida(s) no servidor.');
      await loadDetail(detail.id);
      await refreshList();
    } catch (e) { fail(e, 'Não foi possível importar a planilha de respostas.'); }
    setBusy(false);
  };

  const exportResults = () => {
    if (!detail) return;
    const adapted = escolaResultsDetail(detail, questions);
    const bytes = resultsWorkbook(adapted);
    const blob = new Blob([bytes as BlobPart], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = resultsFilename(adapted);
    a.click();
    URL.revokeObjectURL(url);
  };

  const close = async () => {
    if (!detail) return;
    setBusy(true); setError('');
    try {
      await closeEscolaApplication(institutionId, detail.id);
      setStatus('Aplicação encerrada. Os lançamentos estão bloqueados.');
      await loadDetail(detail.id);
      await refreshList();
    } catch (e) { fail(e, 'Não foi possível encerrar a aplicação.'); }
    setBusy(false);
  };

  const removeSheet = async (sheetId: string) => {
    if (!detail) return;
    setBusy(true); setError('');
    try {
      await deleteEscolaSheet(institutionId, detail.id, sheetId);
      await loadDetail(detail.id);
      await refreshList();
    } catch (e) { fail(e, 'Não foi possível excluir a folha.'); }
    setBusy(false);
  };

  const setAnswer = (key: string, patch: Partial<EntryAnswers>) =>
    setAnswers(all => ({...all, [key]: {...(all[key] ?? {seq: '', disc: {}, variant: 'A'}), ...patch}}));

  return <section aria-label="Aplicação da avaliação" style={{background: '#fff', border: '1px solid ' + line, borderRadius: 14, padding: 18, marginBottom: 16}}>
    <div style={{display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center'}}>
      <h3 style={{margin: 0}}>Aplicação — {draft.title}</h3>
      <button type="button" style={btn(false)} onClick={onBack}>Voltar às minhas avaliações</button>
    </div>
    <p style={{fontSize: 13}}>{segmentLabel} · {draft.discipline} · {meta.schoolYear} · {termPeriodLabel(meta.termPeriod)} · versão validada {draft.revision}</p>
    {status && <p role="status" style={{fontSize: 13}}>{status}</p>}
    {error && <p role="alert" style={{fontSize: 13, color: '#982F2F'}}>{error}</p>}

    <div style={{border: '1px solid ' + line, borderRadius: 10, padding: 12, marginTop: 10}}>
      <h4 style={{margin: '0 0 10px'}}>Nova aplicação</h4>
      <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,190px),1fr))', gap: 12}}>
        <label style={labelStyle}>Turma escolar
          <select style={inputStyle} value={classId} disabled={busy} onChange={e => setClassId(e.target.value)}>
            <option value="">Selecione a turma</option>
            {classOptions.map(c => <option key={c.id} value={c.id}>
              {c.name} · {schoolGradeLabel(c.grade)}{c.shift ? ' · ' + c.shift : ''} · {c.year}
            </option>)}
          </select>
        </label>
        <label style={labelStyle}>Data de aplicação
          <input style={inputStyle} type="date" value={appliedOn} disabled={busy} onChange={e => setAppliedOn(e.target.value)} />
        </label>
        <label style={labelStyle}>Versões do caderno
          <select style={inputStyle} value={variantCount} disabled={busy} onChange={e => setVariantCount(Number(e.target.value))}>
            {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} versão(ões)</option>)}
          </select>
        </label>
      </div>
      {selectedClass && selectedClass.year !== draft.schoolYear &&
        <p role="alert" style={{fontSize: 13, color: '#982F2F'}}>A turma selecionada é do ano letivo {selectedClass.year} e a avaliação é de {draft.schoolYear}: o servidor recusará a abertura.</p>}
      {!classOptions.length && <p style={{fontSize: 13}}>Nenhuma turma cadastrada nesta etapa. Cadastre as turmas em Gestão Escolar antes de aplicar.</p>}
      <div style={{marginTop: 10}}>
        <button type="button" style={btn(true)} disabled={busy || !classId} onClick={() => void create()}>Abrir aplicação</button>
      </div>
    </div>

    {applications && applications.length > 0 && <div style={{display: 'grid', gap: 8, marginTop: 14}}>
      {applications.map(app => <button key={app.id} type="button" disabled={busy}
        style={{...btn(detail?.id === app.id), textAlign: 'left'}}
        onClick={() => void loadDetail(app.id)}>
        {app.classLabel} · {new Date(app.appliedOn + 'T12:00:00').toLocaleDateString('pt-BR')} · {app.variantCount} versão(ões) · {app.sheets} folha(s) · {app.status === 'open' ? 'Aberta' : 'Encerrada'}
      </button>)}
    </div>}
    {applications && applications.length === 0 && <p style={{fontSize: 13, marginTop: 12}}>Nenhuma aplicação aberta para esta avaliação ainda.</p>}

    {detail && <div style={{borderTop: '1px dashed ' + line, marginTop: 16, paddingTop: 14}}>
      <div style={{display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center'}}>
        <h4 style={{margin: 0}}>{detail.classLabel} — {detail.status === 'open' ? 'Aberta' : 'Encerrada'}</h4>
        <div style={{display: 'flex', gap: 8, flexWrap: 'wrap'}}>
          <button type="button" style={btn(false)} disabled={busy} onClick={exportResults}>Exportar planilha de resultados</button>
          {detail.status === 'open' && <button type="button" style={{...btn(false), borderColor: '#b84a4a', color: '#982f2f'}} disabled={busy} onClick={() => void close()}>Encerrar aplicação</button>}
        </div>
      </div>

      {detail.status === 'open' && <>
        <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center'}}>
          <label style={{...btn(false), display: 'inline-block'}}>
            Importar lista de alunos (planilha)
            <input type="file" accept=".xlsx,.csv" hidden disabled={busy}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importRoster(f); }} />
          </label>
          <label style={{...btn(false), display: 'inline-block'}}>
            Importar planilha de respostas
            <input type="file" accept=".xlsx,.csv" hidden disabled={busy}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importResponses(f); }} />
          </label>
          <span style={{fontSize: 12, color: '#64748b'}}>A lista da turma é o roster da v1. A planilha de respostas aceita a coluna "Respostas" (sequência) ou Q1, Q2… e D1, D2… para as discursivas.</span>
        </div>
        <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10}}>
          <input style={{...inputStyle, flex: '1 1 220px'}} value={manualName} disabled={busy}
            onChange={e => setManualName(e.target.value)} placeholder="Nome do estudante (incluir manualmente)" />
          <input style={{...inputStyle, flex: '0 1 160px'}} value={manualReg} disabled={busy}
            onChange={e => setManualReg(e.target.value)} placeholder="Matrícula (opcional)" />
          <button type="button" style={btn(false)} disabled={busy} onClick={addManual}>Incluir</button>
        </div>
        {roster.length > 0 && <div style={{display: 'grid', gap: 8, marginTop: 12}}>
          {roster.map(entry => {
            const a = answers[entry.key] ?? {seq: '', disc: {}, variant: entry.variant};
            const positions = objectivePositions(detail.variantMap, snaps, a.variant);
            return <div key={entry.key} style={{border: '1px solid ' + line, borderRadius: 8, padding: '8px 10px'}}>
              <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 13}}>
                <strong style={{minWidth: 180, flex: '1 1 180px'}}>{entry.label}</strong>
                <span>{entry.registration ?? 'sem matrícula'}</span>
                <label>Versão <select style={{...inputStyle, width: 76}} value={a.variant} disabled={busy}
                  onChange={e => setAnswer(entry.key, {variant: e.target.value, seq: ''})}>
                  {Object.keys(detail.variantMap).sort().map(v => <option key={v} value={v}>{v}</option>)}
                </select></label>
                {entry.sheetId && <span>já lançado: {String(entry.total).replace('.', ',')} de {String(entry.max).replace('.', ',')}{entry.pendingDiscursive ? ' · ' + entry.pendingDiscursive + ' discursiva(s) pendente(s)' : ''}</span>}
              </div>
              <div style={{display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6, alignItems: 'center'}}>
                <input style={{...inputStyle, flex: '1 1 240px', fontFamily: 'monospace'}} value={a.seq} disabled={busy}
                  onChange={e => setAnswer(entry.key, {seq: e.target.value.toUpperCase()})}
                  placeholder={'Objetivas na ordem do caderno (' + positions.length + '): ex.: ' + 'AB-CD'.slice(0, Math.max(0, positions.length)) + ' · "-" = branco, "*" = dupla'} />
                {discursiveQuestions.map(q => <label key={q.id} style={{fontSize: 12}}>
                  Disc. "{q.statement.slice(0, 24)}…" (0–{q.points})
                  <input style={{...inputStyle, width: 84, marginLeft: 6}} inputMode="decimal" value={a.disc[q.id] ?? ''} disabled={busy}
                    onChange={e => setAnswer(entry.key, {disc: {...a.disc, [q.id]: e.target.value}})} />
                </label>)}
              </div>
            </div>;
          })}
          <div>
            <button type="button" style={btn(true)} disabled={busy} onClick={() => void launchTyped()}>Lançar folhas digitadas</button>
          </div>
        </div>}
      </>}

      {detail.sheets.length > 0 && <div style={{marginTop: 14}}>
        <h4 style={{margin: '0 0 8px'}}>Folhas lançadas ({detail.sheets.length}) — correção do servidor</h4>
        <div style={{display: 'grid', gap: 6}}>
          {detail.sheets.map(s => <div key={s.id} style={{display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 13,
            border: '1px solid ' + line, borderRadius: 8, padding: '7px 10px'}}>
            <strong>{s.label}</strong><span>{s.registration ?? ''} · versão {s.variant}</span>
            <span><strong>{String(s.total).replace('.', ',')}</strong> de {String(s.max).replace('.', ',')}</span>
            <span>{(s.items ?? []).filter(i => i.outcome === 'correct').length} certa(s) · {(s.items ?? []).filter(i => i.outcome === 'wrong').length} errada(s) · {(s.items ?? []).filter(i => i.outcome === 'pending').length} pendente(s)</span>
            {detail.status === 'open' && <button type="button" style={{...btn(false), borderColor: '#b84a4a', color: '#982f2f'}} disabled={busy}
              onClick={() => void removeSheet(s.id)}>Excluir folha</button>}
          </div>)}
        </div>
      </div>}

      <EscolaIssuedPapersPanel institutionId={institutionId} detail={detail} questions={questions}
        students={roster.map(r => ({label: r.label, ...(r.registration ? {registration: r.registration} : {}),
          variant: answers[r.key]?.variant ?? r.variant}))}
        printInfo={{institutionName, segmentLabel, discipline: draft.discipline, title: draft.title,
          semester: meta.schoolYear + ' · ' + termPeriodLabel(meta.termPeriod),
          ...(meta.teacherName ? {teacherName: meta.teacherName} : {}),
          ...(meta.instructions ? {instructions: meta.instructions} : {})}}
        onSaved={() => { void loadDetail(detail.id); void refreshList(); }} />
    </div>}
  </section>;
}
