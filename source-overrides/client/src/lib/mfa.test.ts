import {describe, it, expect} from 'vitest';
import {
  selectVerifiedTotpFactorId,
  hasUnverifiedOnlyTotpFactors,
  isMfaServiceError,
  mfaVerifyErrorMessage,
  MFA_INVALID_CODE_MESSAGE,
  MFA_SERVICE_ERROR_MESSAGE,
} from './mfa';

describe('seleção do fator TOTP', () => {
  it('ignora fator não verificado e desafia o verificado', () => {
    const factors = [
      {id: 'pendente', status: 'unverified'},
      {id: 'confirmado', status: 'verified'},
    ];
    expect(selectVerifiedTotpFactorId(factors)).toBe('confirmado');
  });

  it('só fator não verificado: nenhum desafio e pede conclusão do cadastro', () => {
    const factors = [{id: 'pendente', status: 'unverified'}];
    expect(selectVerifiedTotpFactorId(factors)).toBeNull();
    expect(hasUnverifiedOnlyTotpFactors(factors)).toBe(true);
  });

  it('sem fatores: nada a desafiar nem a concluir', () => {
    expect(selectVerifiedTotpFactorId([])).toBeNull();
    expect(selectVerifiedTotpFactorId(undefined)).toBeNull();
    expect(hasUnverifiedOnlyTotpFactors([])).toBe(false);
  });
});

describe('mensagem de erro da verificação MFA', () => {
  it('código inválido (401 otp_expired) mantém a mensagem de código', () => {
    const error = {
      name: 'AuthApiError',
      message: 'Invalid TOTP code entered',
      status: 401,
      code: 'otp_expired',
    };
    expect(isMfaServiceError(error)).toBe(false);
    expect(mfaVerifyErrorMessage(error)).toBe(MFA_INVALID_CODE_MESSAGE);
  });

  it('falha de rede gera a mensagem de serviço', () => {
    expect(mfaVerifyErrorMessage(new TypeError('Failed to fetch'))).toBe(
      MFA_SERVICE_ERROR_MESSAGE,
    );
  });

  it('AuthRetryableFetchError e 503 geram a mensagem de serviço', () => {
    expect(
      mfaVerifyErrorMessage({
        name: 'AuthRetryableFetchError',
        message: 'fetch failed',
        status: 0,
      }),
    ).toBe(MFA_SERVICE_ERROR_MESSAGE);
    expect(
      mfaVerifyErrorMessage({
        name: 'AuthApiError',
        message: 'Service unavailable',
        status: 503,
      }),
    ).toBe(MFA_SERVICE_ERROR_MESSAGE);
  });

  it('timeout gera a mensagem de serviço', () => {
    expect(mfaVerifyErrorMessage(new Error('The operation timed out'))).toBe(
      MFA_SERVICE_ERROR_MESSAGE,
    );
  });
});
