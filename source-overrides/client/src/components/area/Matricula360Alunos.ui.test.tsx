import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const lib = vi.hoisted(() => ({ statusAlunosM360: vi.fn(), vincularAlunosM360: vi.fn(), opcoesAlunosM360: vi.fn(), reprocessarAlunosM360: vi.fn(), desvincularAlunosM360: vi.fn(), sincronizarAlunosM360: vi.fn() }));
vi.mock('@/lib/matricula360', async (orig) => ({ ...(await orig<typeof import('@/lib/matricula360')>()), ...lib }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
import Matricula360Alunos from './Matricula360Alunos';

const inst = '92000000-0000-4000-8000-000000000001';
const status = (o = {}) => ({ configured: true, project: 'abcdefghijklmnopqrst', key_prefix: 'm360_abababa', configured_at: '2026-12-07T11:00:00Z',
  enabled: true, welcome_email: false, fato_ordem_invite: false, read_cursor: 12, running: false,
  last_run_at: '2026-12-07T12:00:00Z', last_run_status: 'parcial', last_run_message: '2 eventos lidos, 1 acolhidos', can_configure: false,
  totals: { ativos: 1, pendentes: 1, cancelados: 0, removidos: 0, boas_vindas: 0, convites_fo: 0 },
  pending: [{ m360_id: 501, reason: 'curso_nao_encontrado', updated_at: '2026-12-07T12:00:00Z' }], ...o });
let el: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; Object.values(lib).forEach((f) => f.mockReset()); el = document.createElement('div'); document.body.append(el); root = createRoot(el); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const render = async () => { await act(async () => root.render(<Matricula360Alunos institutionId={inst} institutionName="IES fictícia" />)); };
const click = async (label: string) => { await act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent === label)!.click(); }); };

it('gestor vê contagens, pendências com motivo legível e as opções desligadas por padrão, sem o vínculo', async () => {
  lib.statusAlunosM360.mockResolvedValue(status());
  await render();
  expect(el.textContent).toContain('Alunos · Matrícula 360°');
  expect(el.textContent).toContain('Código do curso não existe na Vértice');
  expect(el.textContent).toContain('concluída com avisos');
  const boxes = [...el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  expect(boxes.map((b) => b.checked)).toEqual([true, false, false]);
  expect(el.querySelector('input[type=password]')).toBeNull();
});
it('sincronizar mostra o resumo do servidor; ligar boas-vindas chama as opções', async () => {
  lib.statusAlunosM360.mockResolvedValue(status());
  lib.sincronizarAlunosM360.mockResolvedValue({ status: 'ok', message: '3 eventos lidos, 3 acolhidos', counts: {} });
  lib.opcoesAlunosM360.mockResolvedValue(status({ welcome_email: true }));
  await render();
  await click('Sincronizar agora');
  expect(lib.sincronizarAlunosM360).toHaveBeenCalledWith(inst);
  expect(el.textContent).toContain('3 eventos lidos, 3 acolhidos');
  await act(async () => { el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1].click(); });
  expect(lib.opcoesAlunosM360).toHaveBeenCalledWith(inst, { welcome_email: true });
  await click('Reprocessar pendências');
  expect(lib.reprocessarAlunosM360).toHaveBeenCalledWith(inst);
});
it('Master sem vínculo vê o formulário; a chave vai em campo de senha', async () => {
  lib.statusAlunosM360.mockResolvedValue(status({ configured: false, can_configure: true, totals: { ativos: 0, pendentes: 0, cancelados: 0, removidos: 0, boas_vindas: 0, convites_fo: 0 }, pending: [] }));
  await render();
  expect(el.textContent).toContain('Ainda sem vínculo');
  expect(el.querySelector('input[type=password]')).not.toBeNull();
  expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Sincronizar agora')).toBe(false);
});
it('sem papel ou sem MFA, mostra a reserva de acesso', async () => {
  lib.statusAlunosM360.mockRejectedValue({ code: '42501' });
  await render();
  expect(el.textContent).toContain('Reservado ao Gestor da instituição e ao Master');
});
