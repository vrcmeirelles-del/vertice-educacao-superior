import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const lib = vi.hoisted(() => ({ statusM360: vi.fn(), ultimoSnapshot: vi.fn(), atualizarM360: vi.fn(), vincularM360: vi.fn(), desvincularM360: vi.fn() }));
vi.mock('@/lib/matricula360', async (orig) => ({ ...(await orig<typeof import('@/lib/matricula360')>()), ...lib }));
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
import Matricula360Indicadores from './Matricula360Indicadores';

const inst = '92000000-0000-4000-8000-000000000001';
const payload = { contrato: 'm360.indicadores.v1', instituicao: 'IES fictícia', gerado_em: '2026-12-03T12:00:00Z', coortes: [
  { coorte: '2027.1', totais: { leads: 140, inscritos: 56, matriculas: 56, ingressantes: 53, perdidos: 84, cancelados: 3, meta: 98, conversao: 0.3786, nps: { respostas: 18, nps: 44, suprimido: false } },
    custos: { investimento_centavos: 2421000, custo_por_lead_centavos: 40350, custo_por_matricula_centavos: 134500 },
    cursos: [{ curso_id: 7, curso: 'Direito (fictício)', turno: 'noturno', modalidade: 'presencial', campus: 'Campus Demonstração', leads: 27, inscritos: 8, matriculas: 8, ingressantes: 7, perdidos: 19, meta: 18, atingimento_meta: 0.3889, conversao: 0.2593, nps: { respostas: 3, nps: null, suprimido: true } }] },
  { coorte: '2026.2', totais: { leads: 90, inscritos: 40, matriculas: 40, ingressantes: 38, perdidos: 50, cancelados: 2, meta: 60, conversao: 0.4222, nps: { respostas: 0, nps: null, suprimido: true } },
    custos: { investimento_centavos: null, custo_por_lead_centavos: null, custo_por_matricula_centavos: null }, cursos: [] }] };
const status = (o = {}) => ({ configured: true, project: 'abcdefghijklmnopqrst', key_prefix: 'm360_abababa', configured_at: '2026-12-03T11:00:00Z', can_configure: false, last_fetched_at: '2026-12-03T12:00:01Z', ...o });
let el: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; Object.values(lib).forEach((f) => f.mockReset()); el = document.createElement('div'); document.body.append(el); root = createRoot(el); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const render = async () => { await act(async () => root.render(<Matricula360Indicadores institutionId={inst} institutionName="IES fictícia" />)); };
const click = async (label: string) => { await act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent === label)!.click(); }); };

it('gestor vê os números agregados da coorte mais recente, sem o formulário de vínculo', async () => {
  lib.statusM360.mockResolvedValue(status()); lib.ultimoSnapshot.mockResolvedValue({ id: 's1', fetched_at: '2026-12-03T12:00:01Z', payload });
  await render();
  expect(el.textContent).toContain('Captação · Matrícula 360°');
  expect(el.textContent).toContain('37,9%');
  expect(el.textContent).toContain('Direito (fictício)');
  expect(el.textContent).toContain('N/D (3 resp.)');
  expect(el.querySelector('input[type=password]')).toBeNull();
  await click('2026.2');
  expect(el.textContent).toContain('42,2%');
  expect(el.textContent).toContain('N/D');
});
it('atualizar chama a função de borda e mostra a mensagem do servidor quando a chave é recusada', async () => {
  lib.statusM360.mockResolvedValue(status()); lib.ultimoSnapshot.mockResolvedValue(null);
  lib.atualizarM360.mockRejectedValue(new Error('O Matrícula 360° recusou a chave (revogada ou sem o escopo de indicadores). Peça uma nova chave ao gestor.'));
  await render();
  expect(el.textContent).toContain('Nenhuma leitura ainda');
  await click('Atualizar agora');
  expect(lib.atualizarM360).toHaveBeenCalledWith(inst);
  expect(el.textContent).toContain('recusou a chave');
});
it('Master vê o vínculo; a chave vai em campo de senha e nunca é exibida', async () => {
  lib.statusM360.mockResolvedValue(status({ configured: false, project: null, key_prefix: null, configured_at: null, can_configure: true, last_fetched_at: null }));
  await render();
  expect(el.textContent).toContain('ainda não vinculada');
  expect(el.querySelector('input[type=password]')).not.toBeNull();
  expect(lib.ultimoSnapshot).not.toHaveBeenCalled();
});
it('sem papel ou sem MFA, mostra a reserva de acesso', async () => {
  lib.statusM360.mockRejectedValue({ code: '42501' });
  await render();
  expect(el.textContent).toContain('Reservado ao Gestor da instituição e ao Master');
});
