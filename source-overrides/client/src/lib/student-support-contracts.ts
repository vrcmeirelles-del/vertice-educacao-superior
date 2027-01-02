// Contracts checked against the live public schema on 2026-11-12. No schema changes.
export const supportOrigins = ['estudante', 'secretaria', 'coordenacao', 'professor', 'fato_e_ordem'];
/** Sequência de situações do caso: espelha public.especial_transition_status; o banco é a fonte.
 *  Deferido e indeferido ficam de fora: só saem do registro de decisão, com justificativa. */
const SPECIAL_NEXT: Record<string, string[]> = {
  solicitacao_recebida: ['documentacao_pendente', 'em_analise', 'encerrado'],
  documentacao_pendente: ['em_analise', 'encerrado'],
  em_analise: ['aguardando_decisao', 'documentacao_pendente', 'encerrado'],
  aguardando_decisao: ['em_analise'],
  deferido: ['plano_em_elaboracao', 'em_execucao', 'encerrado'],
  indeferido: ['em_analise', 'encerrado'],
  plano_em_elaboracao: ['em_execucao', 'em_revisao'],
  em_execucao: ['aguardando_prorrogacao', 'em_revisao', 'retorno_programado', 'encerrado'],
  aguardando_prorrogacao: ['em_execucao', 'retorno_programado', 'encerrado'],
  em_revisao: ['em_execucao', 'retorno_programado', 'encerrado'],
  retorno_programado: ['em_execucao', 'encerrado'],
};
export const nextSpecialStatuses = (status: string): string[] => SPECIAL_NEXT[status] ?? [];

const SPECIAL_LABELS: Record<string, string> = {
  solicitacao_recebida: 'Solicitação recebida', documentacao_pendente: 'Documentação pendente', em_analise: 'Em análise',
  aguardando_decisao: 'Aguardando decisão', deferido: 'Deferido', indeferido: 'Indeferido', plano_em_elaboracao: 'Plano em elaboração',
  em_execucao: 'Em execução', aguardando_prorrogacao: 'Aguardando prorrogação', em_revisao: 'Em revisão', retorno_programado: 'Retorno programado',
  encerrado: 'Encerrado', pendente: 'Pendente', vinculada: 'Vinculada', recusada: 'Recusada', vigente: 'Vigente', revogada: 'Revogada', substituida: 'Substituída',
  deferimento: 'Deferimento', deferimento_parcial: 'Deferimento parcial', indeferimento: 'Indeferimento', prorrogacao: 'Prorrogação', revisao: 'Revisão', encerramento: 'Encerramento',
  rascunho: 'Rascunho', em_elaboracao: 'Em elaboração', aguardando_validacao: 'Aguardando validação', validado: 'Validado', ativo: 'Ativo', suspenso: 'Suspenso', concluido: 'Concluído',
  estudante: 'Estudante', secretaria: 'Secretaria', coordenacao: 'Coordenação', nucleo_apoio: 'Núcleo de apoio', professor: 'Professor', representante: 'Representante',
};
/** Rótulo em português; código desconhecido aparece sem sublinhados. */
export const specialLabel = (code: string): string => SPECIAL_LABELS[code] ?? code.replaceAll('_', ' ');

export const specialOrigins = ['estudante', 'secretaria', 'coordenacao', 'nucleo_apoio', 'professor', 'representante'];
export const assessmentStatuses = ['rascunho', 'concluida', 'revisada'];
export const referralStatuses = ['pendente', 'aceito', 'concluido', 'recusado'];
export const teacherLogTypes = ['adaptacao_metodologica', 'adaptacao_avaliativa', 'material_disponibilizado', 'recurso_utilizado', 'dificuldade_encontrada', 'resultado_observado', 'solicitacao_orientacao', 'registro_geral'];
export const courseActionStatuses = ['pendente_atribuicao', 'atribuida', 'ciencia_registrada', 'em_execucao', 'aguardando_evidencia', 'aguardando_validacao', 'validada', 'devolvida_ajuste', 'concluida', 'cancelada'];
export const accommodationCategories = ['metodologica', 'material_acessivel', 'comunicacao', 'tecnologia_assistiva', 'avaliativa', 'acessibilidade_fisica', 'acessibilidade_digital', 'atividade_pratica', 'estagio', 'outra'];
type Row = { id: string; institution_id: string; case_id?: string; student_name?: string; student_matricula?: string; course_id?: string; code?: string; category_code?: string };
type Context = { institutionId: string; cases: Row[]; plans?: Row[]; actions?: Row[]; categories?: Row[]; role?: string };
type Form = Record<string, string | boolean>;
const text = (f: Form, key: string) => String(f[key] ?? '').trim();
const required = (value: string, label: string) => { if (!value) throw new Error(`Informe ${label}.`); return value; };
const choice = (value: string, allowed: string[]) => { if (!allowed.includes(value)) throw new Error('Opção inválida para este formulário.'); return value; };
function parent(rows: Row[], id: string, institutionId: string) {
  const row = rows.find(r => r.id === id && r.institution_id === institutionId);
  if (!row) throw new Error('Selecione um vínculo válido da instituição atual.');
  return row;
}
function dates(f: Form, start: string, end: string) {
  const a = text(f, start), b = text(f, end);
  for (const value of [a,b]) if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value)) throw new Error('Data inválida.');
  if (a && b && a > b) throw new Error('A data final deve ser igual ou posterior à inicial.');
  return {[start]: a || null, [end]: b || null};
}
export const planTextFields = ['period','strengths','educational_needs','participation_barriers','strategies_used','previous_results','recommended_support','student_preferences'] as const;
function planTexts(f: Form) {
  const out: Record<string, string | null> = {};
  for (const k of planTextFields) out[k] = text(f, k) || null;
  return out;
}
export function buildSupportPayload(kind: string, f: Form, ctx: Context): Record<string, unknown> {
  const institution_id = required(ctx.institutionId, 'a instituição');
  const common = {institution_id};
  const caseRow = () => parent(ctx.cases, text(f, 'case_id'), institution_id);
  const name = () => required(text(f, 'student_name'), 'o nome do estudante');
  const description = () => required(text(f, 'description'), 'a descrição');
  switch (kind) {
    case 'supportCase': {
      // Vínculo opcional com a base de alunos: só entra quando o aluno foi escolhido na busca.
      const refSource=text(f,'student_ref_source'),refId=text(f,'student_ref_id');
      const link:Record<string,string>={};
      if(refSource||refId){
        if(!refId||!choice(refSource,['school','registry']))throw new Error('Vínculo de estudante inválido.');
        link[refSource==='school'?'school_student_id':'registry_student_id']=refId;
      }
      return {...common, student_name:name(), student_matricula:text(f,'student_matricula')||null, ...link, priority:choice(text(f,'priority'),['baixa','normal','alta','urgente']), status:'solicitacao_recebida', summary:text(f,'summary')||null}; // protocol is generated by the existing DB trigger.
    }
    case 'supportRequest': {
      const c = text(f,'case_id') ? caseRow() : null;
      return {...common, case_id:c?.id||null, student_name:c?.student_name||null, student_matricula:c?.student_matricula||null, origin:choice(text(f,'origin'),supportOrigins), needs_type:text(f,'needs_type')||null, description:description(), requester_name:text(f,'requester_name')||null, status:'pendente'};
    }
    case 'supportPlan': {
      const c=caseRow();
      return {...common,case_id:c.id,student_name:required(c.student_name||'','o estudante do caso'),student_matricula:c.student_matricula||null,course_id:c.course_id||null,objectives:text(f,'objectives') ? text(f,'objectives').split(/\n+/).map(x=>x.trim()).filter(Boolean) : [],...planTexts(f),...dates(f,'effective_from','effective_until'),next_review_date:dates(f,'next_review_date','next_review_date').next_review_date,status:'em_elaboracao'};
    }
    case 'familyShare': {
      const plan = parent(ctx.plans || [], text(f, 'plan_id'), institution_id);
      if (!plan.case_id) throw new Error('Plano sem caso vinculado.');
      const summary = required(text(f, 'summary'), 'o resumo para a família');
      if (summary.length < 20) throw new Error('O resumo para a família precisa ter ao menos 20 caracteres.');
      const days = Number(text(f, 'validity_days'));
      if (![7, 30, 60].includes(days)) throw new Error('Escolha a validade do link: 7, 30 ou 60 dias.');
      const token_hash = text(f, 'token_hash');
      if (!/^[0-9a-f]{64}$/.test(token_hash)) throw new Error('Token inválido.');
      return {...common,plan_id:plan.id,case_id:plan.case_id,token_hash,summary,show_accommodations:f.show_accommodations!==false,expires_at:new Date(Date.now()+days*86400000-60000).toISOString()};
    }
    case 'courseAction': {
      const plan = parent(ctx.plans || [], text(f, 'plan_id'), institution_id);
      if (!plan.case_id) throw new Error('Plano sem caso vinculado.');
      return {...common,plan_id:plan.id,case_id:plan.case_id,course_id:plan.course_id||null,discipline_name:required(text(f,'discipline_name'),'a disciplina'),professor_name:required(text(f,'professor_name'),'o professor'),instructions:required(text(f,'instructions'),'as orientações'),adaptations_planned:text(f,'adaptations_planned')||null,resources_needed:text(f,'resources_needed')||null,semester_label:text(f,'semester_label')||null,...dates(f,'start_date','due_date'),status:'atribuida'};
    }
    case 'teacherLog': {
      const action = parent(ctx.actions || [], text(f, 'action_id'), institution_id);
      if (!action.case_id) throw new Error('Ação sem caso vinculado.');
      const d = text(f, 'action_date');
      if (d) dates(f, 'action_date', 'action_date');
      return {...common,action_id:action.id,case_id:action.case_id,log_type:choice(text(f,'log_type'),teacherLogTypes),description:description(),evidence_note:text(f,'evidence_note')||null,professor_name:text(f,'professor_name')||null,...(d?{action_date:d}:{})};
    }
    case 'assessment': {
      const c = caseRow();
      const d = text(f, 'assessment_date');
      if (d) dates(f, 'assessment_date', 'assessment_date');
      const body = {strengths:text(f,'strengths')||null,educational_needs:text(f,'educational_needs')||null,participation_barriers:text(f,'participation_barriers')||null,strategies_used:text(f,'strategies_used')||null,previous_results:text(f,'previous_results')||null,recommended_support:text(f,'recommended_support')||null};
      if (!Object.values(body).some(Boolean)) throw new Error('Preencha ao menos um campo da avaliação.');
      return {...common,case_id:c.id,...body,assessor_name:text(f,'assessor_name')||null,...(d?{assessment_date:d}:{}),status:choice(text(f,'status')||'rascunho',assessmentStatuses)};
    }
    case 'referral': {
      const c = caseRow();
      return {...common,case_id:c.id,from_sector:required(text(f,'from_sector'),'o setor de origem'),to_sector:required(text(f,'to_sector'),'o setor de destino'),reason:required(text(f,'reason'),'o motivo'),notes:text(f,'notes')||null,status:'pendente'};
    }
    case 'accommodation': return {...common,plan_id:parent(ctx.plans||[],text(f,'plan_id'),institution_id).id,category:choice(text(f,'category'),accommodationCategories),description:description(),responsible:text(f,'responsible')||null,status:'prevista'};
    case 'specialCase': {
      const cat = text(f,'category_id') ? parent(ctx.categories||[],text(f,'category_id'),institution_id) : null;
      return {...common,protocol:`AE-${crypto.randomUUID()}`,student_name:name(),student_matricula:text(f,'student_matricula')||null,category_id:cat?.id||null,category_code:cat?.code||null,status:'solicitacao_recebida',notes:text(f,'notes')||null};
    }
    case 'specialRequest': {
      const c=caseRow();
      const code=text(f,'category_code');
      if (code && !(ctx.categories||[]).some(r=>r.institution_id===institution_id && r.code===code)) throw new Error('Categoria inválida para esta instituição.');
      return {...common,case_id:c.id,student_name:required(c.student_name||'','o estudante do caso'),student_matricula:c.student_matricula||null,origin:choice(text(f,'origin'),specialOrigins),category_code:code||c.category_code||null,description:description(),requester_name:text(f,'requester_name')||null,...dates(f,'requested_period_start','requested_period_end'),status:'pendente'};
    }
    case 'specialDecision': return {...common,case_id:caseRow().id,authority_role:required(ctx.role||'','o perfil da autoridade'),decision_type:choice(text(f,'decision_type'),['deferimento','indeferimento','deferimento_parcial']),justification:required(text(f,'justification'),'a justificativa'),conditions:text(f,'conditions')||null,authority_name:text(f,'authority_name')||null,...dates(f,'regime_start','regime_end'),status:'vigente'};
    case 'specialPlan': {
      const c=caseRow();
      return {...common,case_id:c.id,student_name:required(c.student_name||'','o estudante do caso'),category_code:c.category_code||null,...dates(f,'plan_start','plan_end'),notes:text(f,'notes')||null,status:'rascunho'}; // No free-text name in elaborated_by (UUID), and no automatic approval/activation.
    }
    case 'specialCategory': return {...common,code:required(text(f,'code'),'o código'),label:required(text(f,'label'),'o nome'),description:text(f,'description')||null,legal_basis:text(f,'legal_basis')||null,requires_documentation:f.requires_documentation===true,active:true};
    default: throw new Error('Formulário desconhecido.');
  }
}
export function readableObjectives(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join('; ');
  return JSON.stringify(value);
}
export async function checkedWrite(operation: PromiseLike<{error: unknown}>) {
  const result = await operation;
  if (result.error) throw new Error('Não foi possível salvar. Verifique as permissões e os dados e tente novamente.');
}
