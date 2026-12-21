// Guarda de host canônico (auditoria de segurança de 21/12/2026 — achado E1).
//
// Os hosts *.onrender.com servem este mesmo app e contornariam qualquer
// proteção aplicada só ao domínio oficial. A lógica pura abaixo decide o
// redirecionamento; o script servido em public/host-guard.js é o espelho em
// JS puro desta lógica (arquivo público não passa pelo bundle) — manter os
// dois em sincronia. O comportamento é coberto por host-guard.test.ts.

export const CANONICAL_ORIGIN = "https://www.verticesuperior.com.br";

export interface HostGuardLocation {
  hostname: string;
  pathname: string;
  search: string;
  hash: string;
}

// Só hosts do Render são redirecionados. A comparação exige o ponto antes de
// "onrender.com" para não capturar domínios como "evil-onrender.com" nem
// "onrender.com.evil.com".
export function isRenderHost(hostname: string): boolean {
  return hostname.toLowerCase().endsWith(".onrender.com");
}

// Retorna a URL canônica equivalente (mesmo caminho, query e fragmento) ou
// null quando já estamos no host oficial — sem loop de redirecionamento.
export function canonicalRedirectUrl(loc: HostGuardLocation): string | null {
  if (!isRenderHost(loc.hostname)) return null;
  const path = loc.pathname ? loc.pathname : "/";
  return `${CANONICAL_ORIGIN}${path}${loc.search || ""}${loc.hash || ""}`;
}
