// StudentTrailPortal.tsx — acesso do aluno às Trilhas de Extensão pelo link pessoal.
// Fluxo: matrícula + CPF + e-mail → link de uso único por e-mail (30 min) → sessão de 8 h.
// Toda leitura e escrita passa pela Edge Function vertice-student-portal (module "trilha"):
// o aluno só vê e edita a trilha dos projetos em que está vinculado.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { CRITERIA, TRAIL_STAGES, TRAIL_STATUS, fieldState, stageProgress, trailProgress, type Answers } from '@/lib/extension-trails';
import './extensao-trilhas.css';

type StudentTrail = {
  project: { id: string; title: string; code?: string | null; semester?: string | null; coordinator_name?: string | null };
  members: string[];
  trail: {
    class_label: string | null; answers: Answers; status: string; submitted_at: string | null; updated_at: string | null;
    grade: number | null; general_comment: string | null; evaluation: Record<string, { score: number | null; feedback: string }>; evaluated_at: string | null;
  };
};
type Dashboard = { student: { full_name: string; enrollment_code: string }; trails: StudentTrail[] };

const SESSION_KEY = 'vx-student-trail-session';
const MODULE = 'trilha';
const ERRORS: Record<string, string> = {
  link_invalid: 'Este link é inválido, já foi usado ou expirou. Solicite um novo acesso abaixo.',
  session_invalid: 'Sua sessão expirou. Solicite um novo link de acesso.',
  trail_locked: 'A trilha já foi enviada e está em avaliação; não pode mais ser editada.',
  trail_denied: 'Você não está vinculado a este projeto.',
  request_too_large: 'O texto ficou grande demais para um único envio. Salve por etapa.',
  too_many: 'Muitas tentativas em pouco tempo. Aguarde 15 minutos e tente de novo.',
};
const msg = (code: string) => ERRORS[code] ?? 'Não foi possível concluir agora. Tente novamente em instantes.';

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('vertice-student-portal', { body: { module: MODULE, ...body } });
  if (error) {
    let code = 'unavailable';
    try { const ctx = (error as { context?: Response }).context; if (ctx) code = ((await ctx.json()) as { error?: string }).error || code; } catch { /* genérico */ }
    throw new Error(code);
  }
  return data as T;
}
function readSession(ies: string) {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null') as { key: string; ies: string; exp: string } | null;
    if (!s || s.ies !== ies || new Date(s.exp).getTime() <= Date.now()) { sessionStorage.removeItem(SESSION_KEY); return null; }
    return s.key;
  } catch { return null; }
}
function saveSession(key: string, ies: string, exp: string) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ key, ies, exp })); } catch { /* privado */ } }
function clearSession() { try { sessionStorage.removeItem(SESSION_KEY); } catch { /* noop */ } }

export default function StudentTrailPortal({ institutionId, institutionName, token }: { institutionId: string; institutionName: string; token?: string | null }) {
  const [step, setStep] = useState<'loading' | 'form' | 'sent' | 'dashboard'>(token ? 'loading' : 'form');
  const [session, setSession] = useState<string | null>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [notice, setNotice] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (token) {
        try { window.history.replaceState(null, '', `/acesso-estudante?ies=${encodeURIComponent(institutionId)}&mod=${MODULE}`); } catch { /* noop */ }
        try {
          const r = await call<{ session: string; expires_at: string; data: Dashboard }>({ action: 'redeem', token });
          if (!alive) return;
          saveSession(r.session, institutionId, r.expires_at); setSession(r.session); setData(r.data); setStep('dashboard');
        } catch (e) { if (alive) { setNotice(msg((e as Error).message)); setStep('form'); } }
        return;
      }
      const saved = readSession(institutionId);
      if (!saved) return;
      try {
        const r = await call<{ data: Dashboard }>({ action: 'dashboard', session: saved });
        if (alive) { setSession(saved); setData(r.data); setStep('dashboard'); }
      } catch { clearSession(); }
    })();
    return () => { alive = false; };
  }, [token, institutionId]);

  const logout = async () => {
    if (session) await call({ action: 'logout', session }).catch(() => undefined);
    clearSession(); setSession(null); setData(null); setOpenId(null); setStep('form');
  };
  const expired = (e: unknown) => { if ((e as Error).message === 'session_invalid') { clearSession(); setSession(null); setNotice(msg('session_invalid')); setStep('form'); return true; } return false; };

  const open = data?.trails.find(t => t.project.id === openId) ?? null;
  return (
    <div style={{ maxWidth: step === 'dashboard' ? 1040 : 480, margin: '2rem auto', padding: '0 1rem' }}>
      <div style={{ background: 'var(--vx-surface,#fff)', border: '1px solid var(--vx-border,#e2e8f0)', borderRadius: 12, padding: '1.5rem', boxShadow: '0 1px 3px rgba(0,0,0,.08)' }}>
        <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
          <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{institutionName}</div>
          <h2 style={{ fontSize: '1.15rem', margin: '.75rem 0 .25rem' }}>🧭 Trilhas de Extensão</h2>
          {step !== 'dashboard' && <p className="trl-muted" style={{ margin: 0 }}>Acesse para preencher a trilha do seu projeto de extensão e acompanhar a avaliação.</p>}
        </div>
        {step === 'loading' && <p role="status" className="trl-muted" style={{ textAlign: 'center' }}>Abrindo seu acesso…</p>}
        {step === 'form' && <RequestForm institutionId={institutionId} notice={notice} onSent={() => setStep('sent')} />}
        {step === 'sent' && (
          <div style={{ textAlign: 'center' }} role="status">
            <div style={{ fontSize: '2.2rem' }} aria-hidden="true">📬</div>
            <h3 style={{ margin: '.5rem 0' }}>Verifique seu e-mail</h3>
            <p className="trl-muted">Se a matrícula e o CPF estiverem corretos, enviamos um link pessoal para o e-mail informado. Ele vale por 30 minutos e só pode ser usado uma vez.</p>
            <button type="button" className="trl-btn ghost" onClick={() => setStep('form')}>Voltar</button>
          </div>
        )}
        {step === 'dashboard' && data && session && (open ? (
          <StudentTrailEditor key={open.project.id} item={open} session={session}
            onBack={() => setOpenId(null)}
            onData={d => setData(d)} onExpired={expired} />
        ) : (
          <div className="trl">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <p style={{ margin: 0 }}>Olá, <strong>{data.student.full_name}</strong> · matrícula {data.student.enrollment_code}</p>
              <button type="button" className="trl-btn ghost" onClick={logout}>Sair</button>
            </div>
            {data.trails.length === 0 ? (
              <p className="trl-empty">Ainda não encontramos um projeto de extensão vinculado à sua matrícula. Peça ao professor orientador para incluir você em “Alunos” no projeto, com a mesma matrícula ou e-mail cadastrados na instituição.</p>
            ) : (
              <ul className="trl-list">
                {data.trails.map(({ project, trail }) => {
                  const p = trailProgress(trail.answers);
                  const meta = TRAIL_STATUS[trail.status] ?? TRAIL_STATUS.em_andamento;
                  return (
                    <li key={project.id}>
                      <button type="button" className="trl-card" onClick={() => setOpenId(project.id)}>
                        <span className="trl-ring" style={{ ['--p' as string]: p.pct, ['--c' as string]: p.pct >= 100 ? '#10b981' : p.pct >= 60 ? '#0ea5e9' : p.pct >= 30 ? '#f59e0b' : '#ef4444' }}><b>{p.pct}%</b></span>
                        <span className="trl-card-main"><strong>{project.title}</strong><small>{[project.code, trail.class_label, project.coordinator_name].filter(Boolean).join(' · ')}</small></span>
                        <span className="trl-card-side"><span className="trl-badge" style={{ background: meta.color }}>{meta.label}</span>{trail.grade != null && <span className="trl-grade">Nota {trail.grade.toLocaleString('pt-BR')}</span>}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ))}
      </div>
      <p className="trl-muted" style={{ textAlign: 'center', fontSize: '.7rem', marginTop: 12 }}>Acesso restrito a estudantes com vínculo ativo na instituição</p>
    </div>
  );
}

function RequestForm({ institutionId, notice, onSent }: { institutionId: string; notice: string; onSent: () => void }) {
  const [enrollment, setEnrollment] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formatCpf = (v: string) => { const c = v.replace(/\D/g, '').slice(0, 11); return c.length <= 3 ? c : c.length <= 6 ? `${c.slice(0, 3)}.${c.slice(3)}` : c.length <= 9 ? `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6)}` : `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`; };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError('');
    if (cpf.replace(/\D/g, '').length !== 11) { setError('CPF deve conter 11 dígitos.'); return; }
    setBusy(true);
    try { await call({ action: 'request', institution_id: institutionId, enrollment_code: enrollment.trim(), cpf: cpf.replace(/\D/g, ''), email: email.trim() }); onSent(); }
    catch (err) { setError(msg((err as Error).message)); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="trl-field" style={{ gap: 10 }}>
      {notice && <p role="alert" className="trl-error">{notice}</p>}
      <label htmlFor="st-mat">Matrícula</label>
      <input id="st-mat" className="trl-input" value={enrollment} onChange={e => setEnrollment(e.target.value)} required autoComplete="off" />
      <label htmlFor="st-cpf">CPF</label>
      <input id="st-cpf" className="trl-input" value={cpf} onChange={e => setCpf(formatCpf(e.target.value))} required inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" />
      <label htmlFor="st-mail">E-mail para receber o link</label>
      <input id="st-mail" className="trl-input" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" />
      {error && <p role="alert" className="trl-error">{error}</p>}
      <button type="submit" className="trl-btn" disabled={busy}>{busy ? 'Enviando…' : 'Receber link de acesso'}</button>
      <small style={{ textAlign: 'center' }}>Não é preciso criar senha. A identificação é feita pela matrícula e pelo CPF; o e-mail serve só para receber o link e pode ser o que você usa hoje.</small>
    </form>
  );
}

function StudentTrailEditor({ item, session, onBack, onData, onExpired }: {
  item: StudentTrail; session: string; onBack: () => void; onData: (d: Dashboard) => void; onExpired: (e: unknown) => boolean;
}) {
  const [answers, setAnswers] = useState<Answers>(item.trail.answers ?? {});
  const [stageIndex, setStageIndex] = useState(0);
  const [dirtyKeys, setDirtyKeys] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const status = item.trail.status;
  const locked = !(status === 'em_andamento' || status === 'devolvido');
  const stage = TRAIL_STAGES[stageIndex];
  const progress = trailProgress(answers);

  const send = useCallback(async (action: 'trail_save' | 'trail_submit') => {
    setBusy(true); setMessage('');
    const changed = Object.fromEntries([...dirtyKeys].map(k => [k, answers[k] ?? '']));
    try {
      const r = await call<{ data: Dashboard }>({ action, session, project_id: item.project.id, answers: changed });
      setDirtyKeys(new Set()); onData(r.data);
      setMessage(action === 'trail_submit' ? 'Trilha enviada para avaliação.' : 'Respostas salvas.');
    } catch (e) { if (!onExpired(e)) setMessage(`Não foi possível salvar: ${msg((e as Error).message)}`); }
    finally { setBusy(false); }
  }, [answers, dirtyKeys, item.project.id, onData, onExpired, session]);

  const set = (key: string, value: string) => { setAnswers(a => ({ ...a, [key]: value })); setDirtyKeys(s => new Set(s).add(key)); };
  const meta = TRAIL_STATUS[status] ?? TRAIL_STATUS.em_andamento;

  return (
    <section className="trl trl-editor">
      <button type="button" className="trl-back" onClick={() => { if (!dirtyKeys.size || confirm('Há respostas não salvas. Sair mesmo assim?')) onBack(); }}>← Meus projetos</button>
      <header className="trl-editor-head">
        <span className="trl-ring big" style={{ ['--p' as string]: progress.pct, ['--c' as string]: '#6366f1' }}><b>{progress.pct}%</b></span>
        <div>
          <h3>{item.project.title}</h3>
          <p>{[item.project.code, item.trail.class_label, item.project.coordinator_name].filter(Boolean).join(' · ')}</p>
          <span className="trl-badge" style={{ background: meta.color }}>{meta.label}</span>
          {item.trail.grade != null && <span className="trl-grade">Nota {item.trail.grade.toLocaleString('pt-BR')}</span>}
        </div>
      </header>
      {message && <p className={message.startsWith('Não') ? 'trl-error' : 'trl-ok'} role="status">{message}</p>}
      {(status === 'devolvido' || status === 'avaliado') && (item.trail.general_comment || Object.keys(item.trail.evaluation ?? {}).length > 0) && (
        <div className="trl-returned">
          <strong>{status === 'devolvido' ? 'Devolvido para ajustes' : 'Avaliação do professor'}</strong>
          {item.trail.general_comment && <p>{item.trail.general_comment}</p>}
          {CRITERIA.map(c => { const ev = item.trail.evaluation?.[c.key]; return ev && (ev.score != null || ev.feedback) ? <p key={c.key}><b>{c.title}{ev.score != null ? ` — ${ev.score.toLocaleString('pt-BR')} / 2,5` : ''}:</b> {ev.feedback}</p> : null; })}
        </div>
      )}
      {locked && status !== 'avaliado' && <p className="trl-muted">A trilha foi enviada e está com o professor. Você poderá editar de novo se ela for devolvida para ajustes.</p>}
      <div className="trl-layout">
        <nav className="trl-steps" aria-label="Etapas do projeto">
          {TRAIL_STAGES.map((s, i) => { const p = stageProgress(s, answers); return (
            <button key={s.key} type="button" aria-current={i === stageIndex ? 'step' : undefined} onClick={() => setStageIndex(i)} style={{ ['--trl-c' as string]: s.color }}>
              <span className="trl-step-icon">{p.pct === 100 ? '✓' : s.icon}</span><span><strong>{s.order}. {s.title}</strong><small>{p.done}/{p.total} campos</small></span>
            </button>); })}
        </nav>
        <div className="trl-stage" style={{ ['--trl-c' as string]: stage.color }}>
          <h4>{stage.icon} {stage.title}<small>{stage.subtitle}</small></h4>
          {stage.key === 'apresentacao' && (
            <div className="trl-cover">
              <div><span>Projeto</span><strong>{item.project.title}</strong></div>
              <div><span>Orientação</span><strong>{item.project.coordinator_name || '—'}</strong></div>
              <div><span>Semestre</span><strong>{item.project.semester || '—'}</strong></div>
              <div className="trl-students"><span>Alunos envolvidos ({item.members.length})</span><ul>{item.members.map(m => <li key={m}>{m}</li>)}</ul></div>
            </div>
          )}
          {stage.fields.map(field => { const st = fieldState(field, answers[field.key]); return (
            <div key={field.key} className="trl-field">
              <label htmlFor={`st-${field.key}`}>{field.label}<span className={`trl-state ${st}`}>{st === 'desenvolvido' ? 'Desenvolvido' : st === 'inicial' ? 'Em construção' : 'Não preenchido'}</span></label>
              <small>{field.hint}</small>
              <textarea id={`st-${field.key}`} rows={4} maxLength={8000} disabled={locked} value={answers[field.key] ?? ''} onChange={e => set(field.key, e.target.value)} />
            </div>); })}
          <div className="trl-actions">
            <button type="button" className="trl-btn ghost" disabled={stageIndex === 0} onClick={() => setStageIndex(i => i - 1)}>← Etapa anterior</button>
            {!locked && <button type="button" className="trl-btn" disabled={busy || !dirtyKeys.size} onClick={() => void send('trail_save')}>{busy ? 'Salvando…' : 'Salvar'}</button>}
            {stageIndex < TRAIL_STAGES.length - 1
              ? <button type="button" className="trl-btn ghost" onClick={() => setStageIndex(i => i + 1)}>Próxima etapa →</button>
              : !locked && <button type="button" className="trl-btn send" disabled={busy} onClick={() => {
                  const missing = progress.total - progress.done;
                  if (!confirm(missing ? `${missing} campo(s) ainda não estão desenvolvidos. Enviar para avaliação mesmo assim? Depois do envio, a trilha fica bloqueada até a devolutiva.` : 'Enviar a trilha para avaliação? Depois do envio, ela fica bloqueada até a devolutiva.')) return;
                  void send('trail_submit');
                }}>Enviar para avaliação</button>}
          </div>
        </div>
      </div>
    </section>
  );
}
