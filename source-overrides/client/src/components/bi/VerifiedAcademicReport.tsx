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

export function VerifiedIndicators({ report, detail = false }: { report: VerifiedReport; detail?: boolean }) {
  const total = (key: 'rf' | 'rn' | 'pending') => report.rows.reduce((sum, row) => sum + row[key], 0);
  return <section>
    <strong>Históricos e-ORBIT · {report.semester} · {report.date.split('-').reverse().join('/')}</strong>
    <p>{report.coverage}. {report.registrations} matrículas analisadas em {report.records} registros de disciplinas.</p>
    <p><strong>{total('rf')} reprovações por falta</strong> em {report.rfStudents} matrículas distintas. {total('rn')} reprovações por nota.</p>
    <p><strong>{total('pending')} pendências de AV1 ou AV2</strong> em {report.pendingStudents} matrículas com disciplina em andamento.</p>
    <p>Triagem de evasão: {report.noGrades + report.zeros} matrículas sinalizadas ({report.noGrades} sem notas e {report.zeros} somente com zeros). A confirmação depende do vínculo acadêmico.</p>
    {detail && <>
      <p>Os históricos identificam a disciplina e a turma. A atribuição a um docente exige conferência do diário.</p>
      <table><thead><tr>{['Turma', 'Código', 'Disciplina', 'RF', 'Reprovações por nota', 'AV pendente'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{report.rows.map(row => <tr key={row.class_label + row.code}><td>{row.class_label}</td><td>{row.code}</td><td>{row.discipline}</td><td>{row.rf}</td><td>{row.rn}</td><td>{row.pending}</td></tr>)}</tbody></table>
    </>}
  </section>;
}
