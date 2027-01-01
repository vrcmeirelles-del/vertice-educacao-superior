import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const state = vi.hoisted(() => ({ rpc: [] as any[], setError: '' }));
const base = (id: string, over: any = {}) => ({ institutionId: id, operatingMode: 'apoio', sourceSystem: null, sourceSystemLabel: null, decided: false,
  updatedAt: null, canEdit: true, evidence: { eorbitMapped: id === 'a', eorbitTranscripts: id === 'a' ? 3235 : 0 }, history: [], ...over });
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: vi.fn(async (name: string, args: any) => {
    state.rpc.push([name, args]);
    if (name === 'vertice_institution_operating_mode_get') return { data: base(args.p_institution), error: null };
    if (state.setError) return { data: null, error: { message: state.setError } };
    return { data: base(args.p_institution, { sourceSystem: args.p_source_system, decided: true, updatedAt: '2027-01-01T12:00:00Z',
      history: [{ operatingMode: args.p_mode, sourceSystem: args.p_source_system, sourceSystemLabel: null, previousMode: null, previousSourceSystem: null, note: args.p_note, changedAt: '2027-01-01T12:00:00Z' }] }), error: null };
  }),
} }));
import InstitutionOperatingModePanel from './InstitutionOperatingModePanel';

const INST = [{ id: 'a', name: 'IES A sintética', acronym: 'IESA', tier: 'superior' }, { id: 'b', name: 'Escola B', acronym: null, tier: 'escolas' }];
let el: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; state.rpc = []; state.setError = ''; el = document.createElement('div'); document.body.append(el); root = createRoot(el); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = async (text: string, n = 0) => act(async () => { [...el.querySelectorAll('button')].filter((b) => b.textContent === text)[n].click(); });
const setValue = async (sel: string, v: string) => act(async () => {
  const input = el.querySelector(sel) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const proto = Object.getPrototypeOf(input); Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, v);
  input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
});
const submit = () => act(async () => { el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });

it('lista o modo sem inventar a origem e sugere conferir quando há dados do e-ORBIT', async () => {
  await act(async () => root.render(<InstitutionOperatingModePanel institutions={INST} />)); await flush();
  expect(state.rpc.filter(([n]) => n === 'vertice_institution_operating_mode_get')).toHaveLength(2);
  expect(el.textContent).toContain('Não informado');
  expect(el.textContent).toContain('3.235 histórico(s) importado(s) do e-ORBIT. Confira');
  expect(el.textContent).toContain('Sem decisão registrada (apoio por padrão)');
  expect(el.textContent).toContain('Escola B · Escola');
});

it('exige origem no modo apoio e justificativa; grava e mostra o histórico', async () => {
  await act(async () => root.render(<InstitutionOperatingModePanel institutions={INST} />)); await flush();
  await click('Definir');
  await submit();
  expect(el.querySelector('[role=alert]')!.textContent).toMatch(/modo apoio/);
  await setValue('select[name=source]', 'eorbit');
  await setValue('textarea[name=note]', 'curta');
  await submit();
  expect(el.querySelector('[role=alert]')!.textContent).toMatch(/justificativa/);
  expect(state.rpc.some(([n]) => n === 'vertice_institution_operating_mode_set')).toBe(false);
  await setValue('textarea[name=note]', 'Contrato 2027: mantém o e-ORBIT.');
  await submit(); await flush();
  const call = state.rpc.find(([n]) => n === 'vertice_institution_operating_mode_set')![1];
  expect(call).toEqual({ p_institution: 'a', p_mode: 'apoio', p_source_system: 'eorbit', p_source_system_label: null, p_note: 'Contrato 2027: mantém o e-ORBIT.' });
  expect(el.textContent).toContain('Decisão registrada no histórico.');
  expect(el.textContent).toContain('Confere com vínculo com o e-ORBIT');
});

it('modo oficial dispensa origem, avisa das etapas e mostra o erro do servidor', async () => {
  state.setError = 'Somente o Master, com MFA, define o modo de operação.';
  await act(async () => root.render(<InstitutionOperatingModePanel institutions={INST} />)); await flush();
  await click('Definir', 1);
  await act(async () => { (el.querySelector('input[value=oficial]') as HTMLInputElement).click(); });
  expect(el.textContent).toContain('entram por etapas');
  await setValue('textarea[name=note]', 'Escola adota a Vértice como sistema oficial.');
  await submit(); await flush();
  expect(el.querySelector('[role=alert]')!.textContent).toBe('Somente o Master, com MFA, define o modo de operação.');
});
