import { describe, expect, it } from 'vitest';
import { camposPendentes, preencherRoteiro, roteirosComerciais, roteirosSugeridos } from '../client/src/lib/commercial-scripts';

describe('roteiros comerciais da Vértice', () => {
  it('têm identificador único e texto em todas as etapas', () => {
    const ids = roteirosComerciais.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const etapa of ['primeiro_contato', 'follow_up', 'objecao', 'proposta', 'pos_venda']) expect(roteirosComerciais.some((r) => r.etapa === etapa)).toBe(true);
    for (const r of roteirosComerciais) expect(r.texto.length).toBeGreaterThan(40);
  });

  it('nenhum roteiro promete conceito, nota, aprovação ou resultado', () => {
    const promessas = [
      /\bgarant(e|o|imos|ido|ida|ia|ias)\b/i, /\bassegur(a|amos|ado|ada)\b/i, /\bcom certeza\b|\bsem risco\b|\b100 ?%/i,
      /\b(nota|conceito) (5|cinco|m[áa]xim[oa])\b/i, /\bconceito (4|quatro) ou (5|cinco)\b/i,
      /aprova[çc][ãa]o (garantida|certa|do mec)/i, /\b(vai|v[ãa]o|ir[áa]o?) (subir|melhorar|aumentar|dobrar|reduzir)\b/i,
      /\b(aumento|redu[çc][ãa]o) de \d+ ?%/i, /\bresultado garantido\b/i,
    ];
    for (const r of roteirosComerciais) for (const re of promessas) expect(r.texto, `${r.id}: ${re}`).not.toMatch(re);
    for (const frase of ['Garantimos nota 5 no ENADE.', 'Seu curso vai subir de conceito.', 'Aprovação garantida na visita.', 'Redução de 30% na evasão.', 'É 100% seguro.'])
      expect(promessas.some((re) => re.test(frase)), frase).toBe(true);
  });

  it('atendimento receptivo: prospecção ativa nunca é sugerida e "concluído" não sugere pós-venda', () => {
    const prospeccao = roteirosComerciais.filter((r) => r.prospeccao).map((r) => r.id);
    expect(prospeccao.length).toBeGreaterThan(0);
    for (const track of ['regulacao', 'aquisicoes', 'captacao', undefined] as const)
      for (const situacao of ['novo', 'em_contato', 'concluido', null, 'qualquer']) {
        const ids = roteirosSugeridos(track, situacao).map((r) => r.id);
        expect(ids.filter((id) => prospeccao.includes(id))).toEqual([]);
      }
    expect(roteirosSugeridos('captacao', 'concluido')).toEqual([]);
    expect(roteirosComerciais.some((r) => r.etapa === 'pos_venda')).toBe(true);
  });

  it('lista os campos a completar antes do envio', () => {
    expect(camposPendentes('Olá, [nome]. Em [dia e horário], com [nome].')).toEqual(['nome', 'dia e horário']);
    expect(camposPendentes(preencherRoteiro('Olá, {{nome}}, da {{instituicao}}.', { name: 'Ana', institution: 'Faculdade Fictícia' }))).toEqual([]);
    for (const r of roteirosComerciais) expect(Array.isArray(camposPendentes(r.texto))).toBe(true);
  });

  it('sugere o retorno da frente no primeiro contato e follow-ups/objeções em contato', () => {
    const novo = roteirosSugeridos('aquisicoes', 'novo');
    expect(novo[0]?.id).toBe('retorno-aquisicoes');
    expect(novo.every((r) => r.frentes.includes('todas') || r.frentes.includes('aquisicoes'))).toBe(true);
    const contato = roteirosSugeridos('regulacao', 'em_contato').map((r) => r.etapa);
    expect(contato).toContain('objecao');
    expect(contato).not.toContain('primeiro_contato');
  });

  it('preenche nome e instituição do contato e marca o que faltar', () => {
    expect(preencherRoteiro('Olá, {{nome}}, da {{instituicao}}.', { name: 'Ana Maria Souza', institution: 'Faculdade Fictícia' })).toBe('Olá, Ana, da Faculdade Fictícia.');
    expect(preencherRoteiro('Olá, {{nome}}, da {{instituicao}}.', null)).toBe('Olá, [nome], da [instituição].');
  });
});
