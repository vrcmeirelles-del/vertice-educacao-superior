# Matrícula 360° → Vértice: indicadores agregados de captação

Versão 1.0 · 03/12/2026

## O que é

A Vértice mostra, na **Área da Direção** e no **BI do Master** (página de captação), os números de captação que o Matrícula 360° calcula para a instituição. Os números vêm por coorte e por curso:

- leads, inscritos, matrículas comerciais e ingressantes;
- meta e atingimento da meta;
- conversão (ingressantes ÷ leads);
- investimento, custo por lead e custo por matrícula (institucionais, sem rateio por curso);
- NPS.

**Nenhum dado pessoal** atravessa a integração. Não passam nomes, e-mails, telefones, documentos, identificadores de pessoa ou de oportunidade, nem texto livre. O NPS fica N/D abaixo de 5 respostas no recorte.

Os sistemas continuam separados: banco, login e hospedagem próprios. A ligação é uma chave de leitura, que a instituição revoga quando quiser.

## Como funciona

1. O gestor da instituição cria, no Matrícula 360°, uma chave de integração com o escopo **Indicadores para a Vértice**. Essa chave não aceita outro escopo e só lê números.
2. O Master da Vértice vincula a instituição a essa chave. A chave vai para o **cofre do Supabase** (vault) da Vértice e não volta a ser exibida.
3. Ao clicar em "Atualizar agora", a função de servidor `vertice-m360-indicadores` confere a sessão, o segundo fator e o papel (Gestor da instituição ou Master), lê a chave do cofre e chama `rpc_api_indicadores` no Matrícula 360°.
4. A função confere a resposta campo a campo, descarta tudo que não está no contrato `m360.indicadores.v1` e grava um instantâneo. A Vértice guarda os 60 mais recentes por instituição.
5. Uma leitura por minuto por instituição. Dentro desse intervalo, a função devolve o último instantâneo.

| Peça | Onde |
|---|---|
| Migração do Matrícula 360° | `matricula360/supabase/migrations/20261203000043_indicadores_vertice.sql` (repositório somos-fato) |
| Migração da Vértice | `supabase/migrations/20261203120000_matricula360_indicadores.sql` |
| Testes SQL da Vértice (com rollback) | `supabase/tests/matricula360_indicadores.sql` |
| Função de servidor | `supabase/functions/vertice-m360-indicadores/` (handler idêntico a `source-overrides/shared/m360/handler.ts`) |
| Painel | `source-overrides/client/src/components/area/Matricula360Indicadores.tsx` |

## Quem vê e quem faz

| Ação | Quem |
|---|---|
| Criar e revogar a chave | Gestor da instituição, no Matrícula 360° |
| Vincular, trocar a chave, desvincular | Master da Vértice, com segundo fator |
| Ver os números e atualizar | Gestor da instituição e Master, com segundo fator |
| Ler a chave | Só a função de servidor (service role) |

Equipe e leitores não veem o painel.

## Implantação (passo a passo)

1. **Matrícula 360°.** Aplicar `APLICAR-043-NO-SQL-EDITOR.sql` no SQL Editor do projeto do Matrícula 360°.
2. **Vértice, banco.** No SQL Editor do projeto da Vértice, aplicar `supabase/migrations/20261203120000_matricula360_indicadores.sql`.
   - Registrar a versão, conforme `supabase/MIGRACOES.md`.
   - Opcional: rodar `supabase/tests/matricula360_indicadores.sql`. Ele termina em `rollback`, sem deixar rastro, e a última linha do resultado deve dizer "todos os testes passaram".
3. **Vértice, função.** Publicar `vertice-m360-indicadores` com `verify_jwt = true` (já está no `supabase/config.toml`).
   - A função usa só as variáveis que o Supabase já injeta: `SUPABASE_URL`, `SUPABASE_ANON_KEY` e a service role.
   - Não há segredo novo para cadastrar.
4. **Chave.** O gestor cria a chave no Matrícula 360°: Governança → Agente comercial e integrações → Chaves de integração → "Indicadores para a Vértice".
5. **Vínculo.** O Master abre a instituição na Vértice → Área da Direção → "Vínculo com o Matrícula 360° (Master)" e informa:
   - o endereço do projeto (`https://<projeto>.supabase.co`);
   - a chave **publicável** (`sb_publishable_…`), nunca a secreta;
   - a chave de integração (`m360_…`).
6. **Leitura.** Clicar em "Atualizar agora".

## Riscos e limites

- [Não verificado] O compartilhamento de números agregados entre a instituição e a Vértice deve constar do contrato entre as duas.
- Números por curso com poucas oportunidades podem permitir inferências em turmas muito pequenas. Hoje só o NPS é suprimido abaixo de 5. Se a instituição pedir, dá para estender a supressão às contagens.
- Custos não são rateados por curso. O custo por matrícula usa os ingressantes atribuídos a campanha.
- Para cortar a integração na hora, a instituição revoga a chave no Matrícula 360°. O painel passa a mostrar "chave recusada".

## Prazo de atendimento da captação (Automação 360°) — 01/01/2027

Decisão do responsável: o Matrícula 360° é o CRM da Vértice, com prazo de primeiro atendimento de **2 dias úteis**.

- **No Matrícula 360°** (migração 49, `supabase/APLICAR-049-NO-SQL-EDITOR.sql`), `rpc_api_indicadores` passa a devolver o bloco `atendimento`. Ele traz a política versionada (`captacao-sla-v1-2du`) e, por curso, só contagens, com o código do curso na Vértice (`codigo_vertice`).
  - Dias úteis: segunda a sexta, fuso America/Sao_Paulo. Feriados não são descontados.
  - Conta como atendimento: contato de saída da equipe (ligação, WhatsApp, e-mail, visita, reunião) ou tarefa de primeiro contato concluída.
- **Na Vértice**, a função `vertice-m360-indicadores` filtra o bloco campo a campo.
  - Além do botão, ela roda todo dia às 05h13 (Brasília), pela rotina `vertice-m360-indicadores-daily`, com o segredo de rotina conferido no banco.
  - A fonte estratégica da Automação 360° lê o último instantâneo:
    - `capture.stale`: leads ainda em "novo", sem atendimento e com prazo vencido;
    - `capture.sla`: prazos vencidos nos últimos 30 dias sem atendimento no prazo.
  - Instituição sem vínculo não gera entrada. Instituição vinculada sem dado, ou curso sem código correspondente, gera pendência na execução, sem alerta e sem zero.
- **Para ligar:**
  1. Aplicar a migração 49 no Matrícula 360°.
  2. Preencher o código da Vértice nos cursos do Matrícula 360°.
  3. O Master vincula a instituição (chave de indicadores).
  4. A gestão aprova uma configuração da Automação 360° com as duas regras (duas pessoas, com segundo fator).
