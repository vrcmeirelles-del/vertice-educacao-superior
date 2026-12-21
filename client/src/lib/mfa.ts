// Seleção de fator e mensagens do segundo fator (MFA/TOTP).
//
// Regra de segurança: somente fatores com status 'verified' podem ser
// desafiados. Desafiar um fator ainda não verificado (por exemplo, um
// cadastro abandonado) faz o código do aplicativo autenticador ser
// rejeitado mesmo quando está correto, porque a validação acontece
// contra o fator errado. Por isso nunca usamos simplesmente o primeiro
// fator da lista retornada por listFactors().

export interface TotpFactorLike {
  id: string;
  status?: string;
}

export const MFA_INVALID_CODE_MESSAGE =
  'Código não validado. Confira o aplicativo autenticador.';

export const MFA_SERVICE_ERROR_MESSAGE =
  'Não foi possível validar o código agora. Verifique sua conexão e tente novamente.';

export const MFA_SETUP_REQUIRED_MESSAGE =
  'Seu autenticador ainda não foi confirmado. Conclua a configuração do segundo fator para continuar.';

/** Id do primeiro fator TOTP verificado, ou null se não houver nenhum. */
export function selectVerifiedTotpFactorId(
  factors: readonly TotpFactorLike[] | null | undefined,
): string | null {
  if (!factors) return null;
  const verified = factors.find((factor) => factor.status === 'verified');
  return verified ? verified.id : null;
}

/** True quando há fator TOTP cadastrado, mas nenhum verificado. */
export function hasUnverifiedOnlyTotpFactors(
  factors: readonly TotpFactorLike[] | null | undefined,
): boolean {
  if (!factors || factors.length === 0) return false;
  return selectVerifiedTotpFactorId(factors) === null;
}

function errorStatus(error: unknown): number | null {
  if (typeof error === 'object' && error !== null) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  return null;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return `${error.name} ${error.message}`;
  if (typeof error === 'object' && error !== null) {
    const e = error as { name?: unknown; message?: unknown; code?: unknown };
    return [e.name, e.message, e.code]
      .filter((v): v is string => typeof v === 'string')
      .join(' ');
  }
  return String(error ?? '');
}

/**
 * Distingue falha de serviço/rede (timeout, offline, 5xx, erro de fetch
 * do Supabase) de código realmente inválido. Sem isso, qualquer falha de
 * conexão era exibida ao usuário como "código não validado".
 */
export function isMfaServiceError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  const status = errorStatus(error);
  if (status !== null && status >= 500) return true;
  const text = errorText(error);
  return /AuthRetryableFetchError|Failed to fetch|NetworkError|network|timeout|timed out|abort/i.test(
    text,
  );
}

/** Mensagem adequada para um erro lançado no fluxo de verificação MFA. */
export function mfaVerifyErrorMessage(error: unknown): string {
  return isMfaServiceError(error)
    ? MFA_SERVICE_ERROR_MESSAGE
    : MFA_INVALID_CODE_MESSAGE;
}
