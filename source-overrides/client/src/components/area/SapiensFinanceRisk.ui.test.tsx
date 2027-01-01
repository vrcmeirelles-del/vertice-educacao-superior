import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const state = vi.hoisted(() => ({ calls: [] as any[], reply: null as any, error: '' }));
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: vi.fn(async (name: string, args: any) => { state.calls.push([name, args]);
    return state.error ? { data: null, error: { message: state.error } } : { data: state.reply, error: null }; }),
} }));
import SapiensFinanceRisk from './SapiensFinanceRisk';

let el: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; Object.assign(state, { calls: [], reply: null, error: '' });
  el = document.createElement('div'); document.body.append(el); root = createRoot(el); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const render = async () => { await act(async () => root.render(<SapiensFinanceRisk institutionId="ies"/>)); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };

it('mostra a faixa por curso só com agregados', async () => {
  state.reply = { state: 'ok', asOf: '2027-01-20', rulesVersion: 'fin-aluno-cruzamento-v1', courses: [
    { courseId: 'd', course: 'Direito', arrearsPct: 50, overdue60Students: 1, withAcademicRisk: 1, withoutTranscript: 0 },
    { courseId: 'a', course: 'Administração', arrearsPct: 4.5, overdue60Students: 0, withAcademicRisk: 0, withoutTranscript: 2 }] };
  await render();
  expect(state.calls[0]).toEqual(['vertice_sapiens_finance_risk', { p_institution: 'ies' }]);
  expect(el.querySelector('[aria-label="Direito"]')!.textContent).toContain('Crítico');
  expect(el.querySelector('[aria-label="Administração"]')!.textContent).toContain('Estável');
  expect(el.textContent).toContain('4,5%');
  expect(el.textContent).toContain('2 sem histórico importado');
});

it('sem lançamentos não vira zero; erro de permissão aparece', async () => {
  state.reply = { state: 'sem_lancamentos', asOf: '2027-01-20' };
  await render();
  expect(el.textContent).toContain('Sem lançamentos no Financeiro do aluno');
  expect(el.textContent).not.toContain('0%');
  await act(async () => root.unmount()); root = createRoot(el); state.error = 'Sem permissão para o financeiro desta instituição';
  await render();
  expect(el.querySelector('[role="alert"]')).not.toBeNull();
});
