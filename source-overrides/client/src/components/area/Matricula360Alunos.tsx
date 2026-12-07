// Alunos efetivados no Matrícula 360° chegando à Vértice: situação, opções e pendências (sem dado pessoal na tela).
// Gestor e Master leem, ligam as opções, sincronizam e reprocessam; só o Master vincula a chave "vertice_alunos".
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  MOTIVO_PENDENCIA, desvincularAlunosM360, int, opcoesAlunosM360, reprocessarAlunosM360, sincronizarAlunosM360, statusAlunosM360, vincularAlunosM360,
  type StatusAlunosM360,
} from '@/lib/matricula360';
import './matricula360.css';

const quando = (v: string | null | undefined) => {
  if (!v) return 'nunca';
  try { return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(v)); } catch { return '—'; }
};
const SITUACAO: Record<string, string> = { ok: 'concluída', parcial: 'concluída com avisos', erro: 'com erro' };

export default function Matricula360Alunos(props: { institutionId: string; institutionName: string }) {
  return <Painel key={props.institutionId} {...props} />;
}

function Painel({ institutionId, institutionName }: { institutionId: string; institutionName: string }) {
  const [status, setStatus] = useState<StatusAlunosM360 | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [message, setMessage] = useState('');
  const mounted = useRef(true);

  async function load() {
    setLoading(true);
    try { const s = await statusAlunosM360(institutionId); if (mounted.current) { setStatus(s); setDenied(false); } }
    catch { if (mounted.current) setDenied(true); }
    finally { if (mounted.current) setLoading(false); }
  }
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, [institutionId]);

  async function act(fn: () => Promise<unknown>, ok: (r: any) => string) {
    setBusy(true); setMessage('');
    try { const r = await fn(); if (!mounted.current) return; setMessage(ok(r)); setStatus(await statusAlunosM360(institutionId)); }
    catch (e) { if (mounted.current) setMessage((e as Error).message); }
    finally { if (mounted.current) setBusy(false); }
  }

  if (loading) return <section className="m360-card" aria-busy="true"><p role="status">Carregando alunos do Matrícula 360°…</p></section>;
  if (denied || !status) return (
    <section className="m360-card"><h3>Alunos · Matrícula 360°</h3>
      <p className="m360-note">Reservado ao Gestor da instituição e ao Master, com segundo fator. Se a função ainda não foi implantada, fale com o administrador.</p></section>);

  const t = status.totals;
  const opcao = (campo: 'enabled' | 'welcome_email' | 'fato_ordem_invite', label: string, detalhe: string) => (
    <label className="m360-check">
      <input type="checkbox" checked={status[campo]} disabled={busy || !status.configured}
        onChange={(e) => act(() => opcoesAlunosM360(institutionId, { [campo]: e.target.checked }), () => 'Opção salva.')} />
      <span>{label}<small>{detalhe}</small></span>
    </label>);

  return (
    <section className="m360-card" aria-labelledby="m360-alunos-title">
      <header className="m360-head">
        <div>
          <h3 id="m360-alunos-title">Alunos · Matrícula 360°</h3>
          <p className="m360-note">{institutionName}. Matrículas efetivadas no Matrícula 360° entram no cadastro de alunos da Vértice, no curso com o mesmo código. O CPF fica só como hash.</p>
        </div>
        {status.configured && <button type="button" className="m360-btn" disabled={busy || status.running || !status.enabled}
          onClick={() => act(() => sincronizarAlunosM360(institutionId), (r) => r.message || 'Leitura concluída.')}>{busy ? 'Lendo…' : 'Sincronizar agora'}</button>}
      </header>
      {message && <p className="m360-msg" role="status">{message}</p>}
      {!status.configured && <p className="m360-note">Ainda sem vínculo. No Matrícula 360°, o gestor cria a chave com o escopo "Alunos matriculados para a Vértice" (Agente comercial e integrações) e liga a ponte em Alunos na Vértice; o Master faz o vínculo aqui.</p>}

      {status.configured && <>
        <div className="m360-kpis">
          <Kpi label="Acolhidos" value={int(t.ativos)} />
          <Kpi label="Pendentes" value={int(t.pendentes)} detail={t.pendentes ? 'veja abaixo' : undefined} />
          <Kpi label="Cancelados" value={int(t.cancelados)} />
          <Kpi label="Boas-vindas enviadas" value={int(t.boas_vindas)} />
          <Kpi label="Convites ao Fato & Ordem" value={int(t.convites_fo)} />
        </div>
        <p className="m360-note">Última leitura: {quando(status.last_run_at)}{status.last_run_status ? ` (${SITUACAO[status.last_run_status]})` : ''}{status.running ? ' · leitura em andamento' : ''}.
          {status.last_run_message ? ` ${status.last_run_message}.` : ''}</p>
        <fieldset className="m360-options">
          <legend>Opções</legend>
          {opcao('enabled', 'Ler os alunos do Matrícula 360°', 'Leitura automática pela rotina agendada e pelo botão acima.')}
          {opcao('welcome_email', 'Enviar e-mail de boas-vindas', 'Uma vez por aluno, pela central de e-mail da Vértice; respeita o descadastro do aluno.')}
          {opcao('fato_ordem_invite', 'Convidar ao Fato & Ordem', 'Usa a ponte já configurada com o Fato & Ordem; o aluno confirma o vínculo lá.')}
        </fieldset>
        {status.pending.length > 0 && <div className="m360-table m360-table-left" tabIndex={0} role="region" aria-label="Pendências">
          <table>
            <thead><tr><th>Aluno (código no Matrícula 360°)</th><th>Motivo</th><th>Desde</th></tr></thead>
            <tbody>{status.pending.map((p) => <tr key={p.m360_id}><td>{p.m360_id}</td><td>{MOTIVO_PENDENCIA[p.reason] ?? p.reason}</td><td>{quando(p.updated_at)}</td></tr>)}</tbody>
          </table>
        </div>}
        {t.pendentes > 0 && <div className="m360-actions">
          <button type="button" className="m360-btn" disabled={busy} onClick={() => act(() => reprocessarAlunosM360(institutionId), () => 'Na próxima leitura as pendências são processadas de novo.')}>Reprocessar pendências</button>
          <span className="m360-note">Use depois de cadastrar o código do curso na Vértice ou de completar os dados no Matrícula 360°.</span>
        </div>}
      </>}

      {status.can_configure && <Vinculo institutionId={institutionId} status={status} onChanged={load} />}
    </section>
  );
}

function Kpi({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="m360-kpi"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>;
}

function Vinculo({ institutionId, status, onChanged }: { institutionId: string; status: StatusAlunosM360; onChanged: () => Promise<void> }) {
  const [endpoint, setEndpoint] = useState('');
  const [publishable, setPublishable] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMessage('');
    try { await vincularAlunosM360(institutionId, endpoint, publishable, key); setKey(''); setMessage('Vínculo salvo. A chave foi para o cofre e não volta a ser exibida.'); await onChanged(); }
    catch (err) { setMessage((err as Error).message); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm('Desvincular a ponte de alunos? A chave é apagada do cofre; os alunos já acolhidos continuam no cadastro.')) return;
    setBusy(true); setMessage('');
    try { await desvincularAlunosM360(institutionId); await onChanged(); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <details className="m360-config" open={!status.configured}>
      <summary>Vínculo da ponte de alunos (Master)</summary>
      {status.configured && <p className="m360-note">Vinculado ao projeto {status.project}, chave {status.key_prefix}…, desde {quando(status.configured_at)}.</p>}
      <form onSubmit={submit} className="m360-form">
        <label>Endereço do projeto<input required type="url" placeholder="https://<projeto>.supabase.co" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} /></label>
        <label>Chave publicável<input required placeholder="sb_publishable_…" value={publishable} onChange={(e) => setPublishable(e.target.value)} /></label>
        <label>Chave de integração (escopo vertice_alunos)<input required type="password" autoComplete="off" placeholder="m360_…" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <div className="m360-actions">
          <button type="submit" className="m360-btn" disabled={busy}>{status.configured ? 'Trocar chave' : 'Vincular'}</button>
          {status.configured && <button type="button" className="m360-btn m360-btn-danger" disabled={busy} onClick={remove}>Desvincular</button>}
        </div>
      </form>
      <p className="m360-note">É uma chave diferente da de indicadores. Nunca use a chave secreta (sb_secret_) nem a service role.</p>
      {message && <p className="m360-msg" role="status">{message}</p>}
    </details>
  );
}
