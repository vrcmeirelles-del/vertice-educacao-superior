# BI CPA — públicos e instrumentos

## Escopo
Painel analítico no módulo CPA, com consulta ao vivo por instituição, filtros de público/situação/instrumento, apresentação independente por campanha, seleção e detalhamento dos resultados, ordenação dos cursos por quantidade necessária para alcançar a meta gerencial de 80%, participantes, conclusão integral, formulários, série diária e diagnóstico dos itens divulgáveis.

## Contrato de cálculo
- Elegíveis: cadastro de campanha aprovado, com quantidade efetiva maior que zero e reconciliada com expected_count. Se ausente ou divergente, o denominador é N/D. Não se presume que convites representem o universo.
- Participantes com resposta: pessoa da elegibilidade que consumiu o formulário ou possui pelo menos um registro de progresso da avaliação docente. Não é contagem de acessos.
- Concluíram: elegibilidade consumida. Na avaliação por vínculo, significa todas as disciplinas da turma escolhida concluídas pelas regras vigentes da coleta.
- Formulários: respostas concluídas ou revisadas, com completed_at, do instrumento da campanha; várias avaliações da docência podem vir do mesmo participante. Vínculos de docente-disciplina são oferta, nunca denominador discente.
- Adesão = concluíram/elegíveis; faltantes = elegíveis − concluíram; distância individual da meta = max(0, ceil(elegíveis × 0,80) − concluíram). Não somar pessoas de instrumentos diferentes, pois suas bases se sobrepõem.
- Campanha em rascunho não é interpretada como campanha com zero adesão. Campanha cancelada não é exibida.
- Sociedade civil sem lista fechada: apresentar volume de formulários, sem taxa inventada.
- Favorabilidade e criticidade: proporção ponderada de respostas válidas às duas categorias superiores/inferiores de cada item; usar somente a saída agregada existente da RPC de resultados e itens com n≥5, sem combinar médias de escalas diferentes. Acessibilidade é o subgrupo ACI dos itens divulgáveis. Não confundir favorabilidade e adesão.
- Cursos com menos de cinco elegíveis são agrupados; se ainda menos de cinco, contagens de participação são suprimidas. Série por dia UTC de formulários (não pessoas); contagens diárias inferiores a cinco são suprimidas. Comentários abertos e identificadores pessoais não são retornados.
- A RPC nova é leitura exclusivamente agregada. A função privilegiada está em vertice_private, com validação can_read_institution, caminho master MFA do helper nativo e ACL restrita. Não concede acesso direto às tabelas de elegibilidade ou progresso. Wrapper público é SECURITY INVOKER e nega anon.

## Homologação / publicação
A proposta está em supabase/migrations_nao_aplicadas/20261217180000_cpa_bi_publicos_instrumentos.sql e não integra o histórico de produção; aplicar primeiro em ambiente isolado conforme supabase/MIGRACOES.md. Validar com usuários sintéticos:
1. Sem sessão/anon: sem acesso; institucional IES A: não consultar IES B. Master AAL1 sem vínculo: negado; master AAL2: permitido conforme helper. Service role autorizado somente no backend. Conferir ACL e advisors.
2. Elegibilidade aprovada com base coerente; ausente; divergente; campanha rascunho e cancelada. Na avaliação docente, dois alunos com três envios e zero concluintes não resultam em três respondentes nem três concluintes.
3. Agrupar turmas/cursos pequenos e confirmar somente agregados; testar ausência de respostas, NS/NA, escalas 1–5 e 1–6, amostras inferiores a cinco, cinco respostas válidas e 0% favorável real. Não exibir comentários brutos.
4. Realizar check TypeScript, suíte do pacote-base e build:static com source-overrides. Testar no ambiente de homologação com sessão institucional e tela mobile.
5. Confirmar que a aplicação da migração não altera registros de coleta, nenhum link ou campanha, e os indicadores anteriores são preservados. Registrar a versão real aplicada no histórico de migrações de produção e mover o arquivo para migrations.
6. Publicação somente após homologação e aprovação. O front-end sinaliza RPC indisponível sem inventar denominadores; não republicar antes de homologar o backend.

Testes incluídos: cpa-bi.spec.ts. Aritmética do modelo puro verificada localmente por quatro cenários sintéticos sob Node assert. A compilação integral, execução da SQL em banco isolado, RLS/MFA e QA visual dependem do ambiente completo; não foram presumidos como aprovados.
