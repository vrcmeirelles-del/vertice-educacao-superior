// Timeout por requisição do cliente Supabase (investigação de 21/12/2026 —
// travamento "Verificando acesso…").
//
// O cliente Supabase era criado sem nenhum timeout: com o banco degradado
// (Disk IO/statement timeout), uma requisição que nunca responde deixava a
// promise aberta para sempre e a tela em carregamento infinito. Este wrapper
// dá a cada requisição um AbortSignal com prazo: estourado o prazo, o fetch
// é abortado e a promise rejeita — o erro volta como resposta e a interface
// consegue mostrar a mensagem de erro em vez de girar para sempre.
//
// Para ajustar o prazo, altere SUPABASE_REQUEST_TIMEOUT_MS abaixo (vale
// para todas as chamadas do cliente criado em lib/supabase.ts). A lógica é
// coberta por fetch-timeout.test.ts.

export const SUPABASE_REQUEST_TIMEOUT_MS = 25_000;

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

// Combina sinais de aborto: o resultado aborta quando qualquer um abortar.
// Usa AbortSignal.any quando o navegador oferece; senão, faz a ponte
// manualmente com um AbortController.
export function combineAbortSignals(signals: AbortSignal[]): AbortSignal {
  const anyImpl = (
    AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }
  ).any;
  if (typeof anyImpl === 'function') return anyImpl(signals);
  const controller = new AbortController();
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort((signal as { reason?: unknown }).reason);
      break;
    }
    signal.addEventListener(
      'abort',
      () => controller.abort((signal as { reason?: unknown }).reason),
      { once: true },
    );
  }
  return controller.signal;
}

// Envolve um fetch com timeout por requisição. O sinal que o chamador passar
// em init.signal continua valendo (combinado com o do timeout) e o cronômetro
// é cancelado assim que a requisição assenta — sem abortar a leitura do corpo
// de uma resposta que já chegou.
export function createTimeoutFetch(
  timeoutMs: number = SUPABASE_REQUEST_TIMEOUT_MS,
  baseFetch: FetchLike = (input, init) => fetch(input, init),
): FetchLike {
  return (input, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const callerSignal = init?.signal ?? undefined;
    const signal = callerSignal
      ? combineAbortSignals([callerSignal, controller.signal])
      : controller.signal;
    let result: Promise<Response>;
    try {
      result = baseFetch(input, { ...init, signal });
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
    return result.finally(() => clearTimeout(timer));
  };
}
