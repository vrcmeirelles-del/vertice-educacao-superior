import {describe,it,expect} from 'vitest';
import {nextStage,stageCounts,type PdiProject} from './scientific-pdi-rules';
import {parseRadarEvidence} from './scientific-radar-import';
describe('Observatório PD&I',()=>{
 it('não salta etapas ou avança além da maturidade final',()=>{
  expect(nextStage(3)).toBe(4);expect(nextStage(5)).toBe(6);expect(nextStage(7)).toBeNull();
  expect(stageCounts([{stage:3},{stage:5},{stage:5}] as PdiProject[]).map(x=>x.count)).toEqual([1,0,2,0,0]);
 });
 it('importação ignora status e escopo externo e rejeita fonte insegura',()=>{
  const v={title:'Referência sintética de teste',source_url:'https://example.org/test',checked_at:'2026-12-27',topic:'rubricas',access_level:'parcial',methodology:'Método',findings:'Achado',limitations:'Limite',application:'Aplicação',status:'approved',course_id:'x'};
  expect(parseRadarEvidence(JSON.stringify(v))).not.toHaveProperty('status');
  expect(parseRadarEvidence(JSON.stringify(v))).not.toHaveProperty('course_id');
  expect(()=>parseRadarEvidence(JSON.stringify({...v,source_url:'javascript:alert(1)'}))).toThrow();
 });
});
