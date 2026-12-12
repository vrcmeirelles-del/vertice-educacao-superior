import { useState } from "react";
import { auditar, exemplo, regra, validarEntrada, type Entrada } from "./auditoria-curricular";

import { sugerirEquivalencias, simularMigracao, residuais, type Componente, type Destino } from "./inteligencia-curricular";
const origemDemo:Componente[]=[{codigo:"EXT01",nome:"Introdução ao Direito",horas:60,topicos:["Norma","Fontes","Interpretação"],aprovado:true},{codigo:"EXT02",nome:"Pesquisa",horas:40,topicos:["Método"],aprovado:true}];
const destinoDemo:Destino[]=[{codigo:"INT01",nome:"Fundamentos do Direito",horas:60,topicos:["Norma","Fontes","Interpretação"],periodo:1,obrigatoria:true},{codigo:"INT02",nome:"Metodologia",horas:60,topicos:["Método","Projeto"],periodo:2,obrigatoria:true}];
function SimuladorCurricular(){
 const [carga,setCarga]=useState(75),[conteudo,setConteudo]=useState(75);
 const [homologadas,setHomologadas]=useState<string[]>([]);
 const candidatos=sugerirEquivalencias(origemDemo,destinoDemo,{cargaMin:carga/100,conteudoMin:conteudo/100});
 const migracao=simularMigracao(destinoDemo,homologadas);
 const residual=residuais(origemDemo,homologadas.includes("INT01")?["EXT01"]:[]);
 return <section><h3>Transferências e aproveitamentos — simulação fictícia</h3>
 <p>Parâmetros exclusivamente ilustrativos, não representam norma institucional. A comparação usa tópicos normalizados, não interpretação semântica de ementas.</p>
 <label>Carga mínima (%) <input type="range" min="1" max="100" value={carga} onChange={e=>setCarga(Number(e.target.value))}/> {carga}%</label>
 <label>Conteúdo mínimo (%) <input type="range" min="1" max="100" value={conteudo} onChange={e=>setConteudo(Number(e.target.value))}/> {conteudo}%</label>
 <table><thead><tr><th>Origem</th><th>Destino</th><th>Carga</th><th>Tópicos</th><th>Triagem</th></tr></thead><tbody>{candidatos.map(c=><tr key={c.origem+"-"+c.destino}><td>{c.origem}</td><td>{c.destino}</td><td>{Math.round(c.carga*100)}%</td><td>{Math.round(c.conteudo*100)}%</td><td>{c.situacao}</td></tr>)}</tbody></table>
 <h3>Migração de matrizes — hipótese de homologação</h3>
 <label><input type="checkbox" checked={homologadas.includes("INT01")} onChange={e=>setHomologadas(e.target.checked?["INT01"]:[])}/> Simular decisão humana fictícia EXT01 → INT01</label>
 <p>{migracao.horasCumpridas}h cumpridas · {migracao.horasPendentes}h obrigatórias restantes.</p>
 <h3>Residuais curriculares</h3><ul>{residual.map(d=><li key={d.codigo}>{d.nome} — {d.situacao}</li>)}</ul>
 <h3>Aconselhamento acadêmico — prévia</h3><p>{migracao.periodoPrioritario===null?"Sem pendências obrigatórias no exemplo.":"Priorizar a conferência dos componentes do período "+migracao.periodoPrioritario+"; validar pré-requisitos, oferta, carga e disponibilidade antes de definir matrícula."}</p>
 <ul>{migracao.pendentes.map(d=><li key={d.codigo}>{d.nome} ({d.horas}h)</li>)}</ul>
 <p>Nenhuma decisão, matrícula ou comunicação é registrada por esta simulação.</p></section>;
}
export default function AuditoriaCurricular() {
 const [entrada, setEntrada] = useState<Entrada>(exemplo);
 const [erro, setErro] = useState("");
 const [amostra, setAmostra] = useState(true);
 const { linhas, naoMapeados } = auditar(entrada);
 const pendencias = linhas.filter(d=>d.situacao==="Pendente");
 return <section className="ies-card" aria-labelledby="auditoria-curricular-title">
  <header><h2 id="auditoria-curricular-title">Central de Inteligência Curricular 360°</h2>
   <p>Prévia para conferência. Nenhum dado é salvo no servidor e nenhum aviso é enviado.</p>
  </header>
  <h3>Auditoria de integralização curricular</h3>
  <p>{amostra ? "Dados fictícios para demonstração." : "Dados do arquivo selecionado, processados somente nesta aba."}</p>
  <label>Conferir arquivo JSON sem dados pessoais <input type="file" accept=".json,application/json" onChange={async e=>{
   const file=e.currentTarget.files?.[0]; e.currentTarget.value="";
   if(!file) return;
   setErro("");
   try {
    if(!file.name.toLowerCase().endsWith(".json")||file.size>1000000) throw new Error("Use um arquivo JSON de até 1 MB.");
    const raw: unknown=JSON.parse(await file.text());
    setEntrada(validarEntrada(raw)); setAmostra(false);
   } catch(err) { setEntrada(exemplo);setAmostra(true);setErro(err instanceof Error?err.message:"Arquivo inválido."); }
  }}/></label>
  <button type="button" onClick={()=>{setEntrada(exemplo);setAmostra(true);setErro("");}}>Restaurar exemplo</button>
  {erro&&<p role="alert">{erro} O exemplo foi restaurado.</p>}
  <details><summary>Ver estrutura do arquivo</summary><p>Uma única grade oficial por análise. Registre as equivalências homologadas no código da disciplina de destino. Não inclua nome, matrícula, CPF ou e-mail do aluno.</p><pre style={{overflowX:"auto"}}>{JSON.stringify(exemplo,null,2)}</pre></details>
  <h3>Conferência da Secretaria</h3>
  <p>{entrada.curso} | Grade {entrada.grade} | Fechamento {entrada.semestre} | Período curricular {entrada.periodoCursado}</p>
  <p>{pendencias.length} disciplina(s) pendente(s){!entrada.historicoCompleto?" no histórico disponível, que não está completo":""}. Regra {regra}.</p>
  {naoMapeados.length>0&&<p role="alert">Códigos sem vínculo na grade: {naoMapeados.join(", ")}. Confira as equivalências antes de comunicar.</p>}
  {linhas.length===0?<p>Nenhum componente obrigatório nesta matriz.</p>:<div style={{overflowX:"auto"}}><table>
   <thead><tr><th>Disciplina</th><th>Período previsto</th><th>Situação</th><th>Motivo</th></tr></thead>
   <tbody>{linhas.map(d=><tr key={d.codigo}><td>{d.codigo} · {d.nome}</td><td>{d.periodo}º</td><td>{d.situacao}</td><td>{d.motivo}</td></tr>)}</tbody>
  </table></div>}
  <h3>Prévia do aviso individual ao aluno</h3>
  {pendencias.length>0?<><p>No fechamento de {entrada.semestre}, a conferência da sua grade identificou as seguintes disciplinas pendentes:</p><ul>{pendencias.map(d=><li key={d.codigo}>{d.nome} ({d.codigo})</li>)}</ul><p>Procure a Secretaria Acadêmica para conferir a pendência e receber orientação sobre a regularização.</p></>:<p>Esta conferência não gerou aviso individual.</p>}
  <SimuladorCurricular/>
 </section>;
}
