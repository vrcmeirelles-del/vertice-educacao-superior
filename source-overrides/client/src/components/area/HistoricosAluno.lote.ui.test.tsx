// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HistoricosAluno from './HistoricosAluno';

const api = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), import: vi.fn(),
  decide: vi.fn(), revert: vi.fn(), readPdf: vi.fn(),
  rematchPreview: vi.fn(), rematchApply: vi.fn(),
  migrationPreview: vi.fn(), migrationApply: vi.fn(),
  refreshPreview: vi.fn(), refreshApply: vi.fn(),
}));
vi.mock('@/lib/historicos-aluno-api', () => ({
  listTranscripts: api.list,
  getTranscript: api.get,
  importTranscript: api.import,
  decidePendency: api.decide,
  revertMatch: api.revert,
  readTranscriptPdf: api.readPdf,
  previewRematch: api.rematchPreview,
  applyRematch: api.rematchApply,
  previewMatrixMigration: api.migrationPreview,
  applyMatrixMigration: api.migrationApply,
  previewTranscriptRefresh: api.refreshPreview,
  applyTranscriptRefresh: api.refreshApply,
}));

const MATRIX_M1 = {
  id: 'm1', courseId: 'c1', courseName: 'Farmácia', label: 'Grade 01', shift: 'Noturno',
  modality: 'Presencial', validFromSemester: '2026/1', validToSemester: null,
  status: 'published', version: 1, totalHoursDeclared: 4031, hoursSum: 3908,
} as never;
const T1 = {
  id: 't1', matrixId: 'm1', courseId: 'c1', courseName: 'Farmácia',
  matrixLabel: 'Grade 01', matrixVersion: 1,
  studentName: 'Aluno Um', enrollment: '01200002',
  entrySemester: '2023/2', entryMode: 'Vestibular', declaredCompletedHours: 2302,
  entryCount: 32, pendingCount: 3, createdAt: '2026-12-20T00:00:00Z',
  classGroup: null, overallAverage: 8.4, failureCount: 0, enrollmentSemesters: 7,
};
const T2 = { ...T1, id: 't2', studentName: 'Aluno Dois', enrollment: '01200003' };
const T3 = { ...T1, id: 't3', studentName: 'Aluno Três', enrollment: '01200004' };

const parsedFor = (enrollment: string, entries = 40) => ({
  studentName: 'Aluno', enrollment, courseName: 'Farmácia',
  entrySemester: '2023/2', entryMode: 'Vestibular', declaredCompletedHours: 2302,
  declaredTotalHours: 4031, overallAverage: 8.4, failureCount: 0,
  enrollmentSemesters: 7, referenceSemester: '2026/2', warnings: [],
  entries: Array.from({ length: entries }, (_, i) => ({
    period: 1, semester: '2023/2', code: `F${i}`, name: `DISCIPLINA ${i}`, hours: 60,
    grade: 8, absences: 0, situation: 'AD', rawLine: `linha ${i}`,
  })),
});
const previewFor = (t: typeof T1, over: Record<string, unknown> = {}) => ({
  transcriptId: t.id, enrollment: t.enrollment, studentName: t.studentName,
  courseId: 'c1', courseName: 'Farmácia', matrixId: 'm1', matrixLabel: 'Grade 01', matrixVersion: 1,
  existing: 32, read: 40, kept: 29, preservedHuman: 2, added: 8, addedAutomatic: 8,
  addedPending: 0, codeCorrections: 1, missing: 0,
  samples: { added: [], corrected: [], missing: [] }, ...over,
});

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.list.mockReset().mockResolvedValue({ canWrite: true, transcripts: [T1, T2] });
  api.get.mockReset().mockResolvedValue({
    canWrite: true, transcript: T1, entries: [], components: [],
    enrichmentProposals: [], auditEvents: [],
  });
  api.import.mockReset();
  api.readPdf.mockReset().mockImplementation(async (f: File) => {
    if (f.name === 'ruim.pdf') throw new Error('Selecione o histórico em PDF.');
    const enrollment = f.name.replace('hist-', '').replace('.pdf', '');
    return { parsed: parsedFor(enrollment), sha256: 'a'.repeat(64) };
  });
  api.refreshPreview.mockReset().mockImplementation(async (_i: string, input: { transcriptId: string }) =>
    (input.transcriptId === 't2'
      ? previewFor(T2, { added: 3, codeCorrections: 0, missing: 2 })
      : previewFor(T1)));
  api.refreshApply.mockReset().mockResolvedValue({
    transcriptId: 't1', existing: 32, read: 40, kept: 29, updated: 5,
    codeCorrections: 1, preservedHuman: 2, added: 8, addedAutomatic: 8,
    addedPending: 0, missing: 0, proposals: 0,
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text);
const flush = async () => { for (let i = 0; i < 10; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

async function render() {
  await act(async () => root.render(
    <HistoricosAluno institutionId="i1" matrices={[MATRIX_M1]} canWrite={true} />));
  await flush();
}

async function pickBatch(names: string[]) {
  const input = host.querySelector('input[aria-label="Históricos em PDF para atualização em lote"]') as HTMLInputElement;
  expect(input).toBeTruthy();
  const files = names.map(n => new File(['%PDF'], n, { type: 'application/pdf' }));
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
  await flush();
}

const batchTable = () => host.querySelector('[aria-label="Prévia consolidada do lote"]');

describe('Atualização de leitura em lote — fluxo na tela', () => {
  it('classifica os arquivos, mostra a prévia consolidada e aplica só o item pronto', async () => {
    await render();
    await pickBatch(['hist-01200002.pdf', 'hist-01200003.pdf', 'hist-99999999.pdf', 'ruim.pdf']);
    const table = batchTable();
    expect(table).toBeTruthy();
    // t1: prévia aplicável; t2: bloqueado (missing > 0); 99999999: sem histórico; ruim.pdf: erro de leitura.
    expect(table!.textContent).toContain('Pronto para aplicar');
    expect(table!.textContent).toContain('Bloqueado — disciplina(s) não reencontrada(s)');
    expect(table!.textContent).toContain('Sem histórico — usar a importação normal');
    expect(table!.textContent).toContain('Erro de leitura — Selecione o histórico em PDF.');
    expect(api.refreshPreview).toHaveBeenCalledTimes(2);
    expect(api.import).not.toHaveBeenCalled();

    const applyBtn = button('Aplicar lote (1)');
    expect(applyBtn).toBeTruthy();
    await act(async () => { applyBtn!.click(); });
    await flush();
    // Só o aplicável foi aplicado: o bloqueado (missing > 0) NÃO passa pelo refresh_apply.
    expect(api.refreshApply).toHaveBeenCalledTimes(1);
    expect(api.refreshApply.mock.calls[0][1]).toMatchObject({ transcriptId: 't1', enrollment: '01200002' });
    expect(batchTable()!.textContent).toContain('Aplicado — 8 recuperada(s), 1 código(s) corrigido(s)');
    expect(host.textContent).toContain('Lote concluído: 1 histórico(s) com a leitura atualizada, 8 disciplina(s) recuperada(s)');
  });

  it('matrícula repetida no lote: o segundo arquivo é listado como repetido e não ganha prévia', async () => {
    await render();
    await pickBatch(['hist-01200002.pdf', 'hist-01200002.pdf']);
    const table = batchTable();
    expect(table).toBeTruthy();
    expect(table!.textContent).toContain('Matrícula repetida neste lote');
    expect(api.refreshPreview).toHaveBeenCalledTimes(1);
  });

  it('timeout no primeiro item dispara o disjuntor: os demais ficam "não tentados" e o lote avisa a interrupção', async () => {
    const all = [T1, T2, T3];
    api.list.mockResolvedValue({ canWrite: true, transcripts: all });
    api.refreshPreview.mockImplementation(async (_i: string, input: { transcriptId: string }) =>
      previewFor(all.find(t => t.id === input.transcriptId) ?? T1));
    const abort = new Error('AbortError: signal is aborted without reason');
    abort.name = 'AbortError';
    api.refreshApply.mockReset().mockRejectedValue(abort);
    await render();
    await pickBatch(['hist-01200002.pdf', 'hist-01200003.pdf', 'hist-01200004.pdf']);
    const applyBtn = button('Aplicar lote (3)');
    expect(applyBtn).toBeTruthy();
    await act(async () => { applyBtn!.click(); });
    await flush();
    // O disjuntor parou no primeiro timeout: UMA tentativa só, em vez de
    // insistir item a item contra o banco (incidente da Fono parte 5).
    expect(api.refreshApply).toHaveBeenCalledTimes(1);
    const table = batchTable();
    expect(table!.textContent).toContain('Falhou — Tempo esgotado');
    expect(table!.textContent).toContain('Não tentado — lote interrompido');
    expect(host.textContent).toContain('Lote interrompido');
    expect(host.textContent).toContain('não reaplica');
  });
});
