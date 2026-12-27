import {supabase} from '@/lib/supabase';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import './avalia-wizard.css';
import {QuestionImageField} from './QuestionImageField';
import QuestionSpreadsheetImport from './QuestionSpreadsheetImport';
import {isBlankQuestion,type HeaderValues} from './question-template';
import ClassBatchPublisher from './ClassBatchPublisher';
import {buildReviewPdf,downloadPdf} from './individualized-pdf';
import RuleCurationPanel from './RuleCurationPanel';
import type {CurationDecision} from './curation-decision';
import TeacherQuestionComposer from './TeacherQuestionComposer';
import QuestionBankPanel from './QuestionBankPanel';
import type {QuestionDraft} from './question-draft';
import {saveAssessmentDraft,loadAssessmentDraft,listAssessmentDrafts,editableQuestionsFromSnapshot,snapshotHasImages,type DraftReceipt,type DraftSummary,type StoredAssessmentDraft} from './draft-api';
import {uploadQuestionImage,downloadDraftImages,type RestoredImage,type UploadedImageReceipt} from './private-image-upload';
import {receiptScopeKey,reusableReceipt,type ScopedImageReceipt} from './receipt-cache';
import type {Difficulty,Purpose} from './longitudinal-engine';
import {analyzeDeclaredDraft,type PedagogicalDraft} from './declared-analysis';
import PedagogicalParameters from './PedagogicalParameters';
import SavedPreview from './SavedDraftPreview';
import ChecklistPanel from './ChecklistPanel';
import {ReviewHistory} from './CollegiateReviewPanel';
import ApplicationPanel from './ApplicationPanel';
import {listApplications,type ApplicationSummary} from './application-api';
import type {ReactNode} from 'react';
import CompetencyDiagnosisPanel from './CompetencyDiagnosisPanel';
import {mergeIntoCatalog} from './competency-key';
import {BLOOM_LABELS,classifyBloom} from './bloom';
import AssemblyPanel from './AssemblyPanel';
import RecoveryPanel from './RecoveryPanel';
import ReadinessRiskPanel from './ReadinessRiskPanel';
import ScientificObservatory from './ScientificObservatory';
import {checkAssessment} from './item-checklist';
import {loadReviewHistory,releaseAssessment,resumeAssessment,type ReviewEvent} from './review-api';
import {importOfficialCurriculum} from './curriculum-import-api';
import {mapCurriculumToAssessment,type CurriculumImport} from './curriculum-import';

export interface Avalia360StudioProps {
 institutionId:string;
 courses:Array<{id:string;name:string}>;
 /** Nome impresso nos cadernos registrados. */
 institutionName?:string;
 /** No modo demonstração, o adaptador da prévia usa apenas dados locais. */
 previewMode?:boolean;
 institutionalPersistence?:boolean;
 moduleBI?:ReactNode;
 canDeleteAssessments?:boolean;
}
const blue='#164B92',light='#EFF5FC',line='#DCE7F4';
const labelStyle={display:'grid',gap:5,fontWeight:600,fontSize:13} as const;
const inputStyle={padding:'10px 12px',border:'1px solid '+line,borderRadius:8,minWidth:0,width:'100%',background:'#fff'} as const;
const cardStyle={background:'#fff',border:'1px solid '+line,borderRadius:14,padding:18,marginBottom:16} as const;
const initial=(disciplineId:string):QuestionDraft=>({
 id:crypto.randomUUID(),disciplineId,kind:'objetiva',statement:'',
 options:['A','B','C','D','E'].map(id=>({id,text:''})),correctOptionId:'',
 answerJustification:'',rubric:'',expectedAnswer:'',answerLines:8,topicIds:[],competencyIds:[],purpose:['formativa'],
 estimatedDifficulty:3,points:1,examTags:[],images:[]
});
function checkDraft(questions:QuestionDraft[]):string[]{
 const errors:string[]=[];
 if(!questions.length)errors.push('Inclua ao menos uma questão.');
 questions.forEach((q,i)=>{
  const ref='Questão '+(i+1)+': ';
  if(q.statement.trim().length<10)errors.push(ref+'o enunciado precisa de pelo menos 10 caracteres.');
  if(!Number.isFinite(q.points)||q.points<=0)errors.push(ref+'a pontuação deve ser positiva.');
  if(!q.purpose.length)errors.push(ref+'informe a finalidade pedagógica.');
  if(q.kind==='objetiva'){
   if(q.options.length<2||q.options.some(o=>!o.text.trim()))
    errors.push(ref+'preencha todas as alternativas.');
   if(!q.options.some(o=>o.id===q.correctOptionId))
    errors.push(ref+'defina uma alternativa correta.');
   if(!q.answerJustification?.trim())errors.push(ref+'justifique o gabarito da objetiva.');
  }else{
   if(!q.rubric.trim()&&!q.rubricCriteria?.length)errors.push(ref+'informe a rubrica da discursiva.');
   if(!Number.isInteger(q.answerLines??8)||(q.answerLines??8)<3||(q.answerLines??8)>60)errors.push(ref+'informe entre 3 e 60 linhas de resposta.');
   if(!q.expectedAnswer?.trim())errors.push(ref+'informe o padrão de resposta esperado.');
  }
  q.images.forEach((m,j)=>{
   if(!m.altText.trim())errors.push(ref+'a imagem '+(j+1)+' exige descrição acessível.');
   if(m.rightsStatus==='nao_informado')errors.push(ref+'declare o direito de uso da imagem '+(j+1)+'.');
   if(m.placement==='alternativa'&&!q.options.some(o=>o.id===m.alternativeId))
    errors.push(ref+'imagem vinculada a alternativa inexistente.');
  });
 });
 return errors;
}
function LocalFigure({file,alt,caption}:{file:File;alt:string;caption?:string}){
 const [src,setSrc]=useState('');
 useEffect(()=>{
  const url=URL.createObjectURL(file);
  setSrc(url);
  return ()=>URL.revokeObjectURL(url);
 },[file]);
 return <figure style={{margin:'12px 0',padding:10,background:'#fff',borderRadius:8}}>
  {src&&<img src={src} alt={alt||'Figura sem descrição'} style={{display:'block',width:'auto',maxWidth:'100%',maxHeight:340,objectFit:'contain'}}/>}
  <figcaption style={{fontSize:12,marginTop:5,color:'#41566F'}}>{caption||alt}</figcaption>
 </figure>;
}
/** Impressão digital do que é salvo: indica alterações ainda não gravadas. */
function fingerprintOf(v:{questions:QuestionDraft[];title:string;period:string;purpose:string;instructions:string;teacherName:string;pedagogy:PedagogicalDraft}){
 return JSON.stringify({...v,title:v.title.trim(),period:v.period.trim(),instructions:v.instructions.trim(),teacherName:v.teacherName.trim(),
  questions:v.questions.map(q=>({...q,images:q.images.map(({file:_file,...meta})=>meta)}))});
}
const statusLabel={draft:'rascunho',submitted:'aguardava revisão anterior',validated:'validado',archived:'arquivado'} as const;
export default function Avalia360Studio({institutionId,courses,institutionName,previewMode=false,institutionalPersistence=true,moduleBI,canDeleteAssessments=false}:Avalia360StudioProps){
 const persistenceAvailable=previewMode||institutionalPersistence;
 const [courseId,setCourseId]=useState('');
 const [reviewPdfBusy,setReviewPdfBusy]=useState(false);
 const [reviewPdfError,setReviewPdfError]=useState('');
 const [disciplineId,setDisciplineId]=useState('');
 const [title,setTitle]=useState('');
 const [instructions,setInstructions]=useState('');
 const [accountName,setAccountName]=useState('');
 const [editedTeacherName,setEditedTeacherName]=useState<string|null>(null);
 const teacherName=editedTeacherName??accountName;
 useEffect(()=>{
  if(previewMode)return;
  let active=true;
  void supabase.auth.getUser().then(({data})=>{
   if(!active)return;
   const metadata=data.user?.user_metadata;
   const name=[metadata?.full_name,metadata?.name].find(value=>typeof value==='string'&&value.trim());
   if(typeof name==='string')setAccountName(name.trim());
  }).catch(()=>{/* O campo continua disponível para preenchimento manual. */});
  return()=>{active=false;};
 },[previewMode]);
 const [period,setPeriod]=useState('2027/1');
 const [purpose,setPurpose]=useState<Purpose>('formativa');
 const [pedagogy,setPedagogy]=useState<PedagogicalDraft>({
  currentPeriod:1,targetDifficulty:3,purpose:'formativa',examFocus:'',
  requiredCompetencyIds:[],requiredTopicIds:[],competencies:[],topics:[],relations:[]
 });
 const [curriculumSource,setCurriculumSource]=useState<{buildId:string;version:number;ready:boolean}|null>(null);
 const [curriculumMessage,setCurriculumMessage]=useState('');
 const [curriculumBusy,setCurriculumBusy]=useState(false);
 const [analysisVisible,setAnalysisVisible]=useState(false);
 const [step,setStep]=useState<1|2|3>(1);
 const [questions,setQuestions]=useState<QuestionDraft[]>([]);
 const [curationHistory,setCurationHistory]=useState<CurationDecision[]>([]);
 const [activeIndex,setActiveIndex]=useState(0);
 const [preview,setPreview]=useState(false);
 const [receipt,setReceipt]=useState<DraftReceipt|null>(null);
 const [loaded,setLoaded]=useState<StoredAssessmentDraft|null>(null);
 const [lookupId,setLookupId]=useState('');
 const [listDiscipline,setListDiscipline]=useState('');
 const [drafts,setDrafts]=useState<DraftSummary[]|null>(null);
 const [savedFingerprint,setSavedFingerprint]=useState<string|null>(null);
 const [reviewEvents,setReviewEvents]=useState<ReviewEvent[]|null>(null);
 const [applying,setApplying]=useState<string|null>(null);
 const [task,setTask]=useState<'prepare'|'print'|'correct'>('prepare');
 const [view,setView]=useState<'list'|'editor'|'bi'|'observatory'>(previewMode?'editor':'list');
 const [selectedApplication,setSelectedApplication]=useState<ApplicationSummary|null>(null);
 const [applications,setApplications]=useState<ApplicationSummary[]>([]);
 const [applicationsError,setApplicationsError]=useState('');
 const [applicationsLoading,setApplicationsLoading]=useState(false);
 useEffect(()=>{
  setApplications([]);
  setApplicationsError('');
  if(previewMode||!institutionalPersistence||!courseId||view!=='list'||applying||selectedApplication)return;
  let active=true;
  setApplicationsLoading(true);
  void listApplications(institutionId,courseId).then(result=>{
   if(active)setApplications(result);
  }).catch(error=>{
   if(active)setApplicationsError(error instanceof Error?error.message:'Não foi possível consultar as aplicações.');
  }).finally(()=>{if(active)setApplicationsLoading(false);});
  return()=>{active=false;};
 },[institutionId,courseId,view,applying,selectedApplication,previewMode,institutionalPersistence]);
 const [diagnosisFor,setDiagnosisFor]=useState<string|null>(null);
 const [assembling,setAssembling]=useState(false);
 const [recoveryFor,setRecoveryFor]=useState<string|null>(null);
 const [readinessOpen,setReadinessOpen]=useState(false);
 const [errors,setErrors]=useState<string[]>([]);
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState('');
 const uploads=useRef(new Map<string,ScopedImageReceipt>());
 useEffect(()=>{setReceipt(null);setLoaded(null);setQuestions([]);setInstructions('');setStep(1);setCurationHistory([]);setPreview(false);uploads.current.clear();setStatus('');setDrafts(null);setSavedFingerprint(null);setReviewEvents(null);setApplying(null);setSelectedApplication(null);setCurriculumSource(null);setCurriculumMessage('');setPedagogy(p=>({...p,competencies:[],topics:[],requiredCompetencyIds:[],requiredTopicIds:[],relations:[]}));},[institutionId,courseId]);
 const update=useCallback((change:Partial<QuestionDraft>)=>{
  setQuestions(all=>all.map((q,i)=>i===activeIndex?{...q,...change}:q));
  setLoaded(null);
 },[activeIndex]);
 const add=()=>{
  // É permitido começar um rascunho sem disciplina; o salvamento exige associação posterior.
  const newQuestion=initial(disciplineId.trim());
  setQuestions(all=>[...all,newQuestion]);
  setActiveIndex(questions.length);
  setErrors([]);
  setPreview(false);
 };
 /** Aplica a aba Cabeçalho da planilha. Curso e disciplina já escolhidos não são trocados (trocar reinicia o caderno). */
 const applySheetHeader=(h:HeaderValues):string[]=>{
  const notes:string[]=[], applied:string[]=[];
  const norm=(v:string)=>v.trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const course=h['Curso'];
  if(course){
   const current=courses.find(c=>c.id===courseId);
   if(!current)notes.push(`Curso da planilha: “${course}”. Selecione o curso no passo 1.`);
   else if(norm(current.name)!==norm(course))notes.push(`O curso da planilha (“${course}”) difere do selecionado (“${current.name}”); foi mantido o selecionado.`);
  }
  const discipline=h['Disciplina'];
  if(discipline){
   if(!disciplineId.trim()){setDisciplineId(discipline);applied.push('disciplina');}
   else if(norm(disciplineId)!==norm(discipline))notes.push(`A disciplina da planilha (“${discipline}”) difere da informada (“${disciplineId}”); foi mantida a informada.`);
  }
  const semester=h['Semestre'];
  if(semester){if(/^\d{4}\/[12]$/.test(semester)){setPeriod(semester);applied.push('semestre');}else notes.push(`Semestre “${semester}” ignorado: use AAAA/1 ou AAAA/2.`);}
  const p=h['Finalidade predominante'];
  if(p){const v=norm(p);if(v==='diagnostica'||v==='formativa'||v==='somativa'){setPurpose(v);applied.push('finalidade');}else notes.push(`Finalidade “${p}” ignorada.`);}
  if(h['Título da avaliação']){setTitle(h['Título da avaliação']);applied.push('título');}
  if(h['Nome do professor']){setEditedTeacherName(h['Nome do professor']);applied.push('professor');}
  if(h['Instruções da avaliação']){setInstructions(h['Instruções da avaliação']);applied.push('instruções');}
  if(applied.length)notes.unshift(`Cabeçalho aplicado da planilha: ${applied.join(', ')}.`);
  return notes;
 };
 const generateReviewPdf=async()=>{
  setReviewPdfBusy(true);setReviewPdfError('');
  try{
   const bytes=await buildReviewPdf({
    institutionName:institutionName||'Vértice Educação Superior',
    courseName:courses.find(c=>c.id===courseId)?.name||'',
    discipline:disciplineId,title,teacherName,instructions,semester:period,questions,
   });
   downloadPdf(bytes,'Avalia360-Previa-'+title);
  }catch(error){
   setReviewPdfError(error instanceof Error?error.message:'Não foi possível gerar a prévia em PDF.');
  }finally{setReviewPdfBusy(false);}
 };
 const remove=(index:number)=>{
  setQuestions(all=>all.filter((_,i)=>i!==index));
  setActiveIndex(0);setErrors([]);setLoaded(null);
 };
 const setDiscipline=(value:string)=>{
  setDisciplineId(value);
  // Rascunhos são gravados por disciplina: trocar a disciplina inicia um novo caderno.
  setReceipt(null);setDrafts(null);setLoaded(null);setSavedFingerprint(null);setReviewEvents(null);
  setCurriculumSource(null);
  setCurriculumMessage('');
  setPedagogy(p=>({...p,competencies:[],topics:[],requiredCompetencyIds:[],requiredTopicIds:[],relations:[]}));
  if(questions.length) setQuestions(all=>all.map(q=>({...q,disciplineId:value,competencyIds:[],topicIds:[]})));
 };
 const importCurriculum=async()=>{
  if(!courseId||!disciplineId.trim()){
   setCurriculumMessage('Selecione curso e disciplina antes de importar.');return;
  }
  setCurriculumBusy(true);setCurriculumMessage('');
  try{
   let result:CurriculumImport;
   if(previewMode){
    const buildId='demo-matriz-curricular';
    result=mapCurriculumToAssessment({
     institutionId,courseId,disciplineName:disciplineId,
     build:{id:buildId,institution_id:institutionId,course_id:courseId,version:1,status:'published'},
     competencies:[
      {id:'demo-competencia-1',build_id:buildId,code:'C1',title:'Interpretar e aplicar conhecimentos da disciplina',origin_period:1,period_status:'validated'},
      {id:'demo-competencia-2',build_id:buildId,code:'C2',title:'Analisar situações-problema e fundamentar decisões',origin_period:2,period_status:'proposed'}
     ],
     links:[
      {competency_id:'demo-competencia-1',discipline_name:disciplineId},
      {competency_id:'demo-competencia-2',discipline_name:disciplineId}
     ]
    });
   }else result=await importOfficialCurriculum({institutionId,courseId,disciplineName:disciplineId,assumedPeriod:pedagogy.currentPeriod});
   if(!result.competencies.length){
    setCurriculumMessage(result.warnings.join(' ')||'Nenhuma competência vinculada a esta disciplina.');return;
   }
   const ids=new Set(result.competencies.map(c=>c.id));
   setPedagogy(p=>({...p,competencies:result.competencies,
    requiredCompetencyIds:result.competencies.map(c=>c.id),
    relations:p.relations.filter(r=>ids.has(r.sourceCompetencyId)&&ids.has(r.targetCompetencyId))
   }));
   setQuestions(all=>all.map(q=>({...q,competencyIds:q.competencyIds.filter(id=>ids.has(id))})));
   setCurriculumSource({buildId:result.buildId,version:result.buildVersion,ready:result.ready});
   setAnalysisVisible(false);
   setCurriculumMessage(
    (previewMode?'Exemplo fictício, sem consulta à base da Vértice. ':'')+
    result.competencies.length+' competência(s) importada(s), matriz versão '+result.buildVersion+'. '+
    (result.ready?'Períodos de origem marcados como validados no catálogo.':'Importação provisória; não equivale à homologação do PPC. ')+
    result.warnings.join(' ')
   );
  }catch(e){setCurriculumMessage(e instanceof Error?e.message:'Não foi possível importar a matriz.');}
  finally{setCurriculumBusy(false);}
 };
 const q=questions[activeIndex];
 const previewAnalysis=analysisVisible?analyzeDeclaredDraft({
  institutionId,courseId,disciplineId,questions,
  config:{...pedagogy,purpose}
 }):null;
 const invalidCatalog=pedagogy.competencies.some(c=>!c.code.trim()||!c.title.trim()||!Number.isInteger(c.period)||c.period<1)
  ||pedagogy.topics.some(t=>!t.title.trim()||!Number.isInteger(t.period)||t.period<1);
 const total=questions.reduce((s,x)=>s+x.points,0);
 const save=async()=>{
  if(!courseId){setErrors(['Selecione o curso.']);return;}
  if(!disciplineId.trim()){setErrors(['Informe a disciplina.']);return;}
  const issues=checkDraft(questions);
  if(invalidCatalog)issues.push('Complete os códigos, títulos e períodos dos dados pedagógicos declarados.');
  if(title.trim().length<3)issues.unshift('Informe um título com pelo menos 3 caracteres.');
  if(period.trim().length<3)issues.unshift('Informe o semestre letivo.');
  if(issues.length){setErrors(issues);setPreview(false);return;}
  const fingerprintAtSave=fingerprintOf({questions,title,period,purpose,instructions,teacherName,pedagogy});
  setBusy(true);setErrors([]);setStatus('Preparando rascunho…');
  try {
   const grouped:Record<string,Array<{localId:string;receipt:UploadedImageReceipt}>>={};
   for(const question of questions){
    grouped[question.id]=[];
    for(const image of question.images){
     const context={institutionId,courseId,disciplineId,questionId:question.id};
     const cached=reusableReceipt(uploads.current.get(image.localId),image.file,context);
     setStatus('Verificando anexo de '+question.id.slice(0,8)+'…');
     const actual=cached||await uploadQuestionImage(image.file,context);
     if(!cached)uploads.current.set(image.localId,{file:image.file,receipt:actual,scopeKey:receiptScopeKey(context)});
     grouped[question.id].push({localId:image.localId,receipt:actual});
    }
   }
   setStatus(previewMode?'Guardando demonstração neste navegador…':'Salvando versão no Supabase…');
   const out=await saveAssessmentDraft({institutionId,courseId,disciplineId,
     ...(receipt?{draftId:receipt.id,expectedRevision:receipt.revision}:{}),
     questions,uploadedImages:grouped,
     ...(curriculumSource&&!previewMode?{buildId:curriculumSource.buildId}:{}),
     assessmentMeta:{title:title.trim(),teacherName:teacherName.trim(),instructions:instructions.trim(),semester:period.trim(),purpose,
      declaredPedagogy:{...pedagogy,purpose},curationHistory:curationHistory.slice(-150),
      ...(curriculumSource?{curriculumSource}: {})}});
   if(!out.ok){setStatus('Falha no salvamento.');setErrors([out.error.message]);return;}
   setReceipt(out.receipt);setSavedFingerprint(fingerprintAtSave);setStatus((previewMode?'Demonstração local salva':'Rascunho salvo')+' na versão '+out.receipt.revision+'.');
   setLoaded(null);
   return out.receipt;
  }catch(e){setStatus('Salvamento não concluído.');setErrors([e instanceof Error?e.message:'Falha ao conectar ao armazenamento privado.']);}
  finally{setBusy(false);}
 };
 const reopen=async(draftId?:string,scope=disciplineId)=>{
  const id=(draftId||receipt?.id||'').trim();
  if(!id){setErrors(['Informe o identificador do rascunho.']);return;}
  if(!courseId||!scope.trim()){setErrors(['Selecione curso e disciplina do rascunho.']);return;}
  setBusy(true);setErrors([]);setStatus(previewMode?'Consultando rascunho local…':'Reabrindo rascunho autorizado…');
  const found=await loadAssessmentDraft({institutionId,courseId,disciplineId:scope,draftId:id});
  if(found.ok){
   setLoaded(found.draft);
   setStatus(previewMode?'Rascunho local recuperado em modo de consulta.':'Rascunho recuperado do Supabase em modo de consulta.');
  }else{setStatus('Não foi possível reabrir.');setErrors([found.error.message]);}
  setBusy(false);
 };
 const listDrafts=async()=>{
  const scope=listDiscipline.trim();
  if(!courseId||!scope){setErrors(['Selecione curso e disciplina para listar os rascunhos.']);return;}
  setBusy(true);setErrors([]);setStatus('Consultando rascunhos salvos…');
  const found=await listAssessmentDrafts({institutionId,courseId,disciplineId:scope});
  if(found.ok){setDrafts(found.drafts);setStatus(found.drafts.length?found.drafts.length+' rascunho(s) encontrado(s) nesta disciplina.':'Nenhum rascunho salvo nesta disciplina.');}
  else{setStatus('Não foi possível listar.');setErrors([found.error.message]);}
  setBusy(false);
 };
 const continueEditing=async(id:string,scope=disciplineId)=>{
  if(!courseId||!scope.trim()){setErrors(['Selecione curso e disciplina do rascunho.']);return;}
  setBusy(true);setErrors([]);setStatus('Carregando rascunho para edição…');
  const found=await loadAssessmentDraft({institutionId,courseId,disciplineId:scope,draftId:id});
  if(!found.ok){setBusy(false);setStatus('Não foi possível reabrir.');setErrors([found.error.message]);return;}
  setView('editor');
  setDisciplineId(scope);
  if(found.draft.status!=='draft'&&found.draft.status!=='submitted'){
   setBusy(false);setLoaded(found.draft);setStatus('Caderno aberto em modo de consulta.');return;
  }
  let restored:Map<string,RestoredImage>|undefined;
  if(snapshotHasImages(found.draft.snapshot)){
   setStatus('Recuperando e conferindo as imagens do armazenamento privado…');
   try{restored=await downloadDraftImages({institutionId,courseId,disciplineId:scope,draftId:id});}
   catch{
    setBusy(false);setLoaded(found.draft);
    setStatus('Caderno aberto em modo de consulta.');
    setErrors(['Não foi possível recuperar as imagens com integridade conferida. Tente novamente; o caderno salvo não foi alterado.']);
    return;
   }
  }
  const rebuilt=editableQuestionsFromSnapshot(found.draft.snapshot,restored);
  if(!rebuilt){
   setBusy(false);setLoaded(found.draft);setStatus('Caderno aberto em modo de consulta.');
   setErrors(['Alguma imagem citada no caderno não está mais disponível no armazenamento privado.']);
   return;
  }
  let editableReceipt:DraftReceipt={id:found.draft.id,revision:found.draft.revision,status:found.draft.status};
  if(editableReceipt.status==='submitted'){
   try{editableReceipt=await resumeAssessment(institutionId,courseId,editableReceipt);}
   catch(error){
    setBusy(false);setErrors([error instanceof Error?error.message:'Não foi possível retomar a edição.']);
    setStatus('Caderno salvo preservado.');return;
   }
  }
  setBusy(false);
  const editable=rebuilt.questions;
  const meta=found.draft.snapshot.meta||{};
  uploads.current.clear();
  // Comprovantes recuperados: ao salvar, a imagem é reaproveitada sem novo envio.
  for(const r of rebuilt.receipts)uploads.current.set(r.localId,{file:r.file,receipt:r.receipt,
   scopeKey:receiptScopeKey({institutionId,courseId,disciplineId:scope,questionId:r.questionId})});
  setQuestions(editable);setActiveIndex(0);
  setTitle(meta.title||'');setPeriod(meta.semester||'');setInstructions(meta.instructions||'');
  if(meta.teacherName)setEditedTeacherName(meta.teacherName);
  if(meta.purpose==='diagnostica'||meta.purpose==='formativa'||meta.purpose==='somativa')setPurpose(meta.purpose);
  if(meta.declaredPedagogy)setPedagogy(meta.declaredPedagogy);
  setCurationHistory(Array.isArray(meta.curationHistory)?meta.curationHistory:[]);
  setCurriculumSource(meta.curriculumSource||null);
  setReceipt(editableReceipt);
  const restoredPurpose=(meta.purpose==='diagnostica'||meta.purpose==='formativa'||meta.purpose==='somativa')?meta.purpose:purpose;
  setSavedFingerprint(fingerprintOf({questions:editable,title:meta.title||'',period:meta.semester||'',purpose:restoredPurpose,
   instructions:meta.instructions||'',teacherName:meta.teacherName||teacherName,pedagogy:meta.declaredPedagogy||pedagogy}));
  setReviewEvents(null);
  void loadReviewHistory(institutionId,courseId,found.draft.id).then(setReviewEvents).catch(()=>setReviewEvents(null));
  setLoaded(null);setPreview(false);setStep(2);
  setStatus('Rascunho carregado na versão '+found.draft.revision+'. Ao salvar, será gravada a versão '+(found.draft.revision+1)+'.');
 };
 const deleteAssessment=async(draftId:string|null,title:string)=>{
  if(!canDeleteAssessments||busy)return;
  setBusy(true);setErrors([]);setStatus('');
  const scope={p_institution:institutionId,p_draft:draftId};
  try{
   const preview=await supabase.rpc('vertice_avalia_delete',{...scope,p_action:'preview'});
   if(preview.error)throw new Error(preview.error.message);
   const counts=preview.data as {token:string;assessments:number;applications:number;papers:number;sheets:number};
   if(!counts.assessments){setStatus('Nenhuma avaliação para excluir nesta instituição.');return;}
   const target=draftId?`a avaliação “${title}”`:`todas as ${counts.assessments} avaliações de ${institutionName||'esta instituição'}`;
   if(!window.confirm(`Excluir permanentemente ${target}?\n\nAplicações: ${counts.applications} · Cadernos com QR: ${counts.papers} · Folhas de resposta: ${counts.sheets}. A exclusão invalida os QR e remove os resultados associados.`))return;
   const deleted=await supabase.rpc('vertice_avalia_delete',{...scope,p_action:'delete',p_expected:counts.token});
   if(deleted.error)throw new Error(deleted.error.message);
   setDrafts(previous=>draftId?previous?.filter(d=>d.id!==draftId)??null:[]);
   setApplications(previous=>draftId?previous.filter(a=>a.draftId!==draftId):[]);
   if(!draftId||loaded?.id===draftId)setLoaded(null);
   if(receipt&&(!draftId||receipt.id===draftId)){
    setReceipt(null);setSavedFingerprint(null);setReviewEvents(null);setApplying(null);
    setQuestions([]);setTitle('');setInstructions('');setPreview(false);setStep(1);uploads.current.clear();
   }
   setStatus(draftId?'Avaliação excluída.':`${counts.assessments} avaliações excluídas.`);
  }catch(error){
   setErrors([error instanceof Error?error.message:'Não foi possível excluir a avaliação.']);
  }finally{setBusy(false);}
 };
 const checklist=useMemo(()=>checkAssessment(questions,{
  requiredCompetencyIds:pedagogy.requiredCompetencyIds,requiredTopicIds:pedagogy.requiredTopicIds,
  competencyLabels:Object.fromEntries(pedagogy.competencies.map(c=>[c.id,c.code+' '+c.title])),
  topicLabels:Object.fromEntries(pedagogy.topics.map(t=>[t.id,t.title])),
 },{purpose,period:pedagogy.currentPeriod}),[questions,pedagogy,purpose]);
 const dirty=!receipt||savedFingerprint!==fingerprintOf({questions,title,period,purpose,instructions,teacherName,pedagogy});
 const locked=Boolean(receipt&&receipt.status!=='draft');
 const lastReturn=reviewEvents?.filter(e=>e.action==='returned').slice(-1)[0];
 const validateAndApply=async()=>{
  if(busy||previewMode||!persistenceAvailable||receipt?.status==='archived')return;
  const needsSave=!receipt||(receipt.status==='draft'&&dirty);
  if((!receipt||receipt.status==='draft')&&!checklist.canSubmit){
   setErrors(checklist.issues.filter(issue=>issue.severity==='bloqueio').map(issue=>
    (issue.questionIndex===undefined?'':'Questão '+(issue.questionIndex+1)+': ')+issue.message));
   return;
  }
  const version=needsSave?await save():receipt;
  if(!version)return;
  setBusy(true);setErrors([]);setStatus('Conferindo os dados do caderno…');
  try{
   const out=await releaseAssessment(institutionId,courseId,version);
   setReceipt(out);
   setDrafts(previous=>previous?.map(d=>d.id===out.id?{...d,status:out.status}:d)??null);
   setApplying(out.id);
   setStatus('Caderno validado · versão '+out.revision+'.');
  }catch(e){setStatus('Validação não concluída.');setErrors([e instanceof Error?e.message:'Não foi possível validar o caderno.']);}
  finally{setBusy(false);}
 };
 const closeApplicationView=()=>{
  setApplying(null);setSelectedApplication(null);setView('list');setStatus('');setErrors([]);
  if(disciplineId&&!listDiscipline)setListDiscipline(disciplineId);
 };
 const btn=(primary:boolean)=>({padding:'10px 16px',borderRadius:9,border:'1px solid '+blue,
  background:primary?blue:'#fff',color:primary?'#fff':blue,fontWeight:700,cursor:'pointer'} as const);
 if(!previewMode && courseId && (applying||selectedApplication)){
  const application=selectedApplication;
  return <section className="avalia-wizard">
   <ApplicationPanel key={application?.id||applying} institutionId={institutionId} courseId={courseId}
    discipline={application?.discipline||(view==='list'?listDiscipline.trim():disciplineId)}
    draftId={applying||(application?.status==='open'&&application.canManage!==false?application.draftId:undefined)}
    initialStage={application&&task!=='prepare'?task:undefined} initialApplicationId={application?.id} onClose={closeApplicationView}
    courseName={courses.find(c=>c.id===courseId)?.name||''} institutionName={institutionName}/>
  </section>;
 }
 const deleteButton=(draftId:string|null,title:string)=>canDeleteAssessments&&<button type="button"
  style={{...btn(false),borderColor:'#b84a4a',color:'#982f2f'}} disabled={busy}
  onClick={()=>void deleteAssessment(draftId,title)}>{draftId?'Excluir avaliação':'Excluir todas as avaliações'}</button>;
 const hasUnsavedEdits=dirty&&Boolean(title.trim()||questions.length||instructions.trim());
 const startNew=()=>{
  if(hasUnsavedEdits&&!window.confirm('Iniciar uma nova avaliação e descartar as alterações que ainda não foram salvas?'))return;
  setTitle('');setInstructions('');setEditedTeacherName(null);setQuestions([]);setActiveIndex(0);
  setDisciplineId(listDiscipline.trim());setReceipt(null);setSavedFingerprint(null);setLoaded(null);
  setPreview(false);setStep(1);setStatus('');setErrors([]);setReviewEvents(null);setCurriculumSource(null);
  setCurriculumMessage('');setCurationHistory([]);uploads.current.clear();
  setPurpose('formativa');setPedagogy({currentPeriod:1,targetDifficulty:3,purpose:'formativa',examFocus:'',
   requiredCompetencyIds:[],requiredTopicIds:[],competencies:[],topics:[],relations:[]});
  setView('editor');
 };
 const navigation=!previewMode&&<nav className="avalia-view-nav" aria-label="Navegação do Avalia 360°">
  <button type="button" style={btn(view==='list')} aria-pressed={view==='list'} onClick={()=>{setView('list');setStatus('');setErrors([]);if(disciplineId&&!listDiscipline)setListDiscipline(disciplineId);}}>Minhas avaliações</button>
  {institutionalPersistence&&<button type="button" style={btn(view==='observatory')} aria-pressed={view==='observatory'} onClick={()=>setView('observatory')}>Observatório Científico</button>}
  {moduleBI&&<details><summary>Mais opções</summary><button type="button" style={btn(view==='bi')} aria-pressed={view==='bi'} onClick={()=>setView('bi')}>BI do Avalia 360°</button></details>}
 </nav>;
 if(view==='observatory')return <section className="avalia-wizard">{navigation}<ScientificObservatory key={institutionId} institutionId={institutionId} courses={courses}/></section>;
 if(view==='bi')return <section className="avalia-wizard">{navigation}{moduleBI}</section>;
 if(view==='list')return <section className="avalia-wizard" aria-label="Minhas avaliações">
  {navigation}
  <div style={cardStyle}>
   <h2>O que você quer fazer?</h2>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 190px),1fr))',gap:12}}>
    {([['prepare','Preparar uma prova'],['print','Imprimir cadernos'],['correct','Corrigir provas']] as const).map(([key,label])=>
     <button key={key} type="button" aria-pressed={task===key} style={{...btn(task===key),minHeight:54,fontSize:16}}
      onClick={()=>setTask(key)}>{label}</button>)}
   </div>
  </div>
  <div style={cardStyle}>
   <div className="avalia-view-nav avalia-list-heading">
    <h2>{task==='prepare'?'Minhas avaliações':task==='print'?'1. Selecionar prova e turma':'Selecionar prova para corrigir'}</h2>
    {task==='prepare'&&<div className="avalia-view-nav">
     {hasUnsavedEdits&&<button type="button" style={btn(false)} disabled={busy} onClick={()=>setView('editor')}>Continuar de onde parei</button>}
     <button type="button" style={btn(true)} disabled={busy} onClick={startNew}>Criar prova</button>
    </div>}
   </div>
   <div className="avalia-list-filters">
    <label style={labelStyle}>Curso
     <select style={inputStyle} value={courseId} disabled={busy} onChange={e=>{
      if(hasUnsavedEdits&&!window.confirm('Trocar de curso e descartar as alterações que ainda não foram salvas?'))return;
      setTitle('');setDisciplineId('');setListDiscipline('');setEditedTeacherName(null);setCourseId(e.target.value);
     }}>
      <option value="">Selecione o curso</option>
      {courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
     </select>
    </label>
    {task!=='correct'&&<>
    <label style={labelStyle}>Disciplina do caderno
     <input style={inputStyle} value={listDiscipline} disabled={busy||!courseId}
      onChange={e=>{setListDiscipline(e.target.value);setDrafts(null);setLoaded(null);setStatus('');setErrors([]);}} placeholder="Ex.: Direito Civil I"/>
    </label>
    <button type="button" style={btn(false)} disabled={busy||!courseId||!listDiscipline.trim()||!persistenceAvailable} onClick={()=>void listDrafts()}>Buscar provas salvas</button>
    </>}
   </div>
   {status&&<p role="status">{status}</p>}
   {errors.length>0&&<p role="alert" style={{color:'#982F2F'}}>{errors.join(' ')}</p>}
   {task!=='correct'&&drafts&&drafts.some(d=>task==='prepare'||d.status==='validated')&&<ul className="avalia-records" aria-label="Cadernos salvos">
    {drafts.filter(d=>task==='prepare'||d.status==='validated').map(d=><li key={d.id}>
     <span><strong>{d.title||'Avaliação sem título'}</strong><small>{d.semester} · v{d.revision} · {statusLabel[d.status]}</small></span>
     <div className="avalia-view-nav">
      {(d.status==='draft'||d.status==='submitted')&&<button type="button" style={btn(true)} disabled={busy} onClick={()=>{
       if(hasUnsavedEdits&&d.id!==receipt?.id&&!window.confirm('Abrir este caderno e descartar as alterações que ainda não foram salvas?'))return;
       if(hasUnsavedEdits&&d.id===receipt?.id){setView('editor');return;}
       void continueEditing(d.id,listDiscipline.trim());
      }}>Continuar de onde parei</button>}
      {d.status==='validated'&&<button type="button" style={btn(true)} disabled={busy} onClick={()=>setApplying(d.id)}>{task==='print'?'Informar turma para imprimir':'Registrar aplicação'}</button>}
      <details><summary>Opções</summary>
       <button type="button" style={btn(false)} disabled={busy} onClick={()=>void reopen(d.id,listDiscipline.trim())}>Consultar versão salva</button>
       {deleteButton(d.id,d.title)}
      </details>
     </div>
    </li>)}
   </ul>}
   {!courseId&&task!=='prepare'&&<p>Selecione o curso para ver as provas disponíveis.</p>}
   {courseId&&<section aria-label="Aplicações do curso">
    <h3>{task==='prepare'?'Aplicações do curso':'Provas por turma'}</h3>
    {applicationsLoading&&<p role="status">Carregando aplicações…</p>}
    {applicationsError&&<p role="alert">{applicationsError}</p>}
    {!applicationsLoading&&!applicationsError&&!applications.some(a=>task==='prepare'||(a.status==='open'&&(task==='correct'||a.canManage!==false)))&&
     <p>{task==='print'?'Nenhuma prova com turma disponível para impressão. Busque uma prova validada para informar a turma.':'Nenhuma aplicação disponível neste curso.'}</p>}
    <ul className="avalia-records">
     {applications.filter(a=>task==='prepare'||(a.status==='open'&&(task==='correct'||a.canManage!==false))).map(a=><li key={a.id}>
      <span><strong>{a.title||'Avaliação sem título'}</strong><small>{a.discipline} · {a.classLabel} · {new Date(a.appliedOn+'T12:00:00').toLocaleDateString('pt-BR')} · {a.status==='closed'?'Encerrada':'Em aberto'}</small></span>
      <div className="avalia-view-nav">
       <button type="button" style={btn(true)} disabled={busy} onClick={()=>setSelectedApplication(a)}>{task==='print'?'Imprimir cadernos':task==='correct'||a.canManage===false?'Corrigir provas':a.status==='closed'?'Ver resultados':'Abrir aplicação'}</button>
       {canDeleteAssessments&&<details><summary>Opções</summary>{deleteButton(a.draftId,a.title)}</details>}
      </div>
     </li>)}
    </ul>
   </section>}
   {persistenceAvailable&&<details className="avalia-deep-options">
    <summary>Consultar caderno por ID</summary>
    <div className="avalia-view-nav" style={{marginTop:10}}>
     <label style={labelStyle}>ID do caderno<input value={lookupId} onChange={e=>setLookupId(e.target.value)} style={inputStyle}/></label>
     <button type="button" style={btn(false)} disabled={busy||!courseId||!listDiscipline.trim()||!lookupId.trim()}
      onClick={()=>void reopen(lookupId,listDiscipline.trim())}>Consultar</button>
    </div>
   </details>}
   {canDeleteAssessments&&<details className="avalia-deep-options">
    <summary>Gerenciar avaliações da instituição</summary>
    <p>A exclusão em lote abrange todos os cursos de {institutionName||'esta instituição'}.</p>
    {deleteButton(null,'')}
   </details>}
  </div>
  {loaded&&<SavedPreview value={loaded}/>}
 </section>;
 return <section aria-label="Estúdio de Avaliações 360" className="avalia-wizard">
  {navigation}
  <header className="avalia-hero">
   <h2>{title.trim()||'Nova avaliação'}</h2>
   <p>{[courses.find(c=>c.id===courseId)?.name,disciplineId.trim(),receipt?.status&&statusLabel[receipt.status]].filter(Boolean).join(' · ')||'Preencha os dados da avaliação para começar.'}</p>
  </header>
   <nav className="avalia-steps" aria-label="Etapas da avaliação">
    {([{n:1,label:'Preparar avaliação'},{n:2,label:'Elaborar questões'},{n:3,label:'Revisar e finalizar'}] as const).map(x=>
     <button key={x.n} type="button" className={'avalia-step'+(step===x.n?' active':step>x.n?' done':'')}
      aria-current={step===x.n?'step':undefined} onClick={()=>setStep(x.n)}>
      <span className="avalia-step-index">{step>x.n?'✓':x.n}</span><span>{x.label}</span>
     </button>)}
   </nav>
   <p className="avalia-warning" role="note">{previewMode?
     'Demonstração pública: dados somente neste navegador. Não use nomes reais de alunos nem materiais confidenciais.':
     persistenceAvailable?'Estúdio institucional: rascunhos, imagens e Banco de Questões são gravados no Supabase da Vértice, com acesso restrito à equipe autorizada do curso (MFA obrigatório). Gabaritos não aparecem no caderno do aluno.':
     'Estúdio institucional. Você pode elaborar e revisar nesta sessão. O salvamento institucional, a consulta de turmas e a emissão oficial aguardam habilitação no servidor. Ao sair da página, os dados desta sessão são descartados.'}</p>
  {step===1&&<>
      <div style={cardStyle}>
   <h3 style={{margin:'0 0 14px'}}>Preparar avaliação</h3>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:12}}>
    <label style={labelStyle}>Curso
     <select style={inputStyle} value={courseId} onChange={e=>setCourseId(e.target.value)}>
      <option value="">Selecione o curso</option>
      {courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
     </select>
    </label>
    <label style={labelStyle}>Disciplina
     <input style={inputStyle} value={disciplineId} onChange={e=>setDiscipline(e.target.value)} placeholder="Ex.: Direito Civil"/>
    </label>
    <label style={labelStyle}>Semestre
     <input style={inputStyle} value={period} onChange={e=>setPeriod(e.target.value)} placeholder="2027/1"/>
    </label>
    <label style={labelStyle}>Finalidade predominante
     <select style={inputStyle} value={purpose} onChange={e=>setPurpose(e.target.value as Purpose)}>
      <option value="diagnostica">Diagnóstica</option><option value="formativa">Formativa</option><option value="somativa">Somativa</option>
     </select>
    </label>
   </div>
   <label style={{...labelStyle,marginTop:12}}>Título da avaliação
    <input style={inputStyle} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Ex.: Avaliação de Direito Civil — AV1"/>
   </label>
   <label style={{...labelStyle,marginTop:12}}>Nome do professor
    <input style={inputStyle} value={teacherName} onChange={e=>setEditedTeacherName(e.target.value)}
     placeholder="Informe o nome que deve aparecer na prova"/>
   </label>
   <label style={{...labelStyle,marginTop:12}}>Instruções da avaliação
    <textarea style={inputStyle} rows={4} value={instructions} onChange={e=>setInstructions(e.target.value)}
     placeholder="Ex.: Preencha o cartão de respostas com caneta azul ou preta."/>
   </label>
   <p style={{fontSize:12,color:'#64748b',marginBottom:0}}>Título, instruções, semestre e finalidade são versionados com o rascunho. O vínculo a competências depende de catálogo institucional validado.</p>
  </div>
  {!previewMode&&courseId&&<details className="avalia-deep-options" style={{marginBottom:16}}>
   <summary>🔧 Ferramentas avançadas do curso</summary>
   <div style={{marginTop:12,display:'grid',gap:12}}>
    <div><button type="button" style={btn(readinessOpen)} onClick={()=>setReadinessOpen(v=>!v)}>
     {readinessOpen?'Fechar prontidão e risco':'Prontidão ENADE/OAB e risco acadêmico do curso'}</button></div>
    {readinessOpen&&<ReadinessRiskPanel key={courseId} institutionId={institutionId} courseId={courseId} courseName={courses.find(c=>c.id===courseId)?.name||''}/>}
    {disciplineId.trim()&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
     <button type="button" style={btn(assembling)} onClick={()=>setAssembling(v=>!v)}>{assembling?'Fechar montagem automática':'Montar prova a partir do banco'}</button>
     <button type="button" style={btn(recoveryFor===disciplineId.trim())} onClick={()=>setRecoveryFor(v=>v===disciplineId.trim()?null:disciplineId.trim())}>
      {recoveryFor===disciplineId.trim()?'Fechar recuperação':'Recuperação personalizada'}</button>
    </div>}
    {disciplineId.trim()&&recoveryFor===disciplineId.trim()&&<RecoveryPanel institutionId={institutionId} courseId={courseId} discipline={disciplineId.trim()}/>}
    {disciplineId.trim()&&assembling&&<AssemblyPanel institutionId={institutionId} courseId={courseId} discipline={disciplineId.trim()}
     catalog={pedagogy.competencies} defaultTarget={pedagogy.targetDifficulty}
     onAssemble={(assembled,catalog,requiredIds)=>{
      if(questions.length&&!window.confirm('Substituir as '+questions.length+' questão(ões) em edição pela prova montada? O rascunho atual salvo no servidor não é alterado.'))return;
      uploads.current.clear();setReceipt(null);setSavedFingerprint(null);setReviewEvents(null);setLoaded(null);setApplying(null);
      setQuestions(assembled);setActiveIndex(0);setCurationHistory([]);
      setPedagogy(p=>({...p,competencies:catalog,requiredCompetencyIds:[...new Set([...p.requiredCompetencyIds.filter(id=>catalog.some(c=>c.id===id)),...requiredIds])]}));
      setAssembling(false);setStep(2);
      setStatus('Prova montada com '+assembled.length+' questão(ões) do banco. Revise, salve e envie ao colegiado: a montagem não dispensa a validação.');
     }}/>}
    {disciplineId.trim()&&<div>
     {diagnosisFor!==disciplineId.trim()
      ?<button type="button" style={btn(false)} onClick={()=>setDiagnosisFor(disciplineId.trim())}>Diagnóstico por competência da disciplina</button>
      :<><button type="button" style={btn(false)} onClick={()=>setDiagnosisFor(null)}>Ocultar diagnóstico</button>
        <CompetencyDiagnosisPanel institutionId={institutionId} courseId={courseId} scope={{discipline:disciplineId.trim()}}
         title={'Diagnóstico por competência · '+disciplineId.trim()+' (aplicações encerradas)'}/></>}
    </div>}
   </div>
  </details>}

    <div className="avalia-actions">
     <button type="button" className="avalia-action-primary" onClick={()=>{if(!questions.length)add();setStep(2)}}>Começar a elaborar questões →</button>
    </div>
   </>}
   {step===2&&<>
       <div className="avalia-summary" aria-label="Identificação da avaliação">
    <div><small>Curso</small><strong>{courses.find(c=>c.id===courseId)?.name||'Não selecionado'}</strong></div>
    <div><small>Disciplina</small><strong>{disciplineId||'Não informada'}</strong></div>
    <div><small>Finalidade</small><strong>{purpose==='diagnostica'?'Diagnóstica':purpose==='somativa'?'Somativa':'Formativa'}</strong></div>
    <div><small>Semestre</small><strong>{period||'Não informado'}</strong></div>
   </div>
    <div className="avalia-columns">
     <main style={{minWidth:0}}>
        <div style={cardStyle}>
   <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,flexWrap:'wrap'}}>
    <h3 className="avalia-review-header">Elaborar questões</h3>
    <strong style={{color:blue}}>{questions.length} questão(ões) · {total.toLocaleString('pt-BR')} pontos</strong>
   </div>
   <p style={{fontSize:13,color:'#64748b'}}>Concentre-se em uma questão por vez. Os recursos pedagógicos avançados ficam disponíveis abaixo.</p>
   <div className="avalia-question-counter">
    {questions.map((item,i)=><button key={item.id} type="button" onClick={()=>{setActiveIndex(i);setPreview(false);}}
     style={{...btn(i===activeIndex),padding:'8px 12px'}} aria-pressed={i===activeIndex}>
       Questão {i+1} · {item.kind==='objetiva'?'Objetiva':'Discursiva'}
     </button>)}
    <button type="button" onClick={add}>＋ Adicionar questão</button>
    <QuestionSpreadsheetImport key={JSON.stringify([institutionId,courseId,disciplineId])}
     disciplineId={disciplineId} currentPeriod={pedagogy.currentPeriod} catalog={pedagogy}
     header={{'Curso':courses.find(c=>c.id===courseId)?.name??'','Disciplina':disciplineId,'Semestre':period,
      'Finalidade predominante':purpose==='diagnostica'?'Diagnóstica':purpose==='somativa'?'Somativa':'Formativa',
      'Título da avaliação':title,'Nome do professor':teacherName,'Instruções da avaliação':instructions}}
     onImport={(items,sheetHeader,newTopics)=>{
      if(newTopics.length)setPedagogy(previous=>({...previous,topics:[...previous.topics,...newTopics]}));
      // A questão vazia criada ao iniciar a elaboração não fica antes das importadas.
      const kept=questions.filter(q=>!isBlankQuestion(q));
      setQuestions([...kept,...items]);setActiveIndex(kept.length);
      setPreview(false);setLoaded(null);setErrors([]);
      const notes=applySheetHeader(sheetHeader);
      if(notes.length)setStatus(notes.join(' '));
     }}/>
    {!disciplineId.trim()&&<span role="note" style={{alignSelf:'center',fontSize:12,color:'#6D4B14'}}>
     Você pode criar questões agora. Informe a disciplina antes de salvar a avaliação.
    </span>}
   </div>
   {!q?<p>Adicione a primeira questão para começar.</p>:
    <div style={{display:'grid',gap:12}}>
     <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12}}>
      <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}><strong style={{color:'#0a3775',fontSize:19}}>Questão {activeIndex+1}</strong><span className="avalia-pill">{q.kind==='discursiva'?'Discursiva':'Objetiva'}</span><span className="avalia-pill">{q.points} ponto(s)</span></div>
      <button type="button" style={{...btn(false),borderColor:'#B84A4A',color:'#9B3434'}} onClick={()=>remove(activeIndex)}>Excluir questão</button>
     </div>
     {q.spreadsheetMetadata&&<details>
      <summary>Dados complementares da planilha</summary>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(190px,1fr))',gap:10,marginTop:8}}>
       {([
        ['topic','Tema'],['subtopic','Subtema'],['keywords','Palavras-chave'],
        ['competencies','Competências indicadas na planilha'],['fileName','Arquivo de imagem a anexar'],
        ['imagePosition','Posição indicada da imagem'],['caption','Legenda indicada'],['altText','Descrição acessível indicada']
       ] as const).map(([key,label])=><label key={key} style={labelStyle}>{label}
        <input style={inputStyle} value={q.spreadsheetMetadata?.[key]??''} onChange={e=>{
         if(q.spreadsheetMetadata)update({spreadsheetMetadata:{...q.spreadsheetMetadata,[key]:e.target.value}});
        }}/>
       </label>)}
      </div>
     </details>}
     <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:12}}>
      <label style={labelStyle}>Tipo da questão
       <select style={inputStyle} value={q.kind} onChange={e=>update({kind:e.target.value as QuestionDraft['kind']})}>
        <option value="objetiva">Objetiva</option><option value="discursiva">Discursiva</option>
       </select>
      </label>
      <label style={labelStyle}>Pontos
       <input style={inputStyle} type="number" min=".01" step=".25" value={q.points} onChange={e=>update({points:Number(e.target.value)})}/>
      </label>
     </div>
     <label style={labelStyle}>Enunciado da questão
      <textarea style={{...inputStyle,minHeight:138}} value={q.statement} onChange={e=>update({statement:e.target.value})}
       placeholder="Apresente o caso e formule claramente o que o estudante deve responder."/>
      <small className="avalia-help">{q.statement.length} caracteres · Seja específico sobre a tarefa a ser realizada.</small>
     </label>
     <details className="avalia-deep-options">
      <summary>Precisa de ajuda para estruturar o enunciado?</summary>
      <div style={{marginTop:12}}><TeacherQuestionComposer key={q.id} onApply={statement=>update({statement})}/></div>
     </details>
     <details className="avalia-deep-options">
      <summary>Adicionar imagem ou material de apoio {q.images.length?'· '+q.images.length+' anexo(s)':'(opcional)'}</summary>
      <div style={{marginTop:12}}><QuestionImageField questionId={q.id} value={q.images} onChange={images=>update({images})}/></div>
     </details>
     {q.kind==='objetiva'?<> <fieldset style={{border:'1px solid '+line,borderRadius:10}}>
      <legend style={{fontWeight:700}}>Alternativas e gabarito</legend>
      {q.options.map(o=><div key={o.id} style={{display:'grid',gridTemplateColumns:'50px 1fr 90px',gap:8,alignItems:'center',marginBottom:8}}>
       <strong>{o.id}</strong>
       <input style={inputStyle} value={o.text} onChange={e=>update({options:q.options.map(a=>a.id===o.id?{...a,text:e.target.value}:a)})} aria-label={'Alternativa '+o.id}/>
       <label style={{fontSize:12}}><input type="radio" name={'correct-'+q.id} checked={q.correctOptionId===o.id} onChange={()=>update({correctOptionId:o.id})}/> Correta</label>
      </div>)}
      <details style={{marginTop:6}}>
       <summary style={{fontSize:13,fontWeight:600,cursor:'pointer'}}>Mapa de erros: o que cada alternativa errada revela (opcional)</summary>
       <p className="avalia-help" style={{margin:'6px 0'}}>Descreva em poucas palavras o equívoco de quem escolhe a alternativa (ex.: “confunde prescrição com decadência”). Use a mesma redação em questões diferentes para o sistema somar o mesmo erro. Não aparece no caderno do aluno.</p>
       {q.options.filter(o=>o.id!==q.correctOptionId).map(o=><label key={o.id} style={{display:'grid',gridTemplateColumns:'50px 1fr',gap:8,alignItems:'center',marginBottom:6,fontSize:13}}>
        <strong>{o.id}</strong>
        <input style={inputStyle} maxLength={200} value={q.distractorNotes?.[o.id]||''} placeholder="Erro conceitual revelado"
         onChange={e=>update({distractorNotes:{...(q.distractorNotes||{}),[o.id]:e.target.value}})} aria-label={'Erro conceitual da alternativa '+o.id}/>
       </label>)}
      </details>
     </fieldset> 
     {q.kind==='objetiva'&&<label style={labelStyle}>Justificativa da alternativa correta
      <span className="avalia-help">Explique por que o gabarito está correto. Este texto integra a curadoria algorítmica e não será mostrado aos alunos.</span>
      <textarea className="avalia-answer-area" style={inputStyle} value={q.answerJustification||''}
       onChange={e=>update({answerJustification:e.target.value})}
       placeholder="Indique os fundamentos, conceitos ou critérios que sustentam a alternativa correta."/>
     </label>}</>: <div style={{display:'grid',gap:15}}>
      <label style={labelStyle}>Padrão de resposta esperado
       <span className="avalia-help">Referência privada do professor. Não aparecerá no PDF dos estudantes.</span>
       <textarea className="avalia-answer-area" style={inputStyle} value={q.expectedAnswer||''}
        onChange={e=>update({expectedAnswer:e.target.value})}
        placeholder="Quais conceitos, argumentos, fundamentos e elementos são esperados?"/>
      </label>
      <label style={labelStyle}>Linhas disponíveis para a resposta
       <span className="avalia-help">O PDF terá pautas espaçadas em 1,5 (18 pontos entre linhas). Cada questão pode ter quantidade diferente.</span>
       <input style={{...inputStyle,maxWidth:160}} type="number" min="3" max="60" step="1"
        value={q.answerLines??8} onChange={e=>update({answerLines:e.target.value?Number(e.target.value):0})}/>
      </label>
      <label style={labelStyle}>Critérios de correção
       <span className="avalia-help">Informe os critérios e a distribuição dos pontos.</span>
       <textarea className="avalia-answer-area" style={inputStyle} value={q.rubric}
        onChange={e=>update({rubric:e.target.value})}
        placeholder="Ex.: identificação do instituto (0,3), fundamentação (0,4), conclusão (0,3)."/>
      </label>
      <fieldset style={{border:'1px solid '+line,borderRadius:10,padding:10}}>
       <legend style={{fontWeight:700,fontSize:13}}>Rubrica estruturada (critérios e pontos)</legend>
       <span className="avalia-help">A soma dos critérios deve ser igual à pontuação da questão ({String(q.points).replace('.',',')}). Permite a dupla correção e a análise por critério.</span>
       {(q.rubricCriteria||[]).map((c,i)=><div key={c.id} style={{display:'grid',gridTemplateColumns:'1fr 100px auto',gap:6,margin:'6px 0'}}>
        <input style={inputStyle} value={c.label} maxLength={200} placeholder={'Critério '+(i+1)} aria-label={'Critério '+(i+1)}
         onChange={e=>update({rubricCriteria:(q.rubricCriteria||[]).map(x=>x.id===c.id?{...x,label:e.target.value}:x)})}/>
        <input style={inputStyle} type="number" min="0.01" step="0.05" value={c.points} aria-label={'Pontos do critério '+(i+1)}
         onChange={e=>update({rubricCriteria:(q.rubricCriteria||[]).map(x=>x.id===c.id?{...x,points:Number(e.target.value)}:x)})}/>
        <button type="button" onClick={()=>update({rubricCriteria:(q.rubricCriteria||[]).filter(x=>x.id!==c.id)})} aria-label={'Remover critério '+(i+1)}>×</button>
       </div>)}
       <button type="button" onClick={()=>update({rubricCriteria:[...(q.rubricCriteria||[]),{id:crypto.randomUUID(),label:'',points:0}]})}>Adicionar critério</button>
       {(q.rubricCriteria||[]).length>0&&<span className="avalia-help"> Soma atual: {String(Math.round((q.rubricCriteria||[]).reduce((s,c)=>s+(Number(c.points)||0),0)*100)/100).replace('.',',')}</span>}
      </fieldset>
     </div>}
     <div className="avalia-panel" style={{background:'#f8fbff',padding:14,boxShadow:'none'}}>
      <div style={{display:'flex',gap:18,flexWrap:'wrap',alignItems:'end'}}>
       <label style={labelStyle}>Dificuldade
        <span className="avalia-levels">{([1,2,3,4,5] as Difficulty[]).map(n=><button key={n} type="button"
         aria-pressed={q.estimatedDifficulty===n} onClick={()=>update({estimatedDifficulty:n})}>{n}</button>)}</span>
       </label>
       <label style={{...labelStyle,flex:'1 1 200px'}}>Nível cognitivo (Bloom)
        {(()=>{const s=classifyBloom(q.statement);return <span className="avalia-help">Sugestão pelo verbo de comando: {s.level?BLOOM_LABELS[s.level]+' ('+s.verbs.join(', ')+')':'nenhum verbo de comando reconhecido'}</span>;})()}
        <select style={inputStyle} value={q.bloomLevel||''} onChange={e=>update({bloomLevel:e.target.value?Number(e.target.value):undefined})}>
         <option value="">Usar a sugestão pelo verbo</option>
         {([1,2,3,4,5,6] as const).map(l=><option key={l} value={l}>{l} · {BLOOM_LABELS[l]}</option>)}
        </select>
       </label>
       <label style={{...labelStyle,flex:'1 1 170px'}}>Finalidade
        <select style={inputStyle} value={q.purpose[0]||'formativa'} onChange={e=>update({purpose:[e.target.value as Purpose]})}>
         <option value="diagnostica">Diagnóstica</option><option value="formativa">Formativa</option><option value="somativa">Somativa</option>
        </select>
       </label>
      </div>
      <div style={{marginTop:12}}>
       <strong style={{fontSize:13}}>Competências associadas</strong>
       <p className="avalia-help">Selecione competências cadastradas ou importadas da Construção Curricular.</p>
       {pedagogy.competencies.length?
        <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
         {pedagogy.competencies.map(c=><label key={c.id} style={{fontSize:13}}>
          <input type="checkbox" checked={q.competencyIds.includes(c.id)} onChange={e=>update({
           competencyIds:e.target.checked?[...new Set([...q.competencyIds,c.id])]:q.competencyIds.filter(id=>id!==c.id)
          })}/>
          {' '+c.code+' · '+c.title}
         </label>)}
        </div>:
        <p className="avalia-help">Nenhuma competência carregada. Abra as opções pedagógicas para importar ou declarar competências.</p>}
      </div>
     </div>
     <details className="avalia-deep-options">
      <summary>Curadoria pedagógica detalhada</summary>
      <div style={{marginTop:12}}>
     <RuleCurationPanel key={q.id} question={q} pedagogy={{...pedagogy,purpose}}
      onApply={statement=>update({statement})}
      onDecision={decision=>setCurationHistory(history=>[...history,decision].slice(-150))}/>
      </div>
     </details>
     <p className="avalia-help">Vínculos curriculares declarados, ainda sem homologação do PPC.</p>
    </div>}
    <QuestionBankPanel previewMode={previewMode}
     institutionId={institutionId} courseId={courseId} discipline={disciplineId}
     currentQuestion={q}
     indexLabels={[
      ...pedagogy.topics.filter(t=>q?.topicIds.includes(t.id)).map(t=>t.title),
      ...pedagogy.competencies.filter(c=>q?.competencyIds.includes(c.id)).flatMap(c=>[c.code,c.title])
     ]}
     competencyCatalog={pedagogy.competencies}
     onReuse={(item,record)=>{
      // Religa as competências da questão do banco ao catálogo deste caderno pela chave estável.
      const merged=mergeIntoCatalog(pedagogy.competencies,record.competencies??[],item.competencyIds);
      setPedagogy(p=>({...p,competencies:merged.catalog}));
      item={...item,competencyIds:merged.ids};
      setQuestions(all=>[...all,item]);setActiveIndex(questions.length);
      setPreview(false);setLoaded(null);setErrors([]);
     }}/>
  </div>

      <details className="avalia-deep-options">
       <summary>Opções pedagógicas e análise longitudinal</summary>
       <div style={{marginTop:12}}>  <div style={cardStyle}>
   <h3 id="avalia360-parametros" style={{margin:'0 0 12px',scrollMarginTop:20}}>Opções pedagógicas e análise longitudinal</h3>
   <div style={{border:'1px solid #c9d9ee',background:'#f3f8ff',borderRadius:11,padding:14,margin:'12px 0'}}>
    <strong>Competências: fonte Construção Curricular</strong>
    <p style={{fontSize:13,margin:'6px 0 11px'}}>O cadastro definitivo de competências e de seus períodos fica no módulo Construção Curricular. Importe os vínculos deste curso e disciplina, em vez de recadastrá-los na prova.</p>
    <button type="button" onClick={importCurriculum} disabled={curriculumBusy||!courseId||!disciplineId.trim()}
     style={btn(true)}>{curriculumBusy?'Importando…':previewMode?'Importar exemplo da Construção Curricular':'Importar competências da Construção Curricular'}</button>
    {!disciplineId.trim()&&<p style={{fontSize:12,marginTop:8}}>Informe a disciplina na seção 1 para habilitar a importação.</p>}
    {curriculumSource&&<p style={{fontSize:12}}>Fonte: matriz {curriculumSource.buildId} · versão {curriculumSource.version} · {curriculumSource.ready?'períodos validados no catálogo':'períodos pendentes de validação'}</p>}
    {curriculumMessage&&<p role="status" style={{fontSize:13,marginBottom:0}}>{curriculumMessage}</p>}
   </div>
   <p style={{fontSize:13,color:'#475569'}}>Informe as competências, os temas, seus períodos de origem e as relações curriculares. Relacione-os às questões no quadro final. Estes dados são declarados e não substituem um PPC homologado.</p>
   <PedagogicalParameters value={{...pedagogy,purpose}} onChange={setPedagogy}
    questions={questions} activeIndex={activeIndex} updateQuestion={update}
    imported={!!curriculumSource}/>
   <div style={{marginTop:16,display:'flex',gap:12,alignItems:'center',flexWrap:'wrap'}}>
    <button type="button" style={btn(true)} onClick={()=>{
       const pending:string[]=[];
       if(!questions.length)pending.push('Adicione pelo menos uma questão na seção 2.');
       if(invalidCatalog)pending.push('Complete código, nome e período de todas as competências e temas cadastrados.');
       if(!courseId)pending.push('Selecione o curso na seção 1.');
       if(!disciplineId.trim())pending.push('Informe a disciplina na seção 1.');
       if(pending.length){setErrors(pending);setAnalysisVisible(false);return;}
       setErrors([]);setAnalysisVisible(true);
      }}>Analisar metadados declarados</button>
    <span style={{fontSize:12,color:'#64748b'}}>Cálculo determinístico, sem IA e sem julgamento semântico.</span>
   </div>
   <div id="avalia360-analise" style={{scrollMarginTop:20}}>
    <p style={{fontSize:12,color:'#64748b',margin:'10px 0'}}>O botão fica disponível mesmo antes do preenchimento. Se faltar alguma informação, a tela informa o que cadastrar.</p>
    {errors.length>0&&<div role="alert" style={{background:'#FFF0F0',padding:12,borderRadius:9,color:'#982F2F'}}>
      <strong>Informações necessárias:</strong>
      <ul>{errors.map((e,i)=><li key={i}>{e}</li>)}</ul>
    </div>}
   {previewAnalysis&&<section aria-label="Devolutiva preliminar do algoritmo" style={{background:'#f1f7fe',padding:16,borderRadius:10,marginTop:16}}>
     <h4 style={{margin:'0 0 8px'}}>Resultado preliminar — não homologado</h4>
     <p style={{fontSize:13}}>{previewAnalysis.notice}</p>
     <div style={{display:'flex',gap:16,flexWrap:'wrap',fontWeight:650}}>
       <span>{previewAnalysis.analysis.totals.items} questões</span>
       <span>{previewAnalysis.analysis.totals.points} pontos</span>
       <span>Dificuldade média estimada: {previewAnalysis.analysis.totals.meanEstimatedDifficulty??'—'}</span>
     </div>
     <h5 style={{marginBottom:6}}>Cobertura declarada</h5>
     {previewAnalysis.analysis.coverage.competencies.length===0&&<p>Nenhuma competência obrigatória definida.</p>}
     {previewAnalysis.analysis.coverage.competencies.map(c=><p key={c.id} style={{margin:'4px 0'}}>
       {pedagogy.competencies.find(x=>x.id===c.id)?.title||c.id}: {c.items} questão(ões) · 0 vínculos verificados por PPC
     </p>)}
     {previewAnalysis.analysis.coverage.topics.map(t=><p key={t.id} style={{margin:'4px 0'}}>
       Tema {pedagogy.topics.find(x=>x.id===t.id)?.title||t.id}: {t.items} questão(ões)
     </p>)}
     <h5 style={{marginBottom:6}}>Alertas pedagógicos do motor</h5>
     {previewAnalysis.analysis.findings.length===0?<p>Sem alertas estruturais para os metadados informados.</p>:
       <ul>{previewAnalysis.analysis.findings.map((f,i)=><li key={i}>
         <strong>{f.level==='blocked'?'Bloqueio':f.level==='attention'?'Atenção':'Informação'}:</strong> {f.message}
       </li>)}</ul>}
   </section>}
   </div>
  </div>
</div>
      </details>
     </main>
        <aside className="avalia-sidebar" aria-label="Orientação e verificações">
    <div className="avalia-side-panel">
     <h4>Orientação pedagógica</h4>
     <p>Uma questão de qualidade começa com um enunciado claro.</p>
     <ul><li>Contextualize o caso e explicite o comando.</li>
      <li>Na discursiva, informe a resposta esperada e os critérios de correção.</li>
      <li>Associe as competências quando disponíveis.</li></ul>
    </div>
    <div className="avalia-side-panel">
     <h4>Verificação automática</h4>
     {q?([
      {label:'Enunciado preenchido',ok:q.statement.trim().length>=10},
      {label:'Pontuação válida',ok:Number.isFinite(q.points)&&q.points>0},
      ...(q.kind==='discursiva'?
       [{label:'Padrão esperado informado',ok:!!q.expectedAnswer?.trim()},
        {label:'Rubrica preenchida',ok:!!q.rubric.trim()||Boolean(q.rubricCriteria?.length)},
        {label:'Linhas de resposta configuradas',ok:Number.isInteger(q.answerLines??8)&&(q.answerLines??8)>=3&&(q.answerLines??8)<=60}]:
       [{label:'Alternativas preenchidas',ok:q.options.length>=2&&q.options.every(o=>o.text.trim().length>0)},
        {label:'Gabarito selecionado',ok:q.options.some(o=>o.id===q.correctOptionId)},
        {label:'Justificativa do gabarito',ok:!!q.answerJustification?.trim()}]),
      {label:'Competência associada',ok:q.competencyIds.length>0},
      {label:'Imagens com descrição e direitos',ok:q.images.every(i=>!!i.altText.trim()&&i.rightsStatus!=='nao_informado')}
     ].map(item=><div key={item.label} className="avalia-checkrow">
      <span className={item.ok?'avalia-ok':'avalia-pending'} aria-hidden="true">{item.ok?'✓':'!'}</span>{item.label}
     </div>)):<p>Adicione uma questão para iniciar.</p>}
     <p className="avalia-help">Verificações estruturais, sem análise jurídica semântica.</p>
    </div>
    <div className="avalia-side-panel">
     <h4>Seu progresso</h4>
     <p>{questions.length} questão(ões) · {total.toLocaleString('pt-BR')} ponto(s)</p>
     <p>{receipt?'Rascunho salvo · versão '+receipt.revision:persistenceAvailable?'Ainda não salvo. Salve na etapa final.':'Edição disponível apenas nesta sessão.'}</p>
    </div>
   </aside>
    </div>
    <div className="avalia-actions">
     <button className="avalia-action-secondary" type="button" onClick={()=>setStep(1)}>← Preparar avaliação</button>
     <button className="avalia-action-primary" type="button" onClick={()=>{setPreview(true);setStep(3)}}>Avançar para revisão →</button>
    </div>
   </>}
   {step===3&&<>
      {/* === BLOCO 1: Ações principais === */}
      <div style={cardStyle}>
   <h3 style={{marginTop:0}}>Revisar e finalizar</h3>
   <div style={{display:'flex',gap:9,flexWrap:'wrap',marginBottom:12}}>
    <button type="button" style={btn(true)} disabled={busy||!persistenceAvailable||locked} onClick={save}>{busy?'Processando…':previewMode?(receipt?'Atualizar demonstração local':'Guardar demonstração local'):(receipt?'Salvar nova versão':'💾 Salvar rascunho')}</button>
    {!previewMode&&persistenceAvailable&&(receipt?.status==='validated'
     ? <button type="button" style={btn(true)} onClick={()=>setApplying(receipt.id)}>Registrar aplicação</button>
     : <button type="button" style={{...btn(true),background:'#0B7847',borderColor:'#0B7847'}} disabled={busy} onClick={()=>void validateAndApply()}>Validar caderno</button>)}
    <button type="button" style={btn(false)} disabled={reviewPdfBusy} onClick={()=>void generateReviewPdf()}>
     {reviewPdfBusy?'Gerando…':'📄 Baixar prévia em PDF'}
    </button>
    <button type="button" style={btn(false)} onClick={()=>{setPreview(!preview);setErrors([]);}}>{preview?'Ocultar prévia':'👁 Pré-visualizar'}</button>
   </div>
   {!previewMode&&receipt&&<p role="status" style={{fontSize:13,margin:'0 0 8px'}}>Situação: <strong>{statusLabel[receipt.status]}</strong>
    {locked?' · versão salva em modo de consulta.':dirty?' · há alterações não salvas.':' · versão salva e disponível para validação técnica.'}</p>}
   {lastReturn&&receipt?.status==='draft'&&<div role="note" style={{background:'#FFF7E6',border:'1px solid #F2C46B',borderRadius:9,padding:'10px 12px',fontSize:13,marginBottom:10}}>
    <strong>Caderno devolvido pelo colegiado (versão {lastReturn.revision}).</strong> Corrija, salve e envie de novo.
    {reviewEvents&&<ReviewHistory events={reviewEvents}/>}
   </div>}
   {reviewPdfError&&<p role="alert" style={{color:'#982F2F'}}>{reviewPdfError}</p>}
   {errors.length>0&&<div role="alert" style={{background:'#FFF0F0',padding:12,borderRadius:9,color:'#982F2F'}}>
    <strong>Corrija antes de salvar:</strong><ul>{errors.map((e,i)=><li key={i}>{e}</li>)}</ul>
   </div>}
   {status&&<p role="status" aria-live="polite">{status}</p>}
   {receipt&&<details><summary>Identificação da versão salva</summary>
    <p style={{color:blue,fontSize:13}}>ID: {receipt.id} · revisão {receipt.revision}</p>
   </details>}
  </div>

      {/* === BLOCO 2: Checklist técnico === */}
   <ChecklistPanel result={checklist}/>

   {preview&&<section style={{background:light,padding:16,borderRadius:11}}>
    <h3 style={{textAlign:'center',margin:'0 0 4px'}}>{title||'Avaliação sem título'}</h3>
    <p style={{textAlign:'center',fontSize:13}}>{courses.find(c=>c.id===courseId)?.name||'Curso não selecionado'} · {disciplineId||'Disciplina'} · {period} · {purpose}</p>
    {teacherName.trim()&&<p>Professor: {teacherName.trim()}</p>}
    {instructions.trim()&&<div style={{marginBottom:14,border:'1px solid '+blue,borderRadius:6,padding:12}}><strong>Instruções da avaliação</strong>
     <div style={{whiteSpace:'pre-wrap'}}>{instructions.trim()}</div></div>}
    {questions.map((item,i)=><div key={item.id} style={{padding:'12px 0',borderTop:'1px solid '+line}}>
     <strong>{i+1}. {item.statement||'[Enunciado ainda não preenchido]'}</strong>
     <p style={{fontSize:12}}>{item.points} ponto(s) · dificuldade {item.estimatedDifficulty}</p>
     {item.images.filter(img=>img.placement==='enunciado').map(img=>
       <LocalFigure key={img.localId} file={img.file} alt={img.altText} caption={img.caption}/>)}
     {item.options&&item.kind==='objetiva'&&item.options.map(o=>
       <div key={o.id} style={{padding:'3px 8px'}}>
        {o.id}) {o.text||'—'}
        {item.images.filter(img=>img.placement==='alternativa'&&img.alternativeId===o.id).map(img=>
          <LocalFigure key={img.localId} file={img.file} alt={img.altText} caption={img.caption}/>)}
       </div>)}
     {item.kind==='discursiva'&&<div style={{height:50,borderBottom:'1px solid #97ABC7'}}/>}
     {item.images.filter(img=>img.placement==='apoio').map(img=>
       <LocalFigure key={img.localId} file={img.file} alt={img.altText} caption={img.caption}/>)}
    </div>)}
    <p style={{fontSize:12,color:'#64748b'}}>Prévia editorial — não equivale a PDF diagramado, folha QR ou prova publicada.</p>
   </section>}
   {loaded&&<SavedPreview value={loaded}/>}

      {previewMode&&<ClassBatchPublisher previewMode={true} institutionId={institutionId} courseId={courseId} courseName={courses.find(c=>c.id===courseId)?.name||''}
    discipline={disciplineId} title={title} teacherName={teacherName} instructions={instructions} semester={period} questions={questions}/>}

    <div className="avalia-actions">
     <button className="avalia-action-secondary" type="button" onClick={()=>setStep(2)}>← Editar questões</button>
     <button className="avalia-action-secondary" type="button" onClick={()=>setStep(1)}>Editar identificação</button>
    </div>
   </>}
 </section>;
}
