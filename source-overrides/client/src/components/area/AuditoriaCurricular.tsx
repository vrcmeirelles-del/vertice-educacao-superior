import { useState } from "react";
import { auditar, exemplo, regra, validarEntrada, type Entrada } from "./auditoria-curricular";

export default function AuditoriaCurricular() {
 const [entrada, setEntrada] = useState<Entrada>(exemplo);
 const [erro, setErro] = useState("");
 const [amostra, setAmostra] = useState(true);
 const { linhas, naoMapeados } = auditar(entrada);
 const pendencias = linhas.filter(d=>d.situacao==="Pendente");
 return <section className="ies-card" aria-labelledby="auditoria-curricular-title">
  <header><h2 id="auditoria-curricular-title">Auditoria curricular semestral</h2>
   <p>Prévia para conferência. Nenhum dado é salvo no servidor e nenhum aviso é enviado.</p>
  </header>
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
 </section>;
}
