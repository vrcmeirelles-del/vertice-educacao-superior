/**
 * Avalia 360° Escolar — cliente do Banco de Questões (vertice_avalia_escola_bank).
 * A RPC exige MFA e papel de gestão na escola, define autoria e data no
 * servidor e não aceita questões com imagem. A curadoria muda só a situação.
 */
import {supabase} from '@/lib/supabase';
import {filterEscolaBankQuestions, prepareEscolaBankQuestion, type EscolaBankQuestion, type EscolaBankStatus} from './bank';

export async function listEscolaBank(institutionId: string, segmentId: string, discipline: string,
  query = '', status: EscolaBankStatus | '' = ''): Promise<EscolaBankQuestion[]> {
  const {data, error} = await supabase.rpc('vertice_avalia_escola_bank', {
    p_institution: institutionId, p_segment: segmentId, p_discipline: discipline, p_action: 'list', p_payload: {},
  });
  if (error) throw Error(error.message || 'Banco de Questões indisponível ou sem autorização.');
  if (!Array.isArray(data)) throw Error('Resposta inválida do Banco de Questões.');
  return filterEscolaBankQuestions(data as EscolaBankQuestion[], {institutionId, segmentId, discipline, query, status});
}
export async function saveEscolaBank(input: Parameters<typeof prepareEscolaBankQuestion>[0]): Promise<EscolaBankQuestion> {
  const item = prepareEscolaBankQuestion(input);
  const {data, error} = await supabase.rpc('vertice_avalia_escola_bank', {
    p_institution: input.institutionId, p_segment: input.segmentId, p_discipline: input.discipline, p_action: 'save',
    p_payload: {record: {bankId: item.bankId, indexLabels: item.indexLabels ?? [],
      ...(item.skill ? {skill: item.skill} : {}), question: item.question}},
  });
  if (error) throw Error(error.message || 'Não foi possível gravar no Banco de Questões.');
  if (!data || typeof data !== 'object' || (data as EscolaBankQuestion).bankId !== item.bankId)
    throw Error('Servidor não confirmou o registro.');
  return data as EscolaBankQuestion;
}
export async function setEscolaBankStatus(args: {
  institutionId: string; segmentId: string; discipline: string; bankId: string; status: EscolaBankStatus;
}): Promise<EscolaBankQuestion> {
  const {data, error} = await supabase.rpc('vertice_avalia_escola_bank', {
    p_institution: args.institutionId, p_segment: args.segmentId, p_discipline: args.discipline,
    p_action: 'set_status', p_payload: {bankId: args.bankId, status: args.status},
  });
  if (error) throw Error(error.message || 'Não foi possível atualizar a curadoria.');
  if (!data || typeof data !== 'object' || (data as EscolaBankQuestion).bankId !== args.bankId
      || (data as EscolaBankQuestion).status !== args.status)
    throw Error('Servidor não confirmou a curadoria.');
  return data as EscolaBankQuestion;
}
