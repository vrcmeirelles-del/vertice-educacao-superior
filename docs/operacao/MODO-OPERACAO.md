# Modo de operação e sistema de origem

Estado em 01/01/2027: em produção. Migração `20270101160000_modo_operacao_instituicao.sql` aplicada (sha256 7f90bb02…eab35) e registrada; as 6 instituições seguem em `apoio`, sem decisão registrada.

## Decisão de produto
- A Vértice é vendida como **sistema oficial** ou como **apoio** ao sistema acadêmico da IES. A IES escolhe.
- **Sistema de origem** é o sistema acadêmico oficial da IES quando a Vértice opera como apoio: `eorbit` ou `outro`, com nome livre.
- **Sapiens** é o módulo interno de inteligência da Vértice: diagnósticos, intervenções, metas e sinais, com ponte com o Fato & Ordem. Ele cruza os dados nos dois modos e **não** é sistema de origem.

## Regras
- Sem decisão registrada, a instituição fica em `apoio` (o comportamento de hoje) e o sistema de origem fica "não informado". Nada é inferido.
- Só o Master, com MFA, registra a decisão, e sempre com justificativa de 10 a 500 caracteres.
- Cada mudança grava, em `vertice_private.institution_operating_mode_history`, o modo e o sistema anteriores. O histórico não é apagado.
- Modo apoio exige sistema de origem. Modo oficial dispensa.
- A tela mostra a evidência observada no banco: vínculo com o e-ORBIT e históricos importados. Ela só sugere conferir; quem decide é o Master.
- `vertice_private.institution_is_official(id)` serve para as próximas etapas: liberar, só no modo oficial, as telas de lançamento (diário, notas, frequência e secretaria) e recusá-las no servidor no modo apoio.
- As colunas novas de `vertice_institutions` não recebem permissão de escrita direta. A única via de alteração é a função `vertice_institution_operating_mode_set`.

## Onde fica
Master › Visão geral › "Modo de operação das instituições".

## Próximos blocos (propostos, não iniciados)
1. **Vértice Gestão:** cada área alimenta a base no seu próprio fluxo.
   - Professores: diário, notas e frequência, só no modo oficial.
   - Secretaria: matrícula, documentos e requerimentos.
   - Comercial: a captação, já no Matrícula 360°.
   - Financeiro: títulos e inadimplência, importados ou próprios.
   - Regulação: evidências e prazos.
   - Tudo em tabelas por instituição, com RLS, sem duplicar o que já existe.
2. **Sapiens como painel da gestão:** cruzar as fontes por regra determinística e versionada, sem IA, com origem e data de cada número visíveis.
