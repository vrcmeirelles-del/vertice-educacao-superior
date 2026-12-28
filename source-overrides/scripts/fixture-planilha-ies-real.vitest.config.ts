import { defineConfig } from 'vitest/config';
import path from 'node:path';

// Config dedicada do GERADOR de fixture da amostra real (não é
// suíte): roda só scripts/gerar-fixture-planilha-ies-real.test.ts,
// que monta os payloads com o código do cliente e (re)escreve
// supabase/tests/fixtures/planilha_ies_payload_real.{json,sql}.
// Uso: npx vitest run --config scripts/fixture-planilha-ies-real.vitest.config.ts
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '../client/src'),
      '@shared': path.resolve(import.meta.dirname, '../shared'),
    },
  },
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    include: ['scripts/gerar-fixture-planilha-ies-real.test.ts'],
    maxWorkers: 1, minWorkers: 1,
  },
});
