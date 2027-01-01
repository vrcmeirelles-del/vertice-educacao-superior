import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { finMessage, parseSapiensRisk, riskBand, type SapiensFinanceRisk as Risk } from '@/lib/gestao-financeiro';

const BAND = {
  critico: { label: 'Crítico', color: '#dc2626' },
  atencao: { label: 'Atenção', color: '#d97706' },
  estavel: { label: 'Estável', color: '#059669' },
  sem_dado: { label: 'Sem dado', color: '#64748b' },
} as const;

/** Sapiens · risco financeiro × acadêmico por curso. Só agregados; sem nomes de estudantes. */
export default function SapiensFinanceRisk({ institutionId }: { institutionId: string }) {
  const [data, setData] = useState<Risk | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setData(null); setError('');
    supabase.rpc('vertice_sapiens_finance_risk', { p_institution: institutionId })
      .then(({ data: raw, error: e }) => {
        if (!alive) return;
        if (e) { setError(finMessage(e)); return; }
        try { setData(parseSapiensRisk(raw)); } catch { setError('Resposta do servidor fora do formato esperado.'); }
      });
    return () => { alive = false; };
  }, [institutionId]);

  if (error) return <p role="alert" style={{ color: '#dc2626', fontSize: 13 }}>{error}</p>;
  if (!data) return <p style={{ fontSize: 13, color: '#64748b' }}>Carregando…</p>;
  if (data.state === 'sem_lancamentos') return <div style={{ fontSize: 13, color: '#475569' }}>
    <strong>Sem lançamentos no Financeiro do aluno.</strong>
    <p>O sinal nasce quando a IES registra planos e carnês em <em>Vértice Gestão → Financeiro do aluno</em>. Nada é mostrado como zero.</p>
  </div>;
  return <div>
    <p style={{ fontSize: 13, color: '#475569', margin: '0 0 12px' }}>Cruza a inadimplência por curso com o histórico acadêmico: estudantes com mais de 60 dias vencidos e reprovação por nota ou falta no semestre mais recente. São agregados; a abordagem individual fica no Financeiro, com a coordenação.</p>
    {!data.courses.length ? <p style={{ fontSize: 13, color: '#94a3b8' }}>Nenhum título vencido até {data.asOf.split('-').reverse().join('/')}.</p> :
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 12 }}>
        {data.courses.map((c) => { const b = BAND[riskBand(c)]; return <article key={c.courseId ?? 'sem-curso'} aria-label={c.course}
          style={{ background: '#fff', border: '1px solid #e2e8f0', borderLeft: `4px solid ${b.color}`, borderRadius: 10, padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>{c.course}</strong>
            <span style={{ fontSize: 11, fontWeight: 600, color: '#fff', background: b.color, padding: '2px 8px', borderRadius: 4 }}>{b.label}</span>
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, margin: '8px 0 2px' }}>{c.arrearsPct === null ? '—' : c.arrearsPct.toLocaleString('pt-BR') + '%'}</div>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>inadimplência (principal vencido ÷ valor com vencimento)</div>
          <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, color: '#475569' }}>
            <li>{c.overdue60Students} com mais de 60 dias vencidos</li>
            <li>{c.withAcademicRisk} desses com reprovação recente</li>
            {c.withoutTranscript > 0 && <li>{c.withoutTranscript} sem histórico importado</li>}
          </ul>
        </article>; })}
      </div>}
    <p style={{ fontSize: 11, color: '#94a3b8', marginTop: 12 }}>Regra {data.rulesVersion}. Faixas: crítico = acima de 10% e reprovação recente; atenção = um dos dois. Os alertas da Automação 360° (finance.overdue, finance.arrears) seguem em modo sombra até a IES aprovar.</p>
  </div>;
}
