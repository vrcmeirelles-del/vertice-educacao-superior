import { describe, expect, it } from 'vitest';
import { preencherRoteiro, roteirosComerciais, roteirosSugeridos } from '../client/src/lib/commercial-scripts';

describe('roteiros comerciais da Vértice', () => {
  it('têm identificador único e texto em todas as etapas', () => {
    const ids = roteirosComerciais.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const etapa of ['primeiro_contato', 'follow_up', 'objecao', 'proposta', 'pos_venda']) expect(roteirosComerciais.some((r) => r.etapa === etapa)).toBe(true);
    for (const r of roteirosComerciais) expect(r.texto.length).toBeGreaterThan(40);
  });

  it('nenhum roteiro promete conceito, nota, aprovação ou resultado', () => {
    for (const r of roteirosComerciais) {
      expect(r.texto).not.toMatch(/\bgarant(e|imos|ido|ia)\b/i);
      expect(r.texto).not.toMatch(/nota (5|cinco) (garantida|certa)|aprova[çc][ãa]o (garantida|certa)/i);
    }
  });

  it('sugere o retorno da frente no primeiro contato e follow-ups/objeções em contato', () => {
    const novo = roteirosSugeridos('aquisicoes', 'novo');
    expect(novo[0]?.id).toBe('retorno-aquisicoes');
    expect(novo.every((r) => r.frentes.includes('todas') || r.frentes.includes('aquisicoes'))).toBe(true);
    const contato = roteirosSugeridos('regulacao', 'em_contato').map((r) => r.etapa);
    expect(contato).toContain('objecao');
    expect(contato).not.toContain('primeiro_contato');
    expect(roteirosSugeridos('captacao', 'concluido').every((r) => r.etapa === 'pos_venda')).toBe(true);
  });

  it('preenche nome e instituição do contato e marca o que faltar', () => {
    expect(preencherRoteiro('Olá, {{nome}}, da {{instituicao}}.', { name: 'Ana Maria Souza', institution: 'Faculdade Fictícia' })).toBe('Olá, Ana, da Faculdade Fictícia.');
    expect(preencherRoteiro('Olá, {{nome}}, da {{instituicao}}.', null)).toBe('Olá, [nome], da [instituição].');
  });
});
