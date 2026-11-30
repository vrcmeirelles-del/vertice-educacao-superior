import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {ApplicationDetail} from './application-api';
import {buildVariantMap,discursivePositions,objectivePositions,parseAnswerString,readerQuestions,snapshotQuestions,type VariantMap} from './answer-entry';
import {loadAuthorizedClassRoster} from './class-roster';
import {readClassRosterFile,rosterNameKey} from './class-roster-spreadsheet';
import {buildXlsx} from './xlsx';
import {editableQuestionsFromSnapshot,type StoredAssessmentDraft} from './draft-api';
import {buildIndividualizedPdf,downloadPdf,registeredIssues,validatePrintAssessment} from './individualized-pdf';
import {downloadDraftImages} from './private-image-upload';
import {assignVariants,issuePapers,listPapers,normalizeScannedCode,savePaperSheet,scanPaper,voidPaper,type IssuedPaper} from './papers-api';
import type {ShuffleMode} from './exam-variants';
import QrPaperScanner from './QrPaperScanner';
import {loadCardPhoto,omrSupported,readCardMarks,variantOmrItems,type CardPhoto} from './omr-photo';
import {OMR_RULES} from './omr';

const blue='#164B92',line='#DCE7F4';
const btn=(primary:boolean)=>({padding:'9px 14px',borderRadius:9,border:'1px solid '+blue,background:primary?blue:'#fff',
 color:primary?'#fff':blue,fontWeight:700,cursor:'pointer'} as const);
const input={padding:'8px 10px',border:'1px solid '+line,borderRadius:7,width:'100%',minWidth:0,background:'#fff'} as const;
const short=(c:string)=>c.slice(0,4)+'-'+c.slice(4);
// O JSONB pode reordenar propriedades, mas a ordem das questões e alternativas deve coincidir.
const sameMap=(a:VariantMap,b:VariantMap)=>{
 const versions=Object.entries(a);
 return versions.length===Object.keys(b).length&&versions.every(([code,items])=>{
  const saved=b[code];
  return Array.isArray(saved)&&items.length===saved.length&&items.every((item,index)=>{
   const other=saved[index];
   return item.q===other?.q&&Array.isArray(other.o)&&item.o.length===other.o.length&&item.o.every((option,i)=>option===other.o[i]);
  });
 });
};

/** Descobre o embaralhamento que reproduz exatamente o mapa gravado na aplicação. */
export function matchingShuffleMode(draft:StoredAssessmentDraft,detail:Pick<ApplicationDetail,'variantCount'|'variantMap'>):ShuffleMode|null{
 const qs=snapshotQuestions(draft.snapshot.questions);
 for(const m of ['ambos','questoes','alternativas'] as ShuffleMode[]){
  try{if(sameMap(buildVariantMap(qs,detail.variantCount,m),detail.variantMap))return m;}catch{/* modo impossível */}
 }
 return null;
}

type Student={id?:string;name:string;registration?:string;verified?:boolean;selected:boolean};
const rosterKey=(student:Student)=>student.registration ? 'matricula:'+student.registration.trim().toLowerCase() : student.id ? 'id:'+student.id : 'nome:'+rosterNameKey(student.name);
function mergeRoster(current:Student[], incoming:Student[]){
 const rows=new Map(current.map(s=>[rosterKey(s),s]));
 for(const next of incoming){
  const key=rosterKey(next);
  const previous=rows.get(key);
  if(!previous||next.id||!previous.id)rows.set(key,{...next,selected:previous?.selected??next.selected});
 }
 return [...rows.values()];
}
function downloadRosterTemplate(){
 const bytes=buildXlsx([{name:'Alunos',rows:[['Nome','Matrícula']],widths:[42,24],headerRow:true}]);
 const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const link=document.createElement('a');link.href=url;link.download='modelo-lista-turma-avalia360.xlsx';
 document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
/** Etapas 1 e 2: cadernos com QR registrado e lançamento pela leitura do QR. O servidor corrige. */
/** Sem draft (professor que não é o autor): só leitura do QR e lançamento; emissão e anulação ficam com quem administra. */
export default function IssuedPapersPanel({institutionId,courseId,discipline,courseName,institutionName,detail,draft,canManage=true,stage,onSaved}:{
 institutionId:string;courseId:string;discipline:string;courseName:string;institutionName:string;
 detail:ApplicationDetail;draft:StoredAssessmentDraft|null;canManage?:boolean;stage:'print'|'correct'|'results';onSaved:()=>Promise<void>;
}){
 const [papers,setPapers]=useState<IssuedPaper[]>([]);
 const [students,setStudents]=useState<Student[]>([]);
 const [rosterConfirmed,setRosterConfirmed]=useState(false);
 const [officialMatch,setOfficialMatch]=useState<{registration:string;importedName:string;officialName:string}|null>(null);
 const [extra,setExtra]=useState('');
 const [busy,setBusy]=useState(false);const [msg,setMsg]=useState('');const [errs,setErrs]=useState<string[]>([]);
 const [current,setCurrent]=useState<IssuedPaper|null>(null);
 const [seq,setSeq]=useState('');const [disc,setDisc]=useState<Record<string,string>>({});
 const [omrNotes,setOmrNotes]=useState<string[]>([]);
 const photoRef=useRef<CardPhoto|null>(null);
 const [pendingPdf,setPendingPdf]=useState<{
  assessment:Parameters<typeof buildIndividualizedPdf>[0];issues:ReturnType<typeof registeredIssues>
 }|null>(null);
 const questions=useMemo(()=>draft?snapshotQuestions(draft.snapshot.questions):readerQuestions(detail),[draft,detail]);
 const mode=useMemo(()=>draft?matchingShuffleMode(draft,detail):null,[draft,detail]);
 const canIssue=Boolean(draft)&&canManage;
 const editable=detail.status==='open';
 const refresh=useCallback(async()=>setPapers(await listPapers(institutionId,courseId,detail.id)),[institutionId,courseId,detail.id]);
 useEffect(()=>{void refresh().catch(e=>setErrs([e instanceof Error?e.message:'Cadernos indisponíveis.']));},[refresh]);

 const loadRoster=async()=>{
  setBusy(true);setErrs([]);
  try{
   const r=await loadAuthorizedClassRoster({institutionId,courseId,disciplineId:discipline,classLabel:detail.classLabel,forPrinting:true});
   setStudents(all=>mergeRoster(all,r.students));
   setRosterConfirmed(false);
   setMsg(r.students.length?r.students.length+' aluno(s) encontrados no período. Confira nomes e matrículas.':
    'Nenhum aluno ativo com matrícula encontrado nesse período. Você também pode importar a lista da turma.');
  }catch(e){setErrs([e instanceof Error?e.message:'Lista da turma indisponível.']);}
  finally{setBusy(false);}
 };
 const importRoster=async(file:File)=>{
  setErrs([]);setMsg('');
  setBusy(true);
  try{
   const rows = await readClassRosterFile(file);
   setStudents(all=>mergeRoster(all,rows.map(row=>({...row,selected:true}))));
   setRosterConfirmed(false);
   setMsg(rows.length+' linha(s) carregadas da planilha. Confira a relação antes de emitir.');
  }catch(error){setErrs([error instanceof Error?error.message:'Não foi possível abrir a planilha.']);}
  finally{setBusy(false);}
 };
 const downloadIssued=async(batch:NonNullable<typeof pendingPdf>)=>{
  setMsg('Gerando o PDF de '+batch.issues.length+' caderno(s)…');
  const bytes=await buildIndividualizedPdf(batch.assessment,batch.issues);
  downloadPdf(bytes,'Avalia360-'+detail.classLabel+'-cadernos-QR');
  setPendingPdf(null);
  await refresh().catch(()=>{});
  setStudents(all=>all.map(student=>({...student,selected:false})));
  setRosterConfirmed(false);setExtra('');
  setMsg(batch.issues.length+' caderno(s) registrado(s) e PDF gerado. Abra Corrigir cartões para lançar as respostas.');
 };
 const retryPdf=async()=>{
  if(!pendingPdf)return;
  setBusy(true);setErrs([]);
  try{await downloadIssued(pendingPdf);}
  catch(error){setMsg('');setErrs([error instanceof Error?error.message:'Não foi possível gerar o PDF.']);}
  finally{setBusy(false);}
 };
 const issue=async()=>{
  setErrs([]);setMsg('');setOfficialMatch(null);
  if(!draft||pendingPdf)return;
  if(!mode){setErrs(['O mapa de versões desta aplicação não corresponde a nenhum embaralhamento do caderno. Registre uma nova aplicação para imprimir cadernos com QR.']);return;}
  const labels=extra.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);

  const selected=students.filter(s=>s.selected);
  if(selected.length&&!rosterConfirmed){setErrs(['Confirme os nomes e as matrículas antes de emitir.']);return;}
  const chosen:Array<{studentId?:string;label?:string;registration?:string}>=[
   ...selected.map(s=>s.id?{studentId:s.id,registration:s.registration}:{label:s.name,registration:s.registration}),
   ...labels.map(label=>({label})),
  ];
  const allNames = selected.map(s=>rosterNameKey(s.name)).concat(labels.map(rosterNameKey));
  if(chosen.some(entry=>!entry.studentId&&!entry.registration&&entry.label&&
     allNames.filter(name=>name===rosterNameKey(entry.label!)).length>1)){
   setErrs(['Há identificações com o mesmo nome. Use matrículas distintas para emitir cadernos de homônimos.']);return;
  }
  if(!chosen.length){setErrs(['Selecione alunos ou informe identificações.']);return;}
  if(chosen.length>120){setErrs(['Emita no máximo 120 cadernos por PDF.']);return;}
  const already=chosen.filter(c=>papers.some(p=>
   (c.studentId&&p.studentId===c.studentId)||(c.registration&&p.enrollment?.trim().toLowerCase()===c.registration.trim().toLowerCase())||
   (!c.studentId&&!c.registration&&rosterNameKey(p.label)===rosterNameKey(c.label||'')))).length;
  if(already&&!window.confirm(already+' aluno(s) já têm caderno emitido. Reemitir anula o caderno anterior. Continuar?'))return;
  setBusy(true);
  try{
   setMsg('Recuperando o caderno validado e as imagens…');
   const ctx={institutionId,courseId,disciplineId:discipline,draftId:detail.draftId};
   const hasImages=draft.snapshot.questions.some(q=>Array.isArray(q.images)&&q.images.length>0);
   const restored=hasImages?await downloadDraftImages(ctx):undefined;
   const full=editableQuestionsFromSnapshot(draft.snapshot,restored);
   if(!full)throw new Error('Não foi possível recuperar todas as imagens do caderno validado.');
   if(!sameMap(buildVariantMap(snapshotQuestions(draft.snapshot.questions),detail.variantCount,mode),detail.variantMap))
    throw new Error('O caderno não reproduz o mapa de versões da aplicação.');
   const meta=draft.snapshot.meta??{};
   const assessment={institutionName,courseName,discipline,title:meta.title||detail.title,teacherName:meta.teacherName,
    instructions:meta.instructions,semester:meta.semester||'',classLabel:detail.classLabel,questions:full.questions,
    variantCount:detail.variantCount,shuffleMode:mode};
   const problems=validatePrintAssessment(assessment);
   if(problems.length){setErrs(problems);setMsg('');return;}
   const codes=Object.keys(detail.variantMap).sort();
   const issued=await issuePapers(institutionId,courseId,detail.id,assignVariants(chosen,codes));
   const batch={assessment,issues:registeredIssues(issued)};
   setPendingPdf(batch);
   await downloadIssued(batch);
  }catch(e){setErrs([e instanceof Error?e.message:'Emissão não concluída.']);setMsg('');await refresh().catch(()=>{});}
  finally{setBusy(false);}
 };
 const openCode=async(raw:string)=>{
  setErrs([]);setMsg('');
  try{
   const p=await scanPaper(institutionId,courseId,normalizeScannedCode(raw),detail.id);
   if(p.applicationId!==detail.id){setErrs(['Este caderno é de outra aplicação ('+p.label+'). Abra a aplicação correspondente.']);return;}
   setCurrent(p);
   const items=p.sheet?.items||[];
   setSeq(items.filter(i=>i.kind==='objetiva').sort((a,b)=>a.n-b.n).map(i=>i.mark||(i.outcome==='multiple'?'*':'-')).join(''));
   setDisc(Object.fromEntries(items.filter(i=>i.kind==='discursiva'&&i.score!==null).map(i=>[i.q,String(i.score)])));
   setOmrNotes([]);
   const photo=photoRef.current;photoRef.current=null;
   if(photo){
    const omrItems=variantOmrItems(detail.variantMap,questions,p.variant);
    if(!omrSupported(omrItems)){setOmrNotes(['Esta versão não usa cartão óptico: digite as marcações.']);return;}
    const read=readCardMarks(photo,omrItems);
    if(!read.ok){setOmrNotes([read.error||'Leitura das marcações não concluída.']);return;}
    setSeq(read.sequence);
    const doubtful=read.questions.filter(q=>q.mark==='?').map(q=>'Questão '+q.displayNumber+': marcação duvidosa ('+Object.entries(q.fills).map(([l,f])=>l+' '+Math.round(f*100)+'%').join(', ')+'). Troque o "?" pela letra correta, "-" ou "*".');
    const multiple=read.questions.filter(q=>q.mark==='*').map(q=>'Questão '+q.displayNumber+': mais de uma marcação (conta como errada).');
    setOmrNotes(['Marcações lidas da foto (regras '+OMR_RULES.version+'). Confira antes de salvar.',...doubtful,...multiple]);
   }
  }catch(e){setCurrent(null);setErrs([e instanceof Error?e.message:'Caderno não localizado.']);}
 };
 const fromCardPhoto=async(file:File)=>{
  setErrs([]);setMsg('Lendo o cartão…');setBusy(true);
  try{
   const photo=await loadCardPhoto(file);
   if('error' in photo){setErrs([photo.error]);setMsg('');return;}
   if(!photo.qr){photoRef.current=photo;setMsg('');setErrs(['QR não lido na foto. Digite o código impresso no cartão (ex.: ABCD-2345): as bolinhas desta foto serão lidas em seguida.']);return;}
   photoRef.current=photo;setMsg('');
   await openCode(photo.qr);
  }catch(e){setErrs([e instanceof Error?e.message:'Foto ilegível.']);setMsg('');}
  finally{setBusy(false);}
 };
 const save=async()=>{
  if(!current)return;
  const parsed=parseAnswerString(seq,objectivePositions(detail.variantMap,questions,current.variant));
  if(parsed.error){setErrs([parsed.error]);return;}
  const discursive:Record<string,number>={};
  for(const p of discursivePositions(detail.variantMap,questions,current.variant)){
   const raw=(disc[p.questionId]||'').trim().replace(',','.');if(!raw)continue;
   const v=Number(raw),max=questions.find(q=>q.id===p.questionId)?.points??0;
   if(!Number.isFinite(v)||v<0||v>max){setErrs(['Nota da questão '+p.n+' deve ficar entre 0 e '+max+'.']);return;}
   discursive[p.questionId]=v;
  }
  setBusy(true);setErrs([]);
  try{
   const saved=await savePaperSheet(institutionId,courseId,current.paperId,parsed.answers,discursive);
   setMsg(saved.label+' · versão '+saved.variant+': '+Number(saved.sheet?.total??0).toFixed(2)+' de '+Number(saved.sheet?.max??0).toFixed(2)+'. Leia o próximo QR.');
   setCurrent(null);setSeq('');setDisc({});
   await Promise.all([refresh(),onSaved()]);
  }catch(e){setErrs([e instanceof Error?e.message:'Lançamento não salvo.']);}
  finally{setBusy(false);}
 };
 const annul=async(p:IssuedPaper)=>{
  if(!window.confirm('Anular o caderno de '+p.label+' ('+short(p.shortCode)+')? O QR deixa de valer.'))return;
  setBusy(true);
  try{await voidPaper(institutionId,courseId,p.paperId);await refresh();}catch(e){setErrs([e instanceof Error?e.message:'Anulação recusada.']);}
  finally{setBusy(false);}
 };

 const mismatchRegistration=stage==='print'&&editable&&canIssue&&errs.length===1
  ? /^O nome da matrícula ([A-Za-z0-9][A-Za-z0-9./_-]{0,63}) difere da base\. Confira a planilha ou selecione o aluno pela busca\.$/.exec(errs[0])?.[1]
  : undefined;
 const mismatchStudent=mismatchRegistration?students.find(student=>
  student.selected&&!student.id&&rosterKey(student)==='matricula:'+mismatchRegistration.toLowerCase()
 ):undefined;
 const compareNames=async(student:Student)=>{
  setBusy(true);setMsg('');
  try{
   const roster=await loadAuthorizedClassRoster({institutionId,courseId,disciplineId:discipline,classLabel:detail.classLabel,forPrinting:true});
   const key=rosterKey(student);
   const matches=roster.students.filter(candidate=>rosterKey(candidate)===key);
   if(matches.length!==1){
    setMsg('A busca da turma não retornou um cadastro único para essa matrícula. Confira a planilha e o cadastro antes de emitir.');
    return;
   }
   setOfficialMatch({registration:key,importedName:student.name,officialName:matches[0].name});
  }catch(e){setMsg(e instanceof Error?e.message:'Consulta à turma indisponível.');}
  finally{setBusy(false);}
 };
 const positions=current?objectivePositions(detail.variantMap,questions,current.variant):[];
 const check=current&&seq?parseAnswerString(seq,positions):{answers:{}};
 const pending=papers.filter(p=>!p.sheetId).length;
 if(stage==="results")return null;
 return <section aria-label="Cadernos com QR" style={{border:'1px solid '+line,borderRadius:12,padding:14,margin:'14px 0',background:'#FAFCFF'}}>
  <h4 style={{margin:'0 0 6px'}}>{stage==='print'?'Imprimir cadernos individuais':'Corrigir cartões'}</h4>
  {stage==='correct'&&<p style={{fontSize:13,margin:'0 0 8px'}}>{pending} de {papers.length} cartão(ões) com lançamento pendente.</p>}
  {msg&&<p role="status" style={{fontSize:13,background:'#F5F9FF',padding:'8px 12px',borderRadius:8}}>{msg}</p>}
  {errs.length>0&&<div role="alert" style={{background:'#FFF0F0',padding:10,borderRadius:9,color:'#982F2F',fontSize:13}}><ul style={{margin:0}}>{errs.map((e,i)=><li key={i}>{e}</li>)}</ul>
   {mismatchStudent&&(officialMatch?.registration===rosterKey(mismatchStudent)&&officialMatch.importedName===mismatchStudent.name
    ? <>
     <dl style={{display:'flex',gap:16,flexWrap:'wrap'}}>
      <div><dt>Nome na planilha</dt><dd style={{margin:0}}>{officialMatch.importedName}</dd></div>
      <div><dt>Nome no cadastro</dt><dd style={{margin:0}}>{officialMatch.officialName}</dd></div>
     </dl>
     <button type="button" style={btn(true)} disabled={busy} onClick={()=>{
      setStudents(all=>all.map(row=>rosterKey(row)===officialMatch.registration?{...row,name:officialMatch.officialName}:row));
      setRosterConfirmed(false);setOfficialMatch(null);setErrs([]);
      setMsg('Nome atualizado para esta impressão. Confira a lista e confirme antes de gerar o PDF.');
     }}>Usar nome do cadastro</button>
    </>
    : <button type="button" style={{...btn(false),marginTop:8}} disabled={busy} onClick={()=>void compareNames(mismatchStudent)}>Comparar nomes</button>)}
  </div>}
  {stage==='print'&&canIssue&&!mode&&<p role="alert" style={{fontSize:13,color:'#982F2F'}}>O mapa de versões desta aplicação não corresponde a nenhum embaralhamento do caderno; a emissão com QR fica indisponível.</p>}

  {stage==='print'&&editable&&canIssue&&<div style={{display:'grid',gap:8,marginTop:8}}>
    <p style={{margin:0}}>Prova: <strong>{detail.title}</strong> · Turma: <strong>{detail.classLabel}</strong></p>
    <h5 style={{margin:'8px 0 0',fontSize:16}}>2. Conferir alunos</h5>
    <button type="button" style={btn(!students.length&&!extra.trim())} disabled={busy} onClick={()=>void loadRoster()}>Buscar alunos da turma</button>
    <details>
     <summary>Usar uma planilha</summary>
     <div style={{display:'grid',gap:8,marginTop:8}}>
     <label style={btn(false)}>Importar lista de alunos
      <input type="file" accept=".xlsx,.csv" aria-label="Importar lista de alunos em Excel ou CSV" disabled={busy}
       style={{display:'block',fontSize:12,maxWidth:'100%'}} onChange={event=>{
        const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void importRoster(file);
       }}/>
     </label>

     <button type="button" style={btn(false)} disabled={busy} onClick={downloadRosterTemplate}>Baixar modelo da lista</button>
     <p style={{fontSize:13,margin:0}}>Use Excel ou CSV com nome e matrícula. No Excel, formate a matrícula como texto para manter os zeros à esquerda.</p>
     </div>
    </details>
    {students.length>0&&<>
     <p style={{fontSize:13,margin:0}}>{students.filter(s=>s.selected).length} aluno(s) selecionado(s) · até 120 por PDF</p>
     <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button type="button" disabled={busy} onClick={()=>setStudents(all=>all.map(s=>({...s,selected:true})))}>Selecionar todos</button>
      <button type="button" disabled={busy} onClick={()=>setStudents(all=>all.map(s=>({...s,selected:false})))}>Limpar seleção</button>
     </div>
     <div style={{maxHeight:220,overflow:'auto',border:'1px solid '+line,borderRadius:8,padding:8}}>
      {students.map(s=><label key={rosterKey(s)} style={{display:'flex',gap:8,padding:'3px 0',fontSize:13}}>
       <input type="checkbox" checked={s.selected} disabled={busy} onChange={e=>setStudents(all=>all.map(x=>rosterKey(x)===rosterKey(s)?{...x,selected:e.target.checked}:x))}/>
       <span>{s.name} · {s.registration||'Sem matrícula'} <small>· {s.id?s.verified?'Base conferida':'Base · conferir cadastro':'Planilha'}</small></span>
       {papers.some(p=>(s.id&&p.studentId===s.id)||(s.registration&&p.enrollment?.trim().toLowerCase()===s.registration.toLowerCase()))&&
        <small style={{color:'#7A4B00'}}> · já tem caderno</small>}
      </label>)}
     </div>
     <label style={{fontSize:13}}>
      <input type="checkbox" checked={rosterConfirmed} disabled={busy} onChange={event=>setRosterConfirmed(event.target.checked)}/>{' '}
      Conferi os nomes e as matrículas dos alunos selecionados.
     </label>
    </>}
    <details>
     <summary>Digitar ou colar nomes</summary>
     <label style={{fontSize:13,fontWeight:600}}>Um nome por linha
      <textarea style={{...input,minHeight:60}} value={extra} onChange={e=>setExtra(e.target.value)} /></label>
    </details>
    <h5 style={{margin:'8px 0 0',fontSize:16}}>3. Gerar PDF para impressão</h5>
    <p style={{fontSize:12,color:'#64748b',margin:0}}>As versões são distribuídas alternadamente ({Object.keys(detail.variantMap).sort().join(', ')}). O PDF usa o caderno validado desta aplicação (versão {detail.revision}).</p>
    {pendingPdf
     ? <button type="button" style={btn(true)} disabled={busy} onClick={()=>void retryPdf()}>Tentar baixar os cadernos já emitidos</button>
     : <button type="button" style={btn(true)} disabled={busy||!mode||(students.some(s=>s.selected)?!rosterConfirmed:!extra.trim())} onClick={()=>void issue()}>{busy?'Processando…':'Gerar PDF com QR'}</button>}
   </div>}

  {stage==='correct'&&editable&&<div style={{display:'grid',gap:10,marginTop:8}}>
    <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
     <label style={{...btn(true),display:'inline-block'}}>📷 Fotografar cartão (leitura automática)
      <input hidden type="file" accept="image/*" capture="environment" disabled={busy||!editable}
       onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(f)void fromCardPhoto(f);}}/></label>
     <small style={{color:'#64748b'}}>Lê o QR e as bolinhas pela foto. Marcações duvidosas ficam com "?" para você confirmar.</small>
    </div>
    <details><summary>Ler ou digitar apenas o código QR</summary>
    <QrPaperScanner disabled={busy} onCode={code=>{
     // Código digitado após foto sem QR legível: mantém a foto para ler as bolinhas; QR lido pela câmera descarta a foto pendente.
     if(!/^[A-Z0-9]{8}$/.test(normalizeScannedCode(code)))photoRef.current=null;
     void openCode(code);}}/>
    </details>
    {omrNotes.length>0&&<ul style={{fontSize:13,margin:0,background:'#FFFBEB',padding:'8px 12px 8px 26px',borderRadius:8}}>{omrNotes.map((n,i)=><li key={i}>{n}</li>)}</ul>}
    {current&&<div style={{border:'2px solid '+blue,borderRadius:10,padding:12,background:'#fff'}}>
     <strong>{current.label}</strong>{current.enrollment&&<> · {current.enrollment}</>} · versão <strong>{current.variant}</strong> · caderno {short(current.shortCode)}
     {current.sheetId&&<small style={{color:'#7A4B00'}}> · já lançado; salvar substitui</small>}
     <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))',gap:8,marginTop:8}}>
      <label style={{fontSize:13,fontWeight:600}}>Objetivas ({positions.length}) na ordem do cartão
       <input autoFocus style={{...input,fontFamily:'monospace',letterSpacing:2}} value={seq} disabled={!editable}
        onChange={e=>setSeq(e.target.value.toUpperCase())} placeholder={'-'.repeat(positions.length)} aria-invalid={Boolean(check.error)}/>
       <small style={{color:check.error?'#982F2F':'#64748b'}}>{check.error||'"-" branco · "*" dupla marcação'}</small></label>
      {discursivePositions(detail.variantMap,questions,current.variant).map(p=><label key={p.questionId} style={{fontSize:13,fontWeight:600}}>
       Discursiva nº {p.n} (máx. {questions.find(q=>q.id===p.questionId)?.points})
       <input style={input} inputMode="decimal" value={disc[p.questionId]||''} disabled={!editable} onChange={e=>setDisc(d=>({...d,[p.questionId]:e.target.value}))} placeholder="—"/></label>)}
     </div>
     <div style={{display:'flex',gap:8,marginTop:8}}>
      {editable&&<button type="button" style={btn(true)} disabled={busy} onClick={()=>void save()}>Salvar e ler o próximo</button>}
      <button type="button" style={btn(false)} onClick={()=>setCurrent(null)}>Cancelar</button>
     </div>
     {!editable&&<p style={{fontSize:12,color:'#64748b'}}>Aplicação encerrada: só consulta.</p>}
    </div>}
   </div>}
    {stage==='correct'&&papers.length>0&&<div style={{overflowX:'auto'}}><table style={{width:'100%',borderCollapse:'collapse',fontSize:13}}>
     <thead><tr style={{textAlign:'left',borderBottom:'2px solid '+line}}><th style={{padding:5}}>Aluno</th><th style={{padding:5}}>Versão</th><th style={{padding:5}}>Código</th><th style={{padding:5}}>Lançamento</th><th/></tr></thead>
     <tbody>{papers.map(p=><tr key={p.paperId} style={{borderBottom:'1px solid '+line}}>
      <td style={{padding:5}}>{p.label}</td><td style={{padding:5}}>{p.variant}</td><td style={{padding:5,fontFamily:'monospace'}}>{short(p.shortCode)}</td>
      <td style={{padding:5}}>{p.sheet?Number(p.sheet.total).toFixed(2)+' / '+Number(p.sheet.max).toFixed(2):'pendente'}</td>
      <td style={{padding:5}}>{editable&&canManage&&<button type="button" style={{...btn(false),padding:'3px 8px'}} disabled={busy} onClick={()=>void annul(p)}>Anular</button>}</td>
     </tr>)}</tbody></table></div>}
 </section>;
}
