// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProfessorTurma from './ProfessorTurma';

const api = vi.hoisted(() => ({ list: vi.fn(), read: vi.fn(), preview: vi.fn(), confirm: vi.fn(), decide: vi.fn(), revert: vi.fn() }));
vi.mock('@/lib/professor-turma-api', () => ({
  listOffers: api.list, readAllocationFile: api.read, previewBatch: api.preview,
  confirmBatch: api.confirm, decideOffer: api.decide, revertOffer: api.revert,
}));
const COURSES = [{ id: 'a', name: 'Curso A', hasPublishedMatrix: true }, { id: 'b', name: 'Curso B – Bacharelado', hasPublishedMatrix: true, code: '77' }];
const alloc = (courseName: string, allocationCode: string) => ({ courseName, period: 1, classCode: 'X-1A2026/02',
  disciplineName: 'Disciplina', teacherName: 'Docente', allocationCode, source: 'base_limpa' });
const FILE = { teachers: [], allocations: [alloc('CURSO A', '1'), alloc('CURSO B', '2')], semester: '2026/2', problems: [] as string[] };
const offer = (id: string, over = {}) => ({ id, semester: '2026/2', courseId: 'a', courseName: 'Curso A', period: 1,
  classCode: 'X-1A2026/02', disciplineName: `Disciplina ${id}`, teacherId: 't', teacherName: 'Docente', teacherRegistered: true,
  allocationCode: id, status: 'por_matriz', reason: null, hoursMin: 60, hoursMax: 80, candidates: [], updatedAt: '', ...over });

let host: HTMLDivElement; let root: Root;
const text = () => host.textContent ?? '';
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.startsWith(label));
const click = (label: string) => act(async () => { button(label)!.click(); });
const render = (canWrite = true) => act(async () => { root.render(<ProfessorTurma institutionId="i" courses={COURSES} canWrite={canWrite} />); });
async function upload() {
  const input = host.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'base.xlsx')], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Object.values(api).forEach(f => f.mockReset());
  api.list.mockResolvedValue({ canWrite: true, offers: [] });
  api.read.mockResolvedValue(FILE);
  api.preview.mockResolvedValue({ plan: { summary: { automatic: 0, perMatrix: 1, pendency: 0, excluded: 0 }, issues: [] }, alreadySaved: 0, missingFromFile: 0 });
  api.confirm.mockResolvedValue({ plan: {} });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('ProfessorTurma — importação', () => {
  it('mapeia só o nome igual; o parecido exige um clique', async () => {
    await render(); await upload();
    expect(text()).toContain('não serão importados: CURSO B');
    expect(text()).toContain('Curso B – Bacharelado · cód. 77');
    await click('Usar sugestão');
    expect(text()).not.toContain('não serão importados');
  });
  it('nada é gravado antes da prévia, e a confirmação vai curso a curso', async () => {
    await render(); await upload(); await click('Usar sugestão');
    expect(button('Confirmar importação')).toBeUndefined();
    await click('Calcular prévia');
    expect(api.confirm).not.toHaveBeenCalled();
    await click('Confirmar importação');
    expect(api.confirm.mock.calls.map(c => c[2].courseId)).toEqual(['a', 'b']);
    expect(text()).toContain('2 vínculo(s) em 2 curso(s)');
  });
  it('falha no meio informa o que já foi gravado', async () => {
    api.confirm.mockResolvedValueOnce({ plan: {} }).mockRejectedValueOnce(new Error('Falha simulada.'));
    await render(); await upload(); await click('Usar sugestão'); await click('Calcular prévia'); await click('Confirmar importação');
    expect(text()).toContain('Confirmados antes da falha: 1 de 2 curso(s) (Curso A)');
  });
  it('planilha com problema bloqueia a prévia', async () => {
    api.read.mockResolvedValue({ ...FILE, problems: ['Linha 3: falta professor.'] });
    await render(); await upload();
    expect(text()).toContain('Linha 3: falta professor.');
    expect((button('Calcular prévia') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('ProfessorTurma — lista', () => {
  it('pagina, mostra CH por matriz e aponta titular a definir', async () => {
    api.list.mockResolvedValue({ canWrite: true, offers: [...Array.from({ length: 30 }, (_, i) => offer(String(i))),
      offer('x', { disciplineName: 'Repetida' }), offer('y', { disciplineName: 'Repetida' })] });
    await render();
    expect(host.querySelectorAll('article')).toHaveLength(25);
    expect(text()).toContain('60h a 80h, conforme a matriz');
    const view = host.querySelector('[aria-label="Filtrar vínculos por situação"]') as HTMLSelectElement;
    await act(async () => { view.value = 'titularidade'; view.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.querySelectorAll('article')).toHaveLength(2);
  });
  it('pendência só se resolve por decisão explícita, e leitor não decide', async () => {
    const pending = offer('p', { status: 'pendencia', reason: 'periodo_divergente', hoursMin: null, hoursMax: null,
      candidates: [{ componentId: 'k', code: 'C1', name: 'Disciplina p', period: 2, hours: 60, matrixLabel: 'Grade 01', matrixVersion: 1 }] });
    api.list.mockResolvedValue({ canWrite: true, offers: [pending] }); api.decide.mockResolvedValue({ ok: true });
    await render(false);
    expect(button('Confirmar C1')).toBeUndefined();
    await render(true); await click('Confirmar C1');
    expect(api.decide).toHaveBeenCalledWith('i', 'p', 'k');
  });
});
