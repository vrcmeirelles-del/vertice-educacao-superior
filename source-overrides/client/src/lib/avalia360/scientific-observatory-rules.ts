export const OBSERVATORY_RULES={version:'2030.2',topics:{rubricas:'Rubricas e competências práticas',concordancia:'Concordância entre avaliadores',competencias:'Trajetórias por competências',psicometria:'Validação psicométrica',incerteza:'Precisão e incerteza',escalas:'Estabilidade e invariância',aprendizagem:'Aprendizagem e metodologias ativas',permanencia:'Evasão e permanência',curriculo:'Currículo e formação',egressos:'Empregabilidade e egressos',qualidade:'Avaliação institucional e qualidade',enade:'Desempenho nacional',gestao:'Gestão e inteligência institucional',ia:'IA aplicada à educação',outros:'Outros'}} as const;
export type Topic=keyof typeof OBSERVATORY_RULES.topics;
export type Status='pending'|'approved'|'rejected';
export type EvidenceInput={title:string;source_url:string;doi:string;publication_date:string;checked_at:string;topic:Topic;access_level:'resumo'|'parcial'|'integral';methodology:string;findings:string;limitations:string;application:string};
export type Evidence=EvidenceInput&{id:string;status:Status;review_note?:string;reviewed_at?:string;canReview?:boolean;course_name?:string};
export type EvidenceList={items:Evidence[];canSubmit?:boolean;canValidate?:boolean};
export const STATUS_LABELS:Record<Status,string>={pending:'Em revisão',approved:'Homologada',rejected:'Não homologada'};
export function evidenceCounts(items:Evidence[]){return {pending:items.filter(x=>x.status==='pending').length,approved:items.filter(x=>x.status==='approved').length,rejected:items.filter(x=>x.status==='rejected').length};}
