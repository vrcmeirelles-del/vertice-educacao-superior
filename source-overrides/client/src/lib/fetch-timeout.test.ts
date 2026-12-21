import {describe, it, expect, vi} from 'vitest';
import {createTimeoutFetch, SUPABASE_REQUEST_TIMEOUT_MS} from './fetch-timeout';

// Fetch falso que imita o fetch real diante de um servidor que nunca
// responde: a promise só assenta quando o sinal aborta.
function hangingFetch(onSignal?: (signal: AbortSignal | undefined) => void) {
  return vi.fn(
    (_input: unknown, init?: {signal?: AbortSignal}) =>
      new Promise<Response>((_resolve, reject) => {
        onSignal?.(init?.signal);
        init?.signal?.addEventListener('abort', () =>
          reject(new Error('AbortError')),
        );
      }),
  );
}

describe('timeout por requisição do cliente Supabase', () => {
  it('o prazo padrão é 25s', () => {
    expect(SUPABASE_REQUEST_TIMEOUT_MS).toBe(25_000);
  });

  it('aborta a requisição quando o prazo estoura', async () => {
    let seen: AbortSignal | undefined;
    const base = hangingFetch((s) => {
      seen = s;
    });
    const wrapped = createTimeoutFetch(20, base as never);
    await expect(wrapped('https://example.test/dados')).rejects.toThrow(
      'AbortError',
    );
    expect(seen?.aborted).toBe(true);
  });

  it('respeita o AbortSignal passado pelo chamador', async () => {
    let seen: AbortSignal | undefined;
    const base = hangingFetch((s) => {
      seen = s;
    });
    const wrapped = createTimeoutFetch(60_000, base as never);
    const caller = new AbortController();
    const pending = wrapped('https://example.test/dados', {
      signal: caller.signal,
    });
    caller.abort();
    await expect(pending).rejects.toThrow('AbortError');
    expect(seen?.aborted).toBe(true);
  });

  it('repassa a resposta rápida e não aborta depois do prazo', async () => {
    let seen: AbortSignal | undefined;
    const base = vi.fn(
      async (_input: unknown, init?: {signal?: AbortSignal}) => {
        seen = init?.signal;
        return new Response('ok', {status: 200});
      },
    );
    const wrapped = createTimeoutFetch(20, base as never);
    const res = await wrapped('https://example.test/dados');
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 60));
    expect(seen?.aborted).toBe(false);
  });
});
