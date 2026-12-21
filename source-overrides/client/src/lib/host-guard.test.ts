import {describe, it, expect} from 'vitest';
import {
  CANONICAL_ORIGIN,
  canonicalRedirectUrl,
  isRenderHost,
} from './host-guard';

describe('guarda de host canônico', () => {
  it('reconhece os hosts do Render que servem o app', () => {
    expect(isRenderHost('vertice-educacao-superior.onrender.com')).toBe(true);
    expect(isRenderHost('vertice-portal.onrender.com')).toBe(true);
    expect(isRenderHost('VERTICE-EDUCACAO-SUPERIOR.ONRENDER.COM')).toBe(true);
  });

  it('não confunde domínios parecidos com host do Render', () => {
    expect(isRenderHost('www.verticesuperior.com.br')).toBe(false);
    expect(isRenderHost('verticesuperior.com.br')).toBe(false);
    expect(isRenderHost('evil-onrender.com')).toBe(false);
    expect(isRenderHost('onrender.com.evil.com')).toBe(false);
    expect(isRenderHost('onrender.com')).toBe(false);
  });

  it('redireciona o host do Render preservando caminho, query e fragmento', () => {
    expect(
      canonicalRedirectUrl({
        hostname: 'vertice-educacao-superior.onrender.com',
        pathname: '/entrar',
        search: '?origem=teste',
        hash: '#ies=1',
      }),
    ).toBe(`${CANONICAL_ORIGIN}/entrar?origem=teste#ies=1`);
    expect(
      canonicalRedirectUrl({
        hostname: 'vertice-portal.onrender.com',
        pathname: '/',
        search: '',
        hash: '',
      }),
    ).toBe(`${CANONICAL_ORIGIN}/`);
  });

  it('no host oficial não redireciona (sem loop)', () => {
    expect(
      canonicalRedirectUrl({
        hostname: 'www.verticesuperior.com.br',
        pathname: '/entrar',
        search: '',
        hash: '',
      }),
    ).toBeNull();
    expect(
      canonicalRedirectUrl({
        hostname: 'verticesuperior.com.br',
        pathname: '/',
        search: '',
        hash: '',
      }),
    ).toBeNull();
  });
});
