// Acessos: lista com nível, cargo, funções e MFA; convites com o que falta; salvar só o que mudou; regra de MFA com ressalva.
import { it, expect, vi, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const fx = vi.hoisted(() => ({ rpc: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: fx.rpc, from: () => ({ delete: () => ({ eq: fx.del }) }) } }));
vi.mock('../communications/PortalInvitations', () => ({ default: () => <div data-testid="convite">Formulário de convite</div> }));
import AcessosGestao from './AcessosGestao';
let root: Root | undefined, el: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); el?.remove(); fx.rpc.mockReset(); fx.del.mockReset(); });
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const panel = { canInviteGestor: false, audit: [{ at: '2026-12-01T10:00:00Z', actor: 'g@x', target: 'e@x', entity: 'vinculo', action: 'alterado', roleBefore: 'leitor', roleAfter: 'equipe', cargoBefore: null, cargoAfter: 'docente', course: null }],
  members: [
    { userId: 'g', email: 'g@x', role: 'gestor', cargo: 'reitor', since: '2026-11-01T00:00:00Z', lastSignIn: '2026-12-01T00:00:00Z', mfa: true, functions: [], manageable: false },
    { userId: 'e', email: 'e@x', role: 'equipe', cargo: null, since: '2026-11-01T00:00:00Z', lastSignIn: null, mfa: false, functions: [{ courseId: 'c', course: 'Direito', role: 'coordenador' }], manageable: true }],
  invites: [{ id: 'i1', email: 'n@x', role: 'leitor', cargo: null, createdAt: '2026-11-13T00:00:00Z', state: 'email_nao_confirmado', lastSignIn: null, manageable: true }] };
async function render(secao: 'tudo' | 'equipe' | 'auditoria' | 'resumo' = 'tudo', mfaRequired = false) {
  fx.rpc.mockImplementation(async (name: string) => name === 'vertice_access_panel' ? { data: panel, error: null }
    : name === 'vertice_institution_security_get' ? { data: { mfaRequired }, error: null } : { data: null, error: null });
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; el = document.createElement('div'); document.body.append(el); root = createRoot(el);
  await act(async () => { root!.render(<AcessosGestao institutionId="ies-a" role="gestor" secao={secao} />); await flush(); });
}
const button = (t: string, from: ParentNode = el) => [...from.querySelectorAll('button')].find((b) => b.textContent === t) as HTMLButtonElement | undefined;
async function pick(label: string, v: string) {
  const s = el.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(s, v); s.dispatchEvent(new Event('change', { bubbles: true })); await flush(); });
}

it('mostra cada pessoa com nível, cargo, funções, MFA e último acesso; convite com a situação e o que fazer', async () => {
  await render();
  expect(el.textContent).toContain('Reitor(a)'); expect(el.textContent).toContain('Coordenação · Direito');
  expect(el.textContent).toContain('Sem MFA'); expect(el.textContent).toContain('Nunca');
  expect(el.textContent).toContain('Não confirmou o e-mail'); expect(el.textContent).toMatch(/spam/);
  expect(el.textContent).toContain('Só o Master altera'); // gestor não altera outro gestor
  expect(el.querySelector('select[aria-label="Nível de g@x"]')).toBeNull();
  expect([...el.querySelectorAll('select[aria-label="Nível de e@x"] option')].map((o) => o.textContent)).toEqual(['Equipe', 'Leitura']);
  expect(el.textContent).toContain('Formulário de convite');
  expect(el.textContent).toContain('Leitura → Equipe; Sem cargo informado → Docente');
});

it('salvar só habilita com mudança e envia nível e cargo; retirar pede confirmação', async () => {
  await render();
  const linha = el.querySelector('select[aria-label="Cargo de e@x"]')!.closest('tr')!;
  expect(button('Salvar', linha)!.disabled).toBe(true);
  await pick('Cargo de e@x', 'docente');
  await act(async () => { button('Salvar', linha)!.click(); await flush(); });
  expect(fx.rpc).toHaveBeenCalledWith('vertice_member_update', { p_institution: 'ies-a', p_user: 'e', p_role: 'equipe', p_cargo: 'docente' });
  vi.spyOn(window, 'confirm').mockReturnValue(false);
  await act(async () => { button('Retirar acesso')!.click(); await flush(); });
  expect(fx.rpc).not.toHaveBeenCalledWith('vertice_member_remove', expect.anything());
});

it('MFA opcional traz ressalva de segurança; exigir chama a RPC; dispensar pede confirmação', async () => {
  await render('resumo');
  expect(el.querySelector('[role="note"]')!.textContent).toMatch(/sem o segundo fator.*LGPD/);
  expect(el.textContent).not.toContain('Formulário de convite');
  await act(async () => { button('Exigir MFA da equipe')!.click(); await flush(); });
  expect(fx.rpc).toHaveBeenCalledWith('vertice_institution_set_mfa', { p_institution: 'ies-a', p_required: true });
  await act(async () => root!.unmount()); root = undefined; el.remove();
  await render('resumo', true);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await act(async () => { button('Tornar o MFA opcional')!.click(); await flush(); });
  expect(confirm).toHaveBeenCalled();
  expect(fx.rpc).not.toHaveBeenCalledWith('vertice_institution_set_mfa', { p_institution: 'ies-a', p_required: false });
});

it('sem permissão, mensagem da gestão e nenhuma lista', async () => {
  fx.rpc.mockResolvedValue({ data: null, error: { message: 'acesso negado ou MFA pendente' } });
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; el = document.createElement('div'); document.body.append(el); root = createRoot(el);
  await act(async () => { root!.render(<AcessosGestao institutionId="ies-a" role="equipe" />); await flush(); });
  expect(el.querySelector('[role="alert"]')!.textContent).toMatch(/gestão/);
  expect(el.querySelector('table')).toBeNull();
});
