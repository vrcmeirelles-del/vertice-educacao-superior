// Timeout teto da verificação de acesso do painel Master (investigação de
// 21/12/2026 — travamento "Verificando acesso…").
//
// A função load() do OwnerDashboard encadeia várias consultas e só encerra o
// estado de carregamento quando TODAS assentam. Mesmo com o timeout por
// requisição do cliente Supabase (lib/fetch-timeout.ts), uma cadeia longa
// sobre um banco degradado pode passar minutos sem concluir. withLoadTimeout
// impõe um teto à cadeia inteira: estourado o prazo, a promise rejeita com
// LoadTimeoutError e a tela mostra a mensagem de erro existente em vez de
// girar para sempre. Quando a cadeia assenta dentro do prazo, o valor é
// repassado sem interferência — e um erro original da cadeia é propagado
// como está, sem ser convertido em timeout.
//
// Para ajustar o teto, altere MASTER_LOAD_TIMEOUT_MS abaixo. A lógica é
// coberta por load-timeout.test.ts.

export const MASTER_LOAD_TIMEOUT_MS = 60_000;

export class LoadTimeoutError extends Error {
  constructor(timeoutMs: number = MASTER_LOAD_TIMEOUT_MS) {
    super(
      `Tempo limite de ${Math.round(timeoutMs / 1000)}s excedido ao consultar os dados protegidos.`,
    );
    this.name = 'LoadTimeoutError';
  }
}

export function withLoadTimeout<T>(
  task: Promise<T>,
  timeoutMs: number = MASTER_LOAD_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new LoadTimeoutError(timeoutMs)), timeoutMs);
  });
  return Promise.race([task, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}
