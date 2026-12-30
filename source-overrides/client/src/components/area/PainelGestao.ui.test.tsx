import { it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const fx = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: fx.rpc } }));
vi.mock('./AcessosGestao', () => ({ default: (p: { secao: string }) => <div>Acessos:{p.secao}</div> }));
import PainelGestao from './PainelGestao';
let root: Root | undefined, el: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); el?.remove(); fx.rpc.mockReset(); });
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const visao = { generatedAt: '2026-12-30T12:00:00Z',
  pending: { documentsToValidate: 772, overdueRequests: 3, overdueActions: 0, overdueGoals: 1, cpaWithoutEvidence: 0, automationAlerts: null, certificatesToIssue: 2 },
  indicators: { courses: { active: 4, phasingOut: 1 }, goals: { active: 6, planned: 902, done: 0 }, actions: { total: 7, done: 2, running: 3 },
    documentCoverage: [{ section: 'instrumento', applicable: 1254, validated: 5 }] } };
async function render(onOpen = vi.fn()) {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; el = document.createElement('div'); document.body.append(el); root = createRoot(el);
  await act(async () => { root!.render(<PainelGestao institutionId="ies-a" role="gestor" onOpen={onOpen} />); await flush(); });
  return onOpen;
}

it('pendências com números de origem e link; fonte ausente aparece como não disponível; cobertura documental', async () => {
  fx.rpc.mockResolvedValue({ data: visao, error: null });
  const onOpen = await render();
  expect(fx.rpc).toHaveBeenCalledWith('vertice_management_overview', { p_institution: 'ies-a' });
  expect(el.textContent).toContain('772'); expect(el.textContent).toContain('Documentos aguardando validação');
  expect(el.textContent).toContain('Fonte não disponível nesta instituição.');
  expect(el.textContent).toContain('Reconhecimento de curso (2017)'); expect(el.textContent).toContain('0%');
  expect(el.textContent).toContain('29%'); // 2 de 7 ações
  expect(el.textContent).toContain('Acessos:resumo');
  const abrir = [...el.querySelectorAll('[role="listitem"]')].find((c) => c.textContent?.includes('Documentos aguardando'))!.querySelector('button')!;
  await act(async () => { abrir.click(); await flush(); });
  expect(onOpen).toHaveBeenCalledWith('repositorio');
});

it('abas de equipe e trilha; erro não vira zero', async () => {
  fx.rpc.mockResolvedValue({ data: null, error: { message: 'falhou' } });
  await render();
  expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/Nada é exibido como zero/);
  await act(async () => { ([...el.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Trilha de acessos') as HTMLButtonElement).click(); await flush(); });
  expect(el.textContent).toContain('Acessos:auditoria');
});
