// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MatrizesIntegralizacao from './MatrizesIntegralizacao';

const api = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('@/lib/matrizes-integralizacao-api', () => ({
  listMatrices: api.list,
  getMatrix: vi.fn(),
  publishMatrix: vi.fn(),
  newMatrixVersion: vi.fn(),
  archiveMatrix: vi.fn(),
  readGradesDocx: vi.fn(),
  saveMatrixDraft: vi.fn(),
}));
vi.mock('@/lib/area', () => ({ isFullAccess: () => false }));
vi.mock('@/components/area/EquivalenciasMatrizes', () => ({ default: () => <p>Equivalências</p> }));

let host: HTMLDivElement;
let root: Root;

const matrix = (over: Record<string, unknown> = {}) => ({
  id: 'm1', courseId: 'c1', courseName: 'Direito', label: 'Grade site UNITOP (a confirmar)',
  shift: 'Noturno', modality: 'Presencial', validFromSemester: '2026/1', validToSemester: null,
  status: 'draft', version: 1, totalHoursDeclared: 4200, sourceFilename: null, sourceSha256: null,
  publishedAt: null, updatedAt: '2026-12-17T00:00:00Z', componentCount: 87, hoursSum: 4140, ...over,
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.list.mockReset().mockResolvedValue({
    canWrite: true,
    matrices: [
      matrix(),
      matrix({ id: 'm2', courseId: 'c2', courseName: 'Administração', status: 'published', hoursSum: 3000, totalHoursDeclared: 3000 }),
    ],
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

async function render() {
  await act(async () => root.render(
    <MatrizesIntegralizacao institutionId="i1" role={null}
      courses={[{ id: 'c1', name: 'Direito' }, { id: 'c2', name: 'Administração' }]} />,
  ));
}

describe('Matrizes e Integralização — leitura', () => {
  it('mostra resumo, agrupamento por curso e selos de estado/divergência', async () => {
    await render();
    expect(host.textContent).toContain('Com divergência de CH');
    expect(host.textContent).toContain('Divergência de -60h');
    expect(host.textContent).toContain('CH fecha');
    expect(host.querySelectorAll('.m-card')).toHaveLength(2);
    expect(host.querySelector('.m-pill.draft')?.textContent).toBe('Rascunho');
    expect(host.querySelector('.m-pill.published')?.textContent).toBe('Publicada');
  });

  it('filtra por estado e busca sem perder as ações', async () => {
    await render();
    const chip = [...host.querySelectorAll('button')].find(b => b.textContent === 'Divergência de CH')!;
    await act(async () => chip.click());
    expect(host.querySelectorAll('.m-card')).toHaveLength(1);
    expect(host.textContent).toContain('Publicar');
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'administração');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelectorAll('.m-card')).toHaveLength(0);
    expect(host.textContent).toContain('Nenhuma matriz neste recorte');
  });
});
