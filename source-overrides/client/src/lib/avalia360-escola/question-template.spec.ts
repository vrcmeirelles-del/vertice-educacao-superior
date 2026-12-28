import {describe, expect, it} from 'vitest';
import {buildEscolaQuestionTemplate, parseEscolaHeaderRows} from './question-template';

describe('modelo de planilha escolar', () => {
  it('gera um .xlsx válido com cabeçalho preenchido', () => {
    const bytes = buildEscolaQuestionTemplate({header: {Disciplina: 'Matemática', 'Ano letivo': '2028'}});
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
  });
  it('lê a aba Cabeçalho ignorando campos desconhecidos', () => {
    const values = parseEscolaHeaderRows([
      ['Campo', 'Valor', 'Orientação'],
      ['Disciplina', 'Matemática'],
      ['Ano letivo', '2028'],
      ['Curso', 'Direito'],
      ['Período avaliativo', '1º bimestre'],
    ]);
    expect(values).toEqual({Disciplina: 'Matemática', 'Ano letivo': '2028', 'Período avaliativo': '1º bimestre'});
  });
});
