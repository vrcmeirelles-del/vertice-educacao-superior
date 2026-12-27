import {useEffect,useState,type FormEvent} from 'react';
import {pdi} from './scientific-pdi-api';
import {PDI_RULES,nextStage,stageCounts,type PdiInput,type PdiProject,type Module,type Stage} from './scientific-pdi-rules';
import type {Evidence} from './scientific-observatory-rules';
const box={border:'1px solid #DCE7F4',borderRadius:12,padding:16,marginBottom:12,background:'#fff'};
const label={display:'grid',gap:5,fontWeight:600,fontSize:13} as const;
const input={width:'100%',minWidth:0,padding:9,border:'1px solid #bdcfe3',borderRadius:7,background:'#fff',color:'#17324e'};
const button={padding:'9px 14px',borderRadius:7,border:'1px solid #164B92',color:'#164B92',background:'#fff',fontWeight:700,cursor:'pointer'};
const fields=[['problem','Problema educacional'],['hypothesis','Hipótese e solução proposta'],['protocol','Protocolo experimental e amostra'],['success_criteria','Indicadores e critérios de sucesso'],['ethics_plan','Plano de ética, autorização institucional e proteção de dados']] as const;
const initial=():PdiInput=>({evidence_id:'',title:'',target_module:'avalia',problem:'',hypothesis:'',protocol:'',success_criteria:'',ethics_plan:'',due_date:''});
const instructions:Partial<Record<Stage,string>>={4:'Descreva o protótipo e vincule uma issue ou PR.',5:'Registre método, amostra, resultado (inclusive negativo), limitações e link do teste.',6:'Revisor independente: justifique a decisão em relação aos critérios de sucesso e às limitações.',7:'Documente a incorporação efetivamente verificada, versão e PR correspondente.'};
function ProjectCard({project,advance,busy}:{project:PdiProject;advance:(id:string,stage:Stage,detail:string,artifact_url:string)=>Promise<void>;busy:boolean}){
 const [detail,setDetail]=useState(''),[link,setLink]=useState('');const next=nextStage(project.stage);
 return <article style={box}>
  <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><strong>{project.title}</strong><span style={{fontWeight:700,color:'#164B92'}}>{project.stage}/7 · {PDI_RULES.stages[project.stage]}</span></div>
  <p style={{fontSize:13}}>{project.course_name?project.course_name+' · ':''}{PDI_RULES.modules[project.target_module]}{project.due_date?' · Prazo '+project.due_date:''}</p>
  <a href={project.source_url} rel="noopener noreferrer" target="_blank">{project.evidence_title}</a>
  {project.validation_summary&&<p><strong>Validação documentada:</strong> {project.validation_summary}</p>}
  {project.events&&<details open><summary>Protocolo e histórico ({project.events.length})</summary>
   <dl>{fields.map(([key,title])=><div key={key}><dt style={{fontWeight:700}}>{title}</dt><dd style={{marginLeft:0,whiteSpace:'pre-wrap'}}>{project[key]}</dd></div>)}</dl>
   <ol>{project.events.map(ev=><li key={ev.id} style={{marginBottom:10}}><strong>{PDI_RULES.stages[ev.stage]}</strong> — {ev.detail}{ev.artifact_url&&<> · <a href={ev.artifact_url} target="_blank" rel="noopener noreferrer">Registro</a></>}</li>)}</ol>
  </details>}
  {project.canAdvance&&next&&<form onSubmit={async(e)=>{e.preventDefault();await advance(project.id,next,detail,link);}} style={{display:'grid',gap:8,marginTop:12}}>
   <strong>Próxima etapa: {PDI_RULES.stages[next]}</strong><p style={{fontSize:13}}>{instructions[next]}</p>
   <label style={label}>Resultado ou decisão<textarea style={input} required minLength={10} maxLength={4000} rows={3} value={detail} onChange={e=>setDetail(e.target.value)}/></label>
   <label style={label}>Referência documental<input style={input} type="url" pattern="https://.+" required={next===4||next===5||next===7} value={link} onChange={e=>setLink(e.target.value)}/></label>
   <button style={button} type="submit" disabled={busy}>Registrar etapa</button>
  </form>}
 </article>;
}
export default function ScientificPdiPanel({institutionId,courseId,evidence,readOnly=false}:{institutionId:string;courseId:string|null;evidence:Evidence[];readOnly?:boolean}){
 const [items,setItems]=useState<PdiProject[]|null>(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0),[show,setShow]=useState(false),[form,setForm]=useState<PdiInput>(initial),[filter,setFilter]=useState('');
 const approved=evidence.filter(e=>e.status==='approved');
 useEffect(()=>{let live=true;setItems(null);setMsg('');pdi(institutionId,courseId,readOnly?'published':'list').then(r=>{if(live)setItems(r.items);}).catch(e=>{if(live)setMsg(e instanceof Error?e.message:'Projetos indisponíveis.');});return()=>{live=false;};},[institutionId,courseId,readOnly,refresh]);
 const create=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setMsg('');try{await pdi(institutionId,courseId,'create',form);setForm(initial());setShow(false);setRefresh(r=>r+1);}catch(e){setMsg(e instanceof Error?e.message:'Falha ao registrar.');}finally{setBusy(false);}};
 const advance=async(id:string,stage:Stage,detail:string,artifact_url:string)=>{setBusy(true);setMsg('');try{await pdi(institutionId,courseId,'advance',{id,stage,detail,artifact_url});setRefresh(r=>r+1);}catch(e){setMsg(e instanceof Error?e.message:'Falha ao avançar.');}finally{setBusy(false);}};
 return <section style={{...box,background:'#f8fafc'}} aria-label="Projetos de pesquisa, desenvolvimento e inovação">
  <h3>Projetos de PD&I</h3><p style={{fontSize:13}}>Maturidade científica · protocolo {PDI_RULES.version}. Etapas 1 e 2 correspondem à identificação e análise das evidências; os projetos iniciam na etapa 3 após homologação.</p>
  {msg&&<p role="alert" style={{color:'#a43535'}}>{msg} <button type="button" style={button} onClick={()=>setRefresh(r=>r+1)}>Recarregar</button></p>}
  {!items&&!msg&&<p role="status">Consultando projetos…</p>}
  {items&&<>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(106px,1fr))',gap:8}}>{stageCounts(items).filter(s=>!readOnly||s.stage>=6).map(s=><div key={s.stage} style={box}><strong style={{fontSize:22}}>{s.count}</strong><div>{PDI_RULES.stages[s.stage]}</div></div>)}</div>
   <p style={{fontSize:12}}>Contagens dos 200 projetos mais recentes no escopo autorizado.</p>
   {!readOnly&&<button type="button" style={button} disabled={!approved.length} onClick={()=>setShow(v=>!v)}>{show?'Fechar proposta':'Nova proposta de inovação'}</button>}
   {!readOnly&&!approved.length&&<p>Homologue uma evidência antes de iniciar um projeto.</p>}
   {show&&!readOnly&&<form onSubmit={create} style={{...box,display:'grid',gap:12,marginTop:10}}>
    <label style={label}>Evidência homologada<select style={input} required value={form.evidence_id} onChange={e=>setForm({...form,evidence_id:e.target.value})}><option value="">Selecione</option>{approved.map(e=><option value={e.id} key={e.id}>{e.title}</option>)}</select></label>
    <label style={label}>Título<input style={input} required minLength={5} maxLength={250} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>
    <label style={label}>Módulo de aplicação<select style={input} value={form.target_module} onChange={e=>setForm({...form,target_module:e.target.value as Module})}>{Object.entries(PDI_RULES.modules).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
    {fields.map(([key,title])=><label style={label} key={key}>{title}<textarea style={input} required minLength={5} maxLength={4000} rows={3} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
    <label style={label}>Prazo planejado<input type="date" style={input} value={form.due_date} onChange={e=>setForm({...form,due_date:e.target.value})}/></label>
    <p style={{fontSize:13}}>Não informe nomes, prontuários ou dados pessoais de participantes.</p><button type="submit" style={button} disabled={busy}>Registrar proposta</button>
   </form>}
   <label style={{...label,margin:'14px 0'}}>Maturidade<select style={input} value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todas</option>{stageCounts(items).filter(s=>!readOnly||s.stage>=6).map(s=><option key={s.stage} value={s.stage}>{PDI_RULES.stages[s.stage]}</option>)}</select></label>
   {items.filter(p=>!filter||String(p.stage)===filter).map(p=><ProjectCard key={p.id+':'+p.stage} project={p} busy={busy} advance={advance}/>)}
   {!items.some(p=>!filter||String(p.stage)===filter)&&<p>Nenhum projeto neste recorte.</p>}
  </>}
 </section>;
}
