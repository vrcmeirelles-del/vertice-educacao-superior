# Roteiros comerciais na inteligência comercial do Master (02/12/2026)

Em Master → Demonstração · inteligência comercial (`DemoLeads`):

- **Biblioteca de roteiros comerciais:** 22 roteiros para a venda da Vértice, com filtro por etapa e por frente da demonstração (regulação, aquisições, captação). As etapas são primeiro contato, follow-up, objeção, proposta e pós-venda. Fonte: `docs/comercial/ABORDAGENS-B2B-VERTICE.md`.
- **Roteiros sugeridos em cada contato que pediu conversa:**
  - escolhidos pela frente do visitante e pela situação do atendimento (Novo ou Em contato);
  - texto já preenchido com o primeiro nome e a instituição informados pelo visitante;
  - botão "Copiar roteiro", que informa quantos e quais campos entre [colchetes] ainda precisam de dado verificado.

## Ajustes da revisão técnica de 03/12/2026
- **"Concluído" não sugere nada.** A situação não distingue contratação, perda ou pedido para não ser contatado. Os roteiros de pós-venda ficam só na biblioteca, para uso manual quando a contratação estiver confirmada.
- **Prospecção ativa separada do atendimento receptivo.** Os roteiros de abordagem por gatilho estão marcados como prospecção ativa e nunca são sugeridos a contatos da demonstração, que pediram conversa. Na biblioteca, aparecem com o aviso de base legal registrada, fato público com fonte e data, e respeito a pedido de não contato.
- **Pedido de não contato.** Não existe hoje um campo de recusa em `vertice_demo_sessions`. A orientação na tela é marcar o atendimento como Concluído, o que interrompe as sugestões. Um estado próprio ("não contatar"), separado de "contratado" e "perdido", exige mudança de dados e decisão do Master; fica proposto, fora do escopo desta PR.
- **Teste de promessas ampliado.** Agora cobre "garanto/garantimos", "asseguramos", "com certeza", "sem risco", "100%", "nota/conceito 5 ou máximo", "aprovação do MEC", verbos de resultado ("vai subir", "vão aumentar") e percentuais de aumento ou redução. O teste também confere que o detector pega frases proibidas de exemplo.

## Limites
- **Conteúdo estático da interface** (`client/src/lib/commercial-scripts.ts`). Nenhuma tabela, migração, função ou política do Supabase foi criada ou alterada.
- **Nada é enviado pelo sistema.** O responsável revisa, completa os trechos entre [colchetes] com dados verificados e envia pelo próprio canal.
- **Nenhum roteiro promete conceito, nota, aprovação ou resultado.** O teste `server/commercial-scripts.test.ts` verifica isso.

## Verificação
- Testes: `npx vitest run server/commercial-scripts.test.ts server/commercial-demo.test.ts server/master-demo-invitations.test.ts server/master-commercial-suite.test.ts`, com 4 arquivos e 24 testes aprovados.
- `npm run check` (TypeScript) aprovado.
- `npm run build:static` aprovado, com os textos novos presentes no pacote publicado.
- `node scripts/check-canonical-source.mjs` aprovado.
- O workflow "Master - Convites Demonstrativos" passa a incluir os arquivos e o teste novos.
