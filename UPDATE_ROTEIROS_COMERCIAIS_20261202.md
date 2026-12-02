# Roteiros comerciais na inteligência comercial do Master (02/12/2026)

Em Master → Demonstração · inteligência comercial (`DemoLeads`):

- **Biblioteca de roteiros comerciais:** 22 roteiros para a venda da Vértice, com filtro por etapa e por frente da demonstração (regulação, aquisições, captação). As etapas são primeiro contato, follow-up, objeção, proposta e pós-venda. Fonte: `docs/comercial/ABORDAGENS-B2B-VERTICE.md`.
- **Roteiros sugeridos em cada contato que pediu conversa:**
  - escolhidos pela frente do visitante e pela situação do atendimento (Novo, Em contato, Concluído);
  - texto já preenchido com o primeiro nome e a instituição informados pelo visitante;
  - botão "Copiar roteiro".

## Limites
- **Conteúdo estático da interface** (`client/src/lib/commercial-scripts.ts`). Nenhuma tabela, migração, função ou política do Supabase foi criada ou alterada.
- **Nada é enviado pelo sistema.** O responsável revisa, completa os trechos entre [colchetes] com dados verificados e envia pelo próprio canal.
- **Nenhum roteiro promete conceito, nota, aprovação ou resultado.** O teste `server/commercial-scripts.test.ts` verifica isso.

## Verificação
- Testes: `npx vitest run server/commercial-scripts.test.ts server/commercial-demo.test.ts server/master-demo-invitations.test.ts server/master-commercial-suite.test.ts`, com 4 arquivos e 22 testes aprovados.
- `npm run check` (TypeScript) aprovado.
- `npm run build:static` aprovado, com os textos novos presentes no pacote publicado.
- `node scripts/check-canonical-source.mjs` aprovado.
- O workflow "Master - Convites Demonstrativos" passa a incluir os arquivos e o teste novos.
