import {supabase} from '@/lib/supabase';
import type {PdiProject} from './scientific-pdi-rules';
export async function pdi(i:string,c:string|null,action:'list'|'published'|'create'|'advance',payload:Record<string,unknown>={}){
 const {data,error}=await supabase.rpc('vertice_scientific_pdi',{p_institution:i,p_course:c,p_action:action,p_payload:payload});
 if(error)throw new Error(error.message||'Projetos indisponíveis.');
 return data as {items:PdiProject[]};
}
