import { describe, expect, it } from 'vitest';
import { ESTADOS, mensagemAcesso, parsePainelAcessos, resumoAcessos, rotuloCargo, rotuloNivel } from './acessos';

const painel = {
  members: [
    { userId: 'a', email: 'g@x', role: 'gestor', cargo: 'reitor', since: '2026-11-01T00:00:00Z', lastSignIn: '2026-12-01T00:00:00Z', mfa: true, functions: [], manageable: false },
    { userId: 'b', email: 'e@x', role: 'equipe', cargo: null, since: '2026-11-01T00:00:00Z', lastSignIn: null, mfa: false, functions: [{ courseId: 'c', course: 'Direito', role: 'coordenador' }], manageable: true },
  ],
  invites: [{ id: 'i', email: 'n@x', role: 'leitor', cargo: null, createdAt: '2026-11-13T00:00:00Z', state: 'sem_mfa', lastSignIn: null, manageable: true }],
  audit: [], canInviteGestor: false,
};

describe('acessos', () => {
  it('resume nível, convites por situação, MFA, quem nunca entrou e sem cargo', () => {
    const r = resumoAcessos(parsePainelAcessos(painel));
    expect(r).toMatchObject({ total: 2, porNivel: { gestor: 1, equipe: 1, leitor: 0 }, convites: 1, semMfa: 1, nuncaEntrou: 1, semCargo: 1 });
    expect(r.porEstado.sem_mfa).toBe(1);
  });
  it('contrato inesperado não vira lista vazia', () => {
    expect(() => parsePainelAcessos({ members: [] })).toThrow();
    expect(() => parsePainelAcessos({ ...painel, invites: [{ id: 'i', state: 'desconhecido' }] })).toThrow();
  });
  it('rótulos e mensagens institucionais', () => {
    expect(rotuloCargo('procurador_institucional')).toBe('Procurador(a) institucional');
    expect(rotuloCargo(null)).toBe('Sem cargo informado');
    expect(rotuloNivel('mfa_obrigatorio')).toBe('MFA obrigatório');
    expect(ESTADOS.email_nao_confirmado.acao).toMatch(/spam/);
    expect(mensagemAcesso({ message: 'sem permissão' })).toMatch(/Master/);
    expect(mensagemAcesso({ message: 'só gestor ou Master com segundo fator ativo altera esta regra' })).toMatch(/seu próprio segundo fator/);
  });
});
