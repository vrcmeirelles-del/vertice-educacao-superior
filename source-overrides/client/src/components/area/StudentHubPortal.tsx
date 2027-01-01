// StudentHubPortal.tsx — Área do Estudante (porta única).
//
// Duas formas de entrar, sem senha: (1) matrícula + CPF + e-mail recebe um link de uso único;
// (2) matrícula + código de uso único entregue pela coordenação. Depois: módulos liberados,
// histórico importado do e-ORBIT e trajetória contra a matriz. Toda leitura passa pela Edge Function
// vertice-student-portal; o navegador não consulta tabelas de estudantes.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { chargeStatusLabel, formatDateBR, hasFinance, hasRequests, historyBySemester, lastStudentNote, REQUEST_STATUS_LABEL, minutesLabel, normalizeAccessCode, STUDENT_SESSION_KEYS, studentSituationLabel, studentTrajectory, type HubData } from '@/lib/student-hub';
import { METHOD_LABEL, money, type Method } from '@/lib/gestao-financeiro';
import './egressos360.css';

interface Props { institutionId: string; institutionName: string; token?: string | null }

const ERROR_LABEL: Record<string, string> = {
  link_invalid: 'Este link é inválido, já foi usado ou expirou. Peça um novo acesso abaixo.',
  code_invalid: 'Matrícula ou código não conferem, ou o código já foi usado ou expirou. Peça um novo código à coordenação.',
  session_invalid: 'Sua sessão expirou. Entre novamente.',
  too_many: 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.',
  unavailable: 'Serviço indisponível no momento. Tente novamente em instantes.',
  request_limit: 'Limite de 5 requerimentos em 24 horas. Tente novamente amanhã.',
  request_duplicate: 'Você já tem um requerimento deste tipo em andamento. Acompanhe-o abaixo.',
  request_type: 'Este tipo de requerimento não está disponível. Procure a secretaria.',
  request_text: 'Descreva o pedido com pelo menos 10 caracteres.',
  request_state: 'Este requerimento não permite essa ação agora.',
  request_invalid: 'Não foi possível registrar. Confira os dados e tente novamente.',
};
const AC_STATUS: Record<string, string> = { submitted: 'Enviada', under_review: 'Em análise', suggestion_ready: 'Em análise', extracting: 'Em leitura',
  adjustments_requested: 'Ajustes solicitados', approved: 'Aprovada', partially_approved: 'Aprovada parcialmente', denied: 'Indeferida',
  rejected: 'Indeferida', credited: 'Horas creditadas', draft: 'Rascunho' };
const LIFECYCLE: Record<string, string> = { draft: 'Rascunho', active: 'Em andamento', in_progress: 'Em andamento', completed: 'Concluído',
  suspended: 'Suspenso', cancelled: 'Cancelado' };

const card: React.CSSProperties = { padding: '12px 16px', border: '1px solid var(--vx-border,#e2e8f0)', borderRadius: 10, background: 'var(--vx-surface,#fff)', marginBottom: 12 };
const input: React.CSSProperties = { display: 'block', width: '100%', padding: '.5rem .75rem', border: '1px solid var(--vx-border,#e2e8f0)', borderRadius: 6, fontSize: '.9rem', marginTop: 4 };
const primary: React.CSSProperties = { padding: '.625rem 1rem', background: 'var(--vx-accent,#1e3a8a)', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 600, cursor: 'pointer' };
const ghost: React.CSSProperties = { padding: '.5rem 1rem', background: 'transparent', border: '1px solid var(--vx-border,#e2e8f0)', borderRadius: 8, cursor: 'pointer' };
const small: React.CSSProperties = { fontSize: '.78rem', color: 'var(--vx-muted,#64748b)' };
const th: React.CSSProperties = { textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid var(--vx-border,#e2e8f0)', fontSize: '.78rem' };
const td: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid var(--vx-border,#f1f5f9)', fontSize: '.85rem' };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('vertice-student-portal', { body });
  if (error) {
    let code = 'unavailable';
    try { const ctx = (error as { context?: Response }).context; if (ctx) code = ((await ctx.json()) as { error?: string }).error || code; } catch { /* genérico */ }
    throw new Error(code);
  }
  return data as T;
}
function readSession(ies: string): string | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(STUDENT_SESSION_KEYS[0]) || 'null') as { key: string; ies: string; exp: string } | null;
    if (!s || s.ies !== ies || new Date(s.exp).getTime() <= Date.now()) return null;
    return s.key;
  } catch { return null; }
}
// A mesma sessão acadêmica abre Atividades Complementares, Estágio e Trilhas sem novo login nesta aba.
function saveSession(key: string, ies: string, exp: string) {
  try { for (const k of STUDENT_SESSION_KEYS) sessionStorage.setItem(k, JSON.stringify({ key, ies, exp })); } catch { /* navegação privada */ }
}
function clearSession() { try { for (const k of STUDENT_SESSION_KEYS) sessionStorage.removeItem(k); } catch { /* noop */ } }

export default function StudentHubPortal({ institutionId, institutionName, token }: Props) {
  const [step, setStep] = useState<'loading' | 'form' | 'sent' | 'hub'>(token ? 'loading' : 'form');
  const [method, setMethod] = useState<'email' | 'code'>('email');
  const [session, setSession] = useState<string | null>(null);
  const [data, setData] = useState<HubData | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'inicio' | 'historico' | 'trajetoria' | 'financeiro' | 'requerimentos'>('inicio');
  const base = `/acesso-estudante?ies=${encodeURIComponent(institutionId)}`;

  useEffect(() => {
    let alive = true;
    (async () => {
      if (token) {
        try { window.history.replaceState(null, '', `${base}`); } catch { /* noop */ }
        try {
          const r = await call<{ session: string; expires_at: string; data: HubData }>({ action: 'redeem', token, module: 'hub' });
          if (!alive) return;
          saveSession(r.session, institutionId, r.expires_at); setSession(r.session); setData(r.data); setStep('hub');
        } catch (e) { if (alive) { setNotice(ERROR_LABEL[(e as Error).message] || ERROR_LABEL.link_invalid); setStep('form'); } }
        return;
      }
      const saved = readSession(institutionId);
      if (!saved) return;
      setStep('loading');
      try {
        const r = await call<{ data: HubData }>({ action: 'hub', session: saved, module: 'hub' });
        if (alive) { setSession(saved); setData(r.data); setStep('hub'); }
      } catch { clearSession(); if (alive) setStep('form'); }
    })();
    return () => { alive = false; };
  }, [token, institutionId, base]);

  async function requestLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy) return;
    const f = new FormData(e.currentTarget);
    setBusy(true); setNotice('');
    try {
      await call({ action: 'request', module: 'hub', institution_id: institutionId, enrollment_code: String(f.get('enrollment_code') || '').trim(),
        cpf: String(f.get('cpf') || ''), email: String(f.get('email') || '').trim() });
      setStep('sent');
    } catch (err) { setNotice(ERROR_LABEL[(err as Error).message] || ERROR_LABEL.unavailable); } finally { setBusy(false); }
  }
  async function redeemCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy) return;
    const f = new FormData(e.currentTarget);
    const code = normalizeAccessCode(String(f.get('code') || ''));
    if (!code) { setNotice('O código tem 8 letras e números, no formato XXXX-XXXX.'); return; }
    setBusy(true); setNotice('');
    try {
      const r = await call<{ session: string; expires_at: string; data: HubData }>({ action: 'code_redeem', institution_id: institutionId,
        enrollment_code: String(f.get('enrollment_code') || '').trim(), code });
      saveSession(r.session, institutionId, r.expires_at); setSession(r.session); setData(r.data); setStep('hub');
    } catch (err) { setNotice(ERROR_LABEL[(err as Error).message] || ERROR_LABEL.code_invalid); } finally { setBusy(false); }
  }
  async function logout() {
    if (session) { try { await call({ action: 'logout', session, module: 'ac' }); } catch { /* encerra localmente */ } }
    clearSession(); setSession(null); setData(null); setStep('form'); setNotice('Sessão encerrada.');
  }

  if (step === 'loading') return <main className="corp-container corp-section" role="status">Abrindo sua área…</main>;

  if (step === 'sent') return <main className="corp-container corp-section" style={{ maxWidth: 560 }}>
    <h1 style={{ fontSize: '1.4rem' }}>Confira seu e-mail</h1>
    <p>Se os dados conferirem com o cadastro da {institutionName}, enviamos um link de acesso de uso único, válido por 30 minutos.</p>
    <p style={small}>Não chegou em alguns minutos? Confira a caixa de spam ou peça um código de acesso à coordenação do seu curso.</p>
    <button type="button" style={ghost} onClick={() => { setMethod('code'); setStep('form'); }}>Tenho um código da coordenação</button>
  </main>;

  if (step === 'form' || !data) return <main className="corp-container corp-section" style={{ maxWidth: 560 }}>
    <p className="corp-eyebrow">{institutionName}</p>
    <h1 style={{ fontSize: '1.5rem' }}>Área do Estudante</h1>
    <p>Seu histórico, sua trajetória no curso e os serviços acadêmicos em um só lugar. Sem senha.</p>
    {notice && <p role="alert" style={{ ...card, background: '#fff7ed', borderColor: '#fed7aa' }}>{notice}</p>}
    <div role="tablist" aria-label="Forma de acesso" style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
      <button type="button" role="tab" aria-selected={method === 'email'} style={method === 'email' ? primary : ghost} onClick={() => { setMethod('email'); setNotice(''); }}>Receber link por e-mail</button>
      <button type="button" role="tab" aria-selected={method === 'code'} style={method === 'code' ? primary : ghost} onClick={() => { setMethod('code'); setNotice(''); }}>Tenho um código da coordenação</button>
    </div>
    {method === 'email' ? <form onSubmit={requestLink} style={card}>
      <label>Matrícula<input style={input} name="enrollment_code" required maxLength={40} autoComplete="off" /></label>
      <label style={{ display: 'block', marginTop: 10 }}>CPF<input style={input} name="cpf" required inputMode="numeric" maxLength={14} autoComplete="off" /></label>
      <label style={{ display: 'block', marginTop: 10 }}>E-mail para receber o link<input style={input} name="email" type="email" required maxLength={254} /></label>
      <p style={small}>O e-mail serve só para entregar o link. Sua identidade é conferida pela matrícula e pelo CPF do cadastro da {institutionName}.</p>
      <button type="submit" style={primary} disabled={busy}>{busy ? 'Enviando…' : 'Enviar link de acesso'}</button>
    </form> : <form onSubmit={redeemCode} style={card}>
      <label>Matrícula<input style={input} name="enrollment_code" required maxLength={40} autoComplete="off" /></label>
      <label style={{ display: 'block', marginTop: 10 }}>Código de acesso<input style={{ ...input, letterSpacing: 2, textTransform: 'uppercase' }} name="code" required maxLength={12} placeholder="XXXX-XXXX" autoComplete="one-time-code" /></label>
      <p style={small}>A coordenação da {institutionName} entrega o código pessoalmente. Ele vale uma vez, por 48 horas, e só com a sua matrícula.</p>
      <button type="submit" style={primary} disabled={busy}>{busy ? 'Conferindo…' : 'Entrar'}</button>
    </form>}
  </main>;

  return <main className="corp-container corp-section">
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
      <div>
        <p className="corp-eyebrow">{institutionName} · Área do Estudante</p>
        <h1 style={{ fontSize: '1.5rem', margin: '4px 0' }}>{data.student.full_name}</h1>
        <p style={small}>Matrícula {data.student.enrollment_code}{data.student.course_name ? ` · ${data.student.course_name}` : ''}
          {data.student.current_semester ? ` · ${data.student.current_semester}º semestre` : ''}</p>
      </div>
      <button type="button" style={ghost} onClick={logout}>Sair</button>
    </header>
    <div role="tablist" aria-label="Seções" style={{ display: 'flex', gap: 8, margin: '16px 0' }}>
      {([['inicio', 'Início'], ['historico', 'Meu histórico'], ['trajetoria', 'Minha trajetória'], ...(hasFinance(data) ? [['financeiro', 'Meu financeiro']] as const : []), ...(hasRequests(data) ? [['requerimentos', 'Requerimentos']] as const : [])] as const).map(([k, l]) =>
        <button key={k} type="button" role="tab" aria-selected={tab === k} style={tab === k ? primary : ghost} onClick={() => setTab(k)}>{l}</button>)}
    </div>
    {tab === 'inicio' && <Inicio data={data} base={base} />}
    {tab === 'historico' && <Historico data={data} />}
    {tab === 'trajetoria' && <Trajetoria data={data} />}
    {tab === 'financeiro' && <Financeiro data={data} />}
    {tab === 'requerimentos' && session && <Requerimentos data={data} session={session} onData={setData} />}
  </main>;
}

function Inicio({ data, base }: { data: HubData; base: string }) {
  const a = data.activities;
  const mods = [
    data.modules.ac && { href: `${base}&mod=ac`, title: 'Atividades Complementares', text: `${minutesLabel(a.ac.credited_minutes)} creditadas${a.ac.required_minutes ? ` de ${minutesLabel(a.ac.required_minutes)}` : ''}${a.ac.pending ? ` · ${a.ac.pending} em análise` : ''}` },
    data.modules.estagio && { href: `${base}&mod=estagio`, title: 'Estágio Obrigatório', text: a.internships.length ? `${a.internships.length} estágio(s) registrado(s)` : 'Plano, frequência e relatórios' },
    data.modules.trilha && { href: `${base}&mod=trilha`, title: 'Trilhas de Extensão', text: `${a.extension.length} projeto(s) vinculado(s)` },
    data.modules.conecta && { href: `${base}&mod=conecta`, title: 'Conecta 360°', text: 'Carreira, oportunidades e egressos (entrada própria)' },
  ].filter(Boolean) as { href: string; title: string; text: string }[];
  return <>
    <section aria-label="Serviços" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
      {mods.map((m) => <a key={m.title} href={m.href} style={{ ...card, display: 'block', textDecoration: 'none', color: 'inherit' }}>
        <strong>{m.title}</strong><br /><span style={small}>{m.text}</span></a>)}
    </section>
    {data.finance?.state === 'ok' && <section style={card} aria-label="Resumo financeiro">
      <h2 style={{ fontSize: '1.05rem' }}>Financeiro</h2>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {data.finance.summary.overdueCount > 0
          ? <li><strong>{data.finance.summary.overdueCount} mensalidade(s) vencida(s)</strong>: {money(data.finance.summary.overdueToday)} hoje, com multa e juros.</li>
          : <li>Nenhuma mensalidade vencida.</li>}
        {data.finance.summary.next && <li>Próximo vencimento: {formatDateBR(data.finance.summary.next.dueDate)}, {money(data.finance.summary.next.amountUntilDue)} até a data.</li>}
      </ul>
    </section>}
    <section style={card} aria-label="Resumo acadêmico">
      <h2 style={{ fontSize: '1.05rem' }}>Resumo</h2>
      <ResumoHistorico data={data} />
    </section>
  </>;
}

function ResumoHistorico({ data }: { data: HubData }) {
  const t = data.history.transcript;
  const traj = useMemo(() => studentTrajectory(data.history), [data.history]);
  if (data.history.unavailable) return <p style={small}>O histórico não pôde ser carregado agora. Tente novamente mais tarde.</p>;
  if (!t) return <p style={small}>A coordenação ainda não importou o seu histórico para a Vértice. O histórico oficial é emitido pela secretaria.</p>;
  return <ul style={{ margin: 0, paddingLeft: 18 }}>
    <li>Ingresso: {t.entrySemester || '—'}{t.entryMode ? ` (${t.entryMode})` : ''}</li>
    {t.overallAverage != null && <li>Média geral: {Number(t.overallAverage).toFixed(2).replace('.', ',')}</li>}
    {traj && <li>Integralização da matriz: {String(traj.percent).replace('.', ',')}% ({traj.completedHours}h de {traj.matrixTotalHours}h)</li>}
    <li style={small}>Espelho do histórico importado em {formatDateBR(t.importedAt)}.</li>
  </ul>;
}

function Historico({ data }: { data: HubData }) {
  const t = data.history.transcript;
  if (!t) return <section style={card}><ResumoHistorico data={data} /></section>;
  const groups = historyBySemester(data.history.entries ?? []);
  return <section aria-label="Meu histórico">
    <p style={{ ...card, background: '#f8fafc' }}>Espelho do histórico do e-ORBIT importado em {formatDateBR(t.importedAt)}{t.matrixLabel ? `, lido contra a matriz ${t.matrixLabel}` : ''}.
      Não substitui o histórico oficial emitido pela secretaria. Encontrou divergência? Procure a secretaria ou a coordenação.</p>
    {groups.map((g) => <div key={g.semester} style={card}>
      <h2 style={{ fontSize: '1rem' }}>{g.semester}</h2>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Período</th><th style={th}>Disciplina</th><th style={th}>CH</th><th style={th}>Nota</th><th style={th}>Faltas</th><th style={th}>Situação</th></tr></thead>
        <tbody>{g.entries.map((e, i) => <tr key={`${e.code}-${i}`}>
          <td style={td}>{e.period}º</td>
          <td style={td}>{e.name}<br /><span style={small}>{e.code}{e.matchStatus === 'pendencia' ? ' · em conferência pela coordenação' : ''}</span></td>
          <td style={td}>{e.hours}h</td>
          <td style={td}>{e.grade == null ? '—' : Number(e.grade).toFixed(1).replace('.', ',')}</td>
          <td style={td}>{e.absences == null ? '—' : e.absences}</td>
          <td style={td}>{studentSituationLabel(e.situation)}</td>
        </tr>)}</tbody>
      </table></div>
    </div>)}
  </section>;
}

function Trajetoria({ data }: { data: HubData }) {
  const traj = useMemo(() => studentTrajectory(data.history), [data.history]);
  const a = data.activities;
  const timeline = useMemo(() => [
    ...a.ac.submissions.map((s) => ({ date: s.created_at, text: `Atividade complementar: ${s.title} — ${AC_STATUS[s.status] ?? s.status}` })),
    ...a.internships.flatMap((p) => [p.starts_at && { date: p.starts_at, text: `Início de estágio${p.advisor_name ? ` (orientação: ${p.advisor_name})` : ''} — ${LIFECYCLE[p.lifecycle] ?? p.lifecycle}` },
      p.ends_at && { date: p.ends_at, text: 'Término previsto de estágio' }].filter(Boolean) as { date: string; text: string }[]),
  ].sort((x, y) => y.date.localeCompare(x.date)), [a]);
  return <section aria-label="Minha trajetória">
    {!traj ? <div style={card}><ResumoHistorico data={data} /></div> : <>
      <div style={card}>
        <h2 style={{ fontSize: '1.05rem' }}>Integralização do curso</h2>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={traj.percent} aria-label="Carga horária cumprida"
          style={{ height: 12, background: '#e2e8f0', borderRadius: 6, overflow: 'hidden', margin: '8px 0' }}>
          <div style={{ width: `${Math.min(100, traj.percent)}%`, height: '100%', background: 'var(--vx-accent,#1e3a8a)' }} />
        </div>
        <p>{String(traj.percent).replace('.', ',')}% da matriz: {traj.completedHours}h cumpridas, {traj.remainingHours}h restantes de {traj.matrixTotalHours}h.</p>
        {traj.inReview > 0 && <p style={small}>{traj.inReview} disciplina(s) em conferência pela coordenação ainda não contam aqui.</p>}
        <p style={small}>Cálculo pelas disciplinas aprovadas, aproveitadas ou equivalentes do histórico importado, contra a matriz do seu curso. Não é o parecer oficial de integralização.</p>
      </div>
      {traj.bySemester.length > 0 && <div style={card}>
        <h2 style={{ fontSize: '1.05rem' }}>Semestre a semestre</h2>
        <ul style={{ margin: 0, paddingLeft: 18 }}>{traj.bySemester.map((s) => <li key={s.semester}>{s.semester}: {s.count} disciplina(s), {s.hours}h</li>)}</ul>
      </div>}
      <div style={card}>
        <h2 style={{ fontSize: '1.05rem' }}>O que falta cursar</h2>
        {traj.missing.length === 0 ? <p>Nenhuma disciplina da matriz pendente no histórico importado.</p> :
          <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Período</th><th style={th}>Disciplina</th><th style={th}>CH</th><th style={th}>Pré-requisito pendente</th></tr></thead>
            <tbody>{traj.missing.map((m) => <tr key={m.code}><td style={td}>{m.period}º</td><td style={td}>{m.name}<br /><span style={small}>{m.code}</span></td>
              <td style={td}>{m.hours}h</td><td style={td}>{m.prerequisites.length ? m.prerequisites.join('; ') : '—'}</td></tr>)}</tbody>
          </table></div>}
      </div>
    </>}
    <div style={card}>
      <h2 style={{ fontSize: '1.05rem' }}>Atividades na Vértice</h2>
      {timeline.length === 0 && a.extension.length === 0 ? <p style={small}>Nenhuma atividade complementar, estágio ou projeto de extensão registrado ainda.</p> : <ul style={{ margin: 0, paddingLeft: 18 }}>
        {timeline.map((e, i) => <li key={i}>{formatDateBR(e.date)} — {e.text}</li>)}
        {a.extension.map((p) => <li key={p.title}>Extensão: {p.title}{p.semester ? ` (${p.semester})` : ''}</li>)}
      </ul>}
    </div>
  </section>;
}

function Financeiro({ data }: { data: HubData }) {
  const f = data.finance;
  if (!f || f.state !== 'ok') return <section style={card}><p style={small}>Nenhuma mensalidade lançada na Vértice.</p></section>;
  const s = f.summary;
  return <section aria-label="Meu financeiro">
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 12 }}>
      <div style={card}><span style={small}>Em aberto hoje</span><br /><strong style={{ fontSize: '1.25rem' }}>{money(s.openToday)}</strong></div>
      <div style={{ ...card, borderColor: s.overdueCount ? '#fca5a5' : undefined }}><span style={small}>Vencido hoje</span><br />
        <strong style={{ fontSize: '1.25rem' }}>{money(s.overdueToday)}</strong><br /><span style={small}>{s.overdueCount} mensalidade(s)</span></div>
      <div style={card}><span style={small}>Já pago</span><br /><strong style={{ fontSize: '1.25rem' }}>{money(s.paidTotal)}</strong></div>
      {s.next && <div style={card}><span style={small}>Próximo vencimento</span><br /><strong>{formatDateBR(s.next.dueDate)}</strong><br />
        <span style={small}>{money(s.next.amountUntilDue)} com desconto de pontualidade até a data</span></div>}
    </div>
    <div style={card}>
      <h2 style={{ fontSize: '1rem' }}>Mensalidades e cobranças</h2>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Vencimento</th><th style={th}>Descrição</th><th style={th}>Valor</th><th style={th}>Bolsa/desconto</th><th style={th}>Líquido</th><th style={th}>Pago</th><th style={th}>Situação</th><th style={th}>Valor hoje</th></tr></thead>
        <tbody>{f.charges.map((c, i) => <tr key={`${c.dueDate}-${i}`}>
          <td style={td}>{formatDateBR(c.dueDate)}</td>
          <td style={td}>{c.description}{c.payments.length > 0 && <><br /><span style={small}>{c.payments.map((p) => `${formatDateBR(p.paidOn)} · ${money(p.amount)} · ${METHOD_LABEL[p.method as Method] ?? p.method}`).join(' | ')}</span></>}</td>
          <td style={td}>{money(c.gross)}</td>
          <td style={td}>{Number(c.discount) ? money(c.discount) : '—'}</td>
          <td style={td}>{money(c.net)}</td>
          <td style={td}>{Number(c.paid) ? money(c.paid) : '—'}</td>
          <td style={td}>{chargeStatusLabel(c)}</td>
          <td style={td}>{c.status === 'aberto' ? money(c.dueToday) : '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </div>
    {f.plans.length > 0 && <div style={card}><h2 style={{ fontSize: '1rem' }}>Regras do seu plano</h2>
      <ul style={{ margin: 0, paddingLeft: 18 }}>{f.plans.map((p) => <li key={p.referencePeriod + p.name}>{p.name} ({p.referencePeriod}): multa de {String(p.lateFeePct).replace('.', ',')}% após o vencimento,
        juros de {String(p.interestMonthPct).replace('.', ',')}% ao mês proporcionais aos dias de atraso{Number(p.punctualityPct) ? `, desconto de ${String(p.punctualityPct).replace('.', ',')}% pagando até o vencimento` : ''}.</li>)}</ul></div>}
    <p style={small}>Extrato calculado em {formatDateBR(f.asOf)} a partir dos lançamentos do financeiro da instituição (regra {f.rulesVersion}). Pagamento feito e ainda não baixado pode levar alguns dias para aparecer. Divergência? Procure o financeiro da instituição.</p>
  </section>;
}

function Requerimentos({ data, session, onData }: { data: HubData; session: string; onData: (d: HubData) => void }) {
  const r = data.requests;
  const [type, setType] = useState(''), [text, setText] = useState('');
  const [reply, setReply] = useState<{ id: string; op: 'responder' | 'cancelar'; text: string } | null>(null);
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!r || 'unavailable' in r) return <section style={card}><p style={small}>Requerimentos indisponíveis no momento.</p></section>;
  const chosen = r.types.find((t) => t.code === type);
  async function send(body: Record<string, unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { const res = await call<{ data: HubData }>({ ...body, session, module: 'hub' }); onData(res.data); setMsg({ ok: true, text: ok }); return true; }
    catch (e) { const code = (e as Error).message; setMsg({ ok: false, text: ERROR_LABEL[code] ?? ERROR_LABEL.request_invalid }); return false; }
    finally { setBusy(false); }
  }
  return <section aria-label="Requerimentos">
    {msg && <p role={msg.ok ? 'status' : 'alert'} style={{ ...card, borderColor: msg.ok ? '#86efac' : '#fca5a5' }}>{msg.text}</p>}
    {r.types.length > 0 && <form style={card} onSubmit={async (e) => { e.preventDefault();
        if (await send({ action: 'request_open', type, description: text }, 'Requerimento registrado. Acompanhe a situação abaixo.')) { setType(''); setText(''); } }}>
      <h2 style={{ fontSize: '1rem' }}>Novo requerimento</h2>
      <label style={{ display: 'block', marginBottom: 8 }}>Assunto<select style={input} value={type} onChange={(e) => setType(e.target.value)} required>
        <option value="">Escolha…</option>{r.types.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}</select></label>
      <label style={{ display: 'block', marginBottom: 8 }}>Explique o pedido<textarea style={{ ...input, minHeight: 90 }} value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} required minLength={10}/></label>
      {chosen && <p style={small}>Prazo de resposta da secretaria: até {chosen.slaDays} dia(s) útil(eis).</p>}
      <button type="submit" style={primary} disabled={busy || !type || text.trim().length < 10}>Enviar requerimento</button>
    </form>}
    <div style={card}>
      <h2 style={{ fontSize: '1rem' }}>Meus requerimentos</h2>
      {r.requests.length === 0 ? <p style={small}>Você ainda não abriu requerimentos.</p> :
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>{r.requests.map((q) => { const note = lastStudentNote(q);
          return <li key={q.id} style={{ borderBottom: '1px solid var(--vx-border,#f1f5f9)', paddingBottom: 10 }}>
            <strong>{q.number} · {q.typeLabel}</strong> — <span>{REQUEST_STATUS_LABEL[q.status]}</span><br />
            <span style={small}>Aberto em {formatDateBR(q.openedAt)}{q.closedAt ? ` · encerrado em ${formatDateBR(q.closedAt)}` : ` · prazo ${formatDateBR(q.dueDate)}`}</span>
            <p style={{ margin: '6px 0', whiteSpace: 'pre-wrap' }}>{q.description}</p>
            {q.document && (q.document.status === 'emitido'
              ? <p style={{ margin: '6px 0' }}><button type="button" style={primary} onClick={() => void import('@/lib/declaracao-pdf').then((m) => m.downloadDeclaration(q.document!))}>
                  {q.document.kind === 'historico_parcial' ? 'Baixar histórico parcial (PDF)' : 'Baixar declaração (PDF)'}</button> <span style={small}>Código {q.document.code}</span></p>
              : <p style={{ ...small, margin: '6px 0' }}>{q.document.kind === 'historico_parcial' ? 'O histórico parcial' : 'A declaração'} {q.document.code} foi revogad{q.document.kind === 'historico_parcial' ? 'o' : 'a'} pela instituição e não tem validade.</p>)}
            {note && <p style={{ margin: '6px 0', padding: '6px 10px', background: 'var(--vx-surface-2,#f8fafc)', borderLeft: '3px solid var(--vx-accent,#1e3a8a)' }}><span style={small}>Secretaria:</span> {note}</p>}
            {(q.status === 'pendente_aluno' || q.status === 'aberto') && (reply?.id === q.id
              ? <form onSubmit={async (e) => { e.preventDefault();
                  if (await send({ action: 'request_action', request: q.id, operation: reply.op, text: reply.text }, reply.op === 'responder' ? 'Resposta enviada à secretaria.' : 'Requerimento cancelado.')) setReply(null); }}>
                  <label style={{ display: 'block' }}>{reply.op === 'responder' ? 'Sua resposta à pendência' : 'Motivo do cancelamento'}
                    <textarea style={{ ...input, minHeight: 60 }} value={reply.text} maxLength={1000} onChange={(e) => setReply({ ...reply, text: e.target.value })}/></label>
                  <div style={{ display: 'flex', gap: 8, marginTop: 6 }}><button type="submit" style={primary} disabled={busy || reply.text.trim().length < 3}>Enviar</button>
                    <button type="button" style={ghost} onClick={() => setReply(null)}>Voltar</button></div></form>
              : <div style={{ display: 'flex', gap: 8 }}>
                  {q.status === 'pendente_aluno' && <button type="button" style={primary} onClick={() => setReply({ id: q.id, op: 'responder', text: '' })}>Responder pendência</button>}
                  <button type="button" style={ghost} onClick={() => setReply({ id: q.id, op: 'cancelar', text: '' })}>Cancelar requerimento</button></div>)}
          </li>; })}</ul>}
    </div>
    <p style={small}>A decisão é da secretaria e da coordenação. Documentos e providências seguem as orientações da instituição.</p>
  </section>;
}
