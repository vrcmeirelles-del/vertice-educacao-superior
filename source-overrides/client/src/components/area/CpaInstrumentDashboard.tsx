import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchCampaigns, type CpaCampaign } from '../../lib/cpa';
import { CPA_PARTICIPATION_TARGET, participationMetrics, summarizeQuestions, type SafeCpaQuestion } from '../../lib/cpa-bi-model';

type CourseRow = { course_label: string; eligible: number; completed: number | null; participating: number | null; teacher_submissions: number | null };
type Participation = { campaign_id: string; as_of: string; eligible: number | null; roster_status: string; completed: number | null; participating: number | null; submissions: number; teacher_targets: number; courses: CourseRow[]; daily: { day: string; submissions: number | null }[] };
type Results = { total_responses: number; suppressed_items: number; questions: SafeCpaQuestion[] };
type Entry = { campaign: CpaCampaign; participation: Participation | null; results: Results | null; participationError: boolean; resultError: boolean };
const audiences: Record<string,string> = { estudante:'Discentes', docente:'Docentes', tecnico:'Técnico-administrativos', sociedade:'Sociedade civil', egresso:'Egressos', gestao:'Gestão' };
const fmt = (n: number | null | undefined) => n == null ? 'N/D' : Number(n).toLocaleString('pt-BR');
const pct = (n: number | null | undefined) => n == null ? 'N/D' : fmt(n)+'%';
const status = (s: string) => ({ ativa:'Ativa', encerrada:'Encerrada', rascunho:'Não liberada' } as Record<string,string>)[s] || s;
const title = (c: CpaCampaign) => c.title;
const metrics = (p: Participation | null) => p ? participationMetrics(p) : null;
async function fetchEntry(campaign: CpaCampaign): Promise<Entry> {
  const [p,r] = await Promise.allSettled([
    supabase.rpc('vertice_cpa_bi_participation',{p_campaign:campaign.id}),
    // Não consultar respostas de instrumentos em rascunho.
    campaign.status === 'rascunho' ? Promise.resolve(null) : supabase.rpc('vertice_cpa_campaign_results',{p_campaign_id:campaign.id}),
  ]);
  const pd = p.status === 'fulfilled' && !p.value.error ? p.value.data : null;
  const rd = r.status === 'fulfilled' && r.value && !r.value.error ? r.value.data : null;
  const participation = pd && !pd.error && pd.campaign_id === campaign.id && Array.isArray(pd.courses) && Array.isArray(pd.daily) ? pd as Participation : null;
  // Aceitar somente contrato que implementa supressão. Nunca renderizar comentários brutos.
  const results = rd && !rd.error && rd.campaign_id === campaign.id && typeof rd.suppressed_items === 'number' && Array.isArray(rd.questions)
    ? {total_responses:rd.total_responses,suppressed_items:rd.suppressed_items,questions:rd.questions.map((q: SafeCpaQuestion) => ({
      question_type:q.question_type,suppressed:q.suppressed,valid_count:q.valid_count,top2_count:q.top2_count,bottom2_count:q.bottom2_count,
      na_count:q.na_count,dk_count:q.dk_count,stable_code:q.stable_code,question_text:q.question_text,favorability_pct:q.favorability_pct,
    }))} : null;
  return {campaign,participation,results,participationError:!participation,resultError:campaign.status !== 'rascunho' && !results};
}

type AcRow={full_name:string;enrollment:string;course_label:string;hours:number;completed_at:string;declaration_id:string};
function UnitopAcConcluintes(){
  const [rows,setRows]=useState<AcRow[]|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  async function load(){
    setBusy(true);setNotice('');setRows(null);
    try {
      const {data,error}=await supabase.rpc('vertice_cpa_unitop_ac_list');
      if(error || !Array.isArray(data)) throw new Error('unavailable');
      setRows(data as AcRow[]);
    }catch{setNotice('Relação indisponível. Confira o vínculo de coordenação e a autenticação multifator.');}
    finally{setBusy(false);}
  }
  const csvCell=(value:unknown)=> {
    const s=String(value??'');
    return '"'+(/^[=+@\-\t\r]/.test(s)?"'"+s:s).replace(/"/g,'""')+'"';
  };
  function download(course:string){
    const selected=(rows||[]).filter(r=>r.course_label===course);
    const csv=['Nome;Matrícula;Curso;Horas;Conclusão;Declaração',...selected.map(r=>[r.full_name,r.enrollment,r.course_label,r.hours,new Date(r.completed_at).toLocaleString('pt-BR',{timeZone:'America/Araguaina'}),r.declaration_id].map(csvCell).join(';'))].join('\r\n');
    const url=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='CPA_UNITOP_2026-2_concluintes.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section style={{margin:'16px 0',padding:16,border:'1px solid #a7c8ae',borderRadius:8}} aria-label="Atividades complementares CPA UNITOP">
    <h4 style={{margin:'0 0 8px'}}>CPA UNITOP — concluintes para lançamento de 3 horas</h4>
    <p className="alumni-hint">A relação é restrita aos cursos com vínculo de coordenação ativo e MFA. Não contém respostas ou e-mails dos estudantes.</p>
    <button className="alumni-btn-small" disabled={busy} onClick={()=>void load()}>{busy?'Consultando…':'Consultar concluintes'}</button>
    {notice&&<p role="alert">{notice}</p>}
    {rows && (rows.length===0?<p>Sem concluintes disponíveis para seus cursos.</p>:<>
      {[...new Set(rows.map(r=>r.course_label))].map(course=><div key={course} style={{marginTop:12}}>
        <strong>{course} — {rows.filter(r=>r.course_label===course).length} concluintes</strong>{' '}
        <button className="alumni-btn-small" onClick={()=>download(course)}>Exportar CSV deste curso</button>
        <div className="alumni-table-wrapper"><table className="alumni-table"><thead><tr><th>Nome</th><th>Matrícula</th><th>Horas</th></tr></thead><tbody>{rows.filter(r=>r.course_label===course).map(r=><tr key={r.declaration_id}><td>{r.full_name}</td><td>{r.enrollment}</td><td>{r.hours}</td></tr>)}</tbody></table></div>
      </div>)}
    </>)}
  </section>;
}

export default function CpaInstrumentDashboard({institutionId,onInspect,selectedCampaignId}: {
  institutionId:string; onInspect:(id:string)=>void; selectedCampaignId?:string;
}) {
  const [entries,setEntries] = useState<Entry[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [refresh,setRefresh] = useState(0);
  const [updated,setUpdated] = useState('');
  const [audience,setAudience] = useState('all');
  const [stage,setStage] = useState('current');
  const [query,setQuery] = useState('');
  const [courseCampaign,setCourseCampaign] = useState('');
  const [courseSort,setCourseSort] = useState('gap');
  useEffect(() => {
    let alive = true;
    setEntries([]); setLoading(true); setError(''); setUpdated('');
    void (async () => {
      try {
        const campaigns = (await fetchCampaigns(institutionId)).filter(c=>['ativa','encerrada','rascunho'].includes(c.status));
        const ordered = [...campaigns].sort((a,b)=>a.target_audience.localeCompare(b.target_audience)||a.title.localeCompare(b.title,'pt-BR'));
        const list: Entry[] = [];
        // Limitar o fan-out, inclusive em IES com muitos ciclos históricos.
        for(let i=0;i<ordered.length;i+=4) {
          if(!alive)return;
          list.push(...await Promise.all(ordered.slice(i,i+4).map(fetchEntry)));
        }
        if(alive){setEntries(list);setUpdated(new Date().toISOString());}
      } catch {
        if(alive)setError('Não foi possível listar instrumentos desta instituição.');
      } finally {if(alive)setLoading(false);}
    })();
    return ()=>{alive=false;};
  },[institutionId,refresh]);
  const filtered = useMemo(()=>entries.filter(e=>(audience==='all'||e.campaign.target_audience===audience)
    && (stage==='all'||(stage==='current'?e.campaign.status!=='encerrada':e.campaign.status==='encerrada'))
    && (!query.trim()||e.campaign.title.toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR').trim()))),[entries,audience,stage,query]);
  const student = filtered.filter(e=>e.campaign.target_audience==='estudante' && e.campaign.status!=='rascunho');
  const chosen = student.find(e=>e.campaign.id===courseCampaign) || student.find(e=>e.campaign.id===selectedCampaignId) || student[0];
  const courses = [...(chosen?.participation?.courses || [])].sort((a,b)=>{
    const ma=participationMetrics(a), mb=participationMetrics(b);
    if(!ma||!mb)return ma?-1:mb?1:a.course_label.localeCompare(b.course_label,'pt-BR');
    return (courseSort==='gap'?mb.targetGap-ma.targetGap:courseSort==='pending'?mb.pending-ma.pending:ma.pct-mb.pct) || a.course_label.localeCompare(b.course_label,'pt-BR');
  });
  const shownAudiences = Object.keys(audiences).filter(k=>entries.some(e=>e.campaign.target_audience===k));
  return <section style={{margin:'16px 0 24px',padding:16,border:'1px solid #cbd5e1',borderRadius:12}} aria-label="BI da CPA por público e instrumento">
    <div className="alumni-section-header" style={{flexWrap:'wrap',gap:8}}>
      <div><h3 style={{margin:0}}>BI da CPA — Públicos e instrumentos</h3><p className="alumni-hint">Dados de produção consultados sob demanda. Meta gerencial de adesão: {CPA_PARTICIPATION_TARGET}%.</p></div>
      <button className="alumni-btn-small" disabled={loading} onClick={()=>setRefresh(x=>x+1)}>Atualizar indicadores</button>
    </div>
    {institutionId==='1f5fd5b4-93c6-4626-834d-136884915587' && <UnitopAcConcluintes/>}
    <div style={{display:'flex',flexWrap:'wrap',gap:12,marginBottom:12}}>
      <label>Público <select value={audience} onChange={e=>setAudience(e.target.value)}><option value="all">Todos</option>{shownAudiences.map(k=><option key={k} value={k}>{audiences[k]}</option>)}</select></label>
      <label>Situação <select value={stage} onChange={e=>setStage(e.target.value)}><option value="current">Ativas e não liberadas</option><option value="closed">Encerradas</option><option value="all">Todas</option></select></label>
      <label>Buscar instrumento <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Título da campanha"/></label>
    </div>
    {loading?<p role="status">Consultando os indicadores agregados…</p>:error?<p role="alert">{error}</p>:<>
      {updated&&<p className="alumni-hint">Consulta concluída em {new Date(updated).toLocaleString('pt-BR')}.</p>}
      {!filtered.length&&<p>Nenhum instrumento corresponde aos filtros.</p>}
      {shownAudiences.filter(k=>filtered.some(e=>e.campaign.target_audience===k)).map(k=><div key={k} style={{marginBottom:20}}>
        <h4 style={{margin:'8px 0'}}>{audiences[k]}</h4>
        <div className="alumni-table-wrapper"><table className="alumni-table">
          <thead><tr><th>Instrumento / situação</th><th>Elegíveis</th><th>Participantes com resposta</th><th>Concluíram</th><th>Adesão / faltam para meta</th><th>Formulários concluídos</th><th>Favorabilidade</th><th>Criticidade</th><th>Acessibilidade</th><th>Itens com amostra</th><th>Detalhes</th></tr></thead>
          <tbody>{filtered.filter(e=>e.campaign.target_audience===k).map(e=>{
            const p=e.participation, m=metrics(p), s=e.results?summarizeQuestions(e.results.questions):null;
            const draft=e.campaign.status==='rascunho';
            return <tr key={e.campaign.id}>
              <td><strong>{title(e.campaign)}</strong><div className="alumni-hint">{status(e.campaign.status)}{p?.teacher_targets?' · Avaliação por vínculo':''}</div>
                {e.participationError&&<div role="status" className="alumni-hint">Participação indisponível; requer RPC homologada.</div>}
                {p?.roster_status==='inconsistent'&&<div className="alumni-hint">Base de elegibilidade divergente.</div>}
                {p?.roster_status==='unavailable'&&!draft&&<div className="alumni-hint">Sem base fechada de elegíveis.</div>}
              </td><td>{draft?'—':fmt(p?.eligible)}</td><td>{draft?'—':fmt(p?.participating)}</td><td>{draft?'—':fmt(p?.completed)}</td>
              <td>{draft?'—':m?<><strong style={{color:m.attained?'#15803d':'#b45309'}}>{pct(m.pct)}</strong><div className="alumni-hint">{m.attained?'Meta atingida':fmt(m.targetGap)+' para a meta'}</div></>:'N/D'}</td>
              <td>{draft?'—':fmt(p?.submissions??e.results?.total_responses)}</td>
              <td>{draft?'—':pct(s?.favorable)}</td><td>{draft?'—':pct(s?.critical)}</td><td>{draft?'—':pct(s?.accessibility)}</td>
              <td>{draft?'—':s?fmt(s.visible)+'/'+fmt(s.total):'N/D'}</td>
              <td>{draft?'—':<button className="alumni-btn-small" onClick={()=>onInspect(e.campaign.id)}>Analisar</button>}</td>
            </tr>;
          })}</tbody>
        </table></div>
      </div>)}
      <p className="alumni-hint">Cada instrumento tem base própria. Não somamos participantes entre questionários. Formulários concluídos são registros, não necessariamente pessoas; na avaliação da docência um aluno pode enviar vários registros e só conclui após avaliar toda a turma.</p>
      {chosen&&<div style={{margin:'18px 0'}}>
        <h4>Mobilização das coordenações por curso</h4>
        <div style={{display:'flex',flexWrap:'wrap',gap:10,marginBottom:10}}>
          <label>Instrumento discente <select value={chosen.campaign.id} onChange={e=>setCourseCampaign(e.target.value)}>{student.map(e=><option key={e.campaign.id} value={e.campaign.id}>{title(e.campaign)}</option>)}</select></label>
          <label>Ordenar <select value={courseSort} onChange={e=>setCourseSort(e.target.value)}><option value="gap">Mais alunos para alcançar a meta</option><option value="pct">Menor adesão</option><option value="pending">Mais faltantes</option></select></label>
        </div>
        {!chosen.participation?<p>Participação por curso indisponível nesta consulta.</p>: !courses.length?<p>Não há base aprovada por curso.</p>:<div className="alumni-table-wrapper"><table className="alumni-table">
          <thead><tr><th>Curso</th><th>Elegíveis</th><th>Com resposta</th><th>Concluíram</th><th>Faltam</th><th>Adesão</th><th>Para meta de 80%</th>{chosen.participation.teacher_targets>0&&<th>Avaliações de docentes realizadas</th>}</tr></thead>
          <tbody>{courses.map(r=>{const m=participationMetrics(r);return <tr key={r.course_label}><td><strong>{r.course_label}</strong></td><td>{fmt(r.eligible)}</td><td>{fmt(r.participating)}</td><td>{fmt(r.completed)}</td><td>{fmt(m?.pending)}</td><td>{pct(m?.pct)}</td><td>{m?fmt(m.targetGap):'N/D'}</td>{chosen.participation!.teacher_targets>0&&<td>{fmt(r.teacher_submissions)}</td>}</tr>})}</tbody>
        </table></div>}
        <p className="alumni-hint">Cursos de menos de cinco elegíveis são agrupados; resultados de grupo ainda pequeno são suprimidos.</p>
      </div>}
      {selectedCampaignId&&(()=>{const e=entries.find(x=>x.campaign.id===selectedCampaignId);if(!e)return null;const p=e.participation;const s=e.results?summarizeQuestions(e.results.questions):null;return <div style={{marginTop:18}}>
        <h4>Diagnóstico e evolução — {title(e.campaign)}</h4>
        {p?.teacher_targets? <p><strong>{fmt(p.teacher_targets)}</strong> vínculos docente-disciplina cadastrados (não são alunos elegíveis).</p>:null}
        {e.resultError?<p>Resultados agregados indisponíveis.</p>:s&&!s.visible?<p>Amostra insuficiente para emitir diagnóstico dos itens.</p>:s?<><p>{fmt(s.visible)} de {fmt(s.total)} itens com amostra; {fmt(s.valid)} respostas válidas a itens.</p>
        <h5>Itens com menor favorabilidade (entre os itens divulgáveis)</h5><ul>{s.weakest.map(q=><li key={q.stable_code||q.question_text}>{q.question_text}: {pct(100*Number(q.top2_count)/Number(q.valid_count))} ({fmt(q.valid_count)} respostas válidas)</li>)}</ul></>:null}
        {p?.daily.length ? <><h5>Formulários concluídos por dia (UTC)</h5><div className="alumni-table-wrapper"><table className="alumni-table"><thead><tr><th>Data UTC</th><th>Concluídos</th></tr></thead><tbody>{p.daily.map(d=><tr key={d.day}><td>{d.day}</td><td>{d.submissions==null?'Amostra insuficiente':fmt(d.submissions)}</td></tr>)}</tbody></table></div></>:<p className="alumni-hint">Sem série diária disponível.</p>}
      </div>})()}
      <p className="alumni-hint">Favorabilidade = duas categorias superiores; criticidade = duas inferiores. NS/NA não entram no denominador. Somente itens com cinco ou mais respostas válidas integram o diagnóstico; médias de escalas diferentes não são combinadas. Comentários abertos não são exibidos.</p>
    </>}
  </section>;
}
