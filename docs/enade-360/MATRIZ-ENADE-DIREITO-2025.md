# Matriz ENADE Direito 2025 — Portaria Inep nº 347/2025

Fonte oficial: Portaria Inep nº 347, de 28 de maio de 2025, publicada no DOU de 30/05/2025, edição 101,
Seção 1, p. 83. Dispõe sobre as diretrizes de prova do componente específico da área de Direito no
Enade 2025. Arquivo: `fontes/portarias/portaria-inep-347-2025-direito.pdf`
(sha256 `da4ef6eed5550ad071f3fc159606c66941c2ba59d866aee9e661c55554c157fe`).

## Estrutura da prova (arts. 1º a 3º)
- Formação Geral: 15 questões de múltipla escolha. As diretrizes ficam em portaria própria.
- Componente Específico de Direito: 30 questões de múltipla escolha e 1 discursiva. Os subsídios são
  as DCNs do curso e as normas associadas à legislação profissional.
- A portaria não distribui questões nem pesos por objeto de conhecimento.

## Itens da matriz (código e título iguais em todo o portal)
A chave da competência é `cmp:` + código + `|` + título, em minúsculas. Para a cobertura contar, o
item entra na Construção Curricular com este código e este título, é vinculado às disciplinas e é
importado nos cadernos de prova. O modelo está em
`source-overrides/client/src/lib/avalia360/enade-direito-2025.ts`.

### Habilidades (art. 5º)
Competência I, análise jurídica e argumentação:
| Código | Título |
|---|---|
| ENADE-DIR-H1.1 | Identificar o fenômeno jurídico e os efeitos de sua aplicação, considerando os aspectos contextuais e as implicações legais |
| ENADE-DIR-H1.2 | Classificar situações jurídicas de acordo com as normas e princípios aplicáveis, distinguindo suas características fundamentais e respectivas consequências legais |
| ENADE-DIR-H1.3 | Desenvolver argumentações jurídicas coerentes, com base em raciocínios lógicos e análise crítica das normas, doutrina e jurisprudência pertinentes |
| ENADE-DIR-H1.4 | Analisar e interpretar textos jurídicos, normativos e decisões judiciais, empregando instrumentos de metodologia jurídica e técnicas de pesquisas adequadas para extrair informações essenciais e compreender o alcance das normas |
| ENADE-DIR-H1.5 | Avaliar as implicações de diferentes interpretações legais, considerando as consequências para os indivíduos, a sociedade e a ordem jurídica |

Competência II, aplicação do direito, solução de controvérsias e inovação tecnológica:
| Código | Título |
|---|---|
| ENADE-DIR-H2.1 | Definir os fenômenos políticos, sociais e econômicos, analisando-os de forma interdisciplinar, para embasar a criação, interpretação e aplicação das normas jurídicas |
| ENADE-DIR-H2.2 | Classificar os diferentes tipos de processos, atos e procedimentos jurídicos conforme a instância em que se inserem, com base nos princípios e normas pertinentes |
| ENADE-DIR-H2.3 | Organizar estratégias jurídicas para a atuação técnico-jurídica eficaz, utilizando os procedimentos e instrumentos legais de forma sistemática e clara |
| ENADE-DIR-H2.4 | Aplicar, de forma inovadora, métodos adequados de solução de controvérsias |
| ENADE-DIR-H2.5 | Analisar os impactos das tecnologias no direito e as transformações causadas por inovações tecnológicas nos processos jurídicos nas relações sociais |

### Objetos de conhecimento (art. 6º)
| Código | Título |
|---|---|
| ENADE-DIR-OC01 | Antropologia e sociologia jurídicas |
| ENADE-DIR-OC02 | Psicologia jurídica |
| ENADE-DIR-OC03 | Filosofia do direito e ética |
| ENADE-DIR-OC04 | História do direito |
| ENADE-DIR-OC05 | Teoria geral do direito |
| ENADE-DIR-OC06 | Teoria do estado e ciência política |
| ENADE-DIR-OC07 | Direito constitucional |
| ENADE-DIR-OC08 | Direito ambiental |
| ENADE-DIR-OC09 | Direito administrativo |
| ENADE-DIR-OC10 | Direito tributário |
| ENADE-DIR-OC11 | Direito penal |
| ENADE-DIR-OC12 | Direito civil |
| ENADE-DIR-OC13 | Direito econômico e economia política |
| ENADE-DIR-OC14 | Direito empresarial |
| ENADE-DIR-OC15 | Direito do consumidor |
| ENADE-DIR-OC16 | Direito do trabalho |
| ENADE-DIR-OC17 | Direito internacional |
| ENADE-DIR-OC18 | Direitos humanos |
| ENADE-DIR-OC19 | Direito processual e formas consensuais de solução de conflitos |
| ENADE-DIR-OC20 | Direito previdenciário |

O perfil do concluinte (art. 4º) não entra como item da matriz, porque descreve características e não
é avaliado em separado: humanista e axiológico, com sólida formação geral; reflexivo e crítico;
propositivo; ético; autônomo e dinâmico na própria aprendizagem.

## Decisões que ficam com o colegiado
- Os pesos: o modelo usa formação geral 25% e componente específico 75%. Essa divisão não consta
  desta portaria e deve ser conferida antes de validar.
- A validação da matriz, por pessoa diferente de quem a cadastrou.
- A formação geral entra sem itens até que sua portaria seja transcrita.

## Regra `enade.gap` (Automação 360°)
Lê a matriz ENADE validada mais recente do curso. Um item conta como coberto quando tem ao menos uma
questão corrigida (não pendente) numa aplicação encerrada do curso. A regra alerta quando há item
sem cobertura, com prioridade P0 e frequência semanal. Sem matriz validada, ela se abstém. Migração:
`20270101120000_automacao360_enade_matriz.sql`.
