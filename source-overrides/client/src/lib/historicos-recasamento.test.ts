import { describe, expect, it } from 'vitest';
import { matchEntries, planRematch } from '@/lib/historicos-aluno';
import type { MatrixComponentInput } from '@/lib/matrizes-integralizacao';

/**
 * Recasamento de pendências (PR A): espelho puro das regras do servidor
 * (rematch_preview/rematch_apply, migração 20261220230000). Padrões reais
 * das importações do e-ORBIT: Fonoaudiologia (FONO17 duplicado),
 * Farmácia (códigos E repetidos entre grades), duplicado ambíguo.
 */
const comp = (id: string, code: string, name: string, period: number, hoursTotal: number) =>
  ({ id, code, name, period, hoursTotal });
const entry = (code: string, name: string, period: number, hours: number) =>
  ({ code, name, period, hours });

// Fonoaudiologia, grade 01: FONO17 existe em dois períodos com nomes
// distintos; FONO10 idem. Matriz real tem ainda FONO16/FONO20/FONO27 ×2.
const FONO = [
  comp('f17a', 'FONO17', 'Fonoaudiologia no 1º Ciclo de Vida', 3, 68),
  comp('f17b', 'FONO17', 'Práticas de Extensão na Saúde', 5, 68),
  comp('f10a', 'FONO10', 'Estudos Linguísticos I', 2, 34),
  comp('f10b', 'FONO10', 'Fundamentos em Psicologia Aplicados ao Desenvolvimento', 2, 68),
];
// Farmácia: códigos E herdados da Enfermagem, repetidos na mesma matriz
// com nomes diferentes (e às vezes no mesmo período).
const FARM = [
  comp('e12a', 'E12', 'Bioquímica', 2, 34),
  comp('e12b', 'E12', 'Bioquímica Aplicada', 2, 68),
  comp('e09a', 'E09', 'Anatomia Humana', 1, 68),
  comp('e09b', 'E09', 'Anatomia Aplicada à Farmácia', 3, 68),
];

describe('planRematch — recasamento de pendências', () => {
  it('código duplicado em períodos diferentes: o período cursado desambigua (code_period)', () => {
    const [d] = planRematch([entry('FONO17', 'Práticas de Extensão na Saúde', 5, 68)], FONO);
    expect(d.rule).toBe('code_period');
    expect(d.componentId).toBe('f17b');
    const [d3] = planRematch([entry('FONO17', 'Fonoaudiologia no 1º Ciclo de Vida', 3, 68)], FONO);
    expect(d3.rule).toBe('code_period');
    expect(d3.componentId).toBe('f17a');
  });

  it('período não casa com nenhum candidato: nome exato + mesma CH desambigua (code_name)', () => {
    // Aluno cursou a disciplina em período diverso do da matriz atual
    // (reorganização de grade): período 9 não existe entre os FONO17.
    const [d] = planRematch([entry('FONO17', 'Práticas de Extensão na Saúde', 9, 68)], FONO);
    expect(d.rule).toBe('code_name');
    expect(d.componentId).toBe('f17b');
  });

  it('código duplicado no mesmo período, nomes diferentes: nome+CH desambigua (code_name)', () => {
    const [d] = planRematch([entry('E12', 'Bioquímica Aplicada', 2, 68)], FARM);
    expect(d.rule).toBe('code_name');
    expect(d.componentId).toBe('e12b');
    const [d2] = planRematch([entry('E12', 'Bioquímica', 2, 34)], FARM);
    expect(d2.rule).toBe('code_name');
    expect(d2.componentId).toBe('e12a');
    // Mesmo nome do histórico com acento/caixa diferentes: normalização casa.
    const [d3] = planRematch([entry('E12', 'BIOQUIMICA APLICADA', 2, 68)], FARM);
    expect(d3.rule).toBe('code_name');
    expect(d3.componentId).toBe('e12b');
  });

  it('código duplicado em períodos diferentes na Farmácia: período decide antes do nome', () => {
    const [d] = planRematch([entry('E09', 'Anatomia Aplicada à Farmácia', 3, 68)], FARM);
    expect(d.rule).toBe('code_period');
    expect(d.componentId).toBe('e09b');
  });

  it('duplicado verdadeiramente ambíguo (mesmo período, mesmo nome, mesma CH) segue pendência', () => {
    const matrix = [
      comp('amb1', 'AMB1', 'Estágio Supervisionado', 9, 100),
      comp('amb2', 'AMB1', 'Estágio Supervisionado', 9, 100),
    ];
    const [d] = planRematch([entry('AMB1', 'Estágio Supervisionado', 9, 100)], matrix);
    expect(d.rule).toBe('divergente');
    expect(d.componentId).toBeNull();
  });

  it('duplicado com período repetido e nome divergente de todos segue pendência', () => {
    // FONO10 está duas vezes no 2º período; nome do histórico não é nenhum dos dois.
    const [d] = planRematch([entry('FONO10', 'Psicologia do Desenvolvimento', 2, 68)], FONO);
    expect(d.rule).toBe('divergente');
    expect(d.componentId).toBeNull();
  });

  it('código único casa por codigo_exato; código ausente segue pendência', () => {
    const matrix = [...FONO, comp('uni1', 'UNI1', 'Metodologia Científica', 1, 34)];
    const [a, b] = planRematch([
      entry('UNI1', 'Metodologia Científica', 1, 34),
      entry('SEM1', 'Disciplina Externa', 4, 60),
    ], matrix);
    expect(a.rule).toBe('codigo_exato');
    expect(a.componentId).toBe('uni1');
    expect(b.rule).toBe('divergente');
    expect(b.componentId).toBeNull();
  });

  it('código ausente na matriz com nome+CH+período únicos casa (name_cross_code) — padrão Fono', () => {
    // Matriz atual de Fonoaudiologia usa OUTRA codificação que os
    // históricos antigos: FONO01 (histórico) é F07 (matriz), N07 é
    // FONO27, FONO06 é A102 — mesma disciplina, nome, CH e período.
    const matrix = [
      comp('f07', 'F07', 'Anatomia Humana', 1, 102),
      comp('fono27', 'FONO27', 'Histologia e Embriologia', 1, 68),
      comp('a102', 'A102', 'Metodologia Científica', 1, 34),
    ];
    const [a] = planRematch([entry('FONO01', 'Anatomia Humana', 1, 102)], matrix);
    expect(a.rule).toBe('name_cross_code');
    expect(a.componentId).toBe('f07');
    expect(a.componentCode).toBe('F07');
    // Caixa/acento diferentes no nome do histórico: normalização casa.
    const [b] = planRematch([entry('N07', 'HISTOLOGIA E EMBRIOLOGIA', 1, 68)], matrix);
    expect(b.rule).toBe('name_cross_code');
    expect(b.componentId).toBe('fono27');
    const [c] = planRematch([entry('FONO06', 'Metodologia Cientifica', 1, 34)], matrix);
    expect(c.rule).toBe('name_cross_code');
    expect(c.componentId).toBe('a102');
  });

  it('name_cross_code exige mesma CH e mesmo período', () => {
    const matrix = [comp('f07', 'F07', 'Anatomia Humana', 1, 102)];
    const [chDiv] = planRematch([entry('FONO01', 'Anatomia Humana', 1, 68)], matrix);
    expect(chDiv.rule).toBe('divergente');
    expect(chDiv.componentId).toBeNull();
    const [perDiv] = planRematch([entry('FONO01', 'Anatomia Humana', 2, 102)], matrix);
    expect(perDiv.rule).toBe('divergente');
    expect(perDiv.componentId).toBeNull();
  });

  it('nome repetido em dois períodos: a disciplina casa no componente do seu período', () => {
    const matrix = [
      comp('cur5', 'LEING01', 'Currículo', 5, 100),
      comp('cur7', 'LP09', 'Currículo', 7, 100),
    ];
    const [d] = planRematch([entry('ZZ9', 'Currículo', 7, 100)], matrix);
    expect(d.rule).toBe('name_cross_code');
    expect(d.componentId).toBe('cur7');
    // Período que não é nenhum dos dois: segue pendência.
    const [fora] = planRematch([entry('ZZ9', 'Currículo', 3, 100)], matrix);
    expect(fora.rule).toBe('divergente');
    expect(fora.componentId).toBeNull();
  });

  it('nome repetido no MESMO período (mesma CH) segue pendência', () => {
    const matrix = [
      comp('amb01', 'AMB01', 'Estágio Supervisionado', 9, 100),
      comp('amb02', 'AMB02', 'Estágio Supervisionado', 9, 100),
    ];
    const [d] = planRematch([entry('ZZ1', 'Estágio Supervisionado', 9, 100)], matrix);
    expect(d.rule).toBe('divergente');
    expect(d.componentId).toBeNull();
  });

  it('código que EXISTE na matriz nunca é tocado pela name_cross_code', () => {
    // FONO17 está duplicado e ambíguo para esta disciplina; mesmo
    // existindo um F07 com nome+CH+período idênticos, a regra nova só
    // vale para código ausente — segue pendência para validação humana.
    const matrix = [
      ...FONO,
      comp('f07', 'F07', 'Anatomia Humana', 1, 102),
    ];
    const [d] = planRematch([entry('FONO17', 'Anatomia Humana', 1, 102)], matrix);
    expect(d.rule).toBe('divergente');
    expect(d.componentId).toBeNull();
  });

  it('PR C: nome FUNDIDO do histórico casa por name_cross_code (comparação sem espaços)', () => {
    // O parser do hisd perde espaços na extração: "ANATOMIAHUMANA",
    // "FONOAUDIOLOGIAHOSPITALAR", "INTRODUÇÃO ÀANÁLISE…". A matriz tem
    // o nome limpo. Sem a tolerância, nenhum desses casava.
    const matrix = [
      comp('f07', 'F07', 'Anatomia Humana', 1, 102),
      comp('fh', 'FONO31', 'Fonoaudiologia Hospitalar', 6, 68),
      comp('ia', 'FONO02', 'Introdução à Análise do Discurso', 2, 34),
    ];
    const [a] = planRematch([entry('FONO01', 'ANATOMIAHUMANA', 1, 102)], matrix);
    expect(a.rule).toBe('name_cross_code');
    expect(a.componentId).toBe('f07');
    const [b] = planRematch([entry('FONO99', 'FONOAUDIOLOGIAHOSPITALAR', 6, 68)], matrix);
    expect(b.rule).toBe('name_cross_code');
    expect(b.componentId).toBe('fh');
    const [c] = planRematch([entry('FONO98', 'INTRODUÇÃOÀANÁLISE DO DISCURSO', 2, 34)], matrix);
    expect(c.rule).toBe('name_cross_code');
    expect(c.componentId).toBe('ia');
  });

  it('PR C: nome fundido desambigua código duplicado por code_name', () => {
    // E12 duplicado no mesmo período (2º): o período não desambigua;
    // o nome fundido do histórico aponta a Bioquímica Aplicada.
    const [d] = planRematch([entry('E12', 'BIOQUIMICAAPLICADA', 2, 68)], FARM);
    expect(d.rule).toBe('code_name');
    expect(d.componentId).toBe('e12b');
    const [d2] = planRematch([entry('E12', 'Bioquímica', 2, 34)], FARM);
    expect(d2.rule).toBe('code_name');
    expect(d2.componentId).toBe('e12a');
    // Período fora dos candidatos + nome fundido: também code_name.
    const [d3] = planRematch([entry('E12', 'BIOQUIMICA APLICADA', 9, 68)], FARM);
    expect(d3.rule).toBe('code_name');
    expect(d3.componentId).toBe('e12b');
  });

  it('PR C: colisão de dois componentes na forma sem espaços segue pendência (name_cross_code)', () => {
    // "Bio Física" e "Biofísica" são componentes distintos que colidem
    // ao remover os espaços: a unicidade é avaliada na forma sem
    // espaços, logo nenhum casamento é criado.
    const matrix = [
      comp('bf1', 'BF1', 'Bio Física', 2, 60),
      comp('bf2', 'BF2', 'Biofísica', 2, 60),
    ];
    const [d] = planRematch([entry('XX9', 'BIOFISICA', 2, 60)], matrix);
    expect(d.rule).toBe('divergente');
    expect(d.componentId).toBeNull();
    const [d2] = planRematch([entry('XX9', 'Bio Física', 2, 60)], matrix);
    expect(d2.rule).toBe('divergente');
    expect(d2.componentId).toBeNull();
  });

  it('PR C: colisão na forma sem espaços também bloqueia o code_name', () => {
    const matrix = [
      comp('dp1', 'DUP1', 'Bio Física', 1, 60),
      comp('dp2', 'DUP1', 'Biofísica', 3, 60),
    ];
    // Período 9 não desambigua; o nome (mesmo limpo) colide nos dois.
    const [d] = planRematch([entry('DUP1', 'Biofísica', 9, 60)], matrix);
    expect(d.rule).toBe('divergente');
    expect(d.componentId).toBeNull();
  });

  it('PR C: nome fundido com CH ou período divergentes segue pendência', () => {
    const matrix = [comp('f07', 'F07', 'Anatomia Humana', 1, 102)];
    const [ch] = planRematch([entry('FONO01', 'ANATOMIAHUMANA', 1, 68)], matrix);
    expect(ch.rule).toBe('divergente');
    expect(ch.componentId).toBeNull();
    const [per] = planRematch([entry('FONO01', 'ANATOMIAHUMANA', 2, 102)], matrix);
    expect(per.rule).toBe('divergente');
    expect(per.componentId).toBeNull();
  });

  it('regressão: matchEntries da importação não muda de comportamento', () => {
    const components: MatrixComponentInput[] = [
      { code: 'FONO17', name: 'Fonoaudiologia no 1º Ciclo de Vida', period: 3, kind: 'obrigatoria', hoursTotal: 68, repeatable: false, sortOrder: 1, prerequisites: [] },
      { code: 'FONO17', name: 'Práticas de Extensão na Saúde', period: 5, kind: 'obrigatoria', hoursTotal: 68, repeatable: false, sortOrder: 2, prerequisites: [] },
    ];
    const [m] = matchEntries(
      [{ period: 5, semester: '2025/1', code: 'FONO17', name: 'Práticas de Extensão na Saúde', hours: 68,
         grade: 8, absences: 0, situation: 'AD', rawLine: 'linha' }],
      components);
    // Na importação, código duplicado continua pendência (nome+CH tem dois
    // candidatos com códigos iguais — a regra nome_ch exige candidato
    // único por nome+CH, e aqui há exatamente um; o servidor decide).
    // O que este teste trava: matchEntries não ganhou as regras novas.
    expect(m.rule).toBe('nome_ch');
    expect(m.status).toBe('automatico');
    const [dup] = matchEntries(
      [{ period: 5, semester: '2025/1', code: 'FONO17', name: 'Nome Que Não Existe', hours: 68,
         grade: 8, absences: 0, situation: 'AD', rawLine: 'linha' }],
      components);
    expect(dup.status).toBe('pendencia');
    expect(dup.rule).toBe('divergente');
  });
});
