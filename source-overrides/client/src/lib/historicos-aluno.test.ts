import { describe, expect, it } from 'vitest';
import { computeTrajectory, extractPdfText, matchEntries, parseTranscriptText } from '@/lib/historicos-aluno';
import type { MatrixComponentInput } from '@/lib/matrizes-integralizacao';

const comp = (code: string, name: string, hoursTotal: number, period = 1): MatrixComponentInput => ({
  code, name, period, kind: 'obrigatoria', hoursTotal, repeatable: false, sortOrder: 1, prerequisites: [] });
const TEXT = [
  'Aluno: Maria Exemplo', 'Matrícula: 02700123', 'Curso: Direito',
  'Ingresso: 2023/1', 'Forma de ingresso: Vestibular', 'CH cursada: 180',
  '1 2023/1 D01 Introdução ao Direito 60 8,5 AD',
  '1 2023/1 D02 Direito Civil I 60 7,0 EQ',
  '2 2023/2 D99 Disciplina Divergente 60 - AC',
  '2 2023/2 D03 Direito Penal I 60 4,0 RN',
].join('\n');

describe('histórico do aluno', () => {
  it('lê cabeçalho e linhas do texto nativo', () => {
    const p = parseTranscriptText(TEXT);
    expect(p.studentName).toBe('Maria Exemplo');
    expect(p.enrollment).toBe('02700123');
    expect(p.declaredCompletedHours).toBe(180);
    expect(p.entries).toHaveLength(4);
    expect(p.entries[0]).toMatchObject({ code: 'D01', hours: 60, grade: 8.5, situation: 'AD' });
  });
  it('extrai texto de PDF sintético com stream comprimido', async () => {
    const content = 'BT /F1 12 Tf (1 2023/1 D01 Introducao ao Direito 60 8,5 AD) Tj ET';
    const stream = new Blob([content]).stream().pipeThrough(new CompressionStream('deflate'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    const head = new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Length 999/Filter/FlateDecode>>stream\n');
    const tail = new TextEncoder().encode('\nendstream endobj %%EOF');
    const pdf = new Uint8Array(head.length + compressed.length + tail.length);
    pdf.set(head); pdf.set(compressed, head.length); pdf.set(tail, head.length + compressed.length);
    const text = await extractPdfText(pdf.buffer);
    expect(parseTranscriptText(text).entries).toHaveLength(1);
  });
  it('casamento lógico automático e divergente em pendência', () => {
    const components = [comp('D01', 'Introdução ao Direito', 60), comp('CMP-002', 'Direito Civil I', 60),
      comp('D03', 'Direito Penal I', 60, 2)];
    const matches = matchEntries(parseTranscriptText(TEXT).entries, components);
    expect(matches.map(m => m.status)).toEqual(['automatico', 'automatico', 'pendencia', 'automatico']);
    expect(matches[1].rule).toBe('nome_ch');
  });
  it('trajetória: integralizada, percentual e o que falta', () => {
    const components = [comp('D01', 'Introdução ao Direito', 60), comp('CMP-002', 'Direito Civil I', 60),
      comp('D03', 'Direito Penal I', 60, 2), comp('D04', 'Direito Processual I', 60, 2)];
    const entries = parseTranscriptText(TEXT).entries;
    const traj = computeTrajectory(components, entries, matchEntries(entries, components));
    expect(traj.completedHours).toBe(120);
    expect(traj.percent).toBe(50);
    expect(traj.remainingHours).toBe(120);
    expect(traj.missing.map(m => m.code)).toEqual(['D03', 'D04']);
    expect(traj.pendingCount).toBe(1);
    expect(traj.byCategory.equivalente.hours).toBe(60);
  });
});
