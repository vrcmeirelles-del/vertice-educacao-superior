import {describe, expect, it} from 'vitest';
import {
  bnccSkillKey, buildBnccSavePayload, filterBnccSkills, stageForSegment, validateBnccSkill,
  type EscolaBnccSkill,
} from './bncc';

const skill = (part: Partial<EscolaBnccSkill> = {}): EscolaBnccSkill => ({
  code: 'LOC01', title: 'Habilidade local', description: '', stage: 'EF',
  component: 'Matemática', yearLabel: '5º ano', origin: 'local', ...part,
});

describe('Catálogo BNCC — etapa a partir do segmento da escola', () => {
  it('mapeia os segmentos escolares para as etapas da BNCC', () => {
    expect(stageForSegment('infantil')).toBe('EI');
    expect(stageForSegment('fundamental_1')).toBe('EF');
    expect(stageForSegment('fundamental_2')).toBe('EF');
    expect(stageForSegment('medio')).toBe('EM');
    expect(stageForSegment('tecnico')).toBe('EM');
  });
  it('EJA não tem etapa única: devolve null (sem filtro)', () => {
    expect(stageForSegment('eja')).toBeNull();
    expect(stageForSegment('desconhecido')).toBeNull();
  });
});

describe('Catálogo BNCC — chave estável hab:', () => {
  it('usa o mesmo algoritmo do Avalia Escolar (hab:<código>|<título>)', () => {
    expect(bnccSkillKey({code: ' EF05MA01 ', title: 'Resolver  problemas'})).toBe('hab:EF05MA01|Resolver problemas');
  });
});

describe('Catálogo BNCC — validação (espelho do servidor)', () => {
  it('aceita habilidade local completa', () => {
    expect(validateBnccSkill(skill())).toBeNull();
  });
  it('recusa código ou título vazios e etapa desconhecida', () => {
    expect(validateBnccSkill(skill({code: ' '}))).toMatch(/código/);
    expect(validateBnccSkill(skill({title: ''}))).toMatch(/título/);
    expect(validateBnccSkill(skill({stage: 'XX' as never}))).toMatch(/etapa BNCC/);
  });
  it('origem nacional exige o item da referência; local não pode referenciá-lo', () => {
    expect(validateBnccSkill(skill({origin: 'nacional'}))).toMatch(/referência/);
    expect(validateBnccSkill(skill({origin: 'nacional', bnccItemId: 'item-1'}))).toBeNull();
    expect(validateBnccSkill(skill({bnccItemId: 'item-1'}))).toMatch(/complemento local/i);
  });
});

describe('Catálogo BNCC — payload de salvamento', () => {
  it('normaliza os textos e só envia bnccItemId para origem nacional', () => {
    const payload = buildBnccSavePayload([
      skill({code: ' LOC01 ', title: '  Habilidade   local '}),
      skill({code: 'EF05MA01', title: 'Da referência', origin: 'nacional', bnccItemId: 'item-1'}),
    ], '  Nota de referência  ', 'cat-1');
    expect(payload.catalogId).toBe('cat-1');
    expect(payload.referenceNote).toBe('Nota de referência');
    expect(payload.skills[0]).toEqual({code: 'LOC01', title: 'Habilidade local', description: '',
      stage: 'EF', component: 'Matemática', yearLabel: '5º ano', origin: 'local'});
    expect(payload.skills[1]).toMatchObject({code: 'EF05MA01', origin: 'nacional', bnccItemId: 'item-1'});
  });
});

describe('Catálogo BNCC — filtro da consulta', () => {
  const list: EscolaBnccSkill[] = [
    skill({code: 'EF05MA01', title: 'Frações', origin: 'nacional', bnccItemId: 'i1'}),
    skill({code: 'EF06LP02', title: 'Leitura', component: 'Língua Portuguesa', yearLabel: '6º ano'}),
    skill({code: 'EM13MAT01', title: 'Funções', stage: 'EM', yearLabel: '1ª série'}),
  ];
  it('filtra por etapa, componente e ano', () => {
    expect(filterBnccSkills(list, {stage: 'EF'})).toHaveLength(2);
    expect(filterBnccSkills(list, {component: 'Língua Portuguesa'})).toHaveLength(1);
    expect(filterBnccSkills(list, {yearLabel: '1ª série'})).toHaveLength(1);
    expect(filterBnccSkills(list, {stage: 'EM', component: 'Matemática'})).toHaveLength(1);
  });
  it('busca por código ou texto, sem distinguir caixa', () => {
    expect(filterBnccSkills(list, {query: 'ef05ma'})).toHaveLength(1);
    expect(filterBnccSkills(list, {query: 'LEITURA'})).toHaveLength(1);
    expect(filterBnccSkills(list, {query: 'inexistente'})).toHaveLength(0);
  });
});
