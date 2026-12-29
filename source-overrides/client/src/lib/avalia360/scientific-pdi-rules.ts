export const PDI_RULES={version:'2030.2',stages:{1:'Identificada',2:'Analisada',3:'Aplicável',4:'Prototipada',5:'Testada',6:'Validada',7:'Incorporada'},modules:{avalia:'Avalia 360°',sapiens:'Sapiens 360°',bi:'BI Reitoria',curriculo:'Construção Curricular',conecta:'Conecta 360°',cpa:'CPA 360°',enade:'ENADE 360°',planejamento:'Planejamento Estratégico',transversal:'Transversal'}} as const;
export type Module=keyof typeof PDI_RULES.modules;
export type Stage=keyof typeof PDI_RULES.stages;
export type PdiInput={evidence_id:string;title:string;target_module:Module;problem:string;hypothesis:string;protocol:string;success_criteria:string;ethics_plan:string;due_date:string};
export type PdiEvent={id:string;stage:Stage;detail:string;artifact_url:string|null;created_at:string};
export type PdiProject=PdiInput&{id:string;stage:Stage;canAdvance?:boolean;events?:PdiEvent[];evidence_title:string;source_url:string;course_name?:string;validation_summary?:string;updated_at:string};
export const nextStage=(stage:Stage):Stage|null=>stage>=3&&stage<7?(stage+1) as Stage:null;
export function stageCounts(items:PdiProject[]){return [3,4,5,6,7].map(stage=>({stage:stage as Stage,count:items.filter(p=>p.stage===stage).length}));}
