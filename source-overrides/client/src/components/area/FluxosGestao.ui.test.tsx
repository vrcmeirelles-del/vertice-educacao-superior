// Aquisições, Resultado por Curso e vencimento de documentos: gravação conferida e falha visível.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const bank = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, fail: '' as string }));
vi.mock('@/lib/supabase', () => ({ supabase: { from: (table: string) => {
  const rows = () => (bank.tables[table] ??= []);
  const filters: [string, any][] = []; let op: 'read' | 'insert' | 'update' = 'read'; let body: any; let single = false;
  const run = () => {
    if (op !== 'read' && bank.fail === table) return { data: null, error: { message: 'recusado pelo banco' } };
    if (op === 'insert') { const row = { id: `${table}-${rows().length + 1}`, ...body }; rows().push(row); return { data: [row], error: null }; }
    const hit = rows().filter(r => filters.every(([k, v]) => r[k] === v));
    if (op === 'update') hit.forEach(r => Object.assign(r, body));
    return { data: single ? hit[0] ?? null : hit.map(r => ({ ...r })), error: null };
  };
  const q: any = { select: () => q, order: () => q, eq: (k: string, v: any) => { filters.push([k, v]); return q; }, maybeSingle: () => { single = true; return q; },
    insert: (v: any) => { op = 'insert'; body = v; return q; }, update: (v: any) => { op = 'update'; body = v; return q; },
    then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad) };
  return q;
} } }));
import Aquisicoes360 from './Aquisicoes360';
import ResultadoCursoBI from '../bi/ResultadoCursoBI';
import { daysToExpiry, effectiveStatus } from './DocumentManager';

let host: HTMLDivElement, root: Root;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { bank.fail = ''; host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  bank.tables = { vertice_purchase_requests: [{ id: 'r1', institution_id: 'i', request_number: 'REQ-1', description: 'Microscópio', quantity: 3, status: 'pendente', urgency: 'normal' }],
    vertice_suppliers: [{ id: 's1', institution_id: 'i', name: 'Fornecedor A', status: 'ativo' }, { id: 's2', institution_id: 'i', name: 'Fornecedor B', status: 'ativo' }] }; });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const button = (text: string, n = 0) => [...host.querySelectorAll('button')].filter(b => b.textContent!.includes(text))[n] as HTMLButtonElement;
const click = (b: HTMLElement) => act(async () => { b.click(); });
const fill = (el: Element, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
async function quote(supplier: string, price: string) {
  await click(button('+ Nova cotação'));
  const [request, sup] = host.querySelectorAll('.aq-form select'); const [unit, days] = host.querySelectorAll('.aq-form input');
  await fill(request, 'r1'); await fill(sup, supplier); await fill(unit, price); await fill(days, '10');
  await click(button('Salvar'));
}

it('Aquisições: cotação, escolha, ordem e recebimento atualizam a requisição', async () => {
  await act(async () => root.render(<Aquisicoes360 institutionId="i" role="gestor" />));
  await click(button('Cotações'));
  await quote('s1', '100'); await quote('s2', '90');
  const request = bank.tables.vertice_purchase_requests[0];
  expect(bank.tables.vertice_quotations.map(q => q.total_price)).toEqual([300, 270]);
  expect(request.status).toBe('em_cotacao');
  await click(button('Escolher', 1));
  expect(bank.tables.vertice_quotations.map(q => q.is_winner)).toEqual([false, true]);
  expect(request.status).toBe('aprovada');
  await click(button('Emitir ordem'));
  expect(bank.tables.vertice_purchase_orders).toHaveLength(1);
  expect(bank.tables.vertice_purchase_orders[0]).toMatchObject({ request_id: 'r1', supplier_id: 's2', total_price: 270, status: 'emitida' });
  expect(request.status).toBe('em_compra');
  await fill(host.querySelector('select[aria-label^="Situação da ordem"]')!, 'recebida');
  expect(bank.tables.vertice_purchase_orders[0].received_at).toBeTruthy();
  expect(request.status).toBe('entregue');
});

it('Aquisições: campo obrigatório e recusa do banco aparecem na tela e mantêm o formulário', async () => {
  await act(async () => root.render(<Aquisicoes360 institutionId="i" role="gestor" />));
  await click(button('+ Nova requisição')); await click(button('Salvar'));
  expect(host.querySelector('[role=alert]')!.textContent).toContain('solicitante');
  expect(bank.tables.vertice_purchase_requests).toHaveLength(1);
  const [who, dept, what, , qty] = host.querySelectorAll('.aq-form input');
  await fill(who, 'Ana'); await fill(dept, 'Saúde'); await fill(what, 'Luvas'); await fill(qty, '5'); await fill(host.querySelector('.aq-form textarea')!, 'Aula prática');
  bank.fail = 'vertice_purchase_requests'; await click(button('Salvar'));
  expect(host.querySelector('[role=alert]')!.textContent).toContain('recusado pelo banco');
  expect(host.querySelector('.aq-form')).toBeTruthy();
});

it('Resultado por Curso: salva e reabre cenários e recusa sobrescrita', async () => {
  const open = () => act(async () => root.render(<ResultadoCursoBI key={Math.random()} institutionId="i" institutionName="IES" />));
  await open();
  await fill(host.querySelector('.rbi-sim-grid input')!, 'Direito');
  await click(button('Incluir cenário')); await click(button('Salvar na instituição'));
  expect(bank.tables.vertice_course_results[0]).toMatchObject({ institution_id: 'i', revision: 1 });
  await open();
  expect(host.querySelector('.rbi-sim-compare tbody')!.textContent).toContain('Direito');
  bank.tables.vertice_course_results[0].revision = 9;
  await click(button('Incluir cenário')); await fill(host.querySelector('.rbi-sim-grid input')!, 'Direito'); await click(button('Incluir cenário'));
  await click(button('Salvar na instituição'));
  expect(host.querySelector('[role=alert]')!.textContent).toContain('Outra pessoa alterou');
});

it('Documentos: situação considera a data de vencimento, sem deslocar o dia', () => {
  const today = new Date(2027, 0, 2, 23, 30);
  expect(daysToExpiry('2027-01-02', today)).toBe(0);
  expect(effectiveStatus({ status: 'active', expiry_date: '2027-01-02' }, today)).toBe('active');
  expect(effectiveStatus({ status: 'active', expiry_date: '2027-01-01' }, today)).toBe('expired');
  expect(effectiveStatus({ status: 'archived', expiry_date: '2020-01-01' }, today)).toBe('archived');
  expect(effectiveStatus({ status: 'active', expiry_date: null }, today)).toBe('active');
});
