import {describe,it} from 'vitest';
import {expect} from 'vitest';
import {participationMetrics,summarizeQuestions} from '../client/src/lib/cpa-bi-model';
describe('CPA BI',()=>{
  it('calcula faltantes e meta sobre elegíveis, arredondando a meta para cima',()=>{
    expect(participationMetrics({eligible:11,completed:5})).toEqual({pct:45.45,pending:6,targetCount:9,targetGap:4,attained:false});
    expect(participationMetrics({eligible:11,completed:9})?.attained).toBe(true);
    expect(participationMetrics({eligible:11,completed:0})?.targetGap).toBe(9);
  });
  it('não converte denominador ausente ou contagem incoerente em zero',()=>{
    for(const row of [{eligible:null,completed:0},{eligible:0,completed:0},{eligible:1,completed:3},{eligible:9,completed:null}])expect(participationMetrics(row)).toBeNull();
  });
  it('omite itens pequenos, médias indevidas e comentários; pondera respostas válidas',()=>{
    const s=summarizeQuestions([
      {question_type:'likert',valid_count:5,top2_count:4,bottom2_count:1,stable_code:'Q-ACI-01'},
      {question_type:'likert',valid_count:10,top2_count:2,bottom2_count:6,stable_code:'Q-02'},
      {question_type:'likert',suppressed:true,valid_count:4,top2_count:4,bottom2_count:0},
      {question_type:'text',valid_count:100,top2_count:100,bottom2_count:0},
    ]);
    expect(s.total).toBe(3);expect(s.visible).toBe(2);expect(s.favorable).toBe(40);
    expect(s.critical).toBe(46.7);expect(s.accessibility).toBe(80);expect(s.weakest[0].stable_code).toBe('Q-02');
  });
  it('não confunde ausência de amostra com 0% favorável',()=>{
    expect(summarizeQuestions([{question_type:'likert',suppressed:true,valid_count:2}]).favorable).toBeNull();
    expect(summarizeQuestions([{question_type:'likert',valid_count:5,top2_count:0,bottom2_count:5}]).favorable).toBe(0);
  });
});
