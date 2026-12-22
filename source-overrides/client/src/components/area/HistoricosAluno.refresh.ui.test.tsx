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

/** Caso real 01200002 (Farmácia): histórico já importado com 32
 * disciplinas gravadas na matriz m1; a leitura nova do mesmo PDF
 * (parser corrigido) traz 40 — 8 recuperadas, 1 código corrigido. */
const MATRIX_M1 = {
  id: 'm1', courseId: 'c1', courseName: 'Farmácia', label: 'Grade 01', shift: 'Noturno',
  modality: 'Presencial', validFromSemester: '2026/1', validToSemester: null,
  status: 'published', version: 1, totalHoursDeclared: 4031, hoursSum: 3908,
} as never;
const TRANSCRIPT = {
  id: 't1', matrixId: 'm1', courseId: 'c1', courseName: 'Farmácia',
  matrixLabel: 'Grade 01', matrixVersion: 1,
  studentName: 'Aluno Farmácia', enrollment: '01200002',
  entrySemester: '2023/2', entryMode: 'Vestibular', declaredCompletedHours: 2302,
  entryCount: 32, pendingCount: 3, createdAt: '2026-12-20T00:00:00Z',
  classGroup: null, overallAverage: 8.4, failureCount: 0, enrollmentSemesters: 7,
};
const PARSED_40 = {
  studentName: 'Aluno Farmácia', enrollment: '01200002', courseName: 'Farmácia',
  entrySemester: '2023/2', entryMode: 'Vestibular', declaredCompletedHours: 2302,
  declaredTotalHours: 4031, overallAverage: 8.4, failureCount: 0,
  enrollmentSemesters: 7, referenceSemester: '2026/2', warnings: [],
  entries: Array.from({ length: 40 }, (_, i) => ({
    period: 1, semester: '2023/2', code: `F${i}`, name: `DISCIPLINA ${i}`, hours: 60,
    grade: 8, absences: 0, situation: 'AD', rawLine: `linha ${i}`,
  })),
};
const REFRESH_PREVIEW = {
  transcriptId: 't1', enrollment: '01200002', studentName: 'Aluno Farmácia',
  courseId: 'c1', courseName: 'Farmácia', matrixId: 'm1', matrixLabel: 'Grade 01', matrixVersion: 1,
  existing: 32, read: 40, kept: 29, preservedHuman: 2, added: 8,
  addedAutomatic: 8, addedPending: 0, codeCorrections: 1, missing: 0,
  samples: {
    added: [{ code: 'FARM07', name: 'QUÍMICA ANALÍTICA', period: 3, semester: '2024/2', hours: 68, rule: 'codigo_exato' }],
    corrected: [{ fromCode: 'E1', toCode: 'E11', name: 'BIOSSEGURANÇA', period: 1 }],
    missing: [],
  },
};
const REFRESH_RESULT = {
  transcriptId: 't1', existing: 32, read: 40, kept: 29, updated: 5,
  codeCorrections: 1, preservedHuman: 2, added: 8, addedAutomatic: 8,
  addedPending: 0, missing: 0, proposals: 0,
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.list.mockReset().mockResolvedValue({ canWrite: true, transcripts: [TRANSCRIPT] });
  api.get.mockReset().mockResolvedValue({
    canWrite: true, transcript: TRANSCRIPT, entries: [], components: [],
    enrichmentProposals: [], auditEvents: [],
  });
  api.import.mockReset();
  api.readPdf.mockReset().mockResolvedValue({ parsed: PARSED_40, sha256: 'a'.repeat(64) });
  api.refreshPreview.mockReset().mockResolvedValue(REFRESH_PREVIEW);
  api.refreshApply.mockReset().mockResolvedValue(REFRESH_RESULT);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text);

async function render() {
  await act(async () => root.render(
    <HistoricosAluno institutionId="i1" matrices={[MATRIX_M1]} canWrite={true} />));
}

async function pickPdf() {
  const input = host.querySelector('input[aria-label="Histórico do aluno em PDF"]') as HTMLInputElement;
  expect(input).toBeTruthy();
  const file = new File(['%PDF'], 'hist-01200002.pdf', { type: 'application/pdf' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}

async function chooseMatrix() {
  const select = [...host.querySelectorAll('select')].find(s =>
    [...s.options].some(o => o.textContent?.includes('Grade 01'))) as HTMLSelectElement;
  expect(select).toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'm1');
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('Atualização de leitura (recuperação) — fluxo na tela', () => {
  it('matrícula já importada NA MESMA matriz: oferece atualizar a leitura, não a importação destrutiva', async () => {
    await render();
    await pickPdf();
    await chooseMatrix();
    expect(host.textContent).toContain('já tem histórico NESTA matriz');
    expect(button('Atualizar a leitura deste histórico')).toBeTruthy();
    expect(button('Confirmar importação e vincular à matriz')).toBeUndefined();
    expect(api.import).not.toHaveBeenCalled();
  });

  it('prévia mostra os contadores do servidor e aplicar chama refresh_apply e abre a trajetória', async () => {
    await render();
    await pickPdf();
    await chooseMatrix();
    await act(async () => { button('Atualizar a leitura deste histórico')!.click(); });
    expect(api.refreshPreview).toHaveBeenCalledTimes(1);
    expect(api.refreshPreview.mock.calls[0][1]).toMatchObject({ transcriptId: 't1', enrollment: '01200002' });
    expect(api.refreshPreview.mock.calls[0][1].entries).toHaveLength(40);
    const panel = host.querySelector('[aria-label="Prévia da atualização de leitura do histórico"]');
    expect(panel).toBeTruthy();
    expect(panel!.textContent).toContain('Entram (não havia)');
    expect(panel!.textContent).toContain('FARM07');
    expect(panel!.textContent).toContain('E11');
    await act(async () => { button('Aplicar atualização de leitura')!.click(); });
    expect(api.refreshApply).toHaveBeenCalledTimes(1);
    expect(api.import).not.toHaveBeenCalled();
    expect(host.textContent).toContain('8 disciplina(s) recuperada(s)');
    expect(api.get).toHaveBeenCalledWith('i1', 't1');
  });
});
