# Migrações do Supabase — regra de operação

Desde a reconciliação de 2026-11-21, `supabase/migrations/` espelha exatamente
`supabase_migrations.schema_migrations` do projeto de produção: 275 versões, sem sobras de nenhum lado.

## Ao criar uma migração
1. Nomeie o arquivo `AAAAMMDDHHMMSS_nome.sql` (versão única).
2. Aplique por um destes caminhos e **registre com a versão do nome do arquivo**:
   - integração do Supabase (`apply_migration`) — atenção: ela grava a hora da aplicação como versão.
     Se isso acontecer, renomeie o arquivo para a versão gravada **ou** ajuste o registro;
   - SQL Editor — depois, insira em `supabase_migrations.schema_migrations` (version, name, statements, created_by).
3. Confira a paridade (mesma contagem e mesmo hash):
   ```sql
   select count(*), md5(string_agg(version, ',' order by version)) from supabase_migrations.schema_migrations;
   ```
   ```bash
   ls supabase/migrations | grep -E '^[0-9]+_.*\.sql$' | cut -d_ -f1 | LC_ALL=C sort | paste -sd, | tr -d '\n' | md5sum
   ```

## O que a reconciliação fez
- 102 arquivos renomeados para a versão registrada em produção (referências em testes e documentos atualizadas).
- 30 arquivos aplicados mas sem registro: conferidos objeto a objeto em produção e registrados com a versão do arquivo
  (`created_by = 'registro-manual'`, `statements` aponta para o arquivo e o sha256).
- 103 registros de produção sem arquivo: criado arquivo de referência (`select 1;`) com a mesma versão e nome.
  O SQL que foi aplicado está em `schema_migrations.statements`.
- 3 arquivos nunca aplicados foram para `supabase/migrations_nao_aplicadas/` (ver o README de lá).
- `novo_instrumento.sql` (sem versão) permanece; a CLI ignora arquivos fora do padrão. Seu conteúdo existe em produção.

## Limite
A pasta registra o histórico; ela **não** reconstrói o banco do zero (`supabase db reset`): os arquivos de referência não
contêm o SQL original, e várias migrações antigas foram aplicadas em partes com outros nomes.


## CPA — 16/12/2026
- `20261216221903_cpa_escalas_e_resultados_agregados.sql`: aplicada pela integração após teste em banco sintético.
- `20261216221911_cpa_acesso_discente_matricula_curso.sql`: aplicada pela integração após teste de elegibilidade, Vault, ACL, agregação, importação e participação. Versões e objetos confirmados em produção; os dois arquivos foram movidos da pasta de pendências sem alteração de conteúdo.

## CPA — 18/12/2026
- `20261218133705_cpa_unitop_declaracao_ac.sql`: DDL aplicada com aprovação explícita e registrada pela integração Supabase. Conferência pós-migração: duas tabelas com RLS, oito funções, nenhuma exposta a anon, uma função de listagem concedida a authenticated (escopo curso + MFA). Base nominal ainda vazia; concessão desabilitada. SQL idêntico ao homologado na PR #356.

- `20261218135401_cpa_unitop_ac_escopo_historia_pendente.sql`: migração complementar registrada em produção. Permite curso nulo exclusivamente para o rótulo HISTÓRIA - SEMIPRESENCIAL enquanto não houver identificação inequívoca do curso canônico; não atribui acesso nominal a coordenação. Importação confirmada: 3.365 estudantes, 3.357 mapeados e 8 pendentes de vínculo; readiness true.

## Estudante — 02/01/2027
- `20270102120000_estudante_sessoes_somente_servico.sql`: baixada pelo banco do commit 11c13f5 com sha256 conferido, aplicada e registrada pela versão do arquivo após ensaio desfeito. Sessões e códigos de acesso do estudante passam a ser acessados só por `service_role` e pelas funções `SECURITY DEFINER`.

## Atividades Complementares — 02/01/2027
- `20270102140000_ac_decisao_servidor.sql`: baixada pelo banco do commit 286230d com sha256 conferido (f2a74c0f787dd3dfce63c4e199c99f38629dada7fd56e869a1742b136ba7f766), aplicada e registrada pela versão do arquivo após ensaio desfeito. Decisão e lançamento de Atividades Complementares só pela função `vertice_ac_decide`; corrige a auditoria do livro de lançamentos.

## Governança e Resultado por Curso — 02/01/2027
- `20270102150000_governanca_exclusao_vinculos_resultado_curso.sql`: aplicada com autorização expressa após ensaio desfeito em produção e registrada pela versão do arquivo (`autorizado-20270102`). O sha256 do registro (99dd74e8…3dca) é o do arquivo antes da mudança da linha de situação no cabeçalho, feita depois da aplicação; o SQL é o mesmo. Conferência: exclusão nas cinco tabelas da Governança só por gestor ou Master; vínculos apontando para `governance_deliberations`; `vertice_course_results` com RLS, sem acesso de `anon` e sem exclusão por `authenticated`.

## CPA — 02/01/2027
- `20270102160000_cpa_integridade.sql`: baixada pelo banco do commit 7a0bbb1 com sha256 conferido (27b7be82051e545a06cb09f2ca103a8c7664979e58d8d5814526b01270f19696), aplicada e registrada pela versão do arquivo após ensaio desfeito. Respostas e itens respondidos imutáveis pela API; questões de instrumento respondido travadas; instrumentos, questões e campanhas gravados por gestor e equipe.

## Armazenamento — 02/01/2027
- `migrations_nao_aplicadas/20270102170000_documentos_armazenamento.sql`: candidata, **não aplicada**. Aplicar só com autorização expressa, após ensaio desfeito em produção; ao aplicar, mover para `migrations/` e registrar pela versão do arquivo.
