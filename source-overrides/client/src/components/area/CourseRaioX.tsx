// CourseRaioX.tsx — Raio-X 360° completo por curso
// Visão otimizada para reunião com coordenador: tudo que a plataforma sabe, numa tela.
// Cada bloco com link "Abrir aba →" para detalhar na aba de origem.
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import CardIndicadoresExternos from './CardIndicadoresExternos';
import './egressos360.css';
import { latestSemesterReports, readVerifiedReport, VerifiedIndicators, type VerifiedReport } from '../bi/VerifiedAcademicReport';
import DireitoBIDashboard from '../bi/DireitoBIDashboard';
import { getCourseTranscriptSummary, type CourseTranscriptSummary } from '@/lib/historicos-aluno-api';
import { hasImportedTranscripts } from '@/lib/raiox-historicos';
import RaioXHistoricosImportados from './RaioXHistoricosImportados';

interface Props {
  institutionId: string;
  courses: { id: string; name: string; modality?: string; code?: string }[];
  role: string;
  onNavigate?: (tab: string, course?: string) => void;
}

interface RaioX {
  course_id: string; course_name: string; modality: string; code: string;
  docentes_total: number; docentes_doutores: number; docentes_mestres: number;
  docentes_integral: number; docentes_parcial: number; docentes_horista: number;
  alunos_risco: number;
  reprovacoes_total: number; reprovacoes_falta: number; reprovacoes_nota: number;
  orgaos_colegiados: number; ultima_reuniao: string | null; deliberacoes_pendentes: number;
  cpa_achados: number; cpa_fragilidades: number;
  egressos_total: number;
  extensao_projetos: number; extensao_alunos: number;
  metas_total: number; metas_concluidas: number;
  acoes_total: number; acoes_concluidas: number;
  diagnostico_total: number; diagnostico_media: number | null; diagnostico_frageis: number;
  evidencias_total: number; evidencias_validadas: number;
}

export default function CourseRaioX(props: Props) {
  const { courses, institutionId } = props;
  const [courseId, setCourseId] = useState(() =>
    typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('curso') ?? ''
  );
  const selectedCourse = courses.find(course => course.id === courseId)?.id ?? '';

  function setSelectedCourse(id: string) {
    setCourseId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('curso', id);
    else url.searchParams.delete('curso');
    window.history.replaceState(window.history.state, '', url);
  }

  if (!selectedCourse) return (
    <div className="alumni-360">
      <header className="alumni-header"><h2>Raio-X do Curso</h2><p className="alumni-subtitle">Selecione um curso para ver a visão 360°</p></header>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1rem', marginTop: '1.5rem' }}>
        {courses.map(c => (
          <button key={c.id} onClick={() => setSelectedCourse(c.id)} className="alumni-finding-card" style={{ cursor: 'pointer', textAlign: 'left', border: '1px solid var(--vx-border, #e2e8f0)' }}>
            <strong style={{ fontSize: '1rem' }}>{c.name}</strong>
            <span style={{ fontSize: '.8125rem', color: 'var(--vx-muted, #64748b)' }}>{c.modality || '—'}{c.code ? ` · ${c.code}` : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );

  return <CourseRaioXDetails key={`${institutionId}:${selectedCourse}`} {...props} selectedCourse={selectedCourse} setSelectedCourse={setSelectedCourse} />;
}

function CourseRaioXDetails({ institutionId, courses, role, onNavigate, selectedCourse, setSelectedCourse }: Props & {
  selectedCourse: string;
  setSelectedCourse: (id: string) => void;
}) {
  const [data, setData] = useState<RaioX | null>(null);
  const [loading, setLoading] = useState(false);
  const [matriculados, setMatriculados] = useState(0);
  const [vagas, setVagas] = useState(0);
  const [egressosContato, setEgressosContato] = useState(0);
  const [peiAtivos, setPeiAtivos] = useState(0);
  const [tccData, setTccData] = useState<{ works: number; deposited: number; overdue: number; advisors: number }>({ works: 0, deposited: 0, overdue: 0, advisors: 0 });
  const [acData, setAcData] = useState<{ submissions: number; pending: number; credited_min: number }>({ submissions: 0, pending: 0, credited_min: 0 });
  const [estagioData, setEstagioData] = useState<{ placements: number; active: number; completed: number }>({ placements: 0, active: 0, completed: 0 });
  const [govData, setGovData] = useState<{ bodies: number; meetings: number; deliberations: number }>({ bodies: 0, meetings: 0, deliberations: 0 });
  const [faoLinked, setFaoLinked] = useState(0);
  const [evolucao, setEvolucao] = useState<any[]>([]);
  const [ensalamento, setEnsalamento] = useState<any[]>([]);
  const [topReprovadores, setTopReprovadores] = useState<any[]>([]);
  const [vagasAutorizadas, setVagasAutorizadas] = useState(0);
  const [viewMode, setViewMode] = useState<'raio-x'|'bi'|'alunos'>('raio-x');
  const [alunosRisco, setAlunosRisco] = useState<any[]>([]);
  const [loadingAlunos, setLoadingAlunos] = useState(false);

  const [verifiedReport, setVerifiedReport] = useState<VerifiedReport | null>(null);
  const audit = verifiedReport?.courseId === selectedCourse ? verifiedReport : null;
  // Indicadores dos históricos importados (e-ORBIT): quando o curso tem
  // históricos importados, eles são a fonte do bloco acadêmico do Raio-X e
  // substituem a extração avulsa de 07/12/2026 (audit) e os agregados de
  // risco de v_course_raio_x. Sem importação (ou sem a migração
  // 20261220210000 aplicada), tudo fica exatamente como antes.
  const [histSummary, setHistSummary] = useState<CourseTranscriptSummary | null>(null);
  const imported = hasImportedTranscripts(histSummary) ? histSummary : null;
  const auditVisivel = imported ? null : audit;
  const course = courses.find(c => c.id === selectedCourse);
  const rosterLabels = course?.code === '027' ? [course.name, 'DIREITO'] : [course?.name ?? ''];
  const nav = (tab: string) => onNavigate?.(tab, selectedCourse);

  useEffect(() => {
    if (!selectedCourse) return;
    let active = true;
    setLoading(true);
    setVerifiedReport(null);
    Promise.all([
      course?.code === '027' ? readVerifiedReport(institutionId, selectedCourse) : Promise.resolve(null),
      supabase.from('v_course_raio_x').select('*').eq('institution_id', institutionId).eq('course_id', selectedCourse).maybeSingle(),
      supabase.from('vertice_academic_reports').select('payload').eq('institution_id', institutionId).eq('course_id', selectedCourse).eq('kind', 'quantitativo_alunos').order('source_report_at', { ascending: false }).limit(1),
      supabase.from('vertice_alumni_education').select('id,profile:vertice_alumni_profiles!profile_id(email,phone)').eq('institution_id', institutionId).eq('course_id', selectedCourse).in('academic_status', ['formado','diplomado','egresso_acompanhado','integralizado','concluinte']),
      Promise.resolve(supabase.from('student_individual_plans').select('id').eq('institution_id', institutionId).eq('course_id', selectedCourse).eq('status', 'ativo')).then(r => r).catch(() => ({ data: [] })),
      // TCC
      Promise.resolve(supabase.from('vertice_tcc_works').select('id,stage,stage_deadline').eq('institution_id', institutionId).eq('course_id', selectedCourse).not('stage', 'in', '(cancelled,archived)')).then(r => r).catch(() => ({ data: [] })),
      // AC
      Promise.resolve(supabase.from('v_ac_course_summary').select('*').eq('institution_id', institutionId).eq('course_id', selectedCourse).maybeSingle()).then(r => r).catch(() => ({ data: null })),
      // Estágio
      Promise.resolve(supabase.from('v_internship_course_summary').select('*').eq('institution_id', institutionId).eq('course_id', selectedCourse).maybeSingle()).then(r => r).catch(() => ({ data: null })),
      // Governança
      Promise.resolve(supabase.from('vertice_governance_bodies').select('id').eq('institution_id', institutionId).or(`course_id.eq.${selectedCourse},course_id.is.null`).eq('active', true)).then(r => r).catch(() => ({ data: [] })),
      Promise.resolve(supabase.from('vertice_governance_meetings').select('id,body_id').eq('institution_id', institutionId)).then(r => r).catch(() => ({ data: [] })),
      Promise.resolve(supabase.from('vertice_governance_deliberations').select('id,meeting_id,status').eq('institution_id', institutionId)).then(r => r).catch(() => ({ data: [] })),
    ]).then(([verified, rx, mat, egr, pei, tcc, ac, est, govBodies, govMeetings, govDelibs]) => {
      if (!active) return;
      setVerifiedReport(verified);
      if (rx.data) setData(rx.data as RaioX);
      if (mat.data?.[0]?.payload) { const md = mat.data[0].payload as any; setMatriculados(Number(md.matriculados || md.total_matriculados || 0)); setVagas(Number(md.vagas || md.vagas_autorizadas || 0)); } else { setMatriculados(0); setVagas(0); }
      if (egr.data) setEgressosContato((egr.data as any[]).filter(r => r.profile?.email || r.profile?.phone).length);
      if (pei.data) setPeiAtivos((pei.data as any[]).length);
      // TCC
      const tccWorks = (tcc as any).data as any[] ?? [];
      const now = new Date();
      setTccData({
        works: tccWorks.length,
        deposited: tccWorks.filter((w: any) => w.stage === 'deposited').length,
        overdue: tccWorks.filter((w: any) => w.stage_deadline && new Date(w.stage_deadline) < now && w.stage !== 'deposited').length,
        advisors: 0, // seria necessário join
      });
      // AC
      const acd = (ac as any).data;
      if (acd) setAcData({ submissions: acd.submissions_total || 0, pending: acd.submissions_pending || 0, credited_min: acd.total_credited_minutes || 0 });
      // Estágio
      const estd = (est as any).data;
      if (estd) setEstagioData({ placements: estd.placements_total || 0, active: estd.placements_active || 0, completed: estd.completed || 0 });
      // Governança
      const bodies = (govBodies as any).data as any[] ?? [];
      const bodyIds = new Set(bodies.map((b: any) => b.id));
      const meetings = ((govMeetings as any).data as any[] ?? []).filter((m: any) => bodyIds.has(m.body_id));
      const meetingIds = new Set(meetings.map((m: any) => m.id));
      const delibs = ((govDelibs as any).data as any[] ?? []).filter((d: any) => meetingIds.has(d.meeting_id));
      setGovData({ bodies: bodies.length, meetings: meetings.length, deliberations: delibs.filter((d: any) => d.status === 'executed').length });
      // F&O linked students
      Promise.resolve(supabase.from('vertice_roster_entries').select('id', { count: 'exact', head: true }).eq('institution_id', institutionId).in('course_label', rosterLabels).eq('status', 'linked')).then(r => setFaoLinked(r.count ?? 0)).catch(() => {});
      // Evolução quantitativa
      Promise.resolve(supabase.from('vertice_academic_reports').select('payload,source_report_at').eq('institution_id', institutionId).eq('course_id', selectedCourse).eq('kind', 'quantitativo_alunos').order('source_report_at', { ascending: true })).then(r => {
        if (active && r.data) setEvolucao(latestSemesterReports(r.data.map((d: any) => ({ ...d.payload, date: d.source_report_at }))));
      }).catch(() => {});
      // Ensalamento
      Promise.resolve(supabase.from('vertice_turma_stats').select('semestre,serie,turma,matriculados').eq('institution_id', institutionId).eq('codigo', course?.code ?? '').order('semestre', { ascending: true })).then(r => {
        if (r.data) setEnsalamento(r.data);
      }).catch(() => {});
      // Top reprovadores
      Promise.resolve(supabase.from('vertice_offering_outcomes').select('semester,teachers,discipline_enrollments,rf,rn,ra,avg_final').eq('institution_id', institutionId).eq('course_code', course?.code ?? '').gte('semester', '2023/01')).then(r => {
        if (!r.data) return;
        const byProf: Record<string, { turmas: number; alunos: number; rf: number; rn: number; ra: number; total: number; somas_media: number; n_medias: number }> = {};
        for (const row of r.data as any[]) {
          if (verified?.semester === row.semester) continue;
          const k = row.teachers;
          if (!k || row.discipline_enrollments === 0) continue;
          if (!byProf[k]) byProf[k] = { turmas: 0, alunos: 0, rf: 0, rn: 0, ra: 0, total: 0, somas_media: 0, n_medias: 0 };
          byProf[k].turmas++;
          byProf[k].alunos += row.discipline_enrollments;
          byProf[k].rf += row.rf;
          byProf[k].rn += row.rn;
          byProf[k].ra += row.ra;
          byProf[k].total += row.rf + row.rn + row.ra;
          if (row.avg_final) { byProf[k].somas_media += parseFloat(row.avg_final); byProf[k].n_medias++; }
        }
        const arr = Object.entries(byProf)
          .filter(([, v]) => v.total > 0)
          .map(([nome, v]) => ({ nome, ...v, pct: v.alunos > 0 ? Math.round(1000 * v.total / v.alunos) / 10 : 0, media: v.n_medias > 0 ? Math.round(100 * v.somas_media / v.n_medias) / 100 : null }))
          .sort((a, b) => b.total - a.total)
          .slice(0, 10);
        setTopReprovadores(arr);
      }).catch(() => {});
      // Vagas autorizadas
      Promise.resolve(supabase.from('vertice_courses').select('vacancies').eq('id', selectedCourse).maybeSingle()).then(r => r).catch(() => ({ data: null })).then((r: any) => {
        if (r.data?.vacancies) setVagasAutorizadas(r.data.vacancies);
      });
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [institutionId, selectedCourse, course?.code]);

  // Resumo dos históricos importados do curso selecionado (Raio-X)
  useEffect(() => {
    if (!selectedCourse) return;
    let active = true;
    setHistSummary(null);
    getCourseTranscriptSummary(institutionId, selectedCourse)
      .then(s => { if (active) setHistSummary(s); })
      .catch(() => { if (active) setHistSummary(null); });
    return () => { active = false; };
  }, [institutionId, selectedCourse]);

  // Load alunos em risco when tab selected
  useEffect(() => {
    if (viewMode !== 'alunos' || !selectedCourse || alunosRisco.length > 0) return;
    setLoadingAlunos(true);
    // Get roster entries with student contact info + offering outcomes for failures
    Promise.all([
      supabase.from('vertice_roster_entries').select('student_name,cpf_hash,email,telefone,turma,periodo,status').eq('institution_id', institutionId).in('course_label', rosterLabels).order('student_name'),
      supabase.from('vertice_offering_outcomes').select('semester,teachers,discipline,class_label,rf,rn,ra,avg_final,other_status').eq('institution_id', institutionId).eq('course_code', course?.code ?? '').gte('semester', '2023/01'),
    ]).then(([rosterR, ofR]) => {
      const roster = (rosterR.data || []) as any[];
      const outcomes = (ofR.data || []) as any[];
      // Find students mentioned in other_status as CA, TR, RF, AB or with rf/rn/ra > 0
      // Build student risk from outcomes
      const studentMap: Record<string, { nome: string; email: string; telefone: string; turma: string; periodo: string; status: string; reprovacoes: { sem: string; disc: string; tipo: string; media: string }[] }> = {};
      // First, index roster by name for contact info
      const rosterByName: Record<string, any> = {};
      for (const r of roster) {
        if (r.student_name) rosterByName[r.student_name.toUpperCase().trim()] = r;
      }
      // Parse other_status for student-level issues (we don't have per-student data from outcomes, but we can aggregate by turma)
      // Since we don't have individual student names in outcomes, we'll show roster + turma-level risk
      // Better approach: show all roster students with their status and turma risk
      const turmaRisk: Record<string, { rf: number; rn: number; ra: number; total_enrolled: number; avg: number; n: number }> = {};
      for (const o of outcomes) {
        const k = `${o.semester}|${o.class_label}`;
        if (!turmaRisk[k]) turmaRisk[k] = { rf: 0, rn: 0, ra: 0, total_enrolled: 0, avg: 0, n: 0 };
        turmaRisk[k].rf += o.rf;
        turmaRisk[k].rn += o.rn;
        turmaRisk[k].ra += o.ra;
        turmaRisk[k].total_enrolled += 1;
        if (o.avg_final) { turmaRisk[k].avg += parseFloat(o.avg_final); turmaRisk[k].n++; }
      }
      // Build student list from roster with risk indicators
      const students = roster.map((r: any) => {
        const riskLevel = r.status === 'linked' ? 'baixo' : r.status === 'trancado' ? 'alto' : r.status === 'cancelado' ? 'critico' : 'medio';
        return { ...r, riskLevel };
      }).sort((a: any, b: any) => {
        const order: Record<string, number> = { critico: 0, alto: 1, medio: 2, baixo: 3 };
        return (order[a.riskLevel] ?? 4) - (order[b.riskLevel] ?? 4);
      });
      setAlunosRisco(students);
    }).finally(() => setLoadingAlunos(false));
  }, [viewMode, selectedCourse, institutionId]);

  const d = data;
  const pctDoc = (n: number) => d && d.docentes_total > 0 ? `${Math.round(100 * n / d.docentes_total)}%` : '—';

  return (
    <div className="alumni-360">
      <header className="alumni-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <button onClick={() => setSelectedCourse('')} className="alumni-btn-back">← Todos os cursos</button>
            <h2 style={{ margin: 0 }}>Raio-X · {course?.name}</h2>
            <p className="alumni-subtitle">{course?.modality}{course?.code ? ` · ${course.code}` : ''}</p>
          </div>
          <select value={selectedCourse} onChange={e => setSelectedCourse(e.target.value)} style={{ padding: '.375rem .75rem', border: '1px solid var(--vx-border, #e2e8f0)', borderRadius: 6, fontSize: '.8125rem' }}>
            {courses.map(c => <option key={c.id} value={c.id}>{c.name}{c.code ? ` · ${c.code}` : ''}</option>)}
          </select>
        </div>
      </header>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '0 0 1rem' }}>
        {(['raio-x', 'bi', 'alunos'] as const).map(m => {
          const labels = { 'raio-x': '🔍 Raio-X', bi: '📊 BI Analítico', alunos: '👤 Alunos em Risco' };
          return <button key={m} onClick={() => setViewMode(m)} style={{ padding: '6px 16px', borderRadius: 20, border: viewMode === m ? '2px solid var(--vx-accent, #2563eb)' : '1px solid var(--vx-border, #e2e8f0)', background: viewMode === m ? 'var(--vx-accent, #2563eb)' : 'var(--vx-surface, #fff)', color: viewMode === m ? '#fff' : 'inherit', fontSize: '.8125rem', fontWeight: 600, cursor: 'pointer' }}>{labels[m]}</button>;
        })}
      </div>

      {viewMode === 'raio-x' && <CourseFinancialSummary institutionId={institutionId} courseId={selectedCourse} />}
      {viewMode === 'raio-x' && imported && <RaioXHistoricosImportados summary={imported} onOpenMatrizes={() => nav('matrizes-integralizacao')} />}
      {viewMode === 'bi' && <DireitoBIDashboard audit={audit} institutionId={institutionId} courseId={selectedCourse} courseCode={course?.code ?? ''} vacancies={vagasAutorizadas} />}

      {viewMode === 'alunos' && (
        loadingAlunos ? <p className="alumni-loading">Carregando alunos…</p> : (
          <div style={{ background: 'var(--vx-surface, #fff)', border: '1px solid var(--vx-border, #e2e8f0)', borderRadius: 10, padding: '1rem' }}>
            <strong>👤 Alunos — Risco de Evasão ({alunosRisco.length} registros)</strong>
            <p style={{ fontSize: '.8rem', color: 'var(--vx-muted, #64748b)', margin: '4px 0 12px' }}>Dados do roster com status e contato. Crítico = cancelado; Alto = trancado; Médio = sem vínculo ativo.</p>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              {['critico','alto','medio','baixo'].map(level => {
                const count = alunosRisco.filter(a => a.riskLevel === level).length;
                const colors: Record<string, string> = { critico: '#dc2626', alto: '#f59e0b', medio: '#64748b', baixo: '#16a34a' };
                const labels: Record<string, string> = { critico: 'Crítico', alto: 'Alto', medio: 'Médio', baixo: 'Baixo' };
                return <span key={level} style={{ padding: '4px 12px', borderRadius: 16, background: colors[level] + '18', color: colors[level], fontSize: '.75rem', fontWeight: 700 }}>{labels[level]}: {count}</span>;
              })}
            </div>
            <div style={{ maxHeight: 500, overflowY: 'auto' }}>
              <table style={{ width: '100%', fontSize: '.75rem', borderCollapse: 'collapse' }}>
                <thead><tr style={{ borderBottom: '2px solid var(--vx-border, #e2e8f0)', position: 'sticky', top: 0, background: 'var(--vx-surface, #fff)' }}>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>Nome</th>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>Turma</th>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>Status</th>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>Email</th>
                  <th style={{ textAlign: 'left', padding: '6px 4px' }}>Telefone</th>
                  <th style={{ textAlign: 'center', padding: '6px 4px' }}>Risco</th>
                </tr></thead>
                <tbody>{alunosRisco.map((a, i) => {
                  const rColors: Record<string, string> = { critico: '#dc2626', alto: '#f59e0b', medio: '#64748b', baixo: '#16a34a' };
                  const rLabels: Record<string, string> = { critico: '🔴', alto: '🟡', medio: '⚪', baixo: '🟢' };
                  return <tr key={i} style={{ borderBottom: '1px solid var(--vx-border, #f1f5f9)', background: a.riskLevel === 'critico' ? '#fef2f2' : a.riskLevel === 'alto' ? '#fffbeb' : undefined }}>
                    <td style={{ padding: '4px', fontWeight: 600, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={a.student_name}>{a.student_name}</td>
                    <td style={{ padding: '4px' }}>{a.turma || '—'}</td>
                    <td style={{ padding: '4px' }}><span style={{ padding: '1px 6px', borderRadius: 8, background: rColors[a.riskLevel] + '18', color: rColors[a.riskLevel], fontSize: '.6875rem', fontWeight: 600 }}>{a.status}</span></td>
                    <td style={{ padding: '4px', fontSize: '.6875rem' }}>{a.email || '—'}</td>
                    <td style={{ padding: '4px', fontSize: '.6875rem' }}>{a.telefone || '—'}</td>
                    <td style={{ textAlign: 'center', padding: '4px' }}>{rLabels[a.riskLevel]}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
          </div>
        )
      )}

      {viewMode === 'raio-x' && (loading || !d ? <p className="alumni-loading">Carregando Raio-X…</p> : (<>
        {auditVisivel && <VerifiedIndicators key={auditVisivel.courseId + auditVisivel.date} report={auditVisivel} />}
        <div className="alumni-kpis" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <KPI label="Matriculados" value={matriculados} color="#2563eb" onClick={() => nav('visao')} />
          <KPI label="Vagas" value={vagas} sub={vagas > 0 ? `${Math.round(100 * matriculados / vagas)}% ocupação` : undefined} color="#7c3aed" />
          <KPI label="Docentes" value={d.docentes_total} sub={d.docentes_total > 0 ? `${pctDoc(d.docentes_doutores + d.docentes_mestres)} stricto` : undefined} color="#0891b2" />
          {!auditVisivel && <KPI label="Em risco" value={d.alunos_risco} color="#dc2626" bad={d.alunos_risco > 0} onClick={() => nav('auditoria')} />}
          <KPI label="Egressos" value={d.egressos_total} color="#16a34a" onClick={() => nav('egressos')} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem', marginTop: '1rem' }}>

          <Block title="Corpo Docente" icon="👨‍🏫" onClick={() => nav('geral')}>
            <Row label="Total" value={d.docentes_total} />
            <Row label="Doutores" value={d.docentes_doutores} sub={pctDoc(d.docentes_doutores)} />
            <Row label="Mestres" value={d.docentes_mestres} sub={pctDoc(d.docentes_mestres)} />
            <Row label="Stricto sensu" value={d.docentes_doutores + d.docentes_mestres} sub={pctDoc(d.docentes_doutores + d.docentes_mestres)} good />
            <Divider />
            <Row label="Integral" value={d.docentes_integral} sub={pctDoc(d.docentes_integral)} />
            <Row label="Parcial" value={d.docentes_parcial} sub={pctDoc(d.docentes_parcial)} />
            <Row label="Horistas" value={d.docentes_horista} sub={pctDoc(d.docentes_horista)} bad={d.docentes_horista > d.docentes_integral} />
            {d.docentes_total === 0 && <Empty>Sem dados de docentes.</Empty>}
          </Block>

          <CardIndicadoresExternos institutionId={institutionId} courseId={selectedCourse} />
          {!auditVisivel && <Block title="Risco Acadêmico" icon="⚠" onClick={() => nav('auditoria')}>
            <Row label="Alunos em risco" value={d.alunos_risco} bad={d.alunos_risco > 0} />
            <Row label="Reprovações totais" value={d.reprovacoes_total} />
            <Row label="Por falta" value={d.reprovacoes_falta} bad={d.reprovacoes_falta > d.reprovacoes_nota} />
            <Row label="Por nota" value={d.reprovacoes_nota} />
            {d.alunos_risco === 0 && d.reprovacoes_total === 0 && <Empty>Sem dados de risco.</Empty>}
            <Hint>Reprovação por falta alta pode indicar matrículas fantasma ou desistência silenciosa.</Hint>
          </Block>}

          <Block title="NDE e Colegiado" icon="⚖" onClick={() => nav('governanca')}>
            <Row label="Órgãos ativos" value={d.orgaos_colegiados} />
            <Row label="Última reunião" value={d.ultima_reuniao ? new Date(d.ultima_reuniao).toLocaleDateString('pt-BR') : 'Nunca'} bad={!d.ultima_reuniao} />
            <Row label="Deliberações pendentes" value={d.deliberacoes_pendentes} bad={d.deliberacoes_pendentes > 0} />
            {d.orgaos_colegiados === 0 && <Empty>Nenhum NDE ou colegiado cadastrado.</Empty>}
            <Hint>Avaliador pergunta: "quando foi a última reunião do NDE?"</Hint>
          </Block>

          <Block title="Metas e Indicadores" icon="🎯" onClick={() => nav('metas')}>
            <Row label="Metas do curso" value={d.metas_total} />
            <Row label="Concluídas" value={d.metas_concluidas} good />
            <ProgressBar value={d.metas_total > 0 ? Math.round(100 * d.metas_concluidas / d.metas_total) : 0} label="Progresso" />
            {d.metas_total === 0 && <Empty>Nenhuma meta vinculada.</Empty>}
          </Block>

          <Block title="Plano 5W2H" icon="📋" onClick={() => nav('plano')}>
            <Row label="Ações do curso" value={d.acoes_total} />
            <Row label="Executadas" value={d.acoes_concluidas} good />
            <Row label="Pendentes" value={d.acoes_total - d.acoes_concluidas} bad={d.acoes_total - d.acoes_concluidas > 3} />
            {d.acoes_total === 0 && <Empty>Nenhuma ação vinculada.</Empty>}
          </Block>

          <Block title="Diagnóstico" icon="🔍" onClick={() => nav('diagnostico')}>
            <Row label="Critérios avaliados" value={d.diagnostico_total} />
            <Row label="Nota média" value={d.diagnostico_media !== null ? Number(d.diagnostico_media).toFixed(1) + '/5' : 'N/D'} good={d.diagnostico_media !== null && d.diagnostico_media >= 3.5} bad={d.diagnostico_media !== null && d.diagnostico_media < 3} />
            <Row label="Frágeis (≤2)" value={d.diagnostico_frageis} bad={d.diagnostico_frageis > 0} />
            {d.diagnostico_total === 0 && <Empty>Nenhum critério avaliado.</Empty>}
          </Block>

          <Block title="Evidências Regulatórias" icon="📂" onClick={() => nav('repositorio')}>
            <Row label="Itens" value={d.evidencias_total} />
            <Row label="Validados" value={d.evidencias_validadas} good />
            <Row label="Pendentes" value={d.evidencias_total - d.evidencias_validadas} bad={d.evidencias_total - d.evidencias_validadas > 5} />
            <ProgressBar value={d.evidencias_total > 0 ? Math.round(100 * d.evidencias_validadas / d.evidencias_total) : 0} label="Cobertura" />
            {d.evidencias_total === 0 && <Empty>Nenhuma evidência vinculada.</Empty>}
          </Block>

          <Block title="Extensão 360°" icon="🤝" onClick={() => nav('extensao')}>
            <Row label="Projetos" value={d.extensao_projetos} />
            <Row label="Alunos participantes" value={d.extensao_alunos} />
            {matriculados > 0 && <Row label="% em extensão" value={`${Math.round(100 * d.extensao_alunos / matriculados)}%`} bad={d.extensao_alunos / matriculados < 0.1} />}
            {d.extensao_projetos === 0 && <Empty>Nenhum projeto. Res. 7/2018 exige 10% da carga.</Empty>}
          </Block>

          <Block title="Inclusão e PEI" icon="♿" onClick={() => nav('inclusao')}>
            <Row label="PEIs ativos" value={peiAtivos} />
            {peiAtivos === 0 && <Empty>Nenhum PEI registrado.</Empty>}
          </Block>

          <Block title="Egressos 360°" icon="🎓" onClick={() => nav('egressos')}>
            <Row label="Total de egressos" value={d.egressos_total} />
            <Row label="Com contato válido" value={egressosContato} />
            <Row label="Cobertura" value={d.egressos_total > 0 ? `${Math.round(100 * egressosContato / d.egressos_total)}%` : 'N/D'} />
            {d.egressos_total === 0 && <Empty>Nenhum egresso cadastrado.</Empty>}
          </Block>

          <Block title="CPA — Achados do Curso" icon="📊" onClick={() => nav('cpa-autoavaliacao')}>
            <Row label="Achados" value={d.cpa_achados} />
            <Row label="Fragilidades" value={d.cpa_fragilidades} bad={d.cpa_fragilidades > 0} />
            <Row label="Potencialidades" value={d.cpa_achados - d.cpa_fragilidades} good />
            {d.cpa_achados === 0 && <Empty>Nenhum achado CPA vinculado.</Empty>}
            <Hint>Indicador 3.7: o que dizem deste curso na autoavaliação.</Hint>
          </Block>

          <Block title="TCC e Pesquisa" icon="📝" onClick={() => nav('tcc')}>
            <Row label="Trabalhos ativos" value={tccData.works} />
            <Row label="Depositados" value={tccData.deposited} good />
            <Row label="Com prazo vencido" value={tccData.overdue} bad={tccData.overdue > 0} />
            {tccData.works === 0 && <Empty>Nenhum trabalho cadastrado neste curso.</Empty>}
          </Block>

          <Block title="Atividades Complementares" icon="📜" onClick={() => nav('atividades-complementares')}>
            <Row label="Solicitações" value={acData.submissions} />
            <Row label="Pendentes de análise" value={acData.pending} bad={acData.pending > 3} />
            <Row label="Horas creditadas" value={acData.credited_min > 0 ? `${Math.floor(acData.credited_min / 60)}h` : '0h'} good />
            {acData.submissions === 0 && <Empty>Nenhuma solicitação de AC neste curso.</Empty>}
          </Block>

          <Block title="Estágio Obrigatório" icon="🏢" onClick={() => nav('estagio')}>
            <Row label="Vínculos" value={estagioData.placements} />
            <Row label="Em andamento" value={estagioData.active} />
            <Row label="Concluídos" value={estagioData.completed} good />
            {estagioData.placements === 0 && <Empty>Nenhum estágio registrado neste curso.</Empty>}
          </Block>

          <Block title="Governança do Curso" icon="⚖" onClick={() => nav('governanca')}>
            <Row label="Órgãos ativos" value={govData.bodies} />
            <Row label="Reuniões realizadas" value={govData.meetings} />
            <Row label="Deliberações executadas" value={govData.deliberations} good />
            {govData.bodies === 0 && <Empty>Nenhum órgão colegiado cadastrado.</Empty>}
            <Hint>NDE e Colegiado ativos demonstram gestão participativa (Indicador 1.18/1.19).</Hint>
          </Block>

          <Block title="Horas Consolidadas" icon="⏱">
            <Row label="TCC" value={tccData.works > 0 ? `${tccData.deposited} depositados` : 'N/D'} />
            <Row label="AC" value={acData.submissions > 0 ? `${acData.credited_min > 0 ? Math.floor(acData.credited_min / 60) + 'h' : '0h'} creditadas` : 'N/D'} />
            <Row label="Extensão" value={d.extensao_alunos > 0 ? `${d.extensao_alunos} alunos` : 'N/D'} />
            <Row label="Estágio" value={estagioData.placements > 0 ? `${estagioData.completed} concluídos` : 'N/D'} />
            <Hint>FK cruzada impede dupla contagem entre TCC e extensão. Estágio, AC e TCC possuem livros razão separados com controle de origem.</Hint>
          </Block>

          <Block title="Saúde Acadêmica do Curso" icon="🩺">
            {tccData.overdue > 0 && <Row label="⚠ TCC atrasados" value={tccData.overdue} bad />}
            {acData.pending > 3 && <Row label="⚠ AC pendentes (>3)" value={acData.pending} bad />}
            {d.cpa_fragilidades > 0 && <Row label="⚠ Fragilidades CPA" value={d.cpa_fragilidades} bad />}
            {d.extensao_projetos === 0 && <Row label="⚠ Sem extensão" value="Pendente" bad />}
            {d.egressos_total === 0 && <Row label="⚠ Sem egressos" value="Pendente" bad />}
            {tccData.overdue === 0 && acData.pending <= 3 && d.cpa_fragilidades === 0 && d.extensao_projetos > 0 && d.egressos_total > 0 && <Row label="✓ Sem alertas" value="OK" good />}
            <Hint>Visão cruzada de pendências entre todos os módulos acadêmicos deste curso.</Hint>
          </Block>

          <Block title="Risco de Evasão · Módulos" icon="🚨">
            <Row label="Alunos sem AC" value={acData.submissions === 0 ? 'Nenhuma submissão' : `${acData.pending} pendentes`} bad={acData.submissions === 0} />
            <Row label="TCC atrasados" value={tccData.overdue} bad={tccData.overdue > 0} />
            <Row label="Sem estágio vinculado" value={estagioData.placements === 0 ? 'Nenhum' : `${estagioData.placements - estagioData.completed} em andamento`} bad={estagioData.placements === 0} />
            <Row label="F&O vinculados" value={faoLinked > 0 ? `${faoLinked} alunos` : 'Não integrado'} good={faoLinked > 0} />
            <Hint>Cruzamento TCC + AC + Estágio + F&O: aluno com pendências em múltiplos módulos é candidato a evasão. Alunos linkados ao Fato & Ordem têm desempenho escolar monitorado.</Hint>
          </Block>

          {/* BI: Evolução de Matrículas e Evasão */}
          {evolucao.length > 0 && <Block title="Evolução de Matrículas" icon="📈">
            <table style={{ width: '100%', fontSize: '.75rem', borderCollapse: 'collapse' }}>
              <thead><tr style={{ borderBottom: '1px solid var(--vx-border, #e2e8f0)' }}>
                <th style={{ textAlign: 'left', padding: '4px 2px' }}>Sem.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Mat.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Tranc.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Cancel.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Evasão</th>
              </tr></thead>
              <tbody>{evolucao.map((e: any, i: number) => {
                const m = e.matriculados || e.total_matriculados || 0;
                const t = e.trancados || e.trancado || 0;
                const c = e.cancelados || e.cancelado || 0;
                const tr = e.transferidos || e.transferido || 0;
                const total = e.total || e.total_vinculos || (m + t + c + tr);
                const evasao = total > 0 ? Math.round(100 * (t + c + tr) / total) : 0;
                return <tr key={i} style={{ borderBottom: '1px solid var(--vx-border, #f1f5f9)' }}>
                  <td style={{ padding: '3px 2px', fontWeight: 600 }}>{e.semestre || ''}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: '#2563eb' }}>{m}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: t > 20 ? '#dc2626' : '#64748b' }}>{t}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: c > 10 ? '#dc2626' : '#64748b' }}>{c}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', fontWeight: 700, color: evasao > 30 ? '#dc2626' : evasao > 15 ? '#f59e0b' : '#16a34a' }}>{evasao}%</td>
                </tr>;
              })}</tbody>
            </table>
            <Hint>Evasão = (trancados + cancelados + transferidos) / total. Acima de 30% é crítico.</Hint>
          </Block>}

          {/* BI: Ensalamento — turmas por semestre */}
          {ensalamento.length > 0 && <Block title="Ensalamento e Turmas" icon="🏫">
            {(() => {
              const bySem: Record<string, { turmas: string[]; total: number }> = {};
              for (const e of ensalamento) {
                if (!bySem[e.semestre]) bySem[e.semestre] = { turmas: [], total: 0 };
                bySem[e.semestre].turmas.push(`${e.turma}(${e.matriculados})`);
                bySem[e.semestre].total += e.matriculados;
              }
              const sems = Object.entries(bySem).sort(([a], [b]) => a.localeCompare(b));
              return <table style={{ width: '100%', fontSize: '.75rem', borderCollapse: 'collapse' }}>
                <thead><tr style={{ borderBottom: '1px solid var(--vx-border, #e2e8f0)' }}>
                  <th style={{ textAlign: 'left', padding: '4px 2px' }}>Sem.</th>
                  <th style={{ textAlign: 'right', padding: '4px 2px' }}>Turmas</th>
                  <th style={{ textAlign: 'right', padding: '4px 2px' }}>Alunos</th>
                  <th style={{ textAlign: 'left', padding: '4px 6px' }}>Composição</th>
                </tr></thead>
                <tbody>{sems.map(([sem, d]) => <tr key={sem} style={{ borderBottom: '1px solid var(--vx-border, #f1f5f9)' }}>
                  <td style={{ padding: '3px 2px', fontWeight: 600 }}>{sem}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px' }}>{d.turmas.length}</td>
                  <td style={{ textAlign: 'right', padding: '3px 2px', color: '#2563eb', fontWeight: 600 }}>{d.total}</td>
                  <td style={{ padding: '3px 6px', color: '#64748b', fontSize: '.6875rem' }}>{d.turmas.join(', ')}</td>
                </tr>)}</tbody>
              </table>;
            })()}
            <Row label="Vagas autorizadas/semestre" value={vagasAutorizadas > 0 ? `${vagasAutorizadas} (${vagasAutorizadas * 2}/ano)` : 'N/D'} />
            <Hint>Turmas e matrículas registradas para o curso em cada semestre.</Hint>
          </Block>}

          {/* BI: Top Reprovadores */}
          {topReprovadores.length > 0 && <Block title="Professores × Reprovação (desde 2023)" icon="🔴">
            {audit && <Hint>O ranking exclui {audit.semester} até a conferência dos docentes por oferta.</Hint>}
            <table style={{ width: '100%', fontSize: '.7rem', borderCollapse: 'collapse' }}>
              <thead><tr style={{ borderBottom: '1px solid var(--vx-border, #e2e8f0)' }}>
                <th style={{ textAlign: 'left', padding: '4px 2px' }}>Professor</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Alunos</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Reprov.</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>%</th>
                <th style={{ textAlign: 'right', padding: '4px 2px' }}>Média</th>
              </tr></thead>
              <tbody>{topReprovadores.map((p, i) => <tr key={i} style={{ borderBottom: '1px solid var(--vx-border, #f1f5f9)' }}>
                <td style={{ padding: '3px 2px', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.nome}>{p.nome.split(' ').slice(0, 2).join(' ')}</td>
                <td style={{ textAlign: 'right', padding: '3px 2px' }}>{p.alunos}</td>
                <td style={{ textAlign: 'right', padding: '3px 2px', color: p.total > 20 ? '#dc2626' : '#64748b', fontWeight: 600 }}>{p.total}</td>
                <td style={{ textAlign: 'right', padding: '3px 2px', fontWeight: 700, color: p.pct > 20 ? '#dc2626' : p.pct > 10 ? '#f59e0b' : '#16a34a' }}>{p.pct}%</td>
                <td style={{ textAlign: 'right', padding: '3px 2px' }}>{p.media ?? '—'}</td>
              </tr>)}</tbody>
            </table>
            <div style={{ marginTop: 6, display: 'flex', gap: 8, fontSize: '.6875rem', color: 'var(--vx-muted, #64748b)' }}>
              <span>🟢 &lt;10%</span><span>🟡 10-20%</span><span>🔴 &gt;20%</span>
            </div>
            <Hint>Reprovação por falta (RF) sinaliza desistência silenciosa. Cruzar com evasão por período.</Hint>
          </Block>}

          <Block title="Vagas e Viabilidade" icon="📉" onClick={() => nav('resultado-curso')}>
            <Row label="Vagas autorizadas" value={vagas} />
            <Row label="Matriculados" value={matriculados} />
            <Row label="Ocupação" value={vagas > 0 ? `${Math.round(100 * matriculados / vagas)}%` : 'N/D'} bad={vagas > 0 && matriculados / vagas < 0.5} />
            <Row label="Vagas ociosas" value={Math.max(0, vagas - matriculados)} bad={vagas > 0 && matriculados / vagas < 0.5} />
            {vagas === 0 && <Empty>Sem dados de vagas.</Empty>}
            <Hint>Ocupação abaixo de 50% compromete viabilidade financeira.</Hint>
          </Block>

        </div>

        <div className="alumni-info-box" style={{ marginTop: '1.5rem' }}>
          <strong>Raio-X do Curso:</strong> Cada bloco puxa os dados do curso naquele módulo. Clique em <em>"Abrir aba →"</em> para destrinchar. Ideal para reuniões de NDE, colegiado ou preparação para avaliação in loco.
        </div>
      </>))}
    </div>
  );
}

function KPI({ label, value, sub, color, bad, onClick }: { label: string; value: number; sub?: string; color: string; bad?: boolean; onClick?: () => void }) {
  return (<div className="alumni-kpi" style={{ borderLeftColor: bad ? '#dc2626' : color, cursor: onClick ? 'pointer' : undefined }} onClick={onClick}>
    <span className="alumni-kpi-value" style={bad ? { color: '#dc2626' } : undefined}>{value.toLocaleString('pt-BR')}</span>
    {sub && <span className="alumni-kpi-pct">{sub}</span>}
    <span className="alumni-kpi-label">{label}</span>
  </div>);
}
function Block({ title, icon, onClick, children }: { title: string; icon: string; onClick?: () => void; children: React.ReactNode }) {
  return (<div style={{ background: 'var(--vx-surface, #fff)', border: '1px solid var(--vx-border, #e2e8f0)', borderRadius: 10, padding: '1rem' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.75rem' }}>
      <strong style={{ fontSize: '.9375rem' }}>{icon} {title}</strong>
      {onClick && <button onClick={onClick} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--vx-accent, #2563eb)', fontSize: '.75rem', fontWeight: 600 }}>Abrir aba →</button>}
    </div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>{children}</div>
  </div>);
}
function Row({ label, value, sub, good, bad }: { label: string; value: string | number; sub?: string; good?: boolean; bad?: boolean }) {
  return (<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '.8125rem', padding: '2px 0' }}>
    <span style={{ color: 'var(--vx-muted, #64748b)' }}>{label}</span>
    <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {sub && <span style={{ fontSize: '.6875rem', color: 'var(--vx-muted, #94a3b8)' }}>{sub}</span>}
      <strong style={{ color: bad ? '#dc2626' : good ? '#16a34a' : 'var(--vx-text, #1e293b)' }}>{typeof value === 'number' ? value.toLocaleString('pt-BR') : value}</strong>
    </span>
  </div>);
}
function ProgressBar({ label, value }: { label: string; value: number }) {
  const color = value >= 70 ? '#16a34a' : value >= 40 ? '#d97706' : '#dc2626';
  return (<div style={{ padding: '4px 0' }}><div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.75rem', marginBottom: 2 }}><span style={{ color: 'var(--vx-muted, #64748b)' }}>{label}</span><span>{value}%</span></div><div style={{ height: 6, background: 'var(--vx-border, #e2e8f0)', borderRadius: 3 }}><div style={{ width: `${Math.min(value, 100)}%`, height: 6, borderRadius: 3, background: color }} /></div></div>);
}
function Divider() { return <div style={{ borderTop: '1px solid var(--vx-border-light, #f1f5f9)', margin: '4px 0' }} />; }
function Empty({ children }: { children: React.ReactNode }) { return <p style={{ fontSize: '.75rem', color: 'var(--vx-muted, #94a3b8)', margin: '4px 0 0', fontStyle: 'italic' }}>{children}</p>; }
function Hint({ children }: { children: React.ReactNode }) { return <p style={{ fontSize: '.6875rem', color: 'var(--vx-warning, #d97706)', margin: '6px 0 0' }}>💡 {children}</p>; }


type FinanceSnapshot = { report_at:string; due_from:string; due_to:string; students:number; installments:number; gross:number; discounted:number; one:number; two:number; three_plus:number };
function CourseFinancialSummary({institutionId,courseId}:{institutionId:string;courseId:string}) {
  const [rows,setRows]=useState<FinanceSnapshot[]|null>(null);
  const [state,setState]=useState<'loading'|'ready'|'denied'|'error'>('loading');
  useEffect(()=>{
    let active=true;
    setRows(null);setState('loading');
    Promise.resolve(supabase.rpc('vertice_finance_course_summary',{p_institution:institutionId,p_course:courseId})).then(({data,error})=>{
      if(!active)return;
      if(error){setState('error');return;}
      if(data===null){setState('denied');return;}
      if(!Array.isArray(data)){setState('error');return;}
      setRows(data as FinanceSnapshot[]);setState('ready');
    }).catch(()=>{if(active)setState('error');});
    return ()=>{active=false;};
  },[institutionId,courseId]);
  if(state==='denied')return null;
  const money=(n:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n);
  const date=(s:string)=>s.slice(0,10).split('-').reverse().join('/');
  const reportDate=(s:string)=>new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeZone:'America/Araguaina'}).format(new Date(s));
  const latest=rows?.[0];
  return <section className="alumni-finding-card" style={{margin:'1rem 0',padding:'1rem'}} aria-label="Raio X Financeiro">
    <h3>Raio X Financeiro</h3>
    {state==='loading'&&<p>Consultando dados financeiros…</p>}
    {state==='error'&&<p role="status">Dados financeiros indisponíveis. Verifique sua sessão e tente novamente.</p>}
    {state==='ready'&&!latest&&<p>Nenhum relatório financeiro publicado para este curso.</p>}
    {latest&&<>
      <p>Relatório de {reportDate(latest.report_at)} · vencimentos de {date(latest.due_from)} a {date(latest.due_to)}</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:12}}>
        {[['Estudantes no relatório',latest.students],['Parcelas',latest.installments],['Dívida bruta',money(latest.gross)],['Sem encargos e com descontos',money(latest.discounted)],['Uma parcela',latest.one],['Duas parcelas',latest.two],['Três ou mais parcelas',latest.three_plus]].map(([label,value])=><div key={label} style={{border:'1px solid var(--vx-border,#e2e8f0)',borderRadius:8,padding:12}}><small>{label}</small><div style={{fontWeight:700,fontSize:'1.15rem'}}>{value}</div></div>)}
      </div>
      <p style={{fontSize:'.8rem'}}>O relatório não comprova evasão, nem representa a taxa de inadimplência sem uma base de vínculos ativos validada.</p>
      <details><summary>Histórico de relatórios</summary><div style={{overflowX:'auto'}}><table><thead><tr><th>Emissão</th><th>Vencimentos</th><th>Estudantes</th><th>Dívida bruta</th><th>Com descontos</th></tr></thead><tbody>{rows?.map((r,i)=><tr key={i}><td>{reportDate(r.report_at)}</td><td>{date(r.due_from)} – {date(r.due_to)}</td><td>{r.students}</td><td>{money(r.gross)}</td><td>{money(r.discounted)}</td></tr>)}</tbody></table></div></details>
    </>}
  </section>;
}
