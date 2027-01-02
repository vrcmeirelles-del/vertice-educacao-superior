import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import {
  ACTION_LABEL, CHANNEL_LABEL, REQ_STATUS_LABEL, SEC_LEVEL_LABEL, attendanceText, deadlineLabel, transcriptText, needsStudentNote, nextStatuses, parseReqList, parseSecOverview, parseSecSetup, secMessage,
  type AttendancePreview, type ReqDetail, type TranscriptPreview, type ReqRow, type ReqStatus, type SecOverview, type SecSetup,
} from '@/lib/gestao-secretaria';
import { DECLARATION_TITLE, downloadDeclaration, type DeclarationData } from '@/lib/declaracao-pdf';
import { currentPeriod } from '@/lib/gestao-financeiro';
import './gestao-financeiro.css';
import './gestao-secretaria.css';

type Student = { id: string; full_name: string | null; enrollment_code: string | null };
type Member = { userId: string; email: string; role: string };
type View = 'fila' | 'visao' | 'balcao' | 'tipos' | 'equipe';
type SecDoc = DeclarationData & { id: string; revokedAt: string | null; revokedReason: string | null };
type DocType = keyof typeof DECLARATION_TITLE;
const isDocType = (t: string): t is DocType => t in DECLARATION_TITLE;
const SIGNER_KEY = 'vx-sec-signer';
const today = () => new Date().toISOString().slice(0, 10);
const dt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const d = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');

export default function GestaoSecretaria({ institutionId }: { institutionId: string }) {
  const [setup, setSetup] = useState<SecSetup | null>(null);
  const [overview, setOverview] = useState<SecOverview | null>(null);
  const [rows, setRows] = useState<ReqRow[]>([]);
  const [filter, setFilter] = useState<{ status: string; overdue: boolean; search: string }>({ status: 'abertos', overdue: false, search: '' });
  const [detail, setDetail] = useState<ReqDetail | null>(null);
  const [move, setMove] = useState<{ to: ReqStatus; student: string; internal: string } | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>('fila');
  const [students, setStudents] = useState<Student[]>([]);
  const [desk, setDesk] = useState<{ query: string; studentId: string; type: string; description: string }>({ query: '', studentId: '', type: '', description: '' });
  const [members, setMembers] = useState<Member[] | null>(null);
  const [docs, setDocs] = useState<SecDoc[]>([]);
  const [emit, setEmit] = useState<{ period: string; purpose: string; signer: string; role: string; checked: boolean; attest: boolean } | null>(null);
  const [att, setAtt] = useState<AttendancePreview | null>(null);
  const [hist, setHist] = useState<TranscriptPreview | null | 'carregando'>(null);

  const level = setup?.level;
  const canOperate = level === 'gestao' || level === 'operador';
  const isGestao = level === 'gestao';

  const loadList = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('vertice_gestao_sec_requests', { p_institution: institutionId, p_status: filter.status,
      p_only_overdue: filter.overdue, p_search: filter.search.trim() || null, p_as_of: today() });
    if (e) { setError(secMessage(e)); return; }
    try { setRows(parseReqList(data)); } catch { setError('A resposta não pôde ser verificada.'); }
  }, [institutionId, filter]);

  const load = useCallback(async () => {
    setError('');
    const [s, o] = await Promise.all([
      supabase.rpc('vertice_gestao_sec_setup', { p_institution: institutionId }),
      supabase.rpc('vertice_gestao_sec_overview', { p_institution: institutionId, p_as_of: today() }),
    ]);
    if (s.error) { setSetup(null); setError(secMessage(s.error)); return; }
    try { setSetup(parseSecSetup(s.data)); setOverview(o.error ? null : parseSecOverview(o.data)); }
    catch { setSetup(null); setError('A resposta não pôde ser verificada. Nada é exibido como zero.'); }
  }, [institutionId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (setup) void loadList(); }, [setup, loadList]);

  useEffect(() => {
    if (view !== 'balcao' || students.length) return;
    void supabase.from('vertice_student_registry').select('id,full_name,enrollment_code').eq('institution_id', institutionId).order('full_name').limit(2000)
      .then(({ data }) => setStudents((data ?? []) as Student[]));
  }, [view, students.length, institutionId]);
  useEffect(() => {
    if (view !== 'equipe' || !isGestao || members) return;
    void supabase.rpc('vertice_access_panel', { p_institution: institutionId }).then(({ data }) => {
      const list = Array.isArray((data as { members?: unknown })?.members) ? (data as { members: Member[] }).members : [];
      setMembers(list.map((m) => ({ userId: m.userId, email: m.email, role: m.role })));
    });
  }, [view, isGestao, members, institutionId]);

  const found = useMemo(() => {
    const q = desk.query.trim().toLowerCase();
    return q.length < 2 ? [] : students.filter((s) => `${s.full_name ?? ''} ${s.enrollment_code ?? ''}`.toLowerCase().includes(q)).slice(0, 20);
  }, [students, desk.query]);

  async function run(fn: () => PromiseLike<{ data?: unknown; error: { message?: string; code?: string } | null }>, ok: string) {
    setBusy(true); setError(''); setNotice('');
    const { data, error: e } = await fn();
    setBusy(false);
    if (e) { setError(secMessage(e)); return null; }
    setNotice(ok); await Promise.all([load(), loadList()]);
    return data ?? true;
  }

  async function openDetail(id: string) {
    setMove(null); setComment(''); setEmit(null); setDocs([]); setAtt(null); setHist(null);
    const { data, error: e } = await supabase.rpc('vertice_gestao_sec_request', { p_institution: institutionId, p_request: id });
    if (e || !data) { setError(secMessage(e)); return; }
    setDetail(data as ReqDetail);
    if (isDocType((data as ReqDetail).type)) {
      const dl = await supabase.rpc('vertice_gestao_sec_declarations', { p_institution: institutionId, p_request: id });
      setDocs(Array.isArray(dl.data) ? (dl.data as SecDoc[]) : []);
    }
  }

  function startEmit() {
    let saved = { signer: '', role: '' };
    try { saved = { ...saved, ...JSON.parse(localStorage.getItem(SIGNER_KEY) || '{}') }; } catch { /* sem preferência */ }
    const period = currentPeriod(today());
    setMove(null); setEmit({ period, purpose: '', signer: saved.signer, role: saved.role, checked: false, attest: false });
    if (detail?.type === 'declaracao_frequencia') void loadPreview(period);
    if (detail?.type === 'historico_parcial') void loadTranscriptPreview();
  }

  async function loadTranscriptPreview() {
    if (!detail) return;
    setHist('carregando');
    const { data, error: e } = await supabase.rpc('vertice_gestao_sec_transcript_preview', { p_institution: institutionId, p_request: detail.id });
    if (e) { setHist(null); setError(secMessage(e)); return; }
    setHist(data as TranscriptPreview);
  }

  async function loadPreview(period: string) {
    setAtt(null);
    if (!detail || !/^\d{4}[./][12]$/.test(period.trim())) return;
    const { data, error: e } = await supabase.rpc('vertice_gestao_sec_attendance_preview', { p_institution: institutionId, p_request: detail.id, p_academic_period: period.trim() });
    if (e) { setError(secMessage(e)); return; }
    setAtt(data as AttendancePreview);
  }

  async function issueDeclaration(ev: FormEvent) {
    ev.preventDefault();
    if (!detail || !emit) return;
    const historico = detail.type === 'historico_parcial';
    if (!historico && !/^\d{4}[./][12]$/.test(emit.period.trim())) { setError('Período letivo no formato 2027.1 ou 2027/1.'); return; }
    if (emit.signer.trim().length < 3 || emit.role.trim().length < 3) { setError('Informe o signatário e o cargo.'); return; }
    const freq = detail.type === 'declaracao_frequencia';
    if (freq && att?.state !== 'ok' && !emit.attest) { setError('Sem resumo de frequência completo: marque a atestação da secretaria para emitir.'); return; }
    const args = { p_institution: institutionId, p_request: detail.id, p_academic_period: emit.period.trim(), p_purpose: emit.purpose.trim() || null,
      p_signer_name: emit.signer.trim(), p_signer_role: emit.role.trim(), p_official_checked: emit.checked };
    if (historico && (hist === null || hist === 'carregando' || hist.state !== 'ok')) { setError('Não há histórico importado com disciplinas para esta matrícula.'); return; }
    const r = await run(() => historico
      ? supabase.rpc('vertice_gestao_sec_transcript_issue', { p_institution: institutionId, p_request: detail.id, p_purpose: args.p_purpose,
        p_signer_name: args.p_signer_name, p_signer_role: args.p_signer_role, p_official_checked: args.p_official_checked })
      : freq
      ? supabase.rpc('vertice_gestao_sec_attendance_declaration_issue', { ...args, p_attest: att?.state === 'ok' ? false : emit.attest })
      : supabase.rpc('vertice_gestao_sec_declaration_issue', args), historico ? 'Histórico parcial emitido.' : 'Declaração emitida.');
    if (r && typeof r === 'object' && 'code' in r) {
      try { localStorage.setItem(SIGNER_KEY, JSON.stringify({ signer: emit.signer.trim(), role: emit.role.trim() })); } catch { /* opcional */ }
      setNotice(`${historico ? 'Histórico parcial emitido' : 'Declaração emitida'}. Código ${(r as unknown as { code: string }).code}. O protocolo foi marcado como atendido e o aluno pode baixar o PDF.`);
      await openDetail(detail.id);
    }
  }

  async function revokeDoc(doc: SecDoc) {
    const k: DocType = doc.kind ?? (detail && isDocType(detail.type) ? detail.type : 'declaracao_matricula');
    const nome = DECLARATION_TITLE[k];
    const reason = window.prompt(`Revogar ${nome.toLowerCase()} ${doc.code}: escreva a justificativa (10 a 1.000 caracteres).`);
    if (reason === null) return;
    if (reason.trim().length < 10) { setError('Justificativa de 10 a 1.000 caracteres.'); return; }
    if (await run(() => supabase.rpc('vertice_gestao_sec_declaration_revoke', { p_institution: institutionId, p_document: doc.id, p_reason: reason }),
      `${nome} ${doc.code} ${k === 'historico_parcial' ? 'revogado' : 'revogada'}. A verificação pública passa a mostrar "revogado".`) && detail) await openDetail(detail.id);
  }

  async function applyMove(ev: FormEvent) {
    ev.preventDefault();
    if (!detail || !move) return;
    if (needsStudentNote(move.to) && move.student.trim().length < 10) { setError('Escreva ao aluno (10 a 1.000 caracteres).'); return; }
    if (await run(() => supabase.rpc('vertice_gestao_sec_request_transition', { p_institution: institutionId, p_request: detail.id, p_to: move.to,
      p_note_internal: move.internal || null, p_note_student: move.student || null }), `Protocolo ${detail.number}: ${REQ_STATUS_LABEL[move.to]}.`)) await openDetail(detail.id);
  }

  async function openAtDesk(ev: FormEvent) {
    ev.preventDefault();
    if (!desk.studentId || !desk.type || desk.description.trim().length < 3) { setError('Escolha o estudante, o tipo e descreva o pedido.'); return; }
    const r = await run(() => supabase.rpc('vertice_gestao_sec_request_open', { p_institution: institutionId, p_student: desk.studentId, p_type: desk.type, p_description: desk.description }),
      'Protocolo registrado.');
    if (r && typeof r === 'object' && 'number' in r) {
      const o = r as unknown as { number: string; dueDate: string };
      setNotice(`Protocolo ${o.number} registrado. Prazo: ${d(o.dueDate)}.`);
      setDesk({ query: '', studentId: '', type: '', description: '' });
    }
  }

  if (!setup) return <section className="gf"><h2>Secretaria acadêmica</h2>{error ? <p role="alert" className="gf-erro">{error}</p> : <p role="status">Carregando…</p>}</section>;

  const tabs: [View, string][] = [['fila', 'Protocolos'], ['visao', 'Indicadores'], ...(canOperate ? [['balcao', 'Registrar no balcão'] as [View, string]] : []),
    ...(isGestao ? [['tipos', 'Tipos e prazos'] as [View, string], ['equipe', 'Equipe da secretaria'] as [View, string]] : [])];
  const asOf = today();

  return <section className="gf gs">
    <header className="gf-topo">
      <div><span className="gf-selo">Vértice Gestão</span><h2>Secretaria acadêmica</h2>
        <p>Protocolo de requerimentos com número, prazo em dias úteis e trilha de cada etapa. A decisão é sempre de uma pessoa da equipe; o sistema só controla situação e prazo.</p></div>
      <span className="gf-nivel">{SEC_LEVEL_LABEL[setup.level]}</span>
    </header>
    <nav className="gf-abas" aria-label="Seções da secretaria">{tabs.map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => { setView(k); setError(''); setNotice(''); }}>{l}</button>)}</nav>
    {error && <p role="alert" className="gf-erro">{error}</p>}
    {notice && <p role="status" className="gf-ok">{notice}</p>}

    {view === 'fila' && <div className="gf-duas">
      <div className="gf-bloco">
        <div className="gs-filtros">
          <label>Situação<select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}>
            <option value="abertos">Em andamento</option><option value="todos">Todos</option>
            {(Object.keys(REQ_STATUS_LABEL) as ReqStatus[]).map((s) => <option key={s} value={s}>{REQ_STATUS_LABEL[s]}</option>)}</select></label>
          <label className="gs-check"><input type="checkbox" checked={filter.overdue} onChange={(e) => setFilter({ ...filter, overdue: e.target.checked })}/>Só atrasados</label>
          <label>Buscar<input value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} placeholder="Nome, matrícula ou número"/></label>
        </div>
        {rows.length === 0 ? <p className="gf-vazio">{overview?.state === 'sem_protocolos' ? 'Nenhum protocolo registrado ainda. Os pedidos chegam pela Área do Estudante ou pelo balcão.' : 'Nenhum protocolo com este filtro.'}</p> :
          <ul className="gf-lista gs-lista">{rows.map((r) => { const dl = deadlineLabel(r, asOf); return <li key={r.id}>
            <button type="button" aria-current={detail?.id === r.id} onClick={() => void openDetail(r.id)}>
              <strong>{r.number} · {r.typeLabel}</strong>
              <span>{r.student} · {r.enrollmentCode ?? '—'}</span>
              <span><em className={`gs-st gs-st-${r.status}`}>{REQ_STATUS_LABEL[r.status]}</em> <em className={`gs-prazo gs-${dl.tone}`}>{dl.text}</em>{!r.assignedTo && !r.closedAt && <em className="gs-sem">Sem responsável</em>}</span>
            </button></li>; })}</ul>}
        {rows.length >= 300 && <p className="gf-nota">Mostrando os 300 primeiros. Use o filtro para refinar.</p>}
      </div>
      <div className="gf-bloco">{!detail ? <p className="gf-vazio">Escolha um protocolo para ver o pedido e a linha do tempo.</p> : <>
        <h3>{detail.number} · {detail.typeLabel}</h3>
        <p className="gf-nota">{detail.student.name} · matrícula {detail.student.enrollmentCode ?? '—'} · {detail.student.course ?? 'sem curso'} · situação no cadastro: {detail.student.academicStatus ?? '—'}</p>
        <dl className="gs-dados">
          <div><dt>Situação</dt><dd><em className={`gs-st gs-st-${detail.status}`}>{REQ_STATUS_LABEL[detail.status]}</em></dd></div>
          <div><dt>Prazo</dt><dd>{d(detail.dueDate)} ({detail.slaDays} dias úteis) · {deadlineLabel(detail, asOf).text}</dd></div>
          <div><dt>Canal</dt><dd>{CHANNEL_LABEL[detail.channel]} · aberto em {dt(detail.openedAt)}</dd></div>
          <div><dt>Responsável</dt><dd>{detail.assignedEmail ?? 'Sem responsável'}</dd></div>
        </dl>
        <blockquote className="gs-pedido">{detail.description}</blockquote>
        {isDocType(detail.type) && <div className="gs-docs">
          {docs.map((doc) => <p key={doc.id}><strong>{DECLARATION_TITLE[doc.kind ?? (detail.type as DocType)]} {doc.code}</strong> · {doc.status === 'emitido' ? `emitido em ${d(doc.issuedAt)}` : `revogado em ${d(doc.revokedAt)}: ${doc.revokedReason ?? ''}`}
            {doc.status === 'emitido' && <> <button type="button" onClick={() => void downloadDeclaration(doc)}>Baixar PDF</button>
              {isGestao && <button type="button" className="gf-perigo" onClick={() => void revokeDoc(doc)}>Revogar</button>}</>}</p>)}
          {canOperate && (detail.status === 'aberto' || detail.status === 'em_analise') && !emit &&
            <button type="button" className="corp-button small" onClick={startEmit}>Emitir {DECLARATION_TITLE[detail.type].toLowerCase()}</button>}
        </div>}
        {emit && detail && isDocType(detail.type) && <form className="gf-form" onSubmit={issueDeclaration}><h4>Emitir {DECLARATION_TITLE[detail.type].toLowerCase()}</h4>
          {detail.type === 'historico_parcial'
            ? <p className="gf-nota" aria-live="polite">{transcriptText(hist === 'carregando' ? null : hist, hist === 'carregando')}</p>
            : <p className="gf-nota">O texto usa o cadastro: {detail.student.name}, matrícula {detail.student.enrollmentCode ?? '—'}, {detail.student.course ?? 'sem curso'}. Só é emitida com situação ativa (atual: {detail.student.academicStatus ?? '—'}).</p>}
          {detail.type !== 'historico_parcial' && <label>Período letivo<input value={emit.period} maxLength={6} onChange={(e) => setEmit({ ...emit, period: e.target.value })}
            onBlur={() => { if (detail.type === 'declaracao_frequencia') void loadPreview(emit.period); }} placeholder="2027.1"/></label>}
          {detail.type === 'declaracao_frequencia' && <div className="gf-nota" aria-live="polite">{attendanceText(att)}
            {att && att.state !== 'ok' && <label className="gs-check"><input type="checkbox" checked={emit.attest} onChange={(e) => setEmit({ ...emit, attest: e.target.checked })}/>
              Atesto, pela secretaria, a frequência regular do(a) estudante no período (a declaração sai sem percentual e a atestação fica registrada)</label>}</div>}
          <label>Finalidade (opcional)<input value={emit.purpose} maxLength={200} onChange={(e) => setEmit({ ...emit, purpose: e.target.value })} placeholder="Ex.: estágio, transporte, banco"/></label>
          <label>Signatário<input value={emit.signer} maxLength={200} onChange={(e) => setEmit({ ...emit, signer: e.target.value })}/></label>
          <label>Cargo<input value={emit.role} maxLength={200} onChange={(e) => setEmit({ ...emit, role: e.target.value })} placeholder="Secretária acadêmica"/></label>
          <label className="gs-check"><input type="checkbox" checked={emit.checked} onChange={(e) => setEmit({ ...emit, checked: e.target.checked })}/>
            Conferi {detail.type === 'historico_parcial' ? 'o histórico' : 'a matrícula'} no sistema oficial da instituição (obrigatório quando a Vértice é sistema de apoio)</label>
          <div className="gf-botoes"><button className="corp-button small" disabled={busy}>Emitir e atender o protocolo</button><button type="button" onClick={() => setEmit(null)}>Voltar</button></div>
          <p className="gf-nota">O documento recebe código de verificação e não pode ser alterado; só revogado pela gestão, com justificativa.</p></form>}
        {canOperate && !detail.closedAt && <div className="gs-acoes">
          {nextStatuses(detail.status, detail.kind).map((to) => <button key={to} type="button" className={to === 'indeferido' || to === 'cancelado' ? 'gf-perigo' : ''}
            onClick={() => setMove({ to, student: '', internal: '' })}>{ACTION_LABEL[to]}</button>)}
          {setup.team.length > 0 && <label>Responsável<select value={detail.assignedTo ?? ''} onChange={(e) => void run(() => supabase.rpc('vertice_gestao_sec_request_assign',
            { p_institution: institutionId, p_request: detail.id, p_user: e.target.value || null }), 'Responsável atualizado.').then((r) => r && openDetail(detail.id))}>
            <option value="">Sem responsável</option>{setup.team.map((m) => <option key={m.userId} value={m.userId}>{m.email ?? m.userId}</option>)}</select></label>}
        </div>}
        {move && <form className="gf-form" onSubmit={applyMove}><h4>{ACTION_LABEL[move.to]}</h4>
          <label>{move.to === 'pendente_aluno' ? 'O que falta (o aluno lê este texto)' : 'Mensagem ao aluno'}{needsStudentNote(move.to) ? ' — obrigatória' : ' — opcional'}
            <textarea value={move.student} maxLength={1000} rows={3} onChange={(e) => setMove({ ...move, student: e.target.value })}/></label>
          <label>Anotação interna (o aluno não vê)<textarea value={move.internal} maxLength={1000} rows={2} onChange={(e) => setMove({ ...move, internal: e.target.value })}/></label>
          {(move.to === 'deferido') && <p className="gf-nota">O deferimento não altera a situação acadêmica no cadastro. Registre a providência no sistema oficial da instituição.</p>}
          <div className="gf-botoes"><button className="corp-button small" disabled={busy}>Confirmar</button><button type="button" onClick={() => setMove(null)}>Voltar</button></div></form>}
        <h4>Linha do tempo</h4>
        <ol className="gs-tempo">{detail.events.map((e, i) => <li key={i} className={e.actorKind === 'aluno' ? 'gs-aluno' : ''}>
          <span className="gs-quando">{dt(e.createdAt)} · {e.actorKind === 'aluno' ? 'Aluno' : e.actor ?? 'Equipe'}</span>
          <strong>{e.kind === 'aberto' ? 'Protocolo aberto' : e.kind === 'comentario' ? 'Anotação interna' : e.kind === 'atribuido' ? 'Responsável alterado'
            : e.kind === 'resposta_aluno' ? 'Aluno respondeu a pendência' : `${REQ_STATUS_LABEL[e.fromStatus ?? 'aberto']} → ${REQ_STATUS_LABEL[e.toStatus ?? 'aberto']}`}</strong>
          {e.noteStudent && <p><small>Ao aluno:</small> {e.noteStudent}</p>}
          {e.noteInternal && <p className="gs-interna"><small>Interna:</small> {e.noteInternal}</p>}
        </li>)}</ol>
        {canOperate && <form className="gs-comentario" onSubmit={(ev) => { ev.preventDefault(); if (comment.trim().length < 3) return;
          void run(() => supabase.rpc('vertice_gestao_sec_request_comment', { p_institution: institutionId, p_request: detail.id, p_note_internal: comment }), 'Anotação registrada.')
            .then((r) => { if (r) { setComment(''); void openDetail(detail.id); } }); }}>
          <label>Anotação interna<input value={comment} maxLength={1000} onChange={(e) => setComment(e.target.value)} placeholder="Visível só para a equipe"/></label>
          <button type="submit" disabled={busy || comment.trim().length < 3}>Anotar</button></form>}
      </>}</div>
    </div>}

    {view === 'visao' && (!overview ? <p className="gf-vazio">Indicadores indisponíveis.</p> : overview.state === 'sem_protocolos'
      ? <div className="gf-vazio"><strong>Sem protocolos registrados.</strong><p>Nada é mostrado como zero. Os indicadores aparecem a partir do primeiro requerimento.</p></div>
      : <>
        <div className="gf-cards">
          <article><span>Em andamento</span><strong>{overview.totals.open}</strong><small>{overview.totals.unassigned} sem responsável</small></article>
          <article className={overview.totals.overdue > 0 ? 'gf-alerta' : ''}><span>Atrasados</span><strong>{overview.totals.overdue}</strong></article>
          <article><span>Aguardando o aluno</span><strong>{overview.totals.waitingStudent}</strong></article>
          <article><span>Encerrados no prazo</span><strong>{overview.withinSlaPct === null ? 'Sem base' : `${String(overview.withinSlaPct).replace('.', ',')}%`}</strong>
            <small>{overview.totals.closed180} encerrados em 180 dias · média {overview.avgDaysToClose === null ? '—' : String(overview.avgDaysToClose).replace('.', ',')} dia(s)</small></article>
        </div>
        <div className="gf-bloco"><h3>Por tipo</h3><table><thead><tr><th>Tipo</th><th>Total</th><th>Em andamento</th><th>Atrasados</th></tr></thead>
          <tbody>{overview.byType.map((t) => <tr key={t.code}><th>{t.label}</th><td>{t.total}</td><td>{t.open}</td><td>{t.overdue}</td></tr>)}</tbody></table></div>
        <p className="gf-nota">Regra {overview.rulesVersion}. Prazo em dias úteis (sábado e domingo não contam); feriados não são descontados.</p>
      </>)}

    {view === 'balcao' && canOperate && <form className="gf-form gf-bloco" onSubmit={openAtDesk}><h3>Registrar requerimento no balcão</h3>
      <label>Estudante (nome ou matrícula)<input value={desk.query} onChange={(e) => setDesk({ ...desk, query: e.target.value, studentId: '' })} placeholder="Digite ao menos 2 letras"/></label>
      {found.length > 0 && !desk.studentId && <ul className="gf-lista">{found.map((s) => <li key={s.id}><button type="button" onClick={() => setDesk({ ...desk, studentId: s.id, query: `${s.full_name ?? ''} · ${s.enrollment_code ?? ''}` })}>
        <strong>{s.full_name ?? 'Sem nome'}</strong><span>{s.enrollment_code ?? '—'}</span></button></li>)}</ul>}
      <label>Tipo<select value={desk.type} onChange={(e) => setDesk({ ...desk, type: e.target.value })}><option value="">Escolha…</option>
        {setup.types.filter((t) => t.active).map((t) => <option key={t.code} value={t.code}>{t.label} · {t.slaDays} dias úteis</option>)}</select></label>
      <label>Pedido<textarea value={desk.description} maxLength={2000} rows={4} onChange={(e) => setDesk({ ...desk, description: e.target.value })}/></label>
      <div className="gf-botoes"><button className="corp-button small" disabled={busy || !desk.studentId}>Registrar protocolo</button></div>
      <p className="gf-nota">O número e o prazo são gerados na hora. O aluno acompanha pela Área do Estudante.</p></form>}

    {view === 'tipos' && isGestao && <div className="gf-bloco"><h3>Tipos e prazos</h3>
      <p className="gf-nota">Prazos sugeridos para operação, não prazos legais. A alteração vale para protocolos novos.</p>
      <table><thead><tr><th>Tipo</th><th>Prazo (dias úteis)</th><th>Aluno pode abrir</th><th>Ativo</th><th></th></tr></thead>
        <tbody>{setup.types.map((t) => <TypeRow key={t.code} type={t} busy={busy} onSave={(sla, open, active) => void run(() => supabase.rpc('vertice_gestao_sec_type_save',
          { p_institution: institutionId, p_code: t.code, p_sla_days: sla, p_student_can_open: open, p_active: active }), `${t.label}: ajuste salvo.`)}/>)}</tbody></table></div>}

    {view === 'equipe' && isGestao && <div className="gf-bloco"><h3>Equipe da secretaria</h3>
      <p className="gf-nota">Operador registra, analisa e decide protocolos; consulta só lê. Cargo não dá acesso. A pessoa precisa já ter acesso à instituição.</p>
      {!members ? <p role="status">Carregando pessoas…</p> : <table><thead><tr><th>Pessoa</th><th>Papel na instituição</th><th>Função na secretaria</th></tr></thead>
        <tbody>{members.filter((m) => m.role !== 'gestor').map((m) => { const cur = setup.staff?.find((s) => s.userId === m.userId)?.function ?? '';
          return <tr key={m.userId}><th>{m.email}</th><td>{m.role}</td><td><select value={cur} disabled={busy} aria-label={`Função de ${m.email}`}
            onChange={(e) => void run(() => supabase.rpc('vertice_gestao_sec_staff_set', { p_institution: institutionId, p_user: m.userId, p_function: e.target.value || null }), 'Equipe atualizada.')}>
            <option value="">Sem acesso</option><option value="operador">Operador</option><option value="consulta">Consulta</option></select></td></tr>; })}</tbody></table>}
    </div>}
  </section>;
}

function TypeRow({ type, busy, onSave }: { type: SecSetup['types'][number]; busy: boolean; onSave: (sla: number, open: boolean, active: boolean) => void }) {
  const [sla, setSla] = useState(String(type.slaDays)), [open, setOpen] = useState(type.studentCanOpen), [active, setActive] = useState(type.active);
  const n = Number(sla);
  const dirty = n !== type.slaDays || open !== type.studentCanOpen || active !== type.active;
  return <tr><th>{type.label}<small> · {type.kind === 'decisao' ? 'deferir ou indeferir' : 'atender'}</small></th>
    <td><input type="number" min={1} max={60} value={sla} onChange={(e) => setSla(e.target.value)} aria-label={`Prazo de ${type.label}`} style={{ width: '5rem' }}/></td>
    <td><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} aria-label={`Aluno pode abrir ${type.label}`}/></td>
    <td><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} aria-label={`${type.label} ativo`}/></td>
    <td><button type="button" disabled={busy || !dirty || !(Number.isInteger(n) && n >= 1 && n <= 60)} onClick={() => onSave(n, open, active)}>Salvar</button></td></tr>;
}
