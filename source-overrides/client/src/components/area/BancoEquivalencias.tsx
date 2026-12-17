import {useState} from "react";
type Estado="candidata"|"homologada"|"indeferida"|"revogada";
type Versao={estado:Estado;fundamento:string;data:string};
type Registro={id:number;curso:string;matriz:string;ies:string;cursoOrigem:string;matrizOrigem:string;origem:string;destino:string;horasOrigem:number;horasDestino:number;politica:string;evidencia:string;versoes:Versao[]};
const vazio={curso:"",matriz:"",ies:"",cursoOrigem:"",matrizOrigem:"",origem:"",destino:"",horasOrigem:"",horasDestino:"",politica:"",evidencia:"",fundamento:""};
const norm=(s:string)=>s.trim().toUpperCase();
const codigos=(s:string)=>[...new Set(s.split(",").map(norm).filter(Boolean))].sort().join(",");
const identidade=(r:Pick<Registro,"curso"|"matriz"|"ies"|"cursoOrigem"|"matrizOrigem"|"origem"|"destino">)=>JSON.stringify([r.curso,norm(r.matriz),norm(r.ies),norm(r.cursoOrigem),norm(r.matrizOrigem),codigos(r.origem),norm(r.destino)]);
const campos=[["matriz","Matriz de destino"],["ies","Código da IES de origem"],["cursoOrigem","Código do curso de origem"],["matrizOrigem","Matriz de origem"],["origem","Códigos de origem (separados por vírgula)"],["destino","Código de destino"],["horasOrigem","Carga horária de origem"],["horasDestino","Carga horária de destino"],["politica","Referência normativa"],["evidencia","Referência documental sem dados pessoais"],["fundamento","Fundamentação acadêmica"]] as const;
export default function BancoEquivalencias({courses}:{courses:{id:string;name:string}[]}){
 const [form,setForm]=useState(vazio),[rows,setRows]=useState<Registro[]>([]),[busca,setBusca]=useState(""),[filtro,setFiltro]=useState("todos"),[erro,setErro]=useState(""),[revisao,setRevisao]=useState<Record<number,string>>({});
 const registrar=()=>{
  setErro("");
  if(Object.values(form).some(s=>!s.trim())||!courses.some(c=>c.id===form.curso)||!codigos(form.origem)||![Number(form.horasOrigem),Number(form.horasDestino)].every(n=>Number.isFinite(n)&&n>0)){setErro("Preencha todos os campos e informe cargas positivas.");return;}
  const {fundamento,...dados}=form;
  const novo:Registro={...dados,id:Date.now(),origem:codigos(form.origem),horasOrigem:Number(form.horasOrigem),horasDestino:Number(form.horasDestino),versoes:[{estado:"candidata",fundamento,data:new Date().toISOString()}]};
  if(rows.some(r=>identidade(r)===identidade(novo))){setErro("Equivalência já cadastrada nesta simulação.");return;}
  setRows(old=>[...old,novo]);setForm(vazio);
 };
 const transicao=(r:Registro,estado:Estado)=>{
  const motivo=revisao[r.id]?.trim();if(!motivo){setErro("Fundamente a decisão simulada.");return;}
  const atual=r.versoes[r.versoes.length-1].estado;
  if(!((atual==="candidata"&&["homologada","indeferida"].includes(estado))||(atual==="homologada"&&estado==="revogada")||(["revogada","indeferida"].includes(atual)&&estado==="candidata")))return;
  setRows(old=>old.map(x=>x.id===r.id?{...x,versoes:[...x.versoes,{estado,fundamento:motivo,data:new Date().toISOString()}]}:x));setRevisao(old=>({...old,[r.id]:""}));setErro("");
 };
 return <section className="ies-card"><h2>Banco de Equivalências Institucionais 360°</h2><p role="status">Ambiente demonstrativo: use somente dados fictícios. Nenhum registro é persistido ou homologado oficialmente. A conexão ao banco depende de homologação.</p>
 <p>{rows.length} registros simulados · {rows.filter(r=>r.versoes[r.versoes.length-1].estado==="homologada").length} homologações simuladas</p>
 <h3>Nova equivalência candidata</h3><form onSubmit={e=>{e.preventDefault();registrar();}}>
 <label>Curso de destino <select required value={form.curso} onChange={e=>setForm({...form,curso:e.target.value})}><option value="">Selecione</option>{courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 {campos.map(([k,label])=><label key={k} style={{display:"block"}}>{label} <input required maxLength={500} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/></label>)}
 <button type="submit">Cadastrar candidata fictícia</button></form>
 {erro&&<p role="alert">{erro}</p>}
 <h3>Consulta e revisão</h3><label>Buscar <input value={busca} onChange={e=>setBusca(e.target.value)}/></label><label>Estado <select value={filtro} onChange={e=>setFiltro(e.target.value)}>{["todos","candidata","homologada","indeferida","revogada"].map(s=><option key={s}>{s}</option>)}</select></label>
 {rows.filter(r=>(filtro==="todos"||r.versoes[r.versoes.length-1].estado===filtro)&&norm([r.ies,r.origem,r.destino,r.matriz].join(" ")).includes(norm(busca))).map(r=>{const atual=r.versoes[r.versoes.length-1].estado;return <article key={r.id}><h4>{r.ies} · {r.origem} → {r.destino}</h4><p>Matriz {r.matriz} · {r.horasOrigem}h → {r.horasDestino}h · {atual}</p><p>{r.politica} · {r.evidencia}</p><details><summary>Histórico de versões</summary><ol>{r.versoes.map((v,i)=><li key={i}>{v.estado} — {v.fundamento} — {v.data}</li>)}</ol></details><label>Fundamento da revisão <input value={revisao[r.id]??""} onChange={e=>setRevisao({...revisao,[r.id]:e.target.value})}/></label>{(atual==="candidata"?["homologada","indeferida"]:atual==="homologada"?["revogada"]:["candidata"]).map(s=><button key={s} type="button" onClick={()=>transicao(r,s as Estado)}>Simular {s}</button>)}</article>;})}
 <button type="button" onClick={()=>{setRows([]);setRevisao({});setErro("");setForm(vazio);}}>Limpar simulação</button></section>;
}
