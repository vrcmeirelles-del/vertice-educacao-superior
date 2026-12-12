export const regra = "curricular-v2";
export const estados = ["aprovada", "equivalencia-homologada", "em-curso", "reprovada", "trancada", "cancelada"] as const;
type Estado = (typeof estados)[number];
export type Entrada = {
 semestre: string; curso: string; grade: string; periodoCursado: number; historicoCompleto: boolean;
 matriz: { codigo: string; nome: string; periodo: number; obrigatoria: boolean }[];
 historico: { codigo: string; semestre: string; estado: Estado }[];
};
const semestreValido = (s: unknown): s is string => typeof s === "string" && /^20\d{2}\/[12]$/.test(s);
const texto = (s: unknown): s is string => typeof s === "string" && s.trim().length > 0 && s.length <= 255;
const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x==="object" && !Array.isArray(x);
const inteiro = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x>0 && x<=30;
const id = (s: string) => s.normalize("NFC").trim().toUpperCase();
export function validarEntrada(x: unknown): Entrada {
 if (!obj(x) || !semestreValido(x.semestre) || !texto(x.curso) || !texto(x.grade) || !inteiro(x.periodoCursado) || typeof x.historicoCompleto !== "boolean" || !Array.isArray(x.matriz) || !x.matriz.length || x.matriz.length>500 || !Array.isArray(x.historico) || x.historico.length>1500) {
  throw new Error("Informe curso, grade oficial, semestre, período curricular e os dois conjuntos de dados.");
 }
 const allowed=(row:Record<string,unknown>, keys:string[])=>Object.keys(row).every(k=>keys.includes(k));
 if(!allowed(x,["semestre","curso","grade","periodoCursado","historicoCompleto","matriz","historico"])) throw new Error("Campo não autorizado.");
 const vistos = new Set<string>();
 for(const row of x.matriz) {
  if(!obj(row)||!texto(row.codigo)||!texto(row.nome)||!inteiro(row.periodo)||typeof row.obrigatoria!=="boolean") throw new Error("Há uma linha inválida na matriz.");
  if(!allowed(row,["codigo","nome","periodo","obrigatoria"])) throw new Error("Campo não autorizado na matriz.");
  if(vistos.has(id(row.codigo))) throw new Error("Código repetido na matriz. Confira a grade antes de auditar.");
  vistos.add(id(row.codigo));
 }
 for(const row of x.historico) {
  if(!obj(row)||!texto(row.codigo)||!semestreValido(row.semestre)||!estados.includes(row.estado as Estado)) throw new Error("Há uma linha inválida no histórico.");
  if(!allowed(row,["codigo","semestre","estado"])) throw new Error("Campo não autorizado no histórico.");
 }
 if(x.periodoCursado>Math.max(...x.matriz.map(d=>d.periodo))) throw new Error("Período fora da matriz.");
 return x as Entrada;
}
export function auditar(entrada: Entrada) {
 const x=validarEntrada(entrada);
 const matricula = new Map<string, Entrada["historico"]>();
 const naoMapeados = new Set<string>();
 const codigosOficiais = new Set(x.matriz.map(d=>id(d.codigo)));
 for(const h of x.historico) {
   if(h.semestre>x.semestre) continue;
   const k=id(h.codigo);
   if(!codigosOficiais.has(k)) naoMapeados.add(k);
   const reg=matricula.get(k)??[]; reg.push(h); matricula.set(k,reg);
 }
 const cobertura = x.historicoCompleto && naoMapeados.size===0;
 const linhas=x.matriz.filter(d=>d.obrigatoria).map(d=>{
  const registros=matricula.get(id(d.codigo))??[];
  const porSemestre=new Map<string,Set<Estado>>();
  for(const h of registros){const set=porSemestre.get(h.semestre)??new Set<Estado>();set.add(h.estado);porSemestre.set(h.semestre,set);}
  if([...porSemestre.values()].some(set=>set.size>1 && !(set.size===2 && set.has("aprovada") && set.has("equivalencia-homologada")))) return {...d,situacao:"Conferir",motivo:"Estados conflitantes no mesmo semestre."};
  if(registros.some(h=>h.estado==="aprovada"||h.estado==="equivalencia-homologada")) return {...d,situacao:"Cumprida",motivo:"Aprovação ou equivalência homologada até o fechamento."};
  const ultimo=registros.reduce((max,h)=>h.semestre>max?h.semestre:max,"");
  const aberto=registros.some(h=>h.semestre===ultimo&&h.estado==="em-curso");
  if(aberto&&ultimo===x.semestre) return {...d,situacao:"Em curso",motivo:"O lançamento deste semestre ainda não é definitivo."};
  if(d.periodo>x.periodoCursado) return {...d,situacao:"Futura",motivo:"Prevista para um período curricular posterior."};
  if(!cobertura || aberto) return {...d,situacao:"Conferir",motivo:"Há histórico incompleto, código sem vínculo ou lançamento anterior aberto."};
  return {...d,situacao:"Pendente",motivo:"Disciplina já exigível, sem aprovação nem equivalência homologada."};
 });
 return {linhas,naoMapeados:[...naoMapeados].sort()};
}
export const exemplo: Entrada = {
 semestre:"2026/2",curso:"Curso demonstrativo",grade:"DEMO-01",periodoCursado:2,historicoCompleto:true,
 matriz:[
 {codigo:"DEMO01",nome:"Fundamentos acadêmicos",periodo:1,obrigatoria:true},
 {codigo:"DEMO02",nome:"Métodos de pesquisa",periodo:1,obrigatoria:true},
 {codigo:"DEMO03",nome:"Projeto aplicado",periodo:2,obrigatoria:true},
 {codigo:"DEMO04",nome:"Prática supervisionada",periodo:3,obrigatoria:true},
 {codigo:"DEMO05",nome:"Laboratório eletivo",periodo:1,obrigatoria:false}],
 historico:[
 {codigo:"DEMO01",semestre:"2026/1",estado:"equivalencia-homologada"},
 {codigo:"DEMO02",semestre:"2026/1",estado:"reprovada"},
 {codigo:"DEMO03",semestre:"2026/2",estado:"em-curso"}]
};
