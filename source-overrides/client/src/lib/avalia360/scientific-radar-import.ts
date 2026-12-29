import {OBSERVATORY_RULES,type EvidenceInput} from './scientific-observatory-rules';
const required=['title','source_url','checked_at','topic','access_level','methodology','findings','limitations','application'] as const;
/** Preenche somente os campos de entrada; nunca aceita status, escopo ou homologação do JSON. */
export function parseRadarEvidence(raw:string):EvidenceInput{
 const item:unknown=JSON.parse(raw);
 if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('Informe um único objeto de evidência.');
 const row=item as Record<string,unknown>;
 for(const key of required)if(typeof row[key]!=='string'||!(row[key] as string).trim())throw new Error('Campo obrigatório: '+key);
 if(!Object.prototype.hasOwnProperty.call(OBSERVATORY_RULES.topics,String(row.topic)))throw new Error('Linha científica inválida.');
 if(!['resumo','parcial','integral'].includes(String(row.access_level)))throw new Error('Acesso ao texto inválido.');
 const source=new URL(String(row.source_url));if(source.protocol!=='https:')throw new Error('A fonte deve usar HTTPS.');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(String(row.checked_at)))throw new Error('Data de verificação inválida.');
 return {title:String(row.title),source_url:String(row.source_url),doi:typeof row.doi==='string'?row.doi:'',publication_date:typeof row.publication_date==='string'?row.publication_date:'',checked_at:String(row.checked_at),topic:row.topic as EvidenceInput['topic'],access_level:row.access_level as EvidenceInput['access_level'],methodology:String(row.methodology),findings:String(row.findings),limitations:String(row.limitations),application:String(row.application)};
}
