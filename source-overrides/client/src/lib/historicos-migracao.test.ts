import { describe, expect, it } from 'vitest';
import { matchEntries, planMatrixMigration, type MigrationEntryStatus } from '@/lib/historicos-aluno';
import type { MatrixComponentInput } from '@/lib/matrizes-integralizacao';

/**
 * Migração de históricos entre versões da mesma grade (migração
 * 20261221210000) e correção do nome_ch da importação. Caso real do
 * piloto de 2026-12-21: Matemática Semipresencial GRADE 01 — a v1
 * (17 componentes, sem o 1º período) foi arquivada e a v3 republicada
 * (20 componentes), mas os históricos ficaram na v1. Nomes das
 * disciplinas do histórico EXATAMENTE como o parser do hisd os grava
 * (palavras fundidas pela extração do PDF), conferidos sobre o PDF
 * real da matrícula 10500098; componentes EXATAMENTE como o leitor de
 * matrizes lê a GRADE 01 v3.
 */
const comp = (id: string, code: string, name: string, period: number, hoursTotal: number) =>
  ({ id, code, name, period, hoursTotal });
const MAT_V3 = [
  comp('ldge-div', 'LDGE012304', 'EDUCAÇÃO, DIREITOS HUMANOS E DIVERSIDADE', 1, 120),
  comp('ldge-hist', 'LDGE021234', 'HISTÓRIA E FILOSOFIA DA EDUCAÇÃO', 1, 100),
  comp('ldge-soc', 'LDGE120234', 'SOCIOLOGIA E ANTROPOLOGIA DA EDUCAÇÃO', 1, 120),
  comp('lp05', '05', 'LÍNGUA PORTUGUESA', 2, 120),
  comp('mc08', '08', 'METODOLOGIA CIENTÍFICA', 2, 120),
  comp('po06', '06', 'POLÍTICAS E ORGANIZAÇÃO DA EDUCAÇÃO', 2, 120),
  comp('mat07', 'MAT07', 'EDUCAÇÃO E TECNOLOGIA', 3, 100),
  comp('mat09', 'MAT09', 'INCLUSÃO E EDUCAÇÃO EM LIBRAS', 3, 100),
  comp('mat08', 'MAT08', 'METODOLOGIAS ATIVAS', 3, 100),
  comp('mat10', 'MAT10', 'DESENVOLVIMENTO E APRENDIZAGEM', 4, 120),
  comp('mat11', 'MAT11', 'DIDÁTICA E AVALIAÇÃO', 4, 120),
  comp('mat12', 'MAT12', 'PESQUISA E EDUCAÇÃO', 4, 100),
];
const HISD_10500098 = [
  { code: '03', name: 'EDUCAÇÃO, DIREITOS HUMANOS E DIVERSIDADE', period: 1, hours: 120 },
  { code: '02', name: 'HISTÓRIAE FILOSOFIADAEDUCAÇÃO', period: 1, hours: 100 },
  { code: '01', name: 'SOCIOLOGIAEANTROPOLOGIADAEDUCAÇÃO', period: 1, hours: 120 },
  { code: '07', name: 'LÍNGUAPORTUGUESA', period: 2, hours: 140 },
  { code: '08', name: 'METODOLOGIACIENTÍFICA', period: 2, hours: 140 },
  { code: '06', name: 'POLÍTICAS E ORGANIZAÇÃO DAEDUCAÇÃO', period: 2, hours: 100 },
  { code: 'PEDSEMI3', name: 'EDUCAÇÃO ETECNOLOGIA', period: 3, hours: 120 },
  { code: 'PEDSEMOI4', name: 'INCLUSÃO E EDUCAÇÃO EM LIBRAS', period: 3, hours: 120 },
  { code: 'PEDSEMI4', name: 'METODOLOGIASATIVAS', period: 3, hours: 120 },
  { code: 'PEDSEMI30', name: 'DESENVOLVIMENTO EAPRENDIZAGEM', period: 4, hours: 100 },
  { code: 'PEDAG01', name: 'DIDÁTICAEAVALIAÇÃO', period: 4, hours: 120 },
  { code: 'LD.GE.164.', name: 'PESQUISAE EDUCAÇÃO', period: 4, hours: 100 },
];

describe('matchEntries — importação contra a GRADE 01 v3 (caso real 10500098)', () => {
  const components: MatrixComponentInput[] = MAT_V3.map(c => ({
    code: c.code, name: c.name, period: c.period, kind: 'obrigatoria',
    hoursTotal: c.hoursTotal, repeatable: false, sortOrder: 0, prerequisites: [],
  }));
  const entries = HISD_10500098.map(e => ({
    period: e.period, semester: '2023/2', code: e.code, name: e.name, hours: e.hours,
    grade: 8, absences: 0, situation: 'AD', rawLine: 'linha',
  }));
  const results = matchEntries(entries, components);
  const byCode = new Map(results.map((r, i) => [entries[i].code, r]));

  it('nome FUNDIDO do histórico casa por nome_ch: História e Sociologia do 1º período', () => {
    // Antes da correção, as duas ficavam em pendência com "Sem
    // candidato único por código nem por nome+CH", embora os
    // componentes existam na matriz com nome e CH idênticos — a regra
    // comparava os nomes com espaços e o parser funde as palavras.
    expect(byCode.get('02')).toMatchObject({ status: 'automatico', rule: 'nome_ch', componentCode: 'LDGE021234' });
    expect(byCode.get('01')).toMatchObject({ status: 'automatico', rule: 'nome_ch', componentCode: 'LDGE120234' });
    expect(byCode.get('03')).toMatchObject({ status: 'automatico', rule: 'nome_ch', componentCode: 'LDGE012304' });
  });

  it('códigos curtos que existem na matriz seguem por codigo_exato', () => {
    expect(byCode.get('08')).toMatchObject({ status: 'automatico', rule: 'codigo_exato', componentCode: '08' });
    expect(byCode.get('06')).toMatchObject({ status: 'automatico', rule: 'codigo_exato', componentCode: '06' });
  });

  it('divergência REAL de CH entre gerações segue pendência (não é defeito do matcher)', () => {
    // Língua Portuguesa: histórico 140h × componente 120h. Educação e
    // Tecnologia e as demais PEDSEMI*: idem (120h × 100h / 100h × 120h).
    for (const code of ['07', 'PEDSEMI3', 'PEDSEMOI4', 'PEDSEMI4', 'PEDSEMI30'])
      expect(byCode.get(code)).toMatchObject({ status: 'pendencia', rule: 'divergente' });
  });
});

describe('planMatrixMigration — histórico da 10500098 migrando da v1 para a v3', () => {
  // Situação na v1: 03, 06 e 08 casadas (automático); as demais em
  // pendência (9). Esperado após migrar: automáticas remapeadas, 4
  // pendências resolvidas pelo recasamento e 5 restantes — todas por
  // divergência real de CH entre gerações, não por defeito do matcher.
  const status: Record<string, MigrationEntryStatus> = {
    '03': 'automatico', '06': 'automatico', '08': 'automatico',
  };
  const entries = HISD_10500098.map(e => ({ ...e, status: status[e.code] ?? 'pendencia' as MigrationEntryStatus }));
  const decisions = planMatrixMigration(entries, MAT_V3);
  const byCode = new Map(decisions.map((d, i) => [entries[i].code, d]));

  it('automáticas da v1 são remapeadas para os componentes da v3', () => {
    expect(byCode.get('03')).toMatchObject({ action: 'remap', rule: 'name_cross_code', componentId: 'ldge-div' });
    expect(byCode.get('06')).toMatchObject({ action: 'remap', rule: 'codigo_exato', componentId: 'po06' });
    expect(byCode.get('08')).toMatchObject({ action: 'remap', rule: 'codigo_exato', componentId: 'mc08' });
  });

  it('pendências do 1º período (e as de código de outra geração) são resolvidas pelo recasamento', () => {
    expect(byCode.get('01')).toMatchObject({ action: 'recasar', rule: 'name_cross_code', componentId: 'ldge-soc' });
    expect(byCode.get('02')).toMatchObject({ action: 'recasar', rule: 'name_cross_code', componentId: 'ldge-hist' });
    expect(byCode.get('PEDAG01')).toMatchObject({ action: 'recasar', rule: 'name_cross_code', componentId: 'mat11' });
    expect(byCode.get('LD.GE.164.')).toMatchObject({ action: 'recasar', rule: 'name_cross_code', componentId: 'mat12' });
  });

  it('pendências com CH divergente da nova versão seguem pendência', () => {
    for (const code of ['07', 'PEDSEMI3', 'PEDSEMOI4', 'PEDSEMI4', 'PEDSEMI30'])
      expect(byCode.get(code)).toMatchObject({ action: 'segue_pendencia', componentId: null });
    const resolved = decisions.filter(d => d.action === 'recasar').length;
    const kept = decisions.filter(d => d.action === 'segue_pendencia').length;
    expect(resolved).toBe(4);
    expect(kept).toBe(5);
  });
});

describe('planMatrixMigration — preservação das decisões humanas', () => {
  const target = [
    comp('a1', 'A1', 'Anatomia Humana', 1, 102),
    comp('b2', 'B2', 'Bioquímica', 2, 68),
  ];
  it('validado com correspondente é remapeado (decisão intacta); sem correspondente volta a pendência', () => {
    const [ok, semPar] = planMatrixMigration([
      { status: 'validado', code: 'XX1', name: 'ANATOMIAHUMANA', period: 1, hours: 102 },
      { status: 'validado', code: 'XX2', name: 'Disciplina Extinta', period: 7, hours: 60 },
    ], target);
    expect(ok).toMatchObject({ action: 'remap', componentId: 'a1' });
    expect(semPar).toMatchObject({ action: 'volta_pendencia', componentId: null });
  });

  it('automático sem correspondente volta a pendência; rejeitado é preservado sem classificação', () => {
    const [auto, rej] = planMatrixMigration([
      { status: 'automatico', code: 'XX3', name: 'Disciplina Extinta', period: 7, hours: 60 },
      { status: 'rejeitado', code: 'A1', name: 'Anatomia Humana', period: 1, hours: 102 },
    ], target);
    expect(auto).toMatchObject({ action: 'volta_pendencia', componentId: null });
    // Mesmo com candidato óbvio, rejeitado NÃO é recasado pela migração.
    expect(rej).toMatchObject({ action: 'preservado', componentId: null });
  });
});
