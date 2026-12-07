# Matrícula 360° → Vértice: acolhida automática dos alunos efetivados (07/12/2026)

## O que muda

1. **Função nova `vertice-m360-alunos`.** Lê os eventos de matrícula do Matrícula 360° com a chave de escopo exclusivo `vertice_alunos`. Os eventos são efetivada, atualizada, cancelada e removida. Para cada evento, a função:
   - cria ou atualiza o aluno em `vertice_student_registry`, no curso cujo `code` é igual ao `codigo_vertice` do curso no Matrícula 360° (sem diferenciar maiúsculas);
   - envia o e-mail de boas-vindas pela central de e-mail da Vértice, uma vez por aluno e só se o aluno não pediu descadastro. **Desligado por padrão.**
   - convida o aluno ao Fato & Ordem pelo mesmo canal de vínculo em lote que a Vértice já usa (`/api/internal/vertice/batch-link`). **Desligado por padrão.**
   - devolve o resultado ao Matrícula 360° (`acolhido`, `pendente_curso`, `erro` ou `ignorado`, mais `convite_fato_ordem`). Esse retorno não leva nenhum dado pessoal. No Matrícula 360°, `acolhido` marca a etapa 13 (Acolhimento).

2. **Painel "Alunos · Matrícula 360°"** na Área da Direção e no BI do Master, logo abaixo do de indicadores. Mostra contagens, a última leitura, as opções, as pendências com o motivo e o botão "Reprocessar pendências". O vínculo da chave é exclusivo do Master.

3. **Correção do `vertice-roster-sync`.**
   - **Curso de cada aluno.** Antes, todos os alunos iam para o primeiro curso cadastrado da instituição. Agora cada aluno vai para o curso informado pela API da IES, comparado com o código e com o nome do curso (sem acento, maiúsculas ou pontuação).
     - Se não houver correspondência única, o aluno não é vinculado e aparece como "sem curso correspondente" na mensagem da última sincronização.
     - Instituição com um único curso mantém o comportamento anterior.
   - **Acesso.** Antes, qualquer chamada com a chave pública disparava a sincronização de todas as instituições. Agora:
     - a sincronização manual de um conector exige Master ou um papel de gestão daquela instituição, com segundo fator;
     - a varredura geral só aceita a rotina com `x-cron-secret`.

## Segurança e dados

- **Chave de integração.** Fica no cofre (vault) e só é lida pela função, com a credencial de serviço. O status mostrado na tela traz apenas o prefixo da chave.
- **CPF.** Só existe em memória dentro da função. O banco da Vértice recebe o hash SHA-256, no mesmo padrão do cadastro atual e do portal do aluno. O CPF em claro só sai na chamada servidor a servidor ao Fato & Ordem, igual ao vínculo em lote que já existe.
- **`vertice_private.m360_students`.** Guarda apenas a correspondência (código do aluno no Matrícula 360° → cadastro na Vértice) e a situação, sem dado pessoal. Não é legível por sessões comuns.
- **Cadastro editado pela instituição.** Se a instituição alterar nome, e-mail ou matrícula na Vértice, o Matrícula 360° deixa de sobrescrever esses campos.
- **Aluno já cadastrado pela IES** (mesma matrícula e mesmo CPF): o cadastro é adotado, sem duplicar.
- **Matrícula de outro aluno.** Nunca é sobrescrita: o evento vira `erro`.
- **Cancelada.** Marca o cadastro como `cancelled`.
- **Removida.**
  - Sem registros acadêmicos ligados ao aluno: o cadastro é apagado.
  - Com registros acadêmicos (Atividades Complementares, Estágio e outros): o acesso é desativado e o evento volta como `erro`, pedindo análise da instituição.
- **Execução única.** Há uma reserva por instituição, renovada a cada 10 minutos. O cursor só avança depois que o resultado é devolvido ao Matrícula 360°, então uma falha no meio faz a próxima leitura repetir o trecho com segurança: as operações são idempotentes.

## Implantação (ordem)

1. **Banco da Vértice.** No SQL Editor, confira que a URL contém `qvetbbmviatxxatzzuzc`, cole `supabase/migrations/20261207120000_matricula360_alunos.sql` (28 KB, última linha `commit;`) e rode. Depois, registre a migração:
   ```sql
   insert into supabase_migrations.schema_migrations(version, name, statements, created_by)
   values ('20261207120000', 'matricula360_alunos',
           array['-- aplicada pelo SQL Editor; conteúdo em supabase/migrations/20261207120000_matricula360_alunos.sql'], 'sql-editor');
   ```
   Pré-requisito: a migração `20261203120000_matricula360_indicadores` já aplicada, porque ela cria `vertice_m360_access`.

2. **Funções.**
   - Publique `vertice-m360-alunos`.
   - Republique `vertice-roster-sync`.
   - `supabase/config.toml` passa a declarar `verify_jwt = false` para as duas, porque cada handler confere o usuário (JWT, papel e AAL2) ou o segredo da rotina.

3. **No Matrícula 360° da instituição** (gestor):
   - em **Alunos na Vértice**, preencher o código da Vértice de cada curso, igual ao `code` do curso na Vértice;
   - em **Agente comercial e integrações**, criar a chave com o escopo **"Alunos matriculados para a Vértice (dados pessoais)"**;
   - em **Alunos na Vértice**, ligar a ponte.

4. **Na Vértice (Master).** No painel "Alunos · Matrícula 360°", informe:
   - o endereço do projeto do Matrícula 360°;
   - a chave publicável;
   - a chave `vertice_alunos`.

5. **Opções (Gestor ou Master).** Ligue as boas-vindas e o convite ao Fato & Ordem quando a instituição decidir. As boas-vindas exigem a central de e-mail configurada (`VERTICE_RESEND_API_KEY` e remetente `@verticesuperior.com.br`). Sem ela, a leitura conclui com aviso e o e-mail fica para depois.

6. **Agendamento (opcional).** Leitura de hora em hora, com o mesmo segredo de rotina da Automação 360°. Rode no SQL Editor da Vértice:
   ```sql
   begin;
   select cron.unschedule(jobid) from cron.job where jobname = 'vertice-m360-alunos-hourly';
   select cron.schedule('vertice-m360-alunos-hourly', '17 * * * *', $cron$
   select net.http_post(
     url := 'https://qvetbbmviatxxatzzuzc.supabase.co/functions/v1/vertice-m360-alunos',
     headers := jsonb_build_object('Content-Type','application/json',
       'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'espelho_cron_secret')),
     body := '{}'::jsonb,
     timeout_milliseconds := 150000);
   $cron$);
   commit;
   ```
   Para reverter: `select cron.unschedule('vertice-m360-alunos-hourly');`

## Verificação

- `supabase/tests/matricula360_alunos.sql`: permissões, acolhida, idempotência, edição preservada, pendências, adoção de cadastro, matrícula alheia, cancelamento, remoção com e sem dependência, reprocessamento e cofre. Tudo é revertido no final (`rollback`). Rodado localmente em PostgreSQL com auth e vault simulados.
- `source-overrides/server/m360-alunos.test.ts` (função e distribuição por curso) e `Matricula360Alunos.ui.test.tsx` (painel): no CI "Matrícula 360° - indicadores agregados e acolhida de alunos", que também confere que as cópias das funções são idênticas às testadas.

## Pontos em aberto

- [Não verificado] **Convite ao Fato & Ordem.** O endpoint de vínculo em lote não devolve situação por aluno, então a Vértice registra `enviado` quando a chamada é aceita. `confirmado` e `recusado` dependem de o Fato & Ordem expor essa informação. Este repositório não altera o Fato & Ordem.
- [Inferência] **Link das boas-vindas.** Aponta para o portal do aluno em `/ac-aluno`, ajustável por `STUDENT_PORTAL_URL`. Confirme se é a porta de entrada desejada.
- [Inferência] **E-mail do aluno.** `vertice_student_registry.email` está documentado como "e-mail institucional validado", mas o Matrícula 360° envia o e-mail pessoal do aluno. Quando a instituição trocar pelo institucional na Vértice, a troca é preservada.
- [Não verificado] **Agendamento antigo do roster-sync.** Não há agendamento do `vertice-roster-sync` no repositório. Se existir algum fora dele que chame a função sem `x-cron-secret`, ele passa a receber 403 e precisa enviar o segredo.
- **WhatsApp.** A Vértice terá número próprio, ainda não contratado (custo exige autorização). Por isso as boas-vindas saem só por e-mail.
