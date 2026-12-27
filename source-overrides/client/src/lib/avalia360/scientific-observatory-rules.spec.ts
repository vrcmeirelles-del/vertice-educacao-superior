import {describe,it,expect} from 'vitest';
import {evidenceCounts,type Evidence} from './scientific-observatory-rules';
describe('Observatório Científico',()=>{
 it('distingue ausência de evidência de homologação e preserva estados',()=>{
  expect(evidenceCounts([])).toEqual({pending:0,approved:0,rejected:0});
  expect(evidenceCounts([{status:'pending'},{status:'approved'},{status:'approved'},{status:'rejected'}] as Evidence[])).toEqual({pending:1,approved:2,rejected:1});
 });
});
