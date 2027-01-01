# Vértice Gestão · Financeiro do aluno

Primeiro bloco da Vértice Gestão. A IES lança seus dados financeiros direto na Vértice, sem precisar importar planilhas. O Sapiens passa a ler essa base nos próximos blocos.

- **Migração:** `supabase/migrations/20270101180000_gestao_financeiro_aluno.sql`. Aplicada em produção em 01/01/2027, com autorização do responsável.
- **Regras:** `fin-aluno-v1`, deterministas, sem IA.

## O que a IES faz na tela
| Seção | O que faz | Quem pode |
|---|---|---|
| Visão geral | Mostra: emitido, recebido, vencido, inadimplência, faixas de atraso, valores por curso e por mês, e os maiores valores vencidos | Gestão, operador e consulta |
| Estudantes e baixas | Extrato com o valor devido hoje. Registra baixa (pix, boleto, cartão…) e cobrança avulsa | Gestão e operador. Consulta só lê |
| Planos | Define mensalidade, parcelas, primeiro vencimento, multa, juros e desconto de pontualidade | Gestão |
| Emitir carnê | Simula a emissão antes de gravar. Cobre os estudantes ativos do curso | Gestão e operador |
| Bolsas e descontos | ProUni, FIES (parte financiada), bolsa institucional, convênio, mérito, família | Gestão |
| Equipe financeira | Autoriza pessoas da instituição como operador ou consulta | Gestão |

## Regras (iguais no banco e na tela)
- **Carnê:**
  - Uma parcela por mês a partir do primeiro vencimento. Em mês mais curto, a parcela vence no último dia.
  - As bolsas do período se somam, com teto de 100%.
  - O desconto de pontualidade incide sobre o valor já com bolsa.
  - Emitir de novo não duplica parcelas.
- **Valor devido numa data D:**
  - Até o vencimento: líquido menos o desconto de pontualidade.
  - Depois do vencimento: líquido + multa% + juros% ao mês × dias de atraso ÷ 30 (juros simples, proporcionais aos dias).
- **Limites de encargos:**
  - Multa de até 2% (CDC, art. 52, § 1º).
  - Juros de 0% a 1% ao mês, conforme o contrato da IES. A Vértice não presume taxa.
- **Baixa:**
  - Quita o título quando o total pago cobre o valor devido na data do pagamento.
  - Pagamento parcial mantém o título em aberto.
  - Data futura é recusada.
- **Estorno e cancelamento:**
  - Só a gestão faz, com justificativa de 10 a 500 caracteres.
  - Título com baixa ativa não pode ser cancelado.
- **Inadimplência:** valor líquido vencido e não pago ÷ valor líquido com vencimento até a data de referência.
  - Multa e juros ficam fora dos totais; aparecem no extrato de cada estudante.
  - Sem lançamentos, a tela mostra "Sem lançamentos financeiros". Nunca mostra zero no lugar de dado ausente.
- **Plano com carnê emitido:** só o nome e a situação podem mudar. Valores já lançados não são reescritos.

## Segurança
- **Tabelas:** ficam em `vertice_finance` com RLS ativo e sem acesso direto. Tudo passa pelas funções `vertice_gestao_fin_*`.
- **Quem acessa:**
  - Master e Gestor têm acesso completo.
  - Demais pessoas só acessam com função dada pela gestão (`vertice_finance.staff`).
  - Cargo (inclusive os novos "financeiro" e "comercial") é só identificação e não dá acesso.
- **MFA:** segue a regra de cada instituição (`aal_efetivo`).
- **Trilha:** toda ação fica em `vertice_finance.ledger_audit`.
- **Outras instituições:** o acesso a dados de outra instituição é recusado.

## Catálogo
O módulo `GEST_FINANCEIRO_ALUNO` entra no pacote `gestao360`, aba `financeiro-aluno`. Em instituições com módulos contratados, ele precisa ser ativado em Gerenciar Módulos.

## Bloco 2 · sinal de risco no Sapiens e na Automação 360° (migração 20270101200000)
- **Cruzamento acadêmico (`fin-aluno-cruzamento-v1`):** estudante com mais de 60 dias vencidos (principal pendente).
  - Entra como risco se o histórico importado mostra RN (reprovado por nota) ou RF (reprovado por falta) no semestre mais recente.
  - Vínculo pela matrícula, na mesma instituição. Sem histórico, aparece como "sem histórico" e não conta como risco.
  - Reprovação antiga, com o último semestre aprovado, não conta.
- **Financeiro (visão geral):** bloco "Cruzamento com o acadêmico" com os totais.
  - A marca "Reprovação recente" na lista de maiores vencidos aparece só para a gestão (Master e Gestor).
  - O operador e a consulta veem só o agregado.
- **Sapiens (aba "Risco financeiro", Master e Gestor):** só agregados por curso, sem nomes.
  - Mostra inadimplência, estudantes com mais de 60 dias e quantos deles têm reprovação recente.
  - Faixas: crítico = acima de 10% e reprovação recente; atenção = um dos dois; estável = nenhum; sem dado = sem valor com vencimento.
- **Automação 360°:** a fonte estratégica passa a alimentar duas regras que já estavam no catálogo sem fonte.
  - `finance.overdue` (diária): títulos com mais de 60 dias de atraso.
  - `finance.arrears` (semanal): inadimplência acima de 10%, em pontos-base e centavos BRL.
  - Cada entrada aponta a regra exata (`ruleId`, motor `2027.01-strategic.2`).
  - Sem títulos vencidos no escopo, não há entrada: dado ausente não vira zero.
  - As regras ficam desligadas até a IES configurar e aprovar. O padrão é modo sombra, e todo alerta exige revisão humana.
- **Reversão:** reaplicar a fonte de 20270101100000 e a visão geral de 20270101180000, remover as duas funções novas e voltar as regras para "pendente".

## Bloco 3 · extrato na Área do Estudante (migração 20270101210000)
- **Leitura:** `public.vertice_student_portal_finance`, só service_role.
  - A função de borda `vertice-student-portal` chama depois de validar a sessão acadêmica do aluno.
  - O aluno nunca acessa as tabelas.
- **O aluno vê:**
  - títulos ativos, com valor, bolsa ou desconto, líquido, pago e situação;
  - valor de hoje com multa e juros, pela mesma regra da gestão;
  - pagamentos válidos (data, valor e forma);
  - regras do plano (multa, juros ao mês, pontualidade).
- **O aluno não vê:**
  - títulos cancelados e pagamentos estornados, nem os motivos;
  - referência interna do pagamento e quem lançou;
  - dados de outros alunos e qualquer sinal de risco ou cruzamento acadêmico.
- **Tela:** a aba "Meu financeiro" e o resumo no Início só aparecem quando há mensalidade lançada na Vértice.
  - Sem lançamento, nada aparece: a IES que usa outro sistema oficial não confunde o aluno com um extrato vazio.
- **Regra:** `fin-aluno-extrato-v1`.

## Próximos blocos (propostos)
1. **Demais áreas da Vértice Gestão:** secretaria, comercial (Matrícula 360) e regulação, no mesmo padrão de lançamento nativo.
2. **Frequência em curso:** quando houver importação de frequência do semestre corrente, o cruzamento pode incluir faltas parciais. Hoje a tabela de frequência está vazia.

## Verificação
- SQL em PGlite: `scripts/tests/automacao360-sql/financeiro-aluno.test.mjs`, com 4 cenários (acesso, limites, carnê, baixas e indicadores).
- Portal: `lib/gestao-financeiro.spec.ts` e `components/area/GestaoFinanceiro.ui.test.tsx`.
- Bloco 3: `scripts/tests/automacao360-sql/estudante-extrato.test.mjs`, `lib/student-hub.spec.ts` e `components/area/StudentHubPortal.ui.test.tsx`.
- Bloco 2: `scripts/tests/automacao360-sql/financeiro-sapiens.test.mjs` (cruzamento, Sapiens, fonte da Automação), `scripts/tests/automacao360/strategic.test.mjs` (`ruleId`) e `components/area/SapiensFinanceRisk.ui.test.tsx`.
