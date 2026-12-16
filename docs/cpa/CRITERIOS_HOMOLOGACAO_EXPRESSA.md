# CPA expressa — critérios para homologação
## Escopo
- Editor: manter a escala 1–5 para os instrumentos existentes; disponibilizar a escala de concordância 1–6 com NS e NA.
- Resultado: calcular as duas categorias superiores da escala efetiva, sem misturar médias brutas com escalas diferentes.
- Preservar instrumentos publicados e histórico. Não ativar campanhas reais antes da homologação.
- A migração preliminar de resultados está em `supabase/migrations_nao_aplicadas/`, de acordo com MIGRACOES.md. Não foi executada.

## Casos sintéticos obrigatórios
| Caso | Resultado esperado |
|---|---|
| Likert 1–6; válidas 1,2,3,4,5,6,6; NS e NA | n=7; média 3,86; favorabilidade 42,9%; criticidade 28,6%; intermediária 28,6%; 1 NS e 1 NA |
| Likert 1–5; válidas 1,2,3,4,5 | n=5; média 3; favorabilidade 40%; criticidade 40%; intermediária 20% |
| Quatro respostas válidas e dois NA | suprimir o indicador; NA não aumenta n válido |
| Cinco válidas e respostas inválidas fora da escala | computar as cinco válidas; nunca usar respostas fora da faixa |
| Campanha sem respostas válidas | média e favorabilidade não disponíveis, jamais 0 como substituto |
| Escalas heterogêneas | não combinar médias brutas |
| Perfil autorizado na IES A | consulta de indicadores de A, sem acesso a B |
| Usuário sem vínculo e acesso anônimo | não retornar indicadores reservados |
| Comentário com identificador | não retornar comentário bruto no BI |
| Link aberto, fechado, fora da janela | coleta somente dentro da janela e com instrumento publicado |
| Falha entre resposta e itens | transação integral, sem resposta parcial concluída |
| Repetição de envio, reconexão e duplo clique | idempotência e regra de elegibilidade preservadas |

## Bloqueios ainda pendentes para abrir a coleta
- Homologar um fluxo atômico de envio (resposta e itens) e separação entre controle de participação e conteúdo.
- Definir elegibilidade e deduplicação compatíveis com o modo escolhido de acesso; não tratar link aberto como comprovação de identidade ou participação única.
- Implementar segmentação mínima e proteção de pequenos grupos; para avaliação docente, vincular a oferta disciplina/docente/turma sem identificar o estudante.
- Confirmar visualização móvel e calendário institucional. Não usar somente uma rodada expressa em decisões individuais.
- Testar o relatório parcial/integral e estabelecer tratamento restrito dos comentários abertos.
- Aplicar a migração somente após homologação autorizada; conferir paridade com o histórico e deploy da interface, conforme instruções do repositório.

A versão expressa não substitui metodologicamente a versão integral. Manter resultados identificados separadamente e comparar longitudinalmente apenas itens comuns com mesma redação, escala e população.
