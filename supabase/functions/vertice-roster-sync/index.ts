import {createClient} from "npm:@supabase/supabase-js@2.45.4";
import {groupByCourse,type CourseRef} from "./course-match.ts";

/**
 * vertice-roster-sync — Automatic roster synchronization
 *
 * Called by pg_cron or Supabase scheduled invocation every hour (header x-cron-secret, conferido no banco).
 * Finds connectors due for sync, fetches roster from IES API, calls batch-link per course.
 *
 * Can also be called manually with {connectorId} by Master (MFA) or a management role of that institution
 * (MFA only when the institution requires it; see vertice_session_security).
 */

const env=(name:string)=>String(Deno.env.get(name)||"");
const secretKey=()=>{
 const raw=env("SUPABASE_SECRET_KEYS");
 if(raw)try{const obj=JSON.parse(raw);return obj.default||Object.values(obj)[0];}catch{}
 return env("SUPABASE_SERVICE_ROLE_KEY");
};

type Connector={
 id:string;institution_id:string;connector_type:string;
 api_base_url:string;api_auth_type:string;api_auth_value:string;
 api_roster_endpoint:string;api_roster_method:string;api_response_mapping:Record<string,string>;
 sync_filter_status:string[];sync_auto_link:boolean;
};

function normalizeCpf(input:unknown){return String(input??"").replace(/\D/g,"");}
function validCpf(input:unknown){
 const cpf=normalizeCpf(input);
 if(!/^\d{11}$/.test(cpf)||/^(\d)\1{10}$/.test(cpf))return false;
 const check=(size:number)=>{
  let sum=0;for(let i=0;i<size;i++)sum+=Number(cpf[i])*(size+1-i);
  const r=(sum*10)%11;return r===10?0:r;
 };
 return check(9)===Number(cpf[9])&&check(10)===Number(cpf[10]);
}

function getNestedValue(obj:unknown,path:string):unknown{
 const parts=path.split(".");
 let current:unknown=obj;
 for(const p of parts){
  if(!current||typeof current!=="object")return undefined;
  current=(current as Record<string,unknown>)[p];
 }
 return current;
}

async function fetchRoster(connector:Connector):Promise<{cpf:string;name:string;curso:string;turma:string;status:string}[]>{
 const url=new URL(connector.api_roster_endpoint,connector.api_base_url);
 const headers:Record<string,string>={"Accept":"application/json"};

 if(connector.api_auth_type==="bearer")headers["Authorization"]="Bearer "+connector.api_auth_value;
 else if(connector.api_auth_type==="basic")headers["Authorization"]="Basic "+btoa(connector.api_auth_value);
 else if(connector.api_auth_type==="api_key_header"){
  const [key,...val]=connector.api_auth_value.split(":");
  headers[key]=val.join(":");
 }

 const response=await fetch(url,{method:connector.api_roster_method,headers,signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error("API da IES retornou HTTP "+response.status);
 const body=await response.json();

 const mapping=connector.api_response_mapping;
 const studentsPath=mapping.students||"data";
 const list=getNestedValue(body,studentsPath);
 if(!Array.isArray(list))throw new Error("Resposta da API não contém lista em '"+studentsPath+"'");

 return list.map((row:Record<string,unknown>)=>({
  cpf:normalizeCpf(getNestedValue(row,mapping.cpf||"cpf")),
  name:String(getNestedValue(row,mapping.name||"nome")??""),
  curso:String(getNestedValue(row,mapping.course||"curso")??""),
  turma:String(getNestedValue(row,mapping.turma||"turma")??""),
  status:String(getNestedValue(row,mapping.status||"situacao")??"ativo").toLowerCase(),
 })).filter(r=>validCpf(r.cpf));
}

// deno-lint-ignore no-explicit-any
type Admin=any; // cliente de serviço sem tipos gerados do banco

async function syncConnector(admin:Admin,connector:Connector){
 // Create log entry
 const {data:log}=await admin.from("vertice_sync_log").insert({
  connector_id:connector.id,institution_id:connector.institution_id,status:"running"
 }).select("id").single();
 const logId=log?.id;

 try{
  // Update connector status
  await admin.from("vertice_api_connectors").update({last_sync_status:"running",updated_at:new Date().toISOString()}).eq("id",connector.id);

  // Fetch roster from IES API
  const roster=await fetchRoster(connector);

  // Filter by allowed statuses
  const allowedStatuses=new Set(connector.sync_filter_status.map(s=>s.toLowerCase()));
  const filtered=roster.filter(r=>allowedStatuses.has(r.status));

  let matched=0,linked=0,skipped=0;

  let unmatchedCourse=0;
  if(filtered.length&&connector.sync_auto_link){
   // Each student goes to the course reported by the IES API (code or name). Previously everyone went to the first course.
   const {data:courses,error:coursesError}=await admin.from("vertice_courses")
    .select("id,name,code").eq("institution_id",connector.institution_id);
   if(coursesError)throw new Error("Cursos da IES indisponíveis");
   if(!courses?.length)throw new Error("Nenhum curso cadastrado para esta IES");
   const {groups,unmatched,ambiguous}=groupByCourse(filtered,courses as CourseRef[]);
   unmatchedCourse=unmatched+ambiguous;skipped+=unmatchedCourse;

   // Call learning bridge batch_link
   const bridgeKey=env("VERTICE_BRIDGE_API_KEY");
   const identityKey=env("VERTICE_BRIDGE_IDENTITY_KEY");
   const bridgeUrl=env("FATO_ORDEM_BRIDGE_URL")||"https://www.fatoeordem.com.br";
   if(bridgeKey.length<32||identityKey.length<32)throw new Error("Chaves da bridge não configuradas");

   // Process each course in batches of 500
   for(const [courseId,rows] of groups){
    for(let i=0;i<rows.length;i+=500){
     const batch=rows.slice(i,i+500);
     const response=await fetch(new URL("/api/internal/vertice/batch-link",bridgeUrl),{
      method:"POST",
      headers:{"x-vertice-bridge-key":bridgeKey,"x-requested-with":"fato-e-ordem","content-type":"application/json"},
      body:JSON.stringify({institutionId:connector.institution_id,courseId,students:batch.map(s=>({cpf:s.cpf}))}),
      signal:AbortSignal.timeout(60000)
     });
     if(!response.ok)throw new Error("Bridge HTTP "+response.status);
     const result=await response.json();
     const r=result.result||result;
     matched+=(r.matched||0);linked+=(r.linked||0);skipped+=(r.skipped||0);
    }
   }
  }else{
   skipped=filtered.length;
  }

  // Update connector
  await admin.from("vertice_api_connectors").update({
   last_sync_at:new Date().toISOString(),last_sync_status:"success",
   last_sync_message:`${linked} vinculados de ${filtered.length} alunos ativos`+(unmatchedCourse?`; ${unmatchedCourse} sem curso correspondente na Vértice`:""),
   last_sync_matched:matched,last_sync_linked:linked,last_sync_total:filtered.length,
   updated_at:new Date().toISOString()
  }).eq("id",connector.id);

  // Update log
  if(logId)await admin.from("vertice_sync_log").update({
   completed_at:new Date().toISOString(),status:"success",
   total_fetched:roster.length,matched,linked,skipped,new_students:linked
  }).eq("id",logId);

  return{connectorId:connector.id,institution:connector.institution_id,total:filtered.length,matched,linked,skipped,unmatchedCourse,status:"success"};
 }catch(error){
  const msg=(error as Error).message||"Erro desconhecido";
  await admin.from("vertice_api_connectors").update({
   last_sync_status:"error",last_sync_message:msg,updated_at:new Date().toISOString()
  }).eq("id",connector.id);
  if(logId)await admin.from("vertice_sync_log").update({
   completed_at:new Date().toISOString(),status:"error",error_message:msg
  }).eq("id",logId);
  return{connectorId:connector.id,institution:connector.institution_id,status:"error",error:msg};
 }
}

// MFA opcional na instituição e obrigatório no Master (migração 20261230100001): sem aal2, quem decide é o
// próprio banco (vertice_session_security, com o token da pessoa). Falha de consulta nega o acesso.
async function mfaOk(url:string,anonKey:string,jwt:string,aal:unknown){
 if(aal==="aal2")return true;
 if(!url||!anonKey)return false;
 try{
  const r=await fetch(`${url}/rest/v1/rpc/vertice_session_security`,{method:"POST",
   headers:{apikey:anonKey,Authorization:`Bearer ${jwt}`,"Content-Type":"application/json"},body:"{}",signal:AbortSignal.timeout(10000)});
  if(!r.ok){await r.body?.cancel();return false;}
  const d=await r.json().catch(()=>null);
  return d?.mfaRequired===false;
 }catch{return false;}
}
const publishableKey=()=>{
 const raw=env("SUPABASE_PUBLISHABLE_KEYS");
 if(raw)try{const obj=JSON.parse(raw);return obj.default||Object.values(obj)[0];}catch{}
 return env("SUPABASE_ANON_KEY");
};
const MANAGERS=new Set(["gestor","reitor","diretor_geral","diretor_pedagogico","procurador"]);
async function canTrigger(req:Request,admin:Admin,institutionId:string){
 const auth=req.headers.get("authorization")||"";
 if(!auth.startsWith("Bearer "))return false;
 const jwt=auth.slice(7);
 const {data,error}=await admin.auth.getUser(jwt);
 if(error||!data.user)return false;
 try{
  const part=jwt.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
  const claims=JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,"=")));
  if(claims.sub!==data.user.id)return false;
  if(!await mfaOk(env("SUPABASE_URL"),publishableKey(),jwt,claims.aal))return false;
 }catch{return false;}
 const {data:master}=await admin.from("vertice_admins").select("user_id").eq("user_id",data.user.id).maybeSingle();
 if(master)return true;
 const {data:m}=await admin.from("vertice_memberships").select("role").eq("user_id",data.user.id).eq("institution_id",institutionId).maybeSingle();
 return Boolean(m&&MANAGERS.has(String(m.role)));
}

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204});

 const url=env("SUPABASE_URL"),serviceKey=secretKey();
 if(!url||!serviceKey)return new Response(JSON.stringify({error:"Não configurado"}),{status:503});
 const admin=createClient(url,serviceKey,{auth:{persistSession:false}});

 try{
  let connectors:Connector[]=[];

  // Check if specific connector requested
  let body:Record<string,unknown>={};
  if(req.method==="POST"){
   try{body=await req.json();}catch{}
  }

  if(body.connectorId){
   // Manual trigger for specific connector: Master or management role of the connector's institution, with MFA.
   const {data}=await admin.from("vertice_api_connectors")
    .select("*").eq("id",String(body.connectorId)).eq("sync_enabled",true).maybeSingle();
   if(!data||!(await canTrigger(req,admin,(data as Connector).institution_id)))
    return new Response(JSON.stringify({error:"Sincronização reservada à gestão da instituição (e ao Master, com segundo fator)."}),{status:403,headers:{"Content-Type":"application/json"}});
   connectors=[data as Connector];
  }else{
   // Scheduled sweep: only the routine with the cron secret (checked in the database).
   const cron=req.headers.get("x-cron-secret")||"";
   const {data:okCron}=cron.length>=32?await admin.rpc("vertice_espelho_cron_ok",{p_secret:cron}):{data:false};
   if(okCron!==true)return new Response(JSON.stringify({error:"access_denied"}),{status:403,headers:{"Content-Type":"application/json"}});
   // Find all connectors due for sync
   const {data}=await admin.from("vertice_api_connectors")
    .select("*")
    .eq("sync_enabled",true)
    .neq("connector_type","manual_only")
    .or(`last_sync_at.is.null,last_sync_at.lt.${new Date(Date.now()-3600000).toISOString()}`);
   // Filter by interval
   connectors=((data||[]) as Connector[]).filter(c=>{
    if(!c.api_base_url)return false;
    // For more detailed interval check, we'll process all due ones
    return true;
   });
  }

  const results=[];
  for(const connector of connectors){
   results.push(await syncConnector(admin,connector));
  }

  return new Response(JSON.stringify({ok:true,synced:results.length,results}),{
   status:200,headers:{"Content-Type":"application/json"}
  });
 }catch(error){
  return new Response(JSON.stringify({error:(error as Error).message}),{
   status:500,headers:{"Content-Type":"application/json"}
  });
 }
});
