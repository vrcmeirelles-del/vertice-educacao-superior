import {defineConfig} from 'vitest/config';
import path from 'node:path';
// Roda na árvore composta (zip base + source-overrides), como os demais
// configs scripts/*.vitest.config.ts: scripts/ fica na raiz composta.
export default defineConfig({
  resolve:{alias:{'@':path.resolve(import.meta.dirname,'../client/src'),'@shared':path.resolve(import.meta.dirname,'../shared')}},
  esbuild:{jsx:'automatic'},
  test:{environment:'node',environmentMatchGlobs:[['**/*.ui.test.tsx','jsdom']],
    include:['client/src/components/area/RosterUpload.ui.test.tsx'],pool:'forks',maxWorkers:1,minWorkers:1},
});
