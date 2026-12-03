// Indicadores de captação vindos do Matrícula 360° (só números agregados, sem dado pessoal).
// Aparece na Área da Direção e no BI do Master. Gestor e Master leem; só o Master vincula a instituição.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  atingimento, atualizarM360, desvincularM360, int, npsTexto, pct, reais, statusM360, ultimoSnapshot, vincularM360,
  type Snapshot, type StatusM360,
} from '@/lib/matricula360';
import './matricula360.css';

const quando = (v: string | null | undefined) => {
  if (!v) return 'nunca';
  try { return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(v)); } catch { return '—'; }
};

export default function Matricula360Indicadores(props: { institutionId: string; institutionName: string }) {
  return <Painel key={props.institutionId} {...props} />;
}

function Painel({ institutionId, institutionName }: { institutionId: string; institutionName: string }) {
  const [status, setStatus] = useState<StatusM360 | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [coorte, setCoorte] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [message, setMessage] = useState('');
  const mounted = useRef(true);

  async function load() {
    setLoading(true); setMessage('');
    try {
      const s = await statusM360(institutionId);
      const last = s.configured || s.last_fetched_at ? await ultimoSnapshot(institutionId) : null;
      if (!mounted.current) return;
      setStatus(s); setSnap(last); setDenied(false);
    } catch {
      if (mounted.current) setDenied(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }
  useEffect(() => { mounted.current = true; void load(); return () => { mounted.current = false; }; }, [institutionId]);

  async function refresh() {
    setBusy(true); setMessage('');
    try {
      const s = await atualizarM360(institutionId);
      if (!mounted.current) return;
      setSnap(s); setCoorte(0);
      setMessage(s.cached ? 'Leitura recente mantida (uma atualização por minuto).' : 'Indicadores atualizados.');
      setStatus(await statusM360(institutionId));
    } catch (e) {
      if (mounted.current) setMessage((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  if (loading) return <section className="m360-card" aria-busy="true"><p role="status">Carregando indicadores do Matrícula 360°…</p></section>;
  if (denied || !status) return (
    <section className="m360-card"><h3>Captação · Matrícula 360°</h3>
      <p className="m360-note">Reservado ao Gestor da instituição e ao Master, com segundo fator. Se a função ainda não foi implantada, fale com o administrador.</p></section>);

  const p = snap?.payload;
  const c = p?.coortes?.[Math.min(coorte, (p?.coortes?.length ?? 1) - 1)];
  return (
    <section className="m360-card" aria-labelledby="m360-title">
      <header className="m360-head">
        <div>
          <h3 id="m360-title">Captação · Matrícula 360°</h3>
          <p className="m360-note">{institutionName}. Só números agregados, sem dados pessoais. Fonte: Matrícula 360° (contrato v1).</p>
        </div>
        {status.configured && <button type="button" className="m360-btn" onClick={refresh} disabled={busy}>{busy ? 'Atualizando…' : 'Atualizar agora'}</button>}
      </header>
      {message && <p className="m360-msg" role="status">{message}</p>}
      {!status.configured && <p className="m360-note">Instituição ainda não vinculada ao Matrícula 360°. O gestor da instituição cria, no Matrícula 360°, uma chave com o escopo "Indicadores para a Vértice", e o Master faz o vínculo aqui.</p>}

      {p && c ? (
        <>
          {p.coortes.length > 1 && (
            <div className="m360-tabs" role="tablist" aria-label="Coorte">
              {p.coortes.map((x, i) => <button key={x.coorte} type="button" role="tab" aria-selected={i === coorte} className={i === coorte ? 'is-on' : ''} onClick={() => setCoorte(i)}>{x.coorte}</button>)}
            </div>)}
          <div className="m360-kpis">
            <Kpi label="Leads" value={int(c.totais.leads)} />
            <Kpi label="Matrículas comerciais" value={int(c.totais.matriculas)} />
            <Kpi label="Ingressantes" value={int(c.totais.ingressantes)} detail={c.totais.meta ? `meta ${int(c.totais.meta)} · ${pct(atingimento(c))}` : 'sem meta'} />
            <Kpi label="Conversão (ingressantes ÷ leads)" value={pct(c.totais.conversao)} />
            <Kpi label="Custo por matrícula" value={reais(c.custos.custo_por_matricula_centavos)} detail={`investimento ${reais(c.custos.investimento_centavos)} · por lead ${reais(c.custos.custo_por_lead_centavos)}`} />
            <Kpi label="NPS" value={c.totais.nps.nps === null ? 'N/D' : String(c.totais.nps.nps)} detail={`${c.totais.nps.respostas} respostas${c.totais.nps.respostas < 5 ? ' (mínimo 5)' : ''}`} />
          </div>
          <div className="m360-table" tabIndex={0} role="region" aria-label={`Indicadores por curso, coorte ${c.coorte}`}>
            <table>
              <thead><tr><th>Curso</th><th>Leads</th><th>Inscritos</th><th>Matrículas</th><th>Ingressantes</th><th>Meta</th><th>Atingimento</th><th>Conversão</th><th>NPS</th></tr></thead>
              <tbody>{c.cursos.map((x) => (
                <tr key={x.curso_id}>
                  <td>{x.curso}<span className="m360-sub">{x.turno} · {x.modalidade} · {x.campus}</span></td>
                  <td>{int(x.leads)}</td><td>{int(x.inscritos)}</td><td>{int(x.matriculas)}</td><td>{int(x.ingressantes)}</td>
                  <td>{int(x.meta)}</td><td>{pct(x.atingimento_meta)}</td><td>{pct(x.conversao)}</td><td>{npsTexto(x.nps)}</td>
                </tr>))}</tbody>
            </table>
          </div>
          <p className="m360-note">Lido em {quando(snap?.fetched_at)}. Custos institucionais, sem rateio por curso. NPS N/D abaixo de 5 respostas. N/D também quando falta base (sem custo lançado ou sem meta).</p>
        </>
      ) : status.configured && <p className="m360-note">Nenhuma leitura ainda. Use "Atualizar agora".</p>}

      {status.can_configure && <Vinculo institutionId={institutionId} status={status} onChanged={load} />}
    </section>
  );
}

function Kpi({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <div className="m360-kpi"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>;
}

function Vinculo({ institutionId, status, onChanged }: { institutionId: string; status: StatusM360; onChanged: () => Promise<void> }) {
  const [endpoint, setEndpoint] = useState('');
  const [publishable, setPublishable] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMessage('');
    try { await vincularM360(institutionId, endpoint, publishable, key); setKey(''); setMessage('Vínculo salvo. A chave foi para o cofre e não volta a ser exibida.'); await onChanged(); }
    catch (err) { setMessage((err as Error).message); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm('Desvincular do Matrícula 360°? A chave é apagada do cofre e as próximas leituras param.')) return;
    setBusy(true); setMessage('');
    try { await desvincularM360(institutionId); await onChanged(); } catch (err) { setMessage((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <details className="m360-config" open={!status.configured}>
      <summary>Vínculo com o Matrícula 360° (Master)</summary>
      {status.configured && <p className="m360-note">Vinculado ao projeto {status.project}, chave {status.key_prefix}…, desde {quando(status.configured_at)}.</p>}
      <form onSubmit={submit} className="m360-form">
        <label>Endereço do projeto<input required type="url" placeholder="https://<projeto>.supabase.co" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} /></label>
        <label>Chave publicável<input required placeholder="sb_publishable_…" value={publishable} onChange={(e) => setPublishable(e.target.value)} /></label>
        <label>Chave de integração (escopo indicadores)<input required type="password" autoComplete="off" placeholder="m360_…" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        <div className="m360-actions">
          <button type="submit" className="m360-btn" disabled={busy}>{status.configured ? 'Trocar chave' : 'Vincular'}</button>
          {status.configured && <button type="button" className="m360-btn m360-btn-danger" disabled={busy} onClick={remove}>Desvincular</button>}
        </div>
      </form>
      <p className="m360-note">Nunca use a chave secreta (sb_secret_) nem a service role. A chave de integração é criada pelo gestor da instituição no Matrícula 360° e pode ser revogada lá a qualquer momento.</p>
      {message && <p className="m360-msg" role="status">{message}</p>}
    </details>
  );
}
