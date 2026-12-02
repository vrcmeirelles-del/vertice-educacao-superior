import { describe, expect, it } from 'vitest';
import { dimensao4, objetosDoEscopo, perfilArea, OBJETOS_INSTITUCIONAL, CODIGOS_INSTITUCIONAL_ANTERIOR, ESCALA_MATURIDADE, maturidadeValida } from './novo-instrumento';

describe('Novo Instrumento — estrutura do Inep (25/11/2026)', () => {
  it('reconhece cursos de Engenharia, Produção e Construção sem tirar Direito e Negócios do lugar', () => {
    expect(perfilArea({ name: 'Engenharia Civil' })).toBe('engenharia');
    expect(perfilArea({ name: 'Arquitetura e Urbanismo' })).toBe('engenharia');
    expect(perfilArea({ name: 'Direito' })).toBe('direito');
    expect(perfilArea({ name: 'Administração' })).toBe('negocios');
    expect(perfilArea({ name: 'Pedagogia' })).toBeNull();
  });
  it('Engenharia tem os objetos 4.1 a 4.8, provisórios', () => {
    const d4 = dimensao4('engenharia');
    expect(d4.map(o => o.code)).toEqual(['4.1', '4.2', '4.3', '4.4', '4.5', '4.6', '4.7', '4.8']);
    expect(d4.every(o => o.dimension === 4 && o.provisorio)).toBe(true);
    expect(objetosDoEscopo({ name: 'Engenharia de Produção' }).filter(o => o.dimension === 4)).toHaveLength(8);
    expect(dimensao4('direito')).toHaveLength(7);
  });
  it('institucional: 26 objetos únicos em 5 eixos e mapa completo dos códigos anteriores', () => {
    const codes = OBJETOS_INSTITUCIONAL.map(o => o.code);
    expect(new Set(codes).size).toBe(26);
    expect(new Set(OBJETOS_INSTITUCIONAL.map(o => o.eixo))).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(Object.keys(CODIGOS_INSTITUCIONAL_ANTERIOR)).toHaveLength(26);
    expect(Object.values(CODIGOS_INSTITUCIONAL_ANTERIOR).every(c => codes.includes(c))).toBe(true);
  });
  it('escala de maturidade de 1 a 5', () => {
    expect(ESCALA_MATURIDADE.map(n => n.nivel)).toEqual([1, 2, 3, 4, 5]);
    expect(maturidadeValida(3)).toBe(3);
    expect(maturidadeValida(0)).toBeNull();
    expect(maturidadeValida('x')).toBeNull();
  });
});
