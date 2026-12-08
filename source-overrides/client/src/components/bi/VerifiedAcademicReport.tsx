import { useId, useState } from 'react';
import './verified-academic-report.css';
import { supabase } from '@/lib/supabase';

interface Offering {
  code: string;
  discipline: string;
  class_label: string;
  academic_period: string;
  discipline_enrollments: number;
  passed_direct: number;
  passed_final: number;
  avg_final: number | null;
  ra: number;
  rf: number;
  rn: number;
  pending: number;
}

export interface VerifiedReport {
  courseId: string;
  semester: string;
  date: string;
  records: number;
  registrations: number;
  rfStudents: number;
  noGrades: number;
  zeros: number;
  pendingStudents: number;
  coverage: string;
  rows: Offering[];
}

export async function readVerifiedReport(institutionId: string, courseId: string): Promise<VerifiedReport | null> {
  const { data } = await supabase.from('vertice_eorbit_direito_raio_x')
    .select('semestre,data_extracao,dados').eq('institution_id', institutionId)
    .eq('tipo', 'historicos_conferidos').eq('dados->>courseId', courseId)
    .order('semestre', { ascending: false }).order('data_extracao', { ascending: false })
    .limit(1).maybeSingle();
  if (!data || !Array.isArray(data.dados?.rows)) return null;
  return { ...data.dados, semester: data.semestre, date: data.data_extracao };
}

export function latestSemesterReports(rows: any[]) {
  const latest = new Map<string, any>();
  for (const row of rows) {
    if (row.semestre && (!latest.has(row.semestre) || row.date > latest.get(row.semestre).date)) {
      latest.set(row.semestre, row);
    }
  }
  return [...latest.values()].sort((a, b) => a.semestre.localeCompare(b.semestre));
}

const collator = new Intl.Collator('pt-BR', { numeric: true });
const formatNumber = (n: number) => n.toLocaleString('pt-BR');
type SortBy = 'pending' | 'rf' | 'rn' | 'discipline';

function OfferingTable({ rows }: { rows: Offering[] }) {
  const [group, setGroup] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('pending');
  const groups = [...new Set(rows.map(row => row.class_label))].sort(collator.compare);
  const visible = rows.filter(row => !group || row.class_label === group).sort((a, b) =>
    (sortBy === 'discipline' ? 0 : b[sortBy] - a[sortBy]) ||
    collator.compare(a.discipline, b.discipline) || collator.compare(a.class_label, b.class_label));
  return <div className="vx-offers">
    <div className="vx-offers-tools">
      <label>Turma<select value={group} onChange={e => setGroup(e.target.value)}>
        <option value="">Todas as turmas</option>{groups.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label>Ordenar por<select value={sortBy} onChange={e => setSortBy(e.target.value as SortBy)}>
        <option value="pending">Mais pendências de AV</option><option value="rf">Mais reprovações por falta</option>
        <option value="rn">Mais reprovações por nota</option><option value="discipline">Disciplina de A a Z</option>
      </select></label>
      <span role="status">{visible.length} de {rows.length} ofertas</span>
    </div>
    <div className="vx-offers-scroll" tabIndex={0} role="region" aria-label="Indicadores por disciplina e turma">
      <table><thead><tr><th scope="col">Disciplina</th><th scope="col">Turma</th><th scope="col">AV pendente</th>
        <th scope="col">Repr. por falta</th><th scope="col">Repr. por nota</th></tr></thead>
        <tbody>{visible.map(row => <tr key={row.class_label + row.code}><th scope="row"><small>{row.code}</small>{row.discipline}</th>
          <td>{row.class_label}</td>{(['pending', 'rf', 'rn'] as const).map(key =>
            <td key={key} className={row[key] ? 'vx-count-active' : 'vx-count-zero'}>{row[key]}</td>)}</tr>)}</tbody></table>
    </div>
    <p className="vx-audit-note">Para atribuir uma pendência ao docente, confira o diário da turma.</p>
  </div>;
}

export function VerifiedIndicators({ report, detail = false }: { report: VerifiedReport; detail?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const tableId = useId();
  const total = (key: 'rf' | 'rn' | 'pending') => report.rows.reduce((sum, row) => sum + row[key], 0);
  const metrics = [
    { label: 'Pendências de AV1 ou AV2', value: total('pending'), note: `${report.pendingStudents} matrículas com disciplina em andamento`, tone: 'amber' },
    { label: 'Reprovações por falta', value: total('rf'), note: `${report.rfStudents} matrículas distintas`, tone: 'red' },
    { label: 'Reprovações por nota', value: total('rn'), note: 'Ocorrências nas disciplinas', tone: 'blue' },
    { label: 'Triagem de evasão', value: report.noGrades + report.zeros, note: `${report.noGrades} sem notas · ${report.zeros} somente com zeros`, tone: 'teal' },
  ];
  return <section className="vx-audit" aria-label="Indicadores acadêmicos do semestre">
    <header className="vx-audit-head"><div><h3>Indicadores acadêmicos</h3>
      <p>Históricos e-ORBIT · Extração de <time dateTime={report.date}>{report.date.split('-').reverse().join('/')}</time></p></div>
      <span className="vx-audit-sem">Semestre <b>{report.semester}</b></span></header>
    <div className="vx-audit-metrics">{metrics.map(m => <div key={m.tone} className={'vx-audit-metric vx-audit-' + m.tone}>
      <h4>{m.label}</h4><strong>{formatNumber(m.value)}</strong><span>{m.note}</span></div>)}</div>
    <div className="vx-audit-scope"><strong>Cobertura dos históricos</strong><p>{report.coverage}</p>
      <p>{formatNumber(report.registrations)} matrículas analisadas · {formatNumber(report.records)} registros de disciplinas</p>
      <p>A confirmação de evasão depende da situação do vínculo acadêmico.</p></div>
    {detail ? <h4 className="vx-offers-heading">Indicadores por disciplina e turma</h4> :
      <button type="button" className="vx-offers-toggle" aria-expanded={expanded} aria-controls={tableId}
        onClick={() => setExpanded(!expanded)}>{expanded ? 'Recolher disciplinas e turmas' : 'Ver disciplinas e turmas'} <span aria-hidden="true">{expanded ? '−' : '+'}</span></button>}
    <div id={tableId}>{(detail || expanded) && <OfferingTable rows={report.rows} />}</div>
  </section>;
}
