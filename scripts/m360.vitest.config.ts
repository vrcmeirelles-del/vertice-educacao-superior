import {defineConfig} from 'vitest/config';
import path from 'node:path';
export default defineConfig({esbuild:{jsx:'automatic'},resolve:{alias:{'@':path.resolve(import.meta.dirname,'../client/src'),'@shared':path.resolve(import.meta.dirname,'../shared')}},test:{environment:'node',include:['server/m360-indicadores.test.ts','client/src/components/area/Matricula360Indicadores.ui.test.tsx'],environmentMatchGlobs:[['**/*.ui.test.tsx','jsdom']],maxWorkers:1,minWorkers:1}});
