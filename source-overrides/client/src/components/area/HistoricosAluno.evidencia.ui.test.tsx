// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HistoricosAluno from './HistoricosAluno';

const api = vi.hoisted(() => ({ list: vi.fn(), evidence: vi.fn() }));
vi.mock('@/lib/historicos-aluno-api', () => ({ listTranscripts: api.list }));
vi.mock('@/lib/historicos-fantasmas-evidencia-api', () => ({ getGhostEvidence: api.evidence }));

const row = (id: string, name: string, overallAverage: number | null) => ({
  id, matrixId: 'm1', courseId: 'c1', courseName: 'Direito', matrixLabel: 'Grade 02', matrixVersion: 1,
  studentName: name, enrollment: `9000000${id}`, entrySemester: '2026/1', entryMode: null,
  declaredCompletedHours: 0, entryCount: 4, pendingCount: 0, createdAt: '2026-12-19T00:00:00Z',
  classGroup: null, overallAverage, failureCount: 4, enrollmentSemesters: 2,
});
const t = { total: 4, approved: 0, inProgress: 0, rf: 0, graded: 0, declared: 4, absences: 0, overLimit: 0 };
let host: HTMLDivElement; let root: Root;
const area = () => host.querySelector('[aria-label="Fantasmas e anomalias"]') as HTMLElement;
const render = () => act(async () => {
  root.render(<HistoricosAluno institutionId="i1" matrices={[]} canWrite={false} />);
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.list.mockReset().mockResolvedValue({ canWrite: false, transcripts: [
    row('1', 'Sintético Um', 0), row('2', 'Sintético Dois', null), row('3', 'Sintético Três', 8)] });
  api.evidence.mockReset().mockResolvedValue({ generatedAt: '2026-12-24T12:00:00Z', records: [
    { id: '1', transcript: t, summary: null },
    { id: '2', transcript: { ...t, rf: 4, absences: 120, overLimit: 4 }, summary: null },
    { id: '3', transcript: { ...t, approved: 4, graded: 4 }, summary: null }] });
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('Fantasmas — evidência de frequência', () => {
  it('completa as categorias e mostra a leitura por candidato', async () => {
    await render();
    const text = area().textContent ?? '';
    expect(text).toContain('Frequência dos 2 candidatos do sinal forte');
    expect(text).toContain('Reprovação por falta na fonte — reforça o candidato: 1');
    expect(text).toContain('120 falta(s) em 4 de 4');
    expect(text).not.toContain('parcial');
    expect(area().querySelectorAll('article')).toHaveLength(2);
  });
  it('filtra pela leitura da frequência', async () => {
    await render();
    const select = area().querySelector('[aria-label="Filtrar por leitura da frequência"]') as HTMLSelectElement;
    await act(async () => { select.value = 'faltas_zeradas'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(area().querySelectorAll('article')).toHaveLength(1);
    expect(area().querySelector('article')?.textContent).toContain('Sintético Um');
  });
  it('sem a migração, avisa e mantém a análise parcial', async () => {
    api.evidence.mockRejectedValue(new Error('função inexistente'));
    await render();
    const text = area().textContent ?? '';
    expect(text).toContain('Evidência de frequência não carregada (função inexistente)');
    expect(text).toContain('parcial: só média 0,00');
    expect(area().querySelectorAll('article')).toHaveLength(1);
  });
});
