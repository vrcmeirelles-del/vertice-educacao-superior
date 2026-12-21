// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EnsalamentoDemanda from './EnsalamentoDemanda';

const api = vi.hoisted(() => ({ demand: vi.fn() }));
vi.mock('@/lib/historicos-aluno-api', () => ({ getCourseDemand: api.demand }));

let host: HTMLDivElement;
let root: Root;

const COURSES = [{ id: 'c1', name: 'Direito' }, { id: 'c2', name: 'Administração' }];

const payload = {
  courseId: 'c1', courseName: 'Direito', idealClassSize: 35,
  matrices: [{
    matrixId: 'm1', matrixLabel: 'Grade 02 (nativa)', matrixVersion: 1, students: 100,
    components: [
      { componentId: 'k1', code: 'D01', name: 'Direito Civil I', period: 1, kind: 'obrigatoria', hoursTotal: 60, approved: 20, failed: 10, notTaken: 70, demand: 80, classesNeeded: 3 },
      { componentId: 'k2', code: 'D02', name: 'Direito Penal I', period: 1, kind: 'obrigatoria', hoursTotal: 60, approved: 70, failed: 5, notTaken: 25, demand: 30, classesNeeded: 1 },
    ],
    complementary: [
      { componentId: 'k9', code: 'AC', name: 'Atividades Complementares', period: 10, hoursTotal: 200, approved: 12 },
    ],
    totals: { approved: 90, failed: 15, notTaken: 95, demand: 110, classesNeeded: 4 },
  }],
  totals: { students: 100, demand: 110, classesNeeded: 4 },
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.demand.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

async function render() {
  await act(async () => root.render(
    <EnsalamentoDemanda institutionId="i1" courses={COURSES} />,
  ));
}

function setInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Ensalamento — demanda e dimensionamento', () => {
  it('mostra o aviso de demanda potencial (não é a oferta oficial) e a tabela por componente', async () => {
    api.demand.mockResolvedValue(payload);
    await render();
    expect(host.textContent).toContain('Demanda potencial derivada dos históricos importados');
    expect(host.textContent).toContain('Não é a oferta oficial do semestre');
    expect(host.textContent).toContain('Direito Civil I');
    expect(host.textContent).toContain('Grade 02 (nativa)');
    // totais do curso: 100 alunos, demanda 110, 4 turmas ao ideal 35
    expect(host.textContent).toContain('Turmas necessárias (÷ 35)');
    // AC fora do cálculo, contada à parte
    expect(host.textContent).toContain('Atividades complementares não formam turma');
    expect(host.textContent).toContain('12 aluno(s) já cumpriram');
  });

  it('ajustar o parâmetro recalcula as turmas sem nova chamada ao servidor', async () => {
    api.demand.mockResolvedValue(payload);
    await render();
    expect(api.demand).toHaveBeenCalledTimes(1);
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Tamanho ideal de turma"]')!;
    await act(async () => setInputValue(input, '20'));
    expect(api.demand).toHaveBeenCalledTimes(1);
    // demanda 80 → teto(80/20)=4; demanda 30 → teto(30/20)=2; total 6
    expect(host.textContent).toContain('Turmas necessárias (÷ 20)');
    const rows = [...host.querySelectorAll('tbody tr')];
    expect(rows[0].textContent).toContain('4');
    expect(rows[1].textContent).toContain('2');
  });

  it('sem a migração (leitura recusada), mostra indisponibilidade sem quebrar', async () => {
    api.demand.mockResolvedValue(null);
    await render();
    expect(host.textContent).toContain('Dimensionamento indisponível');
    expect(host.textContent).toContain('migração pendente');
    expect(host.textContent).not.toContain('Direito Civil I');
  });

  it('curso sem históricos em matriz publicada mostra estado vazio orientando a importação', async () => {
    api.demand.mockResolvedValue({ ...payload, matrices: [], totals: { students: 0, demand: 0, classesNeeded: 0 } });
    await render();
    expect(host.textContent).toContain('ainda não tem históricos importados em matriz publicada');
  });

  it('trocar o curso busca a demanda do curso escolhido', async () => {
    api.demand.mockResolvedValue(payload);
    await render();
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Curso do dimensionamento"]')!;
    await act(async () => {
      select.value = 'c2';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(api.demand).toHaveBeenLastCalledWith('i1', 'c2');
  });
});
