import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildDeclarationPdf, fraseDeclaracao, type DeclarationData } from './declaracao-pdf';

const base: DeclarationData = { code: 'ABCD-EFGH-JKLM', status: 'emitido', holderName: 'Aluna Sintética Um', enrollmentCode: 'D001', courseName: 'Direito',
  semester: 5, academicPeriod: '2027.1', purpose: 'estágio', signerName: 'Maria Secretária', signerRole: 'Secretária acadêmica', issuedAt: '2027-01-04T12:00:00Z', institution: 'IES sintética' };

describe('declaração de matrícula', () => {
  it('frase usa só o que o banco registrou; ausentes são omitidos', () => {
    expect(fraseDeclaracao(base)).toBe('Declaramos, para fins de estágio, que Aluna Sintética Um, matrícula D001, está regularmente matriculado(a) no curso de Direito, 5º semestre, no período letivo 2027.1, conforme o registro acadêmico desta instituição na data de emissão.');
    const s = fraseDeclaracao({ ...base, purpose: null, semester: null, enrollmentCode: null });
    expect(s).toBe('Declaramos para os devidos fins que Aluna Sintética Um está regularmente matriculado(a) no curso de Direito no período letivo 2027.1, conforme o registro acadêmico desta instituição na data de emissão.');
  });
  it('gera PDF de uma página A4; revogado não imprime', async () => {
    const pdf = await PDFDocument.load(await buildDeclarationPdf(base));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe('Declaração de matrícula ABCD-EFGH-JKLM');
    expect(Math.round(pdf.getPage(0).getWidth())).toBe(595);
    await expect(buildDeclarationPdf({ ...base, status: 'revogado' })).rejects.toThrow(/revogado/);
  });
});

describe('declaração de frequência', () => {
  const f: DeclarationData = { ...base, kind: 'declaracao_frequencia', attendanceBasis: 'importada', attendancePct: 92.5, attendanceDisciplines: 2 };
  it('base importada imprime o percentual apurado; atestada não imprime percentual', () => {
    expect(fraseDeclaracao(f)).toBe('Declaramos, para fins de estágio, que Aluna Sintética Um, matrícula D001, está regularmente matriculado(a) no curso de Direito, 5º semestre, e registra frequência de 92,5% no período letivo 2027.1, apurada em 2 disciplinas do resumo de frequência desta instituição disponível na data de emissão.');
    const a = fraseDeclaracao({ ...f, attendanceBasis: 'atestada', attendancePct: null, attendanceDisciplines: null });
    expect(a).toContain('frequenta regularmente as atividades acadêmicas do período letivo 2027.1, conforme atestado pela secretaria acadêmica');
    expect(a).not.toMatch(/%/);
  });
  it('título do PDF segue o tipo', async () => {
    const pdf = await PDFDocument.load(await buildDeclarationPdf(f));
    expect(pdf.getTitle()).toBe('Declaração de frequência ABCD-EFGH-JKLM');
  });
});
