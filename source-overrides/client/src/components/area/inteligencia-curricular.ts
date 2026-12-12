export type Componente = {codigo:string; nome:string; horas:number; topicos:string[]; aprovado:boolean};
export type Destino = Omit<Componente,"aprovado"> & {periodo:number; obrigatoria:boolean};
const norm=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
export function sugerirEquivalencias(origem:Componente[],destino:Destino[],politica:{cargaMin:number;conteudoMin:number}){
 if(![politica.cargaMin,politica.conteudoMin].every(n=>Number.isFinite(n)&&n>0&&n<=1)) throw Error("Política inválida");
 const valida=(d:Componente|Destino)=>d.codigo.trim()&&Number.isFinite(d.horas)&&d.horas>0&&Array.isArray(d.topicos)&&d.topicos.every(t=>typeof t==="string"&&t.trim());
 if(![...origem,...destino].every(valida)) throw Error("Componente inválido");
 const candidatos=destino.flatMap(d=>origem.filter(o=>o.aprovado).map(o=>{
  const topicos=[...new Set(d.topicos.map(norm))], fonte=new Set(o.topicos.map(norm));
  const carga=Math.min(1,o.horas/d.horas), conteudo=topicos.length?topicos.filter(t=>fonte.has(t)).length/topicos.length:0;
  return {origem:o.codigo,destino:d.codigo,carga,conteudo,situacao:topicos.length&&carga>=politica.cargaMin&&conteudo>=politica.conteudoMin?"Equivalência candidata":"Conferir"};
 }));
 return candidatos.sort((a,b)=>b.conteudo-a.conteudo||b.carga-a.carga||a.destino.localeCompare(b.destino)||a.origem.localeCompare(b.origem));
}
export function simularMigracao(destino:Destino[],homologadas:string[]){
 const validos=new Set(destino.map(d=>norm(d.codigo)));
 if(homologadas.some(c=>!validos.has(norm(c)))) throw Error("Homologação sem código de destino");
 const cumpridas=new Set(homologadas.map(norm));
 const pendentes=destino.filter(d=>d.obrigatoria&&!cumpridas.has(norm(d.codigo)));
 return {pendentes,horasPendentes:pendentes.reduce((n,d)=>n+d.horas,0),horasCumpridas:destino.filter(d=>d.obrigatoria&&cumpridas.has(norm(d.codigo))).reduce((n,d)=>n+d.horas,0),periodoPrioritario:pendentes.length?Math.min(...pendentes.map(d=>d.periodo)):null};
}
export function residuais(origem:Componente[],origensHomologadas:string[]){
 const usados=new Set(origensHomologadas.map(norm));
 return origem.filter(o=>o.aprovado&&!usados.has(norm(o.codigo))).map(o=>({...o,situacao:"Residual curricular — conferir destinação institucional"}));
}
