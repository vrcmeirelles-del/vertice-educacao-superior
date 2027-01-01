# Registro de matrículas de aprendizagem (import_roster) — tela e operação

Fase 1 do Sapiens (2027-01-01). Fecha o pré-requisito apontado em
`docs/SAPIENS_SIGNALS_20261119.md`: a relação `vertice_private.learning_students`
estava vazia porque nenhuma tela chamava a operação `import_roster`.

## O que já existia (servidor, sem alteração)

- Operação `import_roster` da ponte `vertice-learning-bridge`: exige sessão,
  MFA (AAL2 ou instituição sem MFA obrigatório) e papel Master ou de alta
  gestão; exige `sourceAttested=true`; até 100 linhas por chamada; converte o
  CPF em token HMAC no servidor — **CPF nunca é gravado, logado ou devolvido**.
- RPC `vertice_bridge_accept_roster` (só `service_role`): valida e faz upsert
  idempotente em `vertice_private.learning_students` (token × curso ×
  matrícula × fonte conferida).
- RPC `vertice_sapiens_signal_roster`: traduz token → matrícula/curso para a
  aba Sinais dos alunos. RPC `vertice_bridge_candidates`: a sincronização
  confirma vínculos contra essa mesma relação.

## O que esta entrega adiciona (somente cliente)

Em **Aprendizagem Conectada → "Importar turma — vinculação institucional"**
(`RosterUpload`), a mesma planilha que já fazia o `batch_link` passa a poder
registrar as matrículas de aprendizagem:

1. O leitor de planilha captura a coluna **Matrícula** (modelo IES:
   `Matrícula*`); a prévia mostra a matrícula e a contagem "com matrícula",
   com CPF sempre mascarado.
2. Caixa de conferência explícita — *"Conferi esta relação na fonte acadêmica
   oficial (matrículas e CPFs conferem)"* — é o `sourceAttested` da ponte.
   Sem ela, o comportamento é o anterior (só `batch_link`) e a mensagem final
   avisa que os Sinais seguirão sem lista nominal.
3. Com a conferência marcada, após os lotes de vínculo de cada curso a tela
   envia `import_roster` em lotes de 100, com `sourceLabel` = nome do arquivo.
   Aluno sem matrícula entra no vínculo, fica fora deste registro e é contado
   na mensagem final.
4. A mensagem final separa os dois resultados: vinculados ao Fato & Ordem ×
   matrículas de aprendizagem registradas.

Guarda e papéis são os da tela existente (master, reitor, gestor,
diretor_geral, diretor_pedagogico, procurador), sob a guarda da própria ponte.
Auditoria sem CPF: a importação continua registrada em
`vertice_roster_imports`/`vertice_roster_entries` (hash redigido) pelo fluxo
do `batch_link`; a relação de aprendizagem guarda fonte e data da conferência
por aluno, sem CPF.

## Verificação executada

- `RosterUpload.ui.test.tsx` (6 testes, config `scripts/roster.vitest.config.ts`,
  árvore composta zip + overlay): leitura do modelo IES com cabeçalhos `*`,
  matrícula na prévia e CPF mascarado; com conferência, `batch_link` +
  `import_roster` com o payload exato; sem conferência, nenhum `import_roster`
  e aviso explícito; fatiamento 200/100 com 205 alunos; aluno sem matrícula
  contado à parte; papel fora da gestão não vê a importação.
- `scripts/tests/sapiens-roster/roster-contract.test.mjs` (6 testes, PGlite,
  migrações 20261107214914 + 20261107215054 + 20261119085509 verbatim,
  configuração padrão): aceite grava a relação sem nenhum CPF; reimportação
  idempotente; tradução dos Sinais; candidatos da sincronização; lotes
  inválidos recusados por inteiro; só `service_role` executa/lê.
- Suítes existentes na árvore composta: portal-types 855/855, conecta 35/35,
  `tsc --noEmit` limpo. CI: `validate-learning-connected.yml` roda os dois
  testes novos.

## Operação para o primeiro ciclo (UNITOP)

1. Painel da UNITOP → grupo **Inteligência** → **Aprendizagem Conectada** →
   importar `alunos.csv` do modelo IES (3.361 alunos, 45 cursos), conferir o
   mapeamento curso da planilha → curso Vértice, marcar a conferência e
   importar. Resultado esperado: vínculos no Fato & Ordem + 3.361 matrículas
   de aprendizagem registradas.
2. Na mesma tela: **Habilitar esta instituição** (provision_tenant), se ainda
   não estiver ativa no Fato & Ordem.
3. Alunos estudam no Fato & Ordem pelo link de vinculação da instituição.
4. **Sincronizar desempenho**: confirma os vínculos contra a relação
   importada e ingere os eventos (gera as métricas).
5. Hub Master → **Sapiens** → UNITOP → **Executar diagnóstico com a base
   atual**: gera o primeiro diagnóstico e as intervenções propostas;
   aprovar na aba Intervenções envia ao Fato & Ordem; **Atualizar
   resultados** traz a medição.
6. A aba **Sinais dos alunos** passa a listar os alunos por matrícula (os
   que o Fato & Ordem reportar e que tiverem matrícula ativa na relação).

Nenhum passo acima foi executado em produção por esta entrega: ela entrega a
tela, os testes e este roteiro. A importação real é operação do Master, com a
conferência da fonte feita por ele na tela.

## Adendo 2027-01-01 — resiliência do registro (primeira operação real)

A primeira importação real (UNITOP, 3.361 alunos) registrou 2.933 matrículas:
3 alunos de Administração tinham CPF com dígito verificador inválido na fonte
(matrículas 10801903, 11100901, 11100910). A ponte recusa o lote inteiro por
um único CPF inválido (correto), mas a tela interrompia o registro de TODOS os
cursos seguintes à primeira falha — 428 alunos ficaram de fora.

Correção nesta tela (sem tocar na ponte nem no contrato):
- a tela valida o CPF localmente com o mesmo algoritmo da ponte e separa os
  inválidos ANTES do envio, como **pendência da fonte**: a mensagem final conta
  e a lista por matrícula (curso × matrícula) fica visível na tela para a
  secretaria corrigir na fonte oficial e reimportar;
- uma falha de lote num curso é registrada para aquele curso e o registro
  **continua nos cursos seguintes**; a mensagem final nomeia os cursos com
  falha.

Com a correção, a mesma relação registra 3.358 matrículas e deixa só as 3
pendências nomeadas. Testes de interface: 8/8 (incl. CPF inválido separado sem
bloquear os demais e falha num curso sem interromper os seguintes); tsc limpo.
