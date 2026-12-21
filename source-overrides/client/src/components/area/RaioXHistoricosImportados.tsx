// RaioXHistoricosImportados.tsx — bloco "Indicadores acadêmicos —
// Históricos importados (e-ORBIT)" do Raio-X do Curso.
// Fonte única: os históricos individuais importados no módulo Matrizes e
// Integralização 360°, agregados no servidor (ação 'course_summary').
// Substitui, nos cursos com históricos importados, a extração avulsa de
// 07/12/2026 e os agregados de risco de v_course_raio_x.
import { useState } from 'react';
import type { CourseTranscriptSummary } from '@/lib/historicos-aluno-api';
import {
  coveragePeriodsLabel, DISCIPLINES_PREVIEW_COUNT, disciplineFailureRate,
  disciplinesByFailures, failuresTotal, hasDisciplineOutcomes,
  jubilamentoCounts, latestImportLabel, matchedEntries, topDisciplines,
} from '@/lib/raiox-historicos';

interface Props {
  summary: CourseTranscriptSummary;
  onOpenMatrizes?: () => void;
}

const fmt = (n: number) => n.toLocaleString('pt-BR');
const fmtAvg = (n: number | null) => n === null ? '—' : n.toFixed(2).replace('.', ',');
const fmtRate = (n: number | null) => n === null ? '—' : `${n.toFixed(1).replace('.', ',')}%`;

export default function RaioXHistoricosImportados({ summary, onOpenMatrizes }: Props) {
  const j = jubilamentoCounts(summary);
  const failures = failuresTotal(summary);
  const importedAt = latestImportLabel(summary);
  const disciplines = topDisciplines(summary, 10);
  // Reprovações por disciplina (migração 20261221090000): sem os campos
  // novos no resumo, a tabela fica no formato compacto anterior.
  const outcomes = hasDisciplineOutcomes(summary);
  const byFailures = outcomes ? disciplinesByFailures(summary) : [];
  const [showAll, setShowAll] = useState(false);
  const visibleOutcomes = showAll ? byFailures : byFailures.slice(0, DISCIPLINES_PREVIEW_COUNT);

  return (
    <section aria-label="Indicadores acadêmicos dos históricos importados"
      style={{ background: 'var(--vx-surface, #fff)', border: '1px solid var(--vx-border, #e2e8f0)', borderRadius: 10, padding: '1rem', margin: '0 0 1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: '.25rem' }}>
        <strong style={{ fontSize: '.9375rem' }}>🎓 Indicadores acadêmicos — Históricos importados (e-ORBIT)</strong>
        {onOpenMatrizes && <button onClick={onOpenMatrizes} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--vx-accent, #2563eb)', fontSize: '.75rem', fontWeight: 600 }}>Abrir aba →</button>}
      </div>
      <p style={{ fontSize: '.75rem', color: 'var(--vx-muted, #64748b)', margin: '0 0 .75rem' }}>
        Fonte: históricos individuais importados no módulo Matrizes e Integralização 360°
        {importedAt ? ` · última importação em ${importedAt}` : ''}. Cobertura: {coveragePeriodsLabel(summary)}.
      </p>

      <div className="alumni-kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
        <KPI label="Históricos analisados" value={fmt(summary.transcripts)} color="#2563eb" />
        <KPI label="Média global do curso" value={fmtAvg(summary.avgOverall)}
          sub={summary.studentsWithAverage > 0 ? `de ${fmt(summary.studentsWithAverage)} alunos com nota` : undefined} color="#0891b2" />
        <KPI label="Reprovações (RF + RN)" value={fmt(failures)}
          sub={`RF ${fmt(summary.failuresRf)} · RN ${fmt(summary.failuresRn)}`} color="#dc2626" bad={failures > 0} />
        <KPI label="Pendências de validação" value={fmt(summary.pendingEntries)}
          sub={summary.studentsWithPending > 0 ? `em ${fmt(summary.studentsWithPending)} alunos` : undefined}
          color="#d97706" bad={summary.pendingEntries > 0} />
        <KPI label="Jubilamento — atenção" value={fmt(j.exceeded + j.lastYear)}
          sub={`excedido ${fmt(j.exceeded)} · último ano ${fmt(j.lastYear)}`} color="#7c3aed" bad={j.exceeded > 0} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginTop: '1rem' }}>
        <div>
          <SubTitle>Casamento com a matriz</SubTitle>
          <Row label="Disciplinas lidas" value={fmt(summary.totalEntries)} />
          <Row label="Casamento automático" value={fmt(summary.automaticEntries)} />
          <Row label="Validadas manualmente" value={fmt(summary.validatedEntries)} />
          <Row label="Com casamento (total)" value={fmt(matchedEntries(summary))} />
          <Row label="Sem casamento" value={fmt(summary.unmatchedEntries)} bad={summary.unmatchedEntries > 0} />
          <Row label="Rejeitadas na validação" value={fmt(summary.rejectedEntries)} />
        </div>
        <div>
          <SubTitle>Triagem de evasão (dos históricos)</SubTitle>
          <Row label="Alunos com reprovação" value={fmt(summary.studentsWithFailures)} bad={summary.studentsWithFailures > 0} />
          <Row label="Sem nenhuma nota" value={fmt(summary.studentsNoAverage)} bad={summary.studentsNoAverage > 0} />
          <Row label="Somente com zeros" value={fmt(summary.studentsZeroAverage)} bad={summary.studentsZeroAverage > 0} />
          <Row label="Com média lançada" value={fmt(summary.studentsWithAverage)} />
        </div>
        <div>
          <SubTitle>Tempo de vínculo e jubilamento</SubTitle>
          <Row label="Regulares" value={fmt(j.regular)} />
          <Row label="Último ano do limite" value={fmt(j.lastYear)} bad={j.lastYear > 0} />
          <Row label="Limite excedido" value={fmt(j.exceeded)} bad={j.exceeded > 0} />
          <Row label="Sem dados de vínculo" value={fmt(j.noData)} />
          <p style={{ fontSize: '.6875rem', color: 'var(--vx-warning, #d97706)', margin: '6px 0 0' }}>
            💡 Limite = duração regular da matriz × 1,5 (parâmetro a confirmar pelo regimento).
            Tempo corrido desde o ingresso, sem desconto de trancamentos — o histórico do e-ORBIT não traz vínculos por semestre.
          </p>
        </div>
        <div>
          <SubTitle>Cobertura por período</SubTitle>
          {summary.coverageByPeriod.length === 0
            ? <p style={{ fontSize: '.75rem', color: 'var(--vx-muted, #94a3b8)', fontStyle: 'italic', margin: 0 }}>Sem disciplinas por período.</p>
            : summary.coverageByPeriod.map(c => (
              <Row key={c.period} label={`${c.period}º período`} value={`${fmt(c.students)} alunos`} sub={`${fmt(c.entries)} disciplinas`} />
            ))}
        </div>
      </div>

      {outcomes && byFailures.length > 0 ? (
        <div style={{ marginTop: '1rem' }}>
          <SubTitle>Reprovações por disciplina</SubTitle>
          <div style={{ overflow: 'auto', maxHeight: 430 }}>
            <table style={{ width: '100%', fontSize: '.75rem', borderCollapse: 'collapse' }}>
              <thead><tr style={{ borderBottom: '2px solid var(--vx-border, #e2e8f0)' }}>
                <th style={{ textAlign: 'left', padding: '4px 2px' }}>Disciplina</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Per.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Cursaram</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Aprovados</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>RF</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>RN</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>% reprov.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Média</th>
              </tr></thead>
              <tbody>{visibleOutcomes.map((disc, i) => (
                <tr key={`${disc.code}-${disc.period}-${disc.name}-${i}`} style={{ borderBottom: '1px solid var(--vx-border, #f1f5f9)' }}>
                  <td style={{ padding: '3px 2px' }}><small style={{ color: 'var(--vx-muted, #94a3b8)' }}>{disc.code}</small> {disc.name}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{disc.period}º</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{fmt(disc.students ?? disc.entries)}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{fmt(disc.approved ?? 0)}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: disc.rf > 0 ? '#dc2626' : undefined, fontWeight: disc.rf > 0 ? 600 : undefined }}>{fmt(disc.rf)}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: disc.rn > 0 ? '#dc2626' : undefined, fontWeight: disc.rn > 0 ? 600 : undefined }}>{fmt(disc.rn)}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', fontWeight: (disc.rf + disc.rn) > 0 ? 600 : undefined }}>{fmtRate(disciplineFailureRate(disc))}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{fmtAvg(disc.avgGrade)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {byFailures.length > DISCIPLINES_PREVIEW_COUNT && (
            <button onClick={() => setShowAll(v => !v)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--vx-accent, #2563eb)', fontSize: '.75rem', fontWeight: 600, padding: '4px 0 0' }}>
              {showAll ? 'Mostrar menos' : `Mostrar todas as ${fmt(byFailures.length)} disciplinas`}
            </button>
          )}
          <p style={{ fontSize: '.6875rem', color: 'var(--vx-muted, #94a3b8)', margin: '6px 0 0' }}>
            Só entram disciplinas com casamento com a matriz publicada; {fmt(summary.unmatchedEntries)} registros sem casamento
            (pendências de validação) ficam fora desta tabela. Cursaram = alunos distintos; aprovados, RF e RN contam
            registros — quem cursou a disciplina mais de uma vez aparece mais de uma vez nos resultados.
          </p>
        </div>
      ) : disciplines.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <SubTitle>Disciplinas casadas com mais reprovações</SubTitle>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', fontSize: '.75rem', borderCollapse: 'collapse' }}>
              <thead><tr style={{ borderBottom: '2px solid var(--vx-border, #e2e8f0)' }}>
                <th style={{ textAlign: 'left', padding: '4px 2px' }}>Disciplina</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Per.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Registros</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Média</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>RF</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>RN</th>
              </tr></thead>
              <tbody>{disciplines.map(disc => (
                <tr key={`${disc.code}-${disc.period}`} style={{ borderBottom: '1px solid var(--vx-border, #f1f5f9)' }}>
                  <td style={{ padding: '3px 2px' }}><small style={{ color: 'var(--vx-muted, #94a3b8)' }}>{disc.code}</small> {disc.name}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{disc.period}º</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{fmt(disc.entries)}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{fmtAvg(disc.avgGrade)}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: disc.rf > 0 ? '#dc2626' : undefined, fontWeight: disc.rf > 0 ? 600 : undefined }}>{fmt(disc.rf)}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: disc.rn > 0 ? '#dc2626' : undefined, fontWeight: disc.rn > 0 ? 600 : undefined }}>{fmt(disc.rn)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p style={{ fontSize: '.6875rem', color: 'var(--vx-muted, #94a3b8)', margin: '6px 0 0' }}>
            Só entram disciplinas com casamento com a matriz publicada; {fmt(summary.unmatchedEntries)} registros sem casamento
            (pendências de validação) ficam fora desta tabela.
          </p>
        </div>
      )}
    </section>
  );
}

function KPI({ label, value, sub, color, bad }: { label: string; value: string; sub?: string; color: string; bad?: boolean }) {
  return (<div className="alumni-kpi" style={{ borderLeftColor: bad ? '#dc2626' : color }}>
    <span className="alumni-kpi-value" style={bad ? { color: '#dc2626' } : undefined}>{value}</span>
    {sub && <span className="alumni-kpi-pct">{sub}</span>}
    <span className="alumni-kpi-label">{label}</span>
  </div>);
}
function SubTitle({ children }: { children: React.ReactNode }) {
  return <strong style={{ display: 'block', fontSize: '.8125rem', marginBottom: '.375rem' }}>{children}</strong>;
}
function Row({ label, value, sub, bad }: { label: string; value: string; sub?: string; bad?: boolean }) {
  return (<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '.8125rem', padding: '2px 0' }}>
    <span style={{ color: 'var(--vx-muted, #64748b)' }}>{label}</span>
    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {sub && <span style={{ fontSize: '.6875rem', color: 'var(--vx-muted, #94a3b8)' }}>{sub}</span>}
      <strong style={{ color: bad ? '#dc2626' : 'var(--vx-text, #1e293b)' }}>{value}</strong>
    </span>
  </div>);
}
