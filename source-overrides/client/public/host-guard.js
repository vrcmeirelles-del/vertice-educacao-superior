/* Guarda de host canônico — roda de forma síncrona no <head>, antes de
 * qualquer módulo do app, do bootstrap de convites e do SDK de Auth.
 * (Auditoria de segurança de 21/12/2026 — achado E1.)
 *
 * Os hosts *.onrender.com servem este mesmo app; sem esta guarda, qualquer
 * proteção de borda aplicada só ao domínio oficial seria contornável.
 * Aqui, qualquer host terminado em ".onrender.com" é redirecionado para o
 * mesmo caminho em https://www.verticesuperior.com.br, preservando query e
 * fragmento (o fluxo de convites por fragmento segue funcionando no host
 * oficial). No host oficial a função é um no-op — sem loop.
 *
 * Espelho em JS puro da lógica testada em src/lib/host-guard.ts
 * (canonicalRedirectUrl/isRenderHost) — manter os dois em sincronia. */
(function () {
  "use strict";
  var CANONICAL_ORIGIN = "https://www.verticesuperior.com.br";
  var hostname = window.location.hostname.toLowerCase();
  if (!hostname.endsWith(".onrender.com")) return;
  var target =
    CANONICAL_ORIGIN +
    (window.location.pathname || "/") +
    (window.location.search || "") +
    (window.location.hash || "");
  window.location.replace(target);
})();
