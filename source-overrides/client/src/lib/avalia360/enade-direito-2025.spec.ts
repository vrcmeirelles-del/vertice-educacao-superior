import {describe,expect,it} from 'vitest';
import {competencyKeyOf} from './competency-key';
import {ENADE_FG_2025_HABILIDADES,ENADE_FG_2025_ITEMS,ENADE_FG_2025_OBJETOS,ENADE_DIREITO_2025_HABILIDADES,ENADE_DIREITO_2025_ITEMS,ENADE_DIREITO_2025_OBJETOS,ENADE_DIREITO_2025_SOURCE,enadeDireito2025Areas,enadeItemName} from './enade-direito-2025';

describe('ENADE Direito 2025 (Portaria Inep 347/2025)',()=>{
 it('traz as 10 habilidades do art. 5º e os 20 objetos do art. 6º, sem repetição',()=>{
  expect(ENADE_DIREITO_2025_HABILIDADES).toHaveLength(10);
  expect(ENADE_DIREITO_2025_OBJETOS).toHaveLength(20);
  expect(new Set(ENADE_DIREITO_2025_ITEMS.map(competencyKeyOf)).size).toBe(30);
  expect(new Set(ENADE_DIREITO_2025_ITEMS.map(i=>i.code)).size).toBe(30);
  expect(ENADE_DIREITO_2025_OBJETOS[0].title).toBe('Antropologia e sociologia jurídicas');
  expect(ENADE_DIREITO_2025_OBJETOS[19]).toEqual({code:'ENADE-DIR-OC20',title:'Direito previdenciário',kind:'objeto'});
  expect(ENADE_DIREITO_2025_SOURCE).toContain('347');
  expect(ENADE_DIREITO_2025_SOURCE).toContain('339');
 });
 it('traz a formação geral da Portaria 339/2025: 10 habilidades e 12 objetos, sem colidir com o específico',()=>{
  expect(ENADE_FG_2025_HABILIDADES).toHaveLength(10);
  expect(ENADE_FG_2025_OBJETOS).toHaveLength(12);
  expect(ENADE_FG_2025_OBJETOS[11]).toEqual({code:'ENADE-FG-OC12',title:'Promoção da saúde e prevenção de doenças',kind:'objeto',component:'fg'});
  const all=[...ENADE_FG_2025_ITEMS,...ENADE_DIREITO_2025_ITEMS];
  expect(new Set(all.map(competencyKeyOf)).size).toBe(52);
  expect(new Set(all.map(i=>i.code)).size).toBe(52);
 });
 it('obedece às regras do servidor para áreas (vertice_private.avalia_valid_areas)',()=>{
  const areas=enadeDireito2025Areas();
  expect(areas.length).toBeGreaterThanOrEqual(1);
  expect(new Set(areas.map(a=>a.key)).size).toBe(areas.length);
  for(const a of areas){
   expect(a.key).toMatch(/^[a-z0-9_-]{1,60}$/);
   expect(a.label.trim().length).toBeGreaterThanOrEqual(2);
   expect(a.weight).toBeGreaterThan(0);
   expect(a.competencies.length).toBeLessThanOrEqual(80);
   for(const c of a.competencies)expect(c.startsWith('cmp:')).toBe(true);
  }
  expect(areas.find(a=>a.key==='componente-especifico')?.competencies).toHaveLength(30);
  expect(areas.find(a=>a.key==='formacao-geral')?.competencies).toEqual(ENADE_FG_2025_ITEMS.map(competencyKeyOf));
 });
 it('cada chamada devolve uma cópia editável',()=>{
  const a=enadeDireito2025Areas();a[1].competencies.pop();
  expect(enadeDireito2025Areas()[1].competencies).toHaveLength(30);
 });
 it('dá nome legível às chaves da portaria',()=>{
  expect(enadeItemName(competencyKeyOf(ENADE_DIREITO_2025_HABILIDADES[8]))).toBe('ENADE-DIR-H2.4 Aplicar, de forma inovadora, métodos adequados de solução de controvérsias');
  expect(enadeItemName(competencyKeyOf(ENADE_FG_2025_OBJETOS[0]))).toBe('ENADE-FG-OC01 Ética, democracia, cidadania e direitos humanos');
  expect(enadeItemName('cmp:x|y')).toBeNull();
 });
});
