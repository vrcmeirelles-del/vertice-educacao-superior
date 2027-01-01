import {sendPortalEmail} from "../_shared/portal-email.ts";
// Existing student portal: AC/Estágio retain their academic passwordless flow.
// Conecta validates enrollment + CPF, uses scoped reusable 72h links and native career/survey RPCs.
// Partner intake uses scoped private links and institutional review; public callers never read students.
// Only token/session hashes are stored, and all identity derivation remains server-side.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
  || (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default; } catch { return ""; } })();


const BASE_URL = Deno.env.get("STUDENT_PORTAL_URL") || "https://www.verticesuperior.com.br";

const BUCKET = "vertice-documents";
const TOKEN_TTL_MIN = 30;
const SESSION_TTL_H = 8;
const MAX_LINKS_PER_HOUR = 3;
const MAX_SUBMISSIONS_PER_DAY = 20;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64 = /^[0-9a-f]{64}$/;
const GENERIC_SENT = { ok: true, message: "Se os dados estiverem corretos, um link de acesso foi enviado ao e-mail informado." };

const UNITOP_INSTITUTION = "1f5fd5b4-93c6-4626-834d-136884915587";
const UNITOP_AC_CAMPAIGNS = new Set([
  "0f075661-4566-4292-88db-9be11fd95972", // Curso e Instituição
  "acae7184-3644-461a-b42a-6f12caada147", // EaD e Semipresencial
  "c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a", // Docência
]);

const ORIGINS = new Set([
  "https://www.verticesuperior.com.br", "https://verticesuperior.com.br",
  "https://vertice-portal.onrender.com", "https://vertice-educacao-superior.onrender.com",
  "https://vertice-educacao-superior-site.onrender.com", "https://vertice-educacao-superior-jlri.onrender.com",
]);

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

class Fail extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const randomHex = (bytes = 32) => hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
const moduleOf = (v: unknown) => v === "conecta" ? "conecta" : v === "trilha" ? "trilha" : (v === "estagio" || v === "mandatory_internship" ? "estagio" : "ac");

// Trilhas de Extensão: o aluno vê e preenche apenas a trilha dos projetos em que está vinculado.
// Vínculo = mesma IES e mesma matrícula (ou e-mail institucional) em vertice_extension_students, ativo.
const TRAIL_KEYS = new Set(["ods_link","team_roles","territory","audience","community_images","central_problem","causes","challenges",
  "service_definition","learning_goals","work_plan","partners_resources","ethics","activity_log","evidences","results","impact","self_assessment"]);
const TRAIL_EDITABLE = new Set(["em_andamento", "devolvido"]);
type RegistryStudent = { id: string; institution_id: string; enrollment_code: string; full_name: string };
async function trailProjectIds(student: RegistryStudent) {
  const { data: reg } = await admin.from("vertice_student_registry").select("email").eq("id", student.id).maybeSingle();
  const email = String(reg?.email ?? "").trim().toLowerCase();
  const { data: links } = await admin.from("vertice_extension_students")
    .select("project_id, registration_number, email, status, removed_at, deleted_at")
    .eq("institution_id", student.institution_id);
  const enrollment = String(student.enrollment_code ?? "").trim().toUpperCase();
  return [...new Set((links ?? []).filter((l) => !l.removed_at && !l.deleted_at && (l.status ?? "ativo") === "ativo" && (
    (enrollment && String(l.registration_number ?? "").trim().toUpperCase() === enrollment) ||
    (email && String(l.email ?? "").trim().toLowerCase() === email))).map((l) => l.project_id as string))];
}
async function trailDashboard(student: RegistryStudent) {
  const ids = await trailProjectIds(student);
  if (!ids.length) return { student: { full_name: student.full_name, enrollment_code: student.enrollment_code }, trails: [] };
  const [projects, trails, members] = await Promise.all([
    admin.from("vertice_extension_projects").select("id, title, code, semester, coordinator_name, deleted_at").in("id", ids).eq("institution_id", student.institution_id),
    admin.from("vertice_extension_trails").select("project_id, class_label, answers, status, submitted_at, evaluation, grade, general_comment, evaluated_at, updated_at").in("project_id", ids).eq("institution_id", student.institution_id),
    admin.from("vertice_extension_students").select("project_id, full_name, removed_at, deleted_at").in("project_id", ids).eq("institution_id", student.institution_id),
  ]);
  const byProject = new Map((trails.data ?? []).map((t) => [t.project_id, t]));
  return {
    student: { full_name: student.full_name, enrollment_code: student.enrollment_code },
    trails: (projects.data ?? []).filter((p) => !p.deleted_at).map((p) => {
      const t = byProject.get(p.id);
      const closed = t && (t.status === "avaliado" || t.status === "devolvido");
      return {
        project: { id: p.id, title: p.title, code: p.code, semester: p.semester, coordinator_name: p.coordinator_name },
        members: (members.data ?? []).filter((m) => m.project_id === p.id && !m.removed_at && !m.deleted_at).map((m) => m.full_name),
        trail: {
          class_label: t?.class_label ?? null, answers: t?.answers ?? {}, status: t?.status ?? "em_andamento",
          submitted_at: t?.submitted_at ?? null, updated_at: t?.updated_at ?? null,
          // Nota e devolutiva só aparecem para o aluno depois de concluída ou devolvida.
          grade: closed ? t?.grade ?? null : null, general_comment: closed ? t?.general_comment ?? null : null,
          evaluation: closed ? t?.evaluation ?? {} : {}, evaluated_at: closed ? t?.evaluated_at ?? null : null,
        },
      };
    }),
  };
}

// Área do Estudante (porta única): cabeçalho, módulos liberados, histórico importado e atividades na Vértice.
// Só dados do próprio aluno; sinais de risco e avaliações internas não entram.
async function hubData(student: { id: string; institution_id: string; course_id: string; full_name: string; enrollment_code: string; curriculum_version: string | null; current_semester?: number | null }) {
  const [course, reg, rule, internshipRules, placements, balance, subs, trailIds, history, finance, requests] = await Promise.all([
    admin.from("vertice_courses").select("name").eq("id", student.course_id).maybeSingle(),
    admin.from("vertice_student_registry").select("enrollment_date").eq("id", student.id).maybeSingle(),
    activeRule(student),
    admin.from("vertice_internship_rules").select("id", { count: "exact", head: true }).eq("institution_id", student.institution_id).eq("course_id", student.course_id),
    admin.from("vertice_internship_placements").select("id, lifecycle, starts_at, ends_at, advisor_name")
      .eq("student_id", student.id).eq("institution_id", student.institution_id).order("created_at", { ascending: false }).limit(10),
    admin.from("v_ac_student_balance").select("credited_minutes, total_required_minutes, submissions_pending")
      .eq("student_id", student.id).eq("institution_id", student.institution_id),
    admin.from("vertice_ac_submissions").select("title, status, created_at, documentary_minutes")
      .eq("student_id", student.id).eq("institution_id", student.institution_id).order("created_at", { ascending: false }).limit(20),
    trailProjectIds(student),
    admin.rpc("vertice_student_portal_history", { p_institution: student.institution_id, p_student: student.id }),
    // Extrato financeiro do próprio aluno (Vértice Gestão · Financeiro do aluno). Sem títulos: "sem_lancamentos".
    admin.rpc("vertice_student_portal_finance", { p_institution: student.institution_id, p_student: student.id }),
    // Requerimentos à secretaria (Vértice Gestão · Secretaria acadêmica): tipos liberados e os próprios protocolos.
    admin.rpc("vertice_student_portal_requests", { p_institution: student.institution_id, p_student: student.id }),
  ]);
  if (history.error) console.error("student-portal: history", history.error.code);
  if (finance.error) console.error("student-portal: finance", finance.error.code);
  if (requests.error) console.error("student-portal: requests", requests.error.code);
  const bal = balance.data ?? [];
  const projects = trailIds.length ? (await admin.from("vertice_extension_projects").select("id, title, semester, deleted_at")
    .in("id", trailIds).eq("institution_id", student.institution_id)).data ?? [] : [];
  return {
    student: { full_name: student.full_name, enrollment_code: student.enrollment_code, course_name: course.data?.name ?? null,
      current_semester: student.current_semester ?? null, enrollment_date: reg.data?.enrollment_date ?? null },
    modules: { ac: !!rule, estagio: (internshipRules.count ?? 0) > 0 || (placements.data ?? []).length > 0, trilha: trailIds.length > 0, conecta: true },
    history: history.error ? { transcript: null, unavailable: true } : history.data,
    finance: finance.error ? { state: "indisponivel" } : finance.data,
    requests: requests.error ? { unavailable: true } : requests.data,
    activities: {
      ac: { credited_minutes: bal.reduce((a, b) => a + Number(b.credited_minutes || 0), 0),
        required_minutes: rule?.total_required_minutes ?? null,
        pending: bal.reduce((a, b) => a + Number(b.submissions_pending || 0), 0), submissions: subs.data ?? [] },
      internships: placements.data ?? [],
      extension: projects.filter((p) => !p.deleted_at).map((p) => ({ title: p.title, semester: p.semester })),
    },
  };
}

function clientIp(req: Request) {
  return req.headers.get("cf-connecting-ip")?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 65536) throw new Fail(413, "request_too_large");
  try { const v = JSON.parse(text); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch { /* fallthrough */ }
  throw new Fail(400, "invalid_request");
}

const eligible = (status: string, mod: string) => status === "active" || (mod === "conecta" && status === "graduated");
async function sessionFrom(key: unknown, mod = "ac") {
  if (typeof key !== "string" || !HEX64.test(key)) throw new Fail(401, "session_invalid");
  const { data: s } = await admin.from("vertice_student_sessions")
    .select("id, institution_id, student_id, expires_at, revoked_at, access_scope")
    .eq("session_key_hash", await sha256(key)).maybeSingle();
  if (!s || s.revoked_at || new Date(s.expires_at).getTime() <= Date.now()) throw new Fail(401, "session_invalid");
  if(s.access_scope !== (mod === 'conecta' ? 'conecta' : 'academic')) throw new Fail(401, 'session_invalid');
  const { data: st } = await admin.from("vertice_student_registry")
    .select("id, institution_id, course_id, enrollment_code, full_name, curriculum_version, academic_status, current_semester")
    .eq("id", s.student_id).eq("institution_id", s.institution_id).maybeSingle();
  if (!st || !eligible(st.academic_status, mod)) throw new Fail(401, "session_invalid");
  return { session: s, student: st };
}

async function activeRule(student: { institution_id: string; course_id: string; curriculum_version: string | null }) {
  const today = new Date().toISOString().slice(0, 10);
  const { data: rules } = await admin.from("vertice_ac_rules")
    .select("id, curriculum_version, rule_version, total_required_minutes, effective_from, effective_until")
    .eq("institution_id", student.institution_id).eq("course_id", student.course_id).eq("is_active", true)
    .lte("effective_from", today).order("effective_from", { ascending: false });
  const valid = (rules ?? []).filter((r) => !r.effective_until || r.effective_until >= today);
  return valid.find((r) => student.curriculum_version && r.curriculum_version === student.curriculum_version) ?? valid[0] ?? null;
}

async function dashboard(student: { id: string; institution_id: string; course_id: string; full_name: string; enrollment_code: string; curriculum_version: string | null; current_semester?: number | null }, mod: string) {
  if(mod === "trilha") return trailDashboard(student);
  if(mod === "conecta") return {student:{full_name:student.full_name,enrollment_code:student.enrollment_code},conecta:true};
  const [course, rule, subs] = await Promise.all([
    admin.from("vertice_courses").select("name").eq("id", student.course_id).maybeSingle(),
    activeRule(student),
    admin.from("vertice_ac_submissions")
      .select("id, title, issuer, documentary_minutes, status, created_at, category_id")
      .eq("student_id", student.id).eq("institution_id", student.institution_id)
      .order("created_at", { ascending: false }).limit(50),
  ]);
  let categories: unknown[] = [];
  let credited = 0;
  if (rule) {
    const { data: cats } = await admin.from("vertice_ac_categories")
      .select("id, code, label, description, max_per_item_minutes, max_category_minutes, accepted_documents")
      .eq("rule_id", rule.id).eq("institution_id", student.institution_id).order("sort_order");
    categories = cats ?? [];
  }
  const { data: bal } = await admin.from("v_ac_student_balance")
    .select("credited_minutes").eq("student_id", student.id).eq("institution_id", student.institution_id);
  credited = (bal ?? []).reduce((acc: number, b: { credited_minutes: number | null }) => acc + Number(b.credited_minutes || 0), 0);
  let placements: unknown[] = [];
  if (mod === "estagio") {
    const { data: pl } = await admin.from("vertice_internship_placements")
      .select("id, lifecycle, starts_at, ends_at, advisor_name")
      .eq("student_id", student.id).eq("institution_id", student.institution_id)
      .order("created_at", { ascending: false }).limit(10);
    placements = pl ?? [];
  }
  return {
    student: { full_name: student.full_name, enrollment_code: student.enrollment_code, course_name: course.data?.name ?? null, current_semester: student.current_semester ?? 1 },
    rule: rule ? { id: rule.id, rule_version: rule.rule_version, total_required_minutes: rule.total_required_minutes } : null,
    credited_minutes: credited,
    categories,
    submissions: subs.data ?? [],
    placements,
  };
}

async function sendLinkEmail(to: string, name: string, link: string, mod: string, institutionId?:string, courseId?:string) {

  const label = mod === "hub" ? "Área do Estudante" : mod === "trilha" ? "Trilhas de Extensão" : mod === "conecta" ? "Conecta 360°" : mod === "estagio" ? "Estágio Obrigatório" : "Atividades Complementares";
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1e293b">
  <h2 style="margin:0 0 12px">Olá, ${esc(name)}!</h2>
  <p>Você solicitou acesso ${mod === "hub" ? "à" : "ao módulo de"} <strong>${esc(label)}</strong> da sua instituição.</p>
  <p>O botão abaixo abre o seu acesso pessoal. O link é de uso único e expira em ${TOKEN_TTL_MIN} minutos.</p>
  <p style="margin:24px 0"><a href="${esc(link)}" style="display:inline-block;padding:12px 24px;background:#1e3a8a;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">Acessar agora</a></p>
  <p style="font-size:13px;color:#64748b">Se você não fez esta solicitação, ignore este e-mail. Ninguém acessa sua conta sem este link.</p>
  <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0">
  <p style="font-size:11px;color:#94a3b8">Plataforma Vértice Educação Superior</p></div>`;
  await sendPortalEmail({module:mod==='ac'||mod==='hub'?'atividades-complementares':mod==='conecta'?'conecta':mod==='trilha'?'extensao':'estagio',recipient:to,institutionId,courseId,fingerprint:link},async()=>({subject:`Seu acesso — ${label}`,html}),{env:name=>Deno.env.get(name),db:admin,fetch,log:entry=>console.log(JSON.stringify(entry))});
}

const maskEmail = (e: string) => { const [u, d] = e.split("@"); return `${u.slice(0, 2)}${"*".repeat(Math.max(1, u.length - 2))}@${d ?? ""}`; };
async function sendDeliveryNotice(to: string, name: string, destination: string, mod: string, link: string, institutionId?: string, courseId?: string) {
  const label = mod === "hub" ? "Área do Estudante" : mod === "trilha" ? "Trilhas de Extensão" : mod === "estagio" ? "Estágio Obrigatório" : "Atividades Complementares";
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1e293b">
  <h2 style="margin:0 0 12px">Olá, ${esc(name)}!</h2>
  <p>Um link de acesso ao módulo <strong>${esc(label)}</strong> foi solicitado com a sua matrícula e o seu CPF e enviado para <strong>${esc(maskEmail(destination))}</strong>.</p>
  <p>Se foi você, nada a fazer. Se não reconhece esta solicitação, procure a coordenação do seu curso.</p>
  <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0">
  <p style="font-size:11px;color:#94a3b8">Plataforma Vértice Educação Superior</p></div>`;
  await sendPortalEmail({module:mod==='ac'||mod==='hub'?'atividades-complementares':mod==='trilha'?'extensao':'estagio',recipient:to,institutionId,courseId,fingerprint:link+':aviso'},async()=>({subject:`Aviso de acesso — ${label}`,html}),{env:n=>Deno.env.get(n),db:admin,fetch,log:entry=>console.log(JSON.stringify(entry))});
}

async function handle(action: string, b: Record<string, unknown>, req: Request) {
  // Counters commit separately from credential validation, including failed requests.
  const throttle=async(bucket:string,limit:number)=>{
    const {data,error}=await admin.rpc('vertice_conecta_rate_limit',{p_key:await sha256(bucket),p_limit:limit,p_seconds:900});
    if(error)throw new Fail(503,'unavailable');if(!data)throw new Fail(429,'too_many');
  };
  if (action==="cpa_ac_dispatch"){
    // Apenas agendamento de servidor. Nunca aceitar destinatários vindos do cliente.
    const secret=Deno.env.get("CPA_UNITOP_DISPATCH_SECRET")||"";
    const supplied=req.headers.get("x-cpa-dispatch-secret")||"";
    if(secret.length<32 || await sha256(supplied)!==await sha256(secret))throw new Fail(403,"forbidden");
    const reconcile=await admin.rpc("vertice_cpa_unitop_ac_reconcile");
    if(reconcile.error)throw new Fail(503,"unavailable");
    const {data:batch,error}=await admin.rpc("vertice_cpa_unitop_ac_dispatch_list");
    if(error||!Array.isArray(batch))throw new Fail(503,"unavailable");
    let accepted=0, pending=0;
    await Promise.all(batch.map(async(item)=>{
      let ok=false;
      try{
        const rows=Array.isArray(item.students)?item.students:[];
        const table=rows.map((r:{name:string;enrollment:string})=>`<tr><td>${esc(r.name)}</td><td>${esc(r.enrollment)}</td><td>3h</td></tr>`).join("");
        const result=await sendPortalEmail({
          module:"cpa-autoavaliacao",institutionId:UNITOP_INSTITUTION,courseId:item.course_id,
          actorId:null,recipient:item.email,requestId:item.id,fingerprint:"cpa-unitop-concluintes:"+item.id,
        },async()=>({
          subject:"UNITOP | CPA 2026/2 — Relação de concluintes para atividades complementares",
          html:`<div style="font-family:Arial,sans-serif;color:#183629"><h2>CPA UNITOP 2026/2</h2><h3>${esc(item.course)}</h3><p>${rows.length} estudante(s) concluíram os instrumentos discentes aplicáveis. Lançar manualmente 3 horas por estudante, uma única vez. Esta relação é de uso restrito da coordenação.</p><table border="1" cellpadding="6" style="border-collapse:collapse"><thead><tr><th>Nome</th><th>Matrícula</th><th>Horas</th></tr></thead><tbody>${table}</tbody></table><p>A exportação também está disponível no BI da CPA, mediante acesso institucional e MFA.</p></div>`
        }),{env:n=>Deno.env.get(n),db:admin,fetch,log:entry=>console.log(JSON.stringify(entry))});
        ok=result.ok;
      }catch{ /* Não expor relação ou destinatário em logs. */ }
      const finish=await admin.rpc("vertice_cpa_unitop_ac_dispatch_finish",{p_id:item.id,p_course:item.course_id,p_user:item.user_id,p_state:ok?"accepted":"pending_review"});
      if(ok&&!finish.error)accepted++;else pending++;
    }));
    return {ok:true,accepted,pending_review:pending};
  }
  // Acesso de homologação: código de escopo restrito, não autentica na Vértice.
  // Apenas metadados e enunciados; não acessa pessoas, respostas, elegibilidade ou e-mail.
  if (action==="cpa_review") {
    await throttle("cpa-review-ip:"+clientIp(req),40);
    const code=str(b.review_code,64);
    if(new Date()>=new Date("2027-02-01T03:00:00Z") || !/^[A-Za-z0-9_-]{32}$/.test(code) ||
       await sha256(code)!=="1db3cedce0ca186cbdbf744b588423524dd51bbe212c22722d249c4bee85248c") throw new Fail(403,"review_denied");
    const ids=[...UNITOP_AC_CAMPAIGNS,"f19325a9-5168-4d01-8eba-89a34ce684b6","69ed7821-0e4f-4427-a101-01a0f7c32e53","8291734d-b958-4dba-bb71-dde807825e31","ddb4fea0-a6b7-4956-922d-5c335d4174f1"];
    const {data:campaigns,error}=await admin.from("vertice_cpa_campaigns")
      .select("id,title,target_audience,status,instrument_id").eq("institution_id",UNITOP_INSTITUTION).in("id",ids);
    if(error||!campaigns||campaigns.length!==ids.length) throw new Fail(503,"unavailable");
    const {data:questions,error:qe}=await admin.from("vertice_cpa_questions")
      .select("id,instrument_id,sort_order,question_text,question_type,scale_config,required")
      .in("instrument_id",campaigns.map(c=>c.instrument_id)).order("sort_order");
    if(qe||!questions) throw new Fail(503,"unavailable");
    const instruments=ids.map(id=>{
      const c=campaigns.find(x=>x.id===id)!;
      return {id:c.id,title:c.title,audience:c.target_audience,status:c.status,
        questions:questions.filter(q=>q.instrument_id===c.instrument_id).map(({instrument_id,...q})=>q)};
    });
    if(instruments.some(i=>!i.questions.length)) throw new Fail(503,"unavailable");
    return {ok:true,instruments};
  }
  // CPA tem um escopo independente: não cria sessão acadêmica, não devolve cadastro do aluno.
  if (action.startsWith("cpa_")) {
    const operation=action.slice(4), campaign=str(b.campaign_id,40);
    if (!UUID.test(campaign)) throw new Fail(400,"invalid_request");
    if (campaign.toLowerCase()==="ddb4fea0-a6b7-4956-922d-5c335d4174f1") {
      if(!["info","public_submit"].includes(operation))throw new Fail(400,"invalid_request");
      await throttle("cpa-society-"+operation+"-ip:"+clientIp(req),operation==="info"?300:30);
      const payload:Record<string,unknown>={};
      if(operation==="public_submit"){
        if(!Array.isArray(b.answers)||b.answers.length>100||typeof b.revision!=="string"||!HEX64.test(b.revision))throw new Fail(400,"invalid_answers");
        payload.answers=b.answers; payload.revision=b.revision;
      }
      const {data,error}=await admin.rpc("vertice_cpa_public_society",{p_action:operation==="info"?"info":"submit",p_campaign:campaign,p_payload:payload});
      if(error)throw new Fail(503,"unavailable");
      if(!data?.ok){if(data?.code==="invalid_answers"||data?.code==="questionnaire_changed")throw new Fail(400,data.code);throw new Fail(503,"unavailable");}
      return data;
    }
    if (!["info","login","submit"].includes(operation)) throw new Fail(400,"invalid_request");
    const ip=clientIp(req);
    await throttle("cpa-"+operation+"-ip:"+ip,operation==="login"?180:300);
    const payload:Record<string,unknown>={};
    let key="";
    if(operation==="login"){
      const raw=str(b.enrollment_code,254).toUpperCase();
      const {data:intro,error:introError}=await admin.rpc("vertice_cpa_student_access",{p_action:"info",p_campaign:campaign,p_payload:{}});
      if(introError||!intro?.ok||!["student","person"].includes(intro.mode))throw new Fail(503,"unavailable");
      const enrollment=intro.identifier_type==="cpf"?raw.replace(/[. -]/g,""):raw;
      const course=typeof b.course==="string"?b.course.trim().normalize("NFC").toUpperCase():"";
      // HMAC para que as chaves do limitador não revelem matrículas de baixa entropia.
      const {data:rosterSecret,error:secretError}=await admin.rpc("vertice_cpa_roster_secret");
      const secret=typeof rosterSecret==="string"?rosterSecret:"";
      if(secretError||!/^[a-f0-9]{64}$/.test(secret))throw new Fail(503,"unavailable");
      const limiterKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
      const hmac=async (parts:string[])=>hex(await crypto.subtle.sign("HMAC",limiterKey,new TextEncoder().encode(parts.join("\n"))));
      const scope=await hmac(["cpa-rate-v1",campaign.toLowerCase(),enrollment]);
      await throttle("cpa-enrollment:"+scope,5);
      if(intro.mode==="student"){
        if(!/^[A-Z0-9._/-]{1,60}$/.test(enrollment)||!course||course.length>120||/[\u0000-\u001f\u007f-\u009f]/.test(course))throw new Fail(401,"invalid_credentials");
        const source=typeof intro.credential_source_campaign_id==="string"&&UUID.test(intro.credential_source_campaign_id)?intro.credential_source_campaign_id.toLowerCase():null;
        const original=await hmac(["cpa-enrollment-course-v2",source||campaign.toLowerCase(),enrollment,course]);
        payload.credential_hash=source?await sha256(["cpa-teaching-v1",campaign.toLowerCase(),original].join("\n")):original;
      }else{
        const valid=intro.identifier_type==="email"?/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enrollment):intro.identifier_type==="cpf"?/^[0-9]{11}$/.test(enrollment):intro.identifier_type==="invite_code"?/^[A-Z0-9-]{12,60}$/.test(enrollment):intro.identifier_type==="employee_id"&&/^[A-Z0-9._/-]{1,60}$/.test(enrollment);
        if(!valid)throw new Fail(401,"invalid_credentials");
        payload.credential_hash=await hmac(["cpa-person-v1",campaign.toLowerCase(),enrollment]);
      }
      key=randomHex();
      payload.token_hash=await sha256(key);
    } else if(operation==="submit"){
      key=str(b.session,80);
      if(!HEX64.test(key))throw new Fail(401,"invalid_credentials");
      if(!Array.isArray(b.answers)||b.answers.length>100)throw new Fail(400,"invalid_answers");
      payload.token_hash=await sha256(key);
      payload.answers=b.answers;
      if(b.target_id!==undefined){const targetId=str(b.target_id,40);if(!UUID.test(targetId))throw new Fail(400,"invalid_request");payload.target_id=targetId;}
    }
    let acEnabled=false;
    if(UNITOP_AC_CAMPAIGNS.has(campaign.toLowerCase())){
      const readiness=await admin.rpc("vertice_cpa_unitop_ac_ready");
      acEnabled=!readiness.error&&readiness.data===true;
    }
    const {data,error}=acEnabled&&operation==="submit"
      ? await admin.rpc("vertice_cpa_unitop_ac_submit",{p_campaign:campaign,p_payload:payload,p_email:str(b.declaration_email,254)})
      : await admin.rpc("vertice_cpa_student_access",{p_action:operation,p_campaign:campaign,p_payload:payload});
    if(error)throw new Fail(503,"unavailable");
    if(!data?.ok){
      const code=data?.code;
      if(code==="invalid_credentials")throw new Fail(401,"invalid_credentials");
      if(code==="invalid_answers"||code==="questionnaire_changed"||code==="invalid_email")throw new Fail(400,code);
      throw new Fail(503,"unavailable");
    }
    if(operation==="info" || operation==="login"){
      return operation==="login"?{...data,session:key,ac_enabled:acEnabled}:{...data,ac_enabled:acEnabled};
    }
    const {ac_delivery:delivery,...publicResult}=data;
    if(delivery && acEnabled && UUID.test(delivery.id)){
      // A conclusão não depende de sucesso do provedor; o registro nominal permanece.
      publicResult.ac_mail="pending";
      try {
        const date=new Date(delivery.completed_at).toLocaleDateString("pt-BR",{timeZone:"America/Araguaina"});
        const outcome=await sendPortalEmail({
          module:"cpa-autoavaliacao",institutionId:UNITOP_INSTITUTION,courseId:delivery.course_id,
          recipient:delivery.email,requestId:delivery.id,fingerprint:"cpa-unitop-ac:"+delivery.id,
        },async()=>({
          subject:"UNITOP | Declaração de participação na CPA 2026/2 — 3 horas",
          html:`<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:28px;border:2px solid #135638;color:#183629"><h2>Centro Universitário UNITOP</h2><p>Comissão Própria de Avaliação — CPA</p><hr><h1 style="font-size:24px">Declaração de participação</h1><p>Declaramos que <strong>${esc(delivery.name)}</strong>, matrícula <strong>${esc(delivery.enrollment)}</strong>, do curso de <strong>${esc(delivery.course)}</strong>, concluiu os instrumentos discentes aplicáveis à Avaliação Institucional UNITOP 2026/2, fazendo jus a <strong>3 (três) horas de atividades complementares</strong>.</p><p>O lançamento das horas será realizado manualmente pela coordenação do curso, após conferência da relação de concluintes.</p><p>Palmas/TO, ${esc(date)}.</p><p><strong>Comissão Própria de Avaliação — UNITOP</strong></p><p style="font-size:12px">Identificador da declaração: ${esc(delivery.id)}. Registro eletrônico de participação; não contém respostas individuais.</p></div>`
        }),{env:n=>Deno.env.get(n),db:admin,fetch,log:entry=>console.log(JSON.stringify(entry))});
        if(outcome.ok){
          publicResult.ac_mail="accepted";
          await admin.rpc("vertice_cpa_unitop_ac_mail_accepted",{p_id:delivery.id});
        }
      }catch{ /* A declaração continua registrada, para tratamento pela CPA. */ }
    }
    return publicResult;
  }
  if(moduleOf(b.module)==='conecta' && (action==='request'||action==='redeem')){
    const inst=str(b.institution_id,40);if(!UUID.test(inst))throw new Fail(400,'invalid_request');
    await throttle('conecta-access-ip:'+clientIp(req),60);
    const key=randomHex(),token=action==='request'?randomHex():str(b.token,80);
    if(!HEX64.test(token))throw new Fail(401,'link_invalid');
    const payload:Record<string,string>={session_hash:await sha256(key),token_hash:await sha256(token)};
    if(action==='request'){
      payload.enrollment=str(b.enrollment_code,40);const cpf=str(b.cpf,20).replace(/\D/g,'');
      await throttle('conecta-enrollment:'+inst+':'+payload.enrollment,5);
      if(!payload.enrollment||cpf.length!==11)throw new Fail(401,'invalid_credentials');payload.cpf_hash=await sha256(cpf);
    }
    const {data,error}=await admin.rpc('vertice_conecta_access',{p_action:action==='request'?'login':'redeem',p_institution:inst,p_payload:payload});
    if(error)throw new Fail(503,'unavailable');if(!data?.ok)throw new Fail(401,action==='request'?'invalid_credentials':'link_invalid');
    return {session:key,expires_at:data.expires_at,access_link:`${BASE_URL}/acesso-estudante?ies=${encodeURIComponent(inst)}&mod=conecta&token=${token}`};
  }
  if(action.startsWith('partner_')){
    const inst=str(b.institution_id,40),operation=action.slice(8);
    if(!UUID.test(inst)||!['info','register','me','proposal','logout'].includes(operation))throw new Fail(400,'invalid_request');
    await throttle('conecta-partner-ip:'+clientIp(req),operation==='info'?120:30);
    const token=operation==='register'?randomHex():str(b.token,80);
    if(operation!=='info'&&!HEX64.test(token))throw new Fail(401,'link_invalid');
    const {data,error}=await admin.rpc('vertice_conecta_partner_public',{p_action:operation,p_institution:inst,p_token_hash:operation==='info'?null:await sha256(token),p_payload:b.payload||{}});
    if(error)throw new Fail(error.code==='42501'?401:400,'partner_invalid');
    if(data?.ok===false)throw new Fail(409,'already_received');
    return operation==='register'?{...data,access_link:`${BASE_URL}/conecta-parceiros?ies=${encodeURIComponent(inst)}&token=${token}`,token}:data;
  }
  if (action === "request") {
    // Autenticação = matrícula + CPF cruzados com a base da IES. O e-mail informado é apenas o endereço
    // de entrega do link (o aluno troca de e-mail com frequência) e NÃO autentica.
    // Proteções: limite por IP e por matrícula, 3 links/h por aluno, link de uso único (30 min),
    // aviso ao e-mail cadastrado quando o destino é diferente, e auditoria do destino (digest) e do IP.
    const institutionId = str(b.institution_id, 40);
    const enrollment = str(b.enrollment_code, 40);
    const cpf = str(b.cpf, 20).replace(/\D/g, "");
    const email = str(b.email, 254).toLowerCase();
    const mod = moduleOf(b.module);
    const linkMod = b.module === "hub" ? "hub" : mod;
    if (!UUID.test(institutionId) || !enrollment || cpf.length !== 11 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return GENERIC_SENT;
    const ip = clientIp(req);
    await throttle("student-link-ip:" + ip, 20);
    await throttle("student-link-enrollment:" + institutionId + ":" + enrollment.toUpperCase(), 5);
    const { data: st } = await admin.from("vertice_student_registry")
      .select("id, institution_id, course_id, email, full_name, academic_status")
      .eq("institution_id", institutionId).eq("enrollment_code", enrollment).eq("cpf_hash", await sha256(cpf)).maybeSingle();
    if (!st || !eligible(st.academic_status, mod)) return GENERIC_SENT;
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await admin.from("vertice_student_access_tokens")
      .select("id", { count: "exact", head: true }).eq("student_id", st.id).gte("created_at", since);
    if ((count ?? 0) >= MAX_LINKS_PER_HOUR) return GENERIC_SENT;
    const registered = String(st.email ?? "").trim().toLowerCase();
    const differs = !!registered && registered !== email;
    const token = randomHex(32);
    const { error } = await admin.from("vertice_student_access_tokens").insert({
      institution_id: st.institution_id, student_id: st.id, token_hash: await sha256(token), purpose: "session",
      expires_at: new Date(Date.now() + TOKEN_TTL_MIN * 60_000).toISOString(),
      delivery_email_digest: await sha256(email), requested_ip: ip, delivery_differs: differs,
    });
    if (error) { console.error("student-portal: token insert", error.code); return GENERIC_SENT; }
    const link = `${BASE_URL}/acesso-estudante?ies=${encodeURIComponent(st.institution_id)}&mod=${linkMod}&token=${token}`;
    await sendLinkEmail(email, st.full_name, link, linkMod, st.institution_id, st.course_id);
    if (differs && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registered)) await sendDeliveryNotice(registered, st.full_name, email, linkMod, link, st.institution_id, st.course_id);
    return GENERIC_SENT;
  }

  if (action === "redeem") {
    const token = str(b.token, 80);
    if (!HEX64.test(token)) throw new Fail(401, "link_invalid");
    const { data: used } = await admin.from("vertice_student_access_tokens")
      .update({ consumed_at: new Date().toISOString(), consumed_ip: clientIp(req) })
      .eq("token_hash", await sha256(token)).eq("access_scope", "academic").is("revoked_at",null).is("consumed_at", null).gt("expires_at", new Date().toISOString())
      .select("id, institution_id, student_id");
    const t = used?.[0];
    if (!t) throw new Fail(401, "link_invalid");
    const { data: st } = await admin.from("vertice_student_registry")
      .select("id, institution_id, course_id, enrollment_code, full_name, curriculum_version, academic_status, current_semester")
      .eq("id", t.student_id).eq("institution_id", t.institution_id).maybeSingle();
    if (!st || !eligible(st.academic_status, moduleOf(b.module))) throw new Fail(401, "link_invalid");
    const key = randomHex(32);
    const expires = new Date(Date.now() + SESSION_TTL_H * 3600_000).toISOString();
    const { error } = await admin.from("vertice_student_sessions").insert({
      institution_id: st.institution_id, student_id: st.id, token_id: t.id, session_key_hash: await sha256(key), expires_at: expires,
    });
    if (error) throw new Fail(503, "unavailable");
    return { session: key, expires_at: expires, data: b.module === "hub" ? await hubData(st) : await dashboard(st, moduleOf(b.module)) };
  }

  if (action === "code_redeem") {
    // Código de uso único emitido pela coordenação (alternativa ao e-mail): vale só com a matrícula do aluno.
    const institutionId = str(b.institution_id, 40), enrollment = str(b.enrollment_code, 40);
    const code = str(b.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!UUID.test(institutionId) || !enrollment || !/^[A-HJ-NP-Z2-9]{8}$/.test(code)) throw new Fail(401, "code_invalid");
    const ip = clientIp(req);
    await throttle("student-code-ip:" + ip, 20);
    await throttle("student-code-enrollment:" + institutionId + ":" + enrollment.toUpperCase(), 5);
    const key = randomHex(32);
    const { data, error } = await admin.rpc("vertice_student_access_code_redeem", {
      p_institution: institutionId, p_enrollment: enrollment, p_code: code, p_session_hash: await sha256(key), p_ip: ip });
    if (error) throw new Fail(503, "unavailable");
    if (!data?.ok) throw new Fail(401, "code_invalid");
    const { data: st } = await admin.from("vertice_student_registry")
      .select("id, institution_id, course_id, enrollment_code, full_name, curriculum_version, academic_status, current_semester")
      .eq("id", data.studentId).eq("institution_id", institutionId).maybeSingle();
    if (!st) throw new Fail(401, "code_invalid");
    return { session: key, expires_at: data.expiresAt, data: await hubData(st) };
  }

  const mod=moduleOf(b.module);
  const {session,student}=await sessionFrom(b.session,mod);
  if(action==='survey'){
   if(mod!=='conecta')throw new Fail(400,'invalid_action');
   const {data,error}=await admin.rpc('vertice_conecta_surveys_student',{p_session_hash:await sha256(String(b.session)),p_action:str(b.operation,20),p_payload:b.payload||{}});
   if(error)throw new Fail(400,'survey_invalid');return {data};
  }
  if(action==="conecta"){
   if(mod!=="conecta")throw new Fail(400,"invalid_action");
   const {data,error}=await admin.rpc("vertice_conecta_student",{p_session_hash:await sha256(String(b.session)),p_action:str(b.operation,30),p_payload:b.payload||{}});
   if(error){console.error("student-portal: conecta",error.code);throw new Fail(400,"conecta_invalid");}
   return {data};
  }
  if(mod==="conecta"&&!["dashboard","logout"].includes(action))throw new Fail(400,"invalid_action");

  if (action === "hub") return { data: await hubData(student) };

  // Requerimentos à secretaria: abrir, responder a pendência ou cancelar antes da análise. As regras ficam no banco.
  if (action === "request_open" || action === "request_action") {
    const { error } = action === "request_open"
      ? await admin.rpc("vertice_student_portal_request_open", { p_institution: student.institution_id, p_student: student.id,
          p_type: str(b.type, 40), p_description: str(b.description, 2000) })
      : await admin.rpc("vertice_student_portal_request_action", { p_institution: student.institution_id, p_student: student.id,
          p_request: str(b.request, 40), p_action: str(b.operation, 20), p_text: str(b.text, 1000) });
    if (error) {
      console.error("student-portal: request", error.code);
      if (error.code !== "22023") throw new Fail(400, "request_invalid");
      const m = error.message || "";
      throw new Fail(400, /Limite de 5/.test(m) ? "request_limit" : /em andamento/.test(m) ? "request_duplicate"
        : /indisponível/.test(m) ? "request_type" : /caracteres/.test(m) ? "request_text" : /aguarda|cancelar/.test(m) ? "request_state" : "request_invalid");
    }
    return { data: await hubData(student) };
  }
  if (action === "dashboard") return { data: await dashboard(student, moduleOf(b.module)) };

  if (action === "logout") {
    if(mod==='conecta'){
      const {error}=await admin.rpc('vertice_conecta_access',{p_action:'logout',p_institution:student.institution_id,p_payload:{session_hash:await sha256(String(b.session))}});
      if(error)throw new Fail(503,'unavailable');return {ok:true};
    }
    await admin.from("vertice_student_sessions").update({ revoked_at: new Date().toISOString() }).eq("id", session.id);
    return { ok: true };
  }

  if (action === "trail_save" || action === "trail_submit") {
    if (mod !== "trilha") throw new Fail(400, "invalid_action");
    const projectId = str(b.project_id, 40);
    if (!UUID.test(projectId) || !(await trailProjectIds(student)).includes(projectId)) throw new Fail(403, "trail_denied");
    const { data: current } = await admin.from("vertice_extension_trails").select("status, answers")
      .eq("project_id", projectId).eq("institution_id", student.institution_id).maybeSingle();
    if (current && !TRAIL_EDITABLE.has(current.status)) throw new Fail(409, "trail_locked");
    const incoming = (b.answers && typeof b.answers === "object" && !Array.isArray(b.answers)) ? b.answers as Record<string, unknown> : {};
    const answers: Record<string, string> = { ...(current?.answers ?? {}) };
    for (const [k, v] of Object.entries(incoming)) if (TRAIL_KEYS.has(k) && typeof v === "string") answers[k] = v.slice(0, 8000);
    const row: Record<string, unknown> = { institution_id: student.institution_id, project_id: projectId, answers };
    if (action === "trail_submit") { row.status = "enviado"; row.submitted_at = new Date().toISOString(); }
    else if (!current) row.status = "em_andamento";
    const { error } = await admin.from("vertice_extension_trails").upsert(row, { onConflict: "project_id" });
    if (error) { console.error("student-portal: trail", error.code); throw new Fail(503, "unavailable"); }
    return { data: await trailDashboard(student) };
  }

  if (mod === "trilha") throw new Fail(400, "invalid_action");

  if (action === "upload_url") {
    const type = str(b.content_type, 80);
    const size = Number(b.size);
    const ext = FILE_TYPES[type];
    if (!ext) throw new Fail(400, "file_type");
    if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_BYTES) throw new Fail(400, "file_size");
    const path = `ac/${student.institution_id}/${student.id}/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) throw new Fail(503, "unavailable");
    return { path, token: data.token };
  }

  if (action === "submit") {
    const title = str(b.title, 200);
    const issuer = str(b.issuer, 200) || null;
    const categoryId = str(b.category_id, 40);
    const hours = Number(b.hours);
    const path = str(b.path, 300);
    const date = (v: unknown) => { const s = str(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
    if (!title || !UUID.test(categoryId) || !Number.isFinite(hours) || hours <= 0 || hours > 2000) throw new Fail(400, "invalid_submission");
    const prefix = `ac/${student.institution_id}/${student.id}/`;
    if (!path.startsWith(prefix) || path.includes("..") || path.slice(prefix.length).includes("/")) throw new Fail(400, "file_missing");
    const { data: listed } = await admin.storage.from(BUCKET).list(prefix.slice(0, -1), { search: path.slice(prefix.length), limit: 1 });
    if (!listed?.length) throw new Fail(400, "file_missing");
    const rule = await activeRule(student);
    if (!rule) throw new Fail(409, "no_rule");
    const { data: cat } = await admin.from("vertice_ac_categories").select("id").eq("id", categoryId).eq("rule_id", rule.id).maybeSingle();
    if (!cat) throw new Fail(400, "invalid_category");
    const since = new Date(Date.now() - 86400_000).toISOString();
    const { count } = await admin.from("vertice_ac_submissions").select("id", { count: "exact", head: true })
      .eq("student_id", student.id).gte("created_at", since);
    if ((count ?? 0) >= MAX_SUBMISSIONS_PER_DAY) throw new Fail(429, "too_many");
    const contentHash = HEX64.test(str(b.content_hash, 64)) ? str(b.content_hash, 64) : null;
    if (contentHash) {
      const { count: dup } = await admin.from("vertice_ac_submissions").select("id", { count: "exact", head: true })
        .eq("student_id", student.id).eq("content_hash", contentHash);
      if ((dup ?? 0) > 0) throw new Fail(409, "duplicate");
    }
    const { data: row, error } = await admin.from("vertice_ac_submissions").insert({
      institution_id: student.institution_id, student_id: student.id, rule_id: rule.id, category_id: cat.id,
      title, issuer, participant_name: student.full_name,
      start_date: date(b.start_date), end_date: date(b.end_date),
      documentary_minutes: Math.round(hours * 60), external_url: path, status: "submitted", content_hash: contentHash,
    }).select("id, title, issuer, documentary_minutes, status, created_at, category_id").single();
    if (error) throw new Fail(503, "unavailable");
    return { submission: row };
  }

  throw new Fail(400, "invalid_action");
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  const headers: Record<string, string> = {
    "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin", "X-Content-Type-Options": "nosniff",
  };
  if (ORIGINS.has(origin)) Object.assign(headers, {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  });
  const send = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (origin && !ORIGINS.has(origin)) return send({ error: "origin_denied" }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return send({ error: "method_not_allowed" }, 405);
  try {
    const body = await readJson(req);
    return send(await handle(str(body.action, 20), body, req));
  } catch (e) {
    if (e instanceof Fail) return send({ error: e.code }, e.status);
    console.error("student-portal:", (e as Error).message);
    return send({ error: "unavailable" }, 503);
  }
});
