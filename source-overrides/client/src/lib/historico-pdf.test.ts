import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { buildTranscriptPdf, transcriptHeader, transcriptRows, type TranscriptSnapshot } from './historico-pdf';
import type { DeclarationData } from './declaracao-pdf';

const snap: TranscriptSnapshot = { importedAt: '2026-12-20T12:00:00Z', matrixLabel: 'Matriz 2024', entrySemester: '2024/1', entryMode: 'Vestibular',
  declaredCompletedHours: 1200, overallAverage: '8.1', failureCount: 1, disciplines: 2, entries: [
    { semester: '2024/1', period: 1, code: 'DIR01', name: 'Introdução ao Direito', hours: 80, grade: 9, absences: 2, situation: 'AD' },
    { semester: null, period: 1, code: 'FIL01', name: 'Filosofia (aproveitada)', hours: 40, grade: null, absences: null, situation: 'AC' }] };
const doc: DeclarationData = { kind: 'historico_parcial', code: 'ABCD-EFGH-JKLM', status: 'emitido', holderName: 'Aluna Sintética Um', enrollmentCode: 'D001',
  courseName: 'Direito', semester: 5, academicPeriod: '2027.1', purpose: null, signerName: 'Maria Secretária', signerRole: 'Secretária acadêmica',
  issuedAt: '2027-01-04T12:00:00Z', institution: 'IES sintética', transcript: snap };

describe('histórico escolar parcial', () => {
  it('linhas e totais como estão na fonte; ausentes viram traço, nada é calculado', () => {
    expect(transcriptRows(snap)).toEqual([
      ['2024/1', 'DIR01', 'Introdução ao Direito', '80', '9,0', '2', 'Aprovado'],
      ['—', 'FIL01', 'Filosofia (aproveitada)', '40', '—', '—', 'Aproveitamento']]);
    expect(transcriptHeader(doc, snap)[3]).toBe('Totais declarados no histórico de origem: carga horária integralizada 1200 h · média geral 8,10 · reprovações 1');
  });
  it('PDF com várias páginas quando há muitas linhas; revogado ou sem linhas não imprime', async () => {
    const many = { ...snap, disciplines: 90, entries: Array.from({ length: 90 }, (_, i) => ({ ...snap.entries[0], code: `D${i}`, name: 'Disciplina com nome bem longo para testar o corte da coluna' })) };
    const pdf = await PDFDocument.load(await buildTranscriptPdf({ ...doc, transcript: many }));
    expect(pdf.getTitle()).toBe('Histórico escolar parcial ABCD-EFGH-JKLM');
    expect(pdf.getPageCount()).toBeGreaterThan(1);
    await expect(buildTranscriptPdf({ ...doc, status: 'revogado' })).rejects.toThrow(/revogado/);
    await expect(buildTranscriptPdf({ ...doc, transcript: { ...snap, entries: [] } })).rejects.toThrow(/sem disciplinas/);
  });
});
