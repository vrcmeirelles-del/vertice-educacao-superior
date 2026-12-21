import {describe, it, expect} from 'vitest';
import {
  LoadTimeoutError,
  MASTER_LOAD_TIMEOUT_MS,
  withLoadTimeout,
} from './load-timeout';

describe('timeout teto da verificação de acesso', () => {
  it('o teto padrão é 60s', () => {
    expect(MASTER_LOAD_TIMEOUT_MS).toBe(60_000);
  });

  it('rejeita com LoadTimeoutError quando a cadeia não assenta', async () => {
    const never = new Promise<never>(() => {});
    await expect(withLoadTimeout(never, 20)).rejects.toBeInstanceOf(
      LoadTimeoutError,
    );
  });

  it('não interfere quando a cadeia assenta rápido', async () => {
    await expect(withLoadTimeout(Promise.resolve(42), 60_000)).resolves.toBe(
      42,
    );
  });

  it('propaga o erro original quando a cadeia rejeita rápido', async () => {
    const boom = new Error('boom');
    await expect(withLoadTimeout(Promise.reject(boom), 60_000)).rejects.toBe(
      boom,
    );
  });
});
