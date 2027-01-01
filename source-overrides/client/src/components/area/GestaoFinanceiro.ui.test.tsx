import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const state = vi.hoisted(() => ({ rpc: [] as any[], level: 'gestao', empty: false, setupError: '' }));
const OVERVIEW = { state: 'ok', asOf: '2027-01-01', rulesVersion: 'fin-aluno-v1', delinquencyPct: 33.3,
  totals: { issued: 3000, received: 1950, open: 1000, overdue: 1000, dueUntilAsOf: 3000, overdueStudents: 1, students: 2, charges: 3 },
  aging: { d1_30: 0, d31_60: 0, d61_90: 1000, d90p: 0 }, byCourse: [{ course: 'Direito', issued: 3000, received: 1950, overdue: 1000, overdueStudents: 1 }],
  byMonth: [{ month: '2026-10', issued: 2000, received: 950, open: 1000 }], crossing: { rulesVersion: 'fin-aluno-cruzamento-v1', overdue60Students: 1, withAcademicRisk: 1, withoutTranscript: 0 },
  topOverdue: [{ studentId: 's2', student: 'Aluno Sintético Dois', enrollmentCode: 'D002', overdue: 1000, maxDaysLate: 83, charges: 1, academicRisk: true }] };
const STATEMENT = { student: { id: 's2', name: 'Aluno Sintético Dois', enrollmentCode: 'D002', academicStatus: 'active' }, asOf: '2027-01-01',
  charges: [{ id: 'c1', description: 'Mensalidade 2026.2 · parcela 1/2', dueDate: '2026-10-10', gross: 1000, discount: 0, net: 1000, punctuality: 50, status: 'aberto',
    settledOn: null, cancelReason: null, paid: 0, dueToday: 1047.67, daysLate: 83, payments: [] }] };
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: vi.fn(async (name: string, args: any) => {
    state.rpc.push([name, args]);
    if (name === 'vertice_gestao_fin_setup') return state.setupError ? { data: null, error: { message: state.setupError, code: '42501' } }
      : { data: { level: state.level, plans: [{ id: 'p1', courseId: 'd', courseName: 'Direito', name: 'Direito 2027.1', referencePeriod: '2027.1', monthlyAmount: 1000,
        installments: 6, firstDueDate: '2027-02-10', lateFeePct: 2, interestMonthPct: 1, punctualityPct: 5, status: 'vigente', charges: 0 }], discounts: [],
        staff: state.level === 'gestao' ? [] : null }, error: null };
    if (name === 'vertice_gestao_fin_overview') return { data: state.empty ? { state: 'sem_lancamentos', asOf: '2027-01-01' } : OVERVIEW, error: null };
    if (name === 'vertice_gestao_fin_student_statement') return { data: STATEMENT, error: null };
    if (name === 'vertice_gestao_fin_carne_generate') return { data: { dryRun: args.p_dry_run, students: 2, newInstallments: 12, skipped: 0, total: 8400,
      preview: [{ student: 'Aluna Sintética Um', installment: 1, dueDate: '2027-02-10', gross: 1000, discount: 600, net: 400, punctuality: 20 }] }, error: null };
    return { data: { ok: true }, error: null };
  }),
  from: () => { const q: any = { select: () => q, eq: () => q, order: () => q, limit: () => Promise.resolve({ data: [
    { id: 's1', full_name: 'Aluna Sintética Um', enrollment_code: 'D001', course_id: 'd', academic_status: 'active' },
    { id: 's2', full_name: 'Aluno Sintético Dois', enrollment_code: 'D002', course_id: 'd', academic_status: 'active' }], error: null }) }; return q; },
} }));
import GestaoFinanceiro from './GestaoFinanceiro';

let el: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; Object.assign(state, { rpc: [], level: 'gestao', empty: false, setupError: '' });
  el = document.createElement('div'); document.body.append(el); root = createRoot(el); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = async (text: string) => act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent?.startsWith(text))!.click(); });
const render = async () => { await act(async () => root.render(<GestaoFinanceiro institutionId="ies" courses={[{ id: 'd', name: 'Direito' }]}/>)); await flush(); await flush(); };

it('visão geral mostra totais, inadimplência e faixas; sem lançamentos não vira zero', async () => {
  await render();
  expect(el.textContent).toContain('Gestão financeira');
  expect(el.textContent).toContain('33,3%');
  expect(el.textContent).toContain('61 a 90 dias');
  expect(el.textContent).toContain('Aluno Sintético Dois');
  expect(el.textContent).toContain('Cruzamento com o acadêmico');
  expect(el.textContent).toContain('Reprovação recente');
  await act(async () => root.unmount()); root = createRoot(el); state.empty = true;
  await render();
  expect(el.textContent).toContain('Sem lançamentos financeiros');
  expect(el.textContent).not.toContain('R$ 0,00');
});

it('carnê: simula antes de emitir e só então oferece a confirmação', async () => {
  await render();
  await click('Emitir carnê');
  await act(async () => { const s = el.querySelector('select') as HTMLSelectElement; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(s, 'p1'); s.dispatchEvent(new Event('change', { bubbles: true })); });
  await click('Simular emissão'); await flush();
  expect(el.textContent).toContain('Simulação (nada foi gravado)');
  expect(state.rpc.find(([n]) => n === 'vertice_gestao_fin_carne_generate')[1].p_dry_run).toBe(true);
  await click('Confirmar e emitir 12 parcelas'); await flush();
  expect(state.rpc.filter(([n]) => n === 'vertice_gestao_fin_carne_generate').at(-1)[1].p_dry_run).toBe(false);
  expect(el.textContent).toContain('Carnê emitido: 12 parcelas para 2 estudantes');
});

it('extrato mostra devido com encargos e atraso; consulta não vê ações nem equipe', async () => {
  await render();
  await click('Abrir extrato'); await flush();
  expect(el.textContent).toContain('Devido hoje');
  expect(el.textContent).toContain('83 dias');
  expect(el.textContent).toContain('Dar baixa');
  await act(async () => root.unmount()); root = createRoot(el); state.level = 'consulta';
  await render();
  expect(el.textContent).not.toContain('Equipe financeira');
  await click('Abrir extrato'); await flush();
  expect(el.textContent).not.toContain('Dar baixa');
  expect(el.textContent).not.toContain('Cancelar');
});

it('sem permissão mostra a mensagem do banco e nenhum número', async () => {
  state.setupError = 'Sem permissão no Financeiro do aluno desta instituição.';
  await render();
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Sem permissão');
  expect(el.textContent).not.toContain('R$');
});
