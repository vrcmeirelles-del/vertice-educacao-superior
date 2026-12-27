import {useEffect,useState,type FormEvent} from 'react';
import ScientificPdiPanel from './ScientificPdiPanel';
import {parseRadarEvidence} from './scientific-radar-import';
import {evidenceCounts,observatory,OBSERVATORY_RULES,STATUS_LABELS,type Evidence,type EvidenceInput,type EvidenceList,type Topic} from './scientific-observatory';
const box={border:'1px solid #DCE7F4',borderRadius:12,padding:16,marginBottom:12,background:'#fff'};
const label={display:'grid',gap:5,fontSize:13,fontWeight:600} as const;
const input={width:'100%',minWidth:0,padding:9,border:'1px solid #bdcfe3',borderRadius:7,background:'#fff',color:'#17324e'};
const button={padding:'9px 14px',borderRadius:7,border:'1px solid #164B92',color:'#164B92',background:'#fff',fontWeight:700,cursor:'pointer'};
const textFields=[['methodology','Metodologia e amostra'],['findings','Resultados conforme a fonte'],['limitations','Limitações e incerteza'],['application','Aplicação proposta na Vértice']] as const;
const empty=():EvidenceInput=>({title:'',source_url:'',doi:'',publication_date:'',checked_at:'',topic:'rubricas',access_level:'resumo',methodology:'',findings:'',limitations:'',application:''});
function EvidenceCard({item,review,disabled}:{item:Evidence;review?:(id:string,decision:'approved'|'rejected',note:string)=>Promise<void>;disabled:boolean}){
 const [note,setNote]=useState('');
 return <article style={box}>
  <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}>
   <strong>{item.title}</strong><span style={{color:item.status==='approved'?'#087443':item.status==='rejected'?'#a43535':'#925d0c',fontWeight:700}}>{STATUS_LABELS[item.status]}</span>
  </div>
  <p style={{fontSize:13,color:'#475569'}}>{item.course_name?item.course_name+' · ':''}{OBSERVATORY_RULES.topics[item.topic]} · Acesso: {item.access_level} · Verificação: {item.checked_at}
   {item.publication_date?' · Publicação: '+item.publication_date:''}</p>
  <a href={item.source_url} target="_blank" rel="noopener noreferrer">Fonte científica original</a>{item.doi&&<p style={{fontSize:12}}>DOI: {item.doi}</p>}
  <dl style={{display:'grid',gap:8}}>{textFields.map(([key,title])=><div key={key}><dt style={{fontWeight:700}}>{title}</dt><dd style={{marginLeft:0,whiteSpace:'pre-wrap'}}>{item[key]}</dd></div>)}</dl>
  {item.review_note&&<p><strong>Decisão do revisor:</strong> {item.review_note}</p>}
  {item.canReview&&review&&<div>
   <label style={label}>Justificativa da decisão<textarea style={input} rows={3} maxLength={4000} value={note} onChange={e=>setNote(e.target.value)}/></label>
   <div style={{display:'flex',gap:8,flexWrap:'wrap',marginTop:8}}>
    <button type="button" style={button} disabled={disabled||note.trim().length<3} onClick={()=>void review(item.id,'approved',note)}>Homologar evidência</button>
    <button type="button" style={button} disabled={disabled||note.trim().length<3} onClick={()=>void review(item.id,'rejected',note)}>Não homologar</button>
   </div>
  </div>}
 </article>;
}
function ObservatoryScope({institutionId,courseId,readOnly}:{institutionId:string;courseId:string|null;readOnly:boolean}){
 const [data,setData]=useState<EvidenceList|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 const [form,setForm]=useState<EvidenceInput>(empty),[showForm,setShowForm]=useState(false),[radar,setRadar]=useState(''),[topic,setTopic]=useState(''),[status,setStatus]=useState('');
 useEffect(()=>{let active=true;setData(null);setMessage('');observatory(institutionId,courseId,readOnly?'approved':'list').then(r=>{if(active)setData(r);}).catch(e=>{if(active)setMessage(e instanceof Error?e.message:'Não foi possível carregar as evidências.');});return()=>{active=false;};},[institutionId,courseId,readOnly,refresh]);
 const submit=async(e:FormEvent)=>{e.preventDefault();setBusy(true);setMessage('');try{await observatory(institutionId,courseId,'submit',form);setForm(empty());setShowForm(false);setRefresh(v=>v+1);}catch(e){setMessage(e instanceof Error?e.message:'Falha ao cadastrar.');}finally{setBusy(false);}};
 const review=async(id:string,decision:'approved'|'rejected',note:string)=>{setBusy(true);setMessage('');try{await observatory(institutionId,courseId,'review',{id,decision,note});setRefresh(v=>v+1);}catch(e){setMessage(e instanceof Error?e.message:'Falha ao revisar.');}finally{setBusy(false);}};
 const items=data?.items??[],counts=evidenceCounts(items),filtered=items.filter(x=>(!topic||x.topic===topic)&&(!status||x.status===status));
 return <>
  {message&&<p role="alert" style={{color:'#a43535'}}>{message} <button type="button" style={button} onClick={()=>setRefresh(v=>v+1)}>Tentar novamente</button></p>}
  {!data&&!message&&<p role="status">Consultando evidências…</p>}
  {data&&<>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(115px,1fr))',gap:10}}>
    {(readOnly?[['Homologadas',counts.approved]]:[['Em revisão',counts.pending],['Homologadas',counts.approved],['Não homologadas',counts.rejected]]).map(([name,count])=><div key={name} style={box}><strong style={{fontSize:24}}>{count}</strong><div>{name}</div></div>)}
   </div>
   <p style={{fontSize:12,color:'#475569'}}>Até 200 registros mais recentes no escopo autorizado. Contagens referentes à lista carregada.</p>
   {!readOnly&&data.canSubmit&&<button type="button" style={button} onClick={()=>setShowForm(v=>!v)}>{showForm?'Fechar cadastro':'Registrar evidência científica'}</button>}
   {showForm&&!readOnly&&<form onSubmit={submit} style={{...box,display:'grid',gap:12,marginTop:12}}>
    <h3 style={{margin:0}}>Nova evidência · revisão obrigatória</h3>
    <details><summary>Preencher a partir do Radar Científico (JSON)</summary><label style={label}>Registro estruturado<textarea style={input} rows={4} maxLength={30000} value={radar} onChange={e=>setRadar(e.target.value)}/></label><button type="button" style={button} onClick={()=>{try{setForm(parseRadarEvidence(radar));setRadar('');setMessage('');}catch(e){setMessage(e instanceof Error?e.message:'JSON inválido.');}}}>Preencher para conferência</button><p>Importação apenas para o formulário; confira a fonte e submeta à revisão.</p></details>
    <label style={label}>Título<input style={input} value={form.title} required minLength={5} maxLength={500} onChange={e=>setForm({...form,title:e.target.value})}/></label>
    <label style={label}>Link HTTPS da fonte<input style={input} type="url" pattern="https://.+" value={form.source_url} required maxLength={2000} onChange={e=>setForm({...form,source_url:e.target.value})}/></label>
    <label style={label}>DOI (opcional)<input style={input} value={form.doi} maxLength={250} onChange={e=>setForm({...form,doi:e.target.value})}/></label>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:10}}>
     <label style={label}>Publicação (se conhecida)<input style={input} type="date" value={form.publication_date} onChange={e=>setForm({...form,publication_date:e.target.value})}/></label>
     <label style={label}>Verificação da fonte<input style={input} type="date" required value={form.checked_at} onChange={e=>setForm({...form,checked_at:e.target.value})}/></label>
     <label style={label}>Linha de pesquisa<select style={input} value={form.topic} onChange={e=>setForm({...form,topic:e.target.value as Topic})}>{Object.entries(OBSERVATORY_RULES.topics).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
     <label style={label}>Acesso ao texto<select style={input} value={form.access_level} onChange={e=>setForm({...form,access_level:e.target.value as EvidenceInput['access_level']})}><option value="resumo">Resumo</option><option value="parcial">Parcial</option><option value="integral">Integral</option></select></label>
    </div>
    {textFields.map(([key,title])=><label key={key} style={label}>{title}<textarea style={input} rows={3} required minLength={3} maxLength={4000} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}
    <p style={{fontSize:13}}>Registre somente informações verificadas, sem nomes ou dados individuais de estudantes.</p>
    <button style={button} disabled={busy} type="submit">{busy?'Registrando…':'Enviar à revisão'}</button>
   </form>}
   <div style={{display:'flex',gap:12,flexWrap:'wrap',margin:'16px 0'}}>
    <label style={label}>Linha de pesquisa<select style={input} value={topic} onChange={e=>setTopic(e.target.value)}><option value="">Todas</option>{Object.entries(OBSERVATORY_RULES.topics).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
    {!readOnly&&<label style={label}>Situação<select style={input} value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todas</option>{Object.entries(STATUS_LABELS).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>}
   </div>
   {!filtered.length?<p>Não há evidências neste recorte.</p>:filtered.map(item=><EvidenceCard key={item.id} item={item} review={readOnly?undefined:review} disabled={busy}/>)}
   <ScientificPdiPanel institutionId={institutionId} courseId={courseId} evidence={items} readOnly={readOnly}/>
  </>}
 </>;
}
export default function ScientificObservatory({institutionId,courses=[],readOnly=false}:{institutionId:string;courses?:Array<{id:string;name:string}>;readOnly?:boolean}){
 const [courseId,setCourseId]=useState('');
 return <section aria-label="Observatório Científico Vértice 2030" style={{...box,color:'#17324e'}}>
  <h2>Observatório Científico Vértice 2030</h2>
  <p>Pesquisa aplicada à avaliação e à inteligência pedagógica. Protocolo {OBSERVATORY_RULES.version}.</p>
  <p style={{fontSize:13}}>A homologação documenta a revisão institucional da evidência; não comprova eficácia local nem altera automaticamente regras, avaliações, diagnósticos ou intervenções.</p>
  {readOnly?<ObservatoryScope key={institutionId} institutionId={institutionId} courseId={null} readOnly/>:<>
   <label style={label}>Curso<select value={courseId} style={input} onChange={e=>setCourseId(e.target.value)}><option value="">Selecione o curso</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
   {courses.some(c=>c.id===courseId)&&<ObservatoryScope key={institutionId+':'+courseId} institutionId={institutionId} courseId={courseId} readOnly={false}/>}
  </>}
 </section>;
}
