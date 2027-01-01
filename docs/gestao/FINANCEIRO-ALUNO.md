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

## Próximos blocos (propostos)
1. **Sapiens e Automação 360°:** regra de risco "inadimplência acima de 60 dias" cruzada com frequência e notas, em modo sombra.
2. **Área do Estudante:** o estudante vê o próprio extrato.
3. **Demais áreas da Vértice Gestão:** secretaria, comercial (Matrícula 360) e regulação, no mesmo padrão de lançamento nativo.

## Verificação
- SQL em PGlite: `scripts/tests/automacao360-sql/financeiro-aluno.test.mjs`, com 4 cenários (acesso, limites, carnê, baixas e indicadores).
- Portal: `lib/gestao-financeiro.spec.ts` e `components/area/GestaoFinanceiro.ui.test.tsx`.
