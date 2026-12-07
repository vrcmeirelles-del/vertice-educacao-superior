// Card "Simulação Enamed — cautelares e penalidades" para o Raio-X do Curso (só cursos de Medicina).
// Cálculo local e determinístico (client/src/lib/enamed-pcp-rules.ts); nada é gravado nem enviado.
import { useState, type CSSProperties } from 'react';
import {
  ENAMED_PCP_BOUNDARY_NOTE, ENAMED_PCP_RULES_SOURCES, ENAMED_PCP_RULES_VERIFIED, ENAMED_PCP_RULES_VERSION,
  simulateEnamed, type Band, type Severity, type VacancyResult,
} from '@/lib/enamed-pcp-rules';

const line = 'var(--vx-border, #e2e8f0)';
const muted = 'var(--vx-muted, #64748b)';
const TONE: Record<Severity, { bg: string; fg: string; label: string }> = {
  grave: { bg: '#fef2f2', fg: '#b91c1c', label: 'Grave' },
  alta: { bg: '#fff7ed', fg: '#c2410c', label: 'Alta' },
  media: { bg: '#fffbeb', fg: '#a16207', label: 'Média' },
  nenhuma: { bg: '#f0fdf4', fg: '#15803d', label: 'Sem medida' },
  nao_informado: { bg: '#f1f5f9', fg: '#475569', label: 'Não informado' },
};
const num = (s: string): number | null => {
  if (s.trim() === '') return null;
  const v = Number(s.replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};
const fmt = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const input: CSSProperties = { width: '100%', padding: '.3rem .5rem', border: '1px solid ' + line, borderRadius: 6, fontSize: '.8125rem' };

function Outcome({ title, band, vagas, extra }: { title: string; band: Band | null; vagas: VacancyResult | null; extra?: string }) {
  if (!band) return <div style={{ fontSize: '.75rem', color: muted }}>{title}: informe o PCP.</div>;
  const t = TONE[band.severity];
  return (
    <div style={{ background: t.bg, borderRadius: 8, padding: '.5rem .75rem', marginTop: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '.75rem' }}>
        <strong style={{ color: t.fg }}>{title}</strong>
        <span style={{ color: t.fg, fontWeight: 700 }}>{t.label}</span>
      </div>
      <div style={{ fontSize: '.75rem', color: muted, margin: '2px 0 4px' }}>{band.label}{extra ? ` · ${extra}` : ''}</div>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: '.8125rem' }}>{band.measures.map(m => <li key={m}>{m}</li>)}</ul>
      {vagas && <div style={{ fontSize: '.8125rem', marginTop: 4 }}>Vagas anuais: <strong>{fmt(vagas.before)} → {fmt(vagas.after)}</strong></div>}
    </div>
  );
}

export default function CardSimulacaoEnamed({ vagasAnuais }: { vagasAnuais: number }) {
  const [conceito, setConceito] = useState('2');
  const [pcp, setPcp] = useState('');
  const [ciclo, setCiclo] = useState(['', '', '']);
  const [vagas, setVagas] = useState(vagasAnuais > 0 ? String(vagasAnuais) : '');

  const r = simulateEnamed({
    conceito: conceito === '' ? null : Number(conceito),
    pcpUltimo: num(pcp),
    pcpCiclo: ciclo.map(num),
    vagasAnuais: num(vagas),
  });

  return (
    <section style={{ background: '#fff', border: '1px solid ' + line, borderRadius: 12, padding: '1rem 1.25rem' }} aria-labelledby="enamed-sim-title">
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <h3 id="enamed-sim-title" style={{ margin: '0 0 2px' }}>🩺 Simulação Enamed: cautelares e penalidades</h3>
        <span style={{ fontSize: '.6875rem', color: muted }}>{ENAMED_PCP_RULES_VERSION}</span>
      </header>
      {!ENAMED_PCP_RULES_VERIFIED && (
        <p role="note" style={{ fontSize: '.75rem', background: '#fffbeb', color: '#92400e', borderRadius: 6, padding: '.375rem .5rem', margin: '6px 0' }}>
          Faixas extraídas de fontes secundárias; o texto da Portaria SERES nº 644/2026 no DOU ainda não foi conferido. Use como estimativa, não como parecer.
        </p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 8, fontSize: '.75rem' }}>
        <label>Conceito Enamed
          <select value={conceito} onChange={e => setConceito(e.target.value)} style={input}>
            <option value="">Não sei</option>{[1, 2, 3, 4, 5].map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>PCP do último Enamed (%)
          <input inputMode="decimal" value={pcp} onChange={e => setPcp(e.target.value)} placeholder="ex.: 38" style={input} />
        </label>
        {ciclo.map((v, i) => (
          <label key={i}>PCP do ano {i + 1} do ciclo (%)
            <input inputMode="decimal" value={v} onChange={e => setCiclo(c => c.map((x, j) => (j === i ? e.target.value : x)))} placeholder={i === 0 ? 'ex.: 38' : 'opcional'} style={input} />
          </label>
        ))}
        <label>Vagas anuais autorizadas
          <input inputMode="numeric" value={vagas} onChange={e => setVagas(e.target.value)} style={input} />
        </label>
      </div>

      {r.errors.length > 0 && <ul style={{ color: '#b91c1c', fontSize: '.75rem', margin: '8px 0 0', paddingLeft: 18 }}>{r.errors.map(e => <li key={e}>{e}</li>)}</ul>}

      {r.errors.length === 0 && r.inSupervision !== false && <>
        <Outcome title="Medida cautelar (último Enamed)" band={r.cautelar} vagas={r.cautelarVagas} />
        <Outcome title="Penalidade-base (média do ciclo)" band={r.penalidade} vagas={r.penalidadeVagas}
          extra={r.cicloMedia !== null ? `média ${fmt(r.cicloMedia)}% em ${r.cicloAnos} ano(s)` : undefined} />
      </>}

      {r.alerts.length > 0 && <ul style={{ fontSize: '.75rem', margin: '8px 0 0', paddingLeft: 18 }}>{r.alerts.map(a => <li key={a}>{a}</li>)}</ul>}

      <details style={{ fontSize: '.6875rem', color: muted, marginTop: 8 }}>
        <summary>Base normativa e premissas</summary>
        <ul style={{ paddingLeft: 18, margin: '4px 0' }}>
          {ENAMED_PCP_RULES_SOURCES.map(s => <li key={s}>{s}</li>)}
          <li>{ENAMED_PCP_BOUNDARY_NOTE}</li>
          <li>Cálculo feito no navegador; nenhum dado é gravado.</li>
        </ul>
      </details>
    </section>
  );
}
