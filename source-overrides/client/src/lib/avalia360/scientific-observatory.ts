import {supabase} from '@/lib/supabase';
import type {EvidenceList} from './scientific-observatory-rules';
export * from './scientific-observatory-rules';
export async function observatory(i:string,c:string|null,action:'list'|'approved'|'submit'|'review',payload:Record<string,unknown>={}){
 const {data,error}=await supabase.rpc('vertice_avalia_scientific_observatory',{p_institution:i,p_course:c,p_action:action,p_payload:payload});
 if(error)throw new Error(error.message||'Observatório indisponível.');
 return data as EvidenceList;
}
