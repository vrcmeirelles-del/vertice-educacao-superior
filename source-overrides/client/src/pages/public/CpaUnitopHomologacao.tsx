import { useState } from 'react';
import { supabase } from '@/lib/supabase';

type Q = {id:string; question_text:string; question_type:string; required:boolean; sort_order:number; scale_config?:{min?:number;labels?:string[];allow_dk?:boolean;allow_na?:boolean}|null};
type Instrument = {id:string;title:string;audience:string;status:string;questions:Q[]};
const groups=[{slug:'alunos',audience:'estudante',label:'Discentes'},{slug:'docentes',audience:'docente',label:'Docentes'},{slug:'sociedade-civil',audience:'sociedade',label:'Sociedade Civil'},{slug:'administrativo',audience:'tecnico',label:'Técnico-administrativos'}];
const button={border:0,borderRadius:8,padding:'12px 16px',fontWeight:700,cursor:'pointer',background:'#135638',color:'#fff'} as const;
const panel={border:'1px solid #cbd5e1',background:'#fff',borderRadius:12,padding:20,marginBottom:16} as const;

export default function CpaUnitopHomologacao(){
  const params=new URLSearchParams(window.location.search);
  const initial=groups.find(g=>g.slug===params.get('publico'))?.audience||'';
  const [group,setGroup]=useState(initial);
  const [code,setCode]=useState('');
  const [data,setData]=useState<Instrument[]|null>(null);
  const [current,setCurrent]=useState<Instrument|null>(null);
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [page,setPage]=useState(0);
  const [done,setDone]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [email,setEmail]=useState('teste@example.invalid');
  const [email2,setEmail2]=useState('teste@example.invalid');
  const open=(i:Instrument)=>{setCurrent(i);setAnswers({});setPage(0);setDone(false);setError('');setEmail('teste@example.invalid');setEmail2('teste@example.invalid');};
  const unlock=async(e:React.FormEvent)=>{
    e.preventDefault();if(busy||!code.trim())return;
    setBusy(true);setError('');
    try{
      const result=await supabase.functions.invoke('vertice-student-portal',{body:{action:'cpa_review',review_code:code.trim()}});
      if(result.error||!result.data?.ok||!Array.isArray(result.data.instruments)||result.data.instruments.length!==7)throw new Error('denied');
      const instruments=result.data.instruments as Instrument[];
      setData(instruments);
      const chosen=instruments.find(i=>i.id===params.get('instrumento')&&(!initial||i.audience===initial));
      if(chosen)open(chosen);
    }catch{setError('Não foi possível abrir a homologação. Confira o código de acesso ou consulte a CPA.');}
    finally{setCode('');setBusy(false);}
  };
  const finish=()=>{
    if(!current)return;
    const missing=current.questions.findIndex(q=>q.required&&!answers[q.id]?.trim());
    if(missing>=0){setPage(Math.floor(missing/5));setError('Responda à questão obrigatória antes de finalizar a simulação.');return;}
    if(current.audience==='estudante'&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())||email.trim().toLowerCase()!==email2.trim().toLowerCase())){setError('Confira a confirmação de e-mail fictício.');return;}
    setDone(true);setError('');setAnswers({});setEmail('');setEmail2('');
  };
  const pages=current?Math.ceil(current.questions.length/5):0;
  const setAnswer=(id:string,value:string)=>setAnswers(prev=>({...prev,[id]:value}));
  return <main style={{maxWidth:820,margin:'0 auto',padding:'28px 16px',fontFamily:'system-ui,sans-serif',color:'#183629'}}>
    <header style={{marginBottom:22}}><p style={{fontWeight:700,margin:0,color:'#135638'}}>UNITOP · Comissão Própria de Avaliação</p><h1 style={{fontSize:'1.7rem',margin:'8px 0'}}>Homologação da CPA 2026/2</h1><p style={{margin:'4px 0'}}>Área de análise de instrumentos para a gestão institucional.</p></header>
    <section style={{...panel,background:'#fff8e6',borderColor:'#cda240'}}><strong>Ambiente de simulação — nenhuma resposta será registrada.</strong><p style={{margin:'6px 0 0'}}>Não há acesso a dados de participantes, BI, declarações, listas ou configurações. Não informe dados pessoais.</p></section>
    {!data?<form onSubmit={unlock} style={panel}><label style={{display:'grid',gap:8,fontWeight:600}}>Código de acesso da gestão<input type="password" autoComplete="off" required value={code} onChange={e=>setCode(e.target.value)} style={{padding:12,border:'1px solid #94a3b8',borderRadius:8}} /></label>{error&&<p role="alert" style={{color:'#a11'}}>{error}</p>}<button type="submit" disabled={busy} style={{...button,marginTop:14}}>{busy?'Verificando…':'Acessar instrumentos'}</button></form>
    :<>
      <nav aria-label="Públicos" style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:16}}>{[{audience:'',label:'Todos'},...groups].map(g=><button type="button" key={g.audience} style={{...button,background:group===g.audience?'#135638':'#edf5ee',color:group===g.audience?'#fff':'#135638'}} onClick={()=>{setGroup(g.audience);setCurrent(null);setDone(false);setError('');setAnswers({});}}>{g.label}</button>)}<button type="button" style={{...button,background:'#475569'}} onClick={()=>{setData(null);setCurrent(null);setAnswers({});setDone(false);setError('');setEmail('');setEmail2('');}}>Sair</button></nav>
      {!current?<section aria-label="Instrumentos">{groups.filter(g=>!group||g.audience===group).map(g=><section key={g.audience}><h2 style={{fontSize:'1.2rem'}}>{g.label}</h2>{data.filter(i=>i.audience===g.audience).map(i=><article key={i.id} style={panel}><h3 style={{fontSize:'1rem',margin:'0 0 8px'}}>{i.title}</h3><p style={{margin:'0 0 12px'}}>{i.questions.length} perguntas · {i.status==='rascunho'?'Em rascunho na campanha real':i.status==='ativa'?'Campanha real ativa':'Situação da campanha: '+i.status}</p><button type="button" style={button} onClick={()=>open(i)}>Analisar e simular</button></article>)}</section>)}</section>
      :<section><button type="button" style={{...button,background:'#e7efe8',color:'#135638',marginBottom:16}} onClick={()=>{setCurrent(null);setAnswers({});setDone(false);setError('');}}>← Voltar aos instrumentos</button><h2 style={{fontSize:'1.35rem'}}>{current.title}</h2>
      {done?<div role="status" style={{...panel,background:'#eef9ee'}}><h3>Simulação concluída</h3><p>Nenhuma resposta foi gravada. Não foram contabilizadas participações, emitidas declarações nem enviados e-mails.</p><button style={button} onClick={()=>open(current)}>Reiniciar simulação</button></div>:<>
      {current.id==='c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a'&&<p style={panel}><strong>Turma demonstrativa · Disciplina fictícia · Docente fictício</strong><br/>Na aplicação real, o estudante seleciona turma e docente conforme seu vínculo.</p>}
      <p>Página {page+1} de {pages} · {current.questions.length} perguntas</p>
      {current.questions.slice(page*5,(page+1)*5).map((q,index)=><fieldset key={q.id} style={panel}><legend style={{fontWeight:600,padding:'0 6px'}}>{page*5+index+1}. {q.question_text}{q.required?' *':''}</legend>
      {q.question_type==='likert'&&<div style={{display:'grid',gap:8}}>{(q.scale_config?.labels||[]).map((label,i)=>({value:String((q.scale_config?.min??1)+i),label:String((q.scale_config?.min??1)+i)+' — '+label})).concat(q.scale_config?.allow_dk?[{value:'dk',label:'Não sei avaliar'}]:[],q.scale_config?.allow_na?[{value:'na',label:'Não se aplica'}]:[]).map(opt=><label key={opt.value} style={{display:'flex',alignItems:'center',gap:8,padding:6}}><input type="radio" name={q.id} checked={answers[q.id]===opt.value} onChange={()=>setAnswer(q.id,opt.value)}/>{opt.label}</label>)}</div>}
      {q.question_type==='text'&&<textarea aria-label="Resposta simulada" rows={3} maxLength={2000} value={answers[q.id]||''} onChange={e=>setAnswer(q.id,e.target.value)} placeholder="Digite apenas informações fictícias" style={{width:'100%',boxSizing:'border-box',border:'1px solid #94a3b8',borderRadius:8,padding:10}}/>}
      {q.question_type==='boolean'&&['Sim','Não'].map(v=><label key={v} style={{display:'block'}}><input type="radio" name={q.id} checked={answers[q.id]===v} onChange={()=>setAnswer(q.id,v)}/>{v}</label>)}</fieldset>)}
      {current.audience==='estudante'&&page===pages-1&&<section style={panel}><h3>Declaração de participação — 3 horas (demonstração)</h3><p>Use somente um endereço fictício. Nenhum e-mail será enviado.</p><label style={{display:'grid',gap:6}}>E-mail fictício<input type="email" value={email} onChange={e=>setEmail(e.target.value)} style={{padding:10}}/></label><label style={{display:'grid',gap:6,marginTop:10}}>Confirme o e-mail fictício<input type="email" value={email2} onChange={e=>setEmail2(e.target.value)} style={{padding:10}}/></label></section>}
      {error&&<p role="alert" style={{color:'#a11'}}>{error}</p>}
      <div style={{display:'flex',justifyContent:'space-between',gap:12}}><button type="button" style={{...button,background:'#475569'}} disabled={page===0} onClick={()=>{setPage(p=>p-1);setError('');}}>← Anterior</button>{page<pages-1?<button type="button" style={button} onClick={()=>{setPage(p=>p+1);setError('');}}>Próxima →</button>:<button type="button" style={button} onClick={finish}>Finalizar simulação</button>}</div></>}
      </section>}
    </>}
  </main>;
}
