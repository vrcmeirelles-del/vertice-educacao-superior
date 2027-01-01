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
- A formação geral segue a Portaria 339/2025 (22 itens). Para a próxima edição de Direito, confira a portaria vigente (hoje, a 154/2026).

## Regra `enade.gap` (Automação 360°)
Lê a matriz ENADE validada mais recente do curso. Um item conta como coberto quando tem ao menos uma
questão corrigida (não pendente) numa aplicação encerrada do curso. A regra alerta quando há item
sem cobertura, com prioridade P0 e frequência semanal. Sem matriz validada, ela se abstém. Migração:
`20270101120000_automacao360_enade_matriz.sql`.

## Formação Geral — portarias localizadas (01/01/2027)
- **Enade 2025, bacharelados:** Portaria Inep nº 339, de 28/05/2025 (DOU 30/05/2025, Seção 1, p. 79).
  Arquivo: `fontes/portarias/portaria-inep-339-2025-formacao-geral-bacharelado.pdf`
  (sha256 `4badd34020c49c09bba9482cf5c723b74990407bef38100bfea7d691eecc2aba`).
  - 15 questões de múltipla escolha.
  - 2 competências com 5 habilidades cada: comunicação, expressão e interação social; resolução de problemas e tomada de decisão.
  - 12 objetos de conhecimento.
- **A partir do Enade 2026:** Portaria Inep nº 154, de 14/04/2026 (DOU 16/04/2026, Seção 1, p. 90), para bacharelados e tecnólogos.
  Arquivo: `fontes/portarias/portaria-inep-154-2026-formacao-geral.pdf`
  (sha256 `2e83b15e577a5c2c77ecd48e9e8230c4d133f63368fb58db3ffaff59d8daf507`).
  - 15 questões de múltipla escolha e 4 horas de prova.
  - 2 competências, com 2 e 3 habilidades.
  - 12 objetos de conhecimento, parte deles reescrita.

### Itens da Formação Geral no modelo (Portaria 339/2025)
A área "Formação Geral" do modelo traz os 22 itens abaixo, transcritos do texto oficial. A versão de 2026
(Portaria 154/2026) não entra nesta matriz, porque vale para a edição seguinte.

Competência I, comunicação, expressão e interação social:
| Código | Título |
|---|---|
| ENADE-FG-H1.1 | Identificar diferentes expressões humanas, suas variações e significados em contextos específicos |
| ENADE-FG-H1.2 | Utilizar linguagem adequada ao público e ao contexto para comunicação de ideias e informações |
| ENADE-FG-H1.3 | Analisar diferentes linguagens e seus impactos na comunicação e na construção de significados |
| ENADE-FG-H1.4 | Avaliar diferentes argumentos de forma crítica, a fim de promover discussões fundamentadas |
| ENADE-FG-H1.5 | Propor e implementar práticas de convivência que incentivem o diálogo e o compartilhamento de saberes em diferentes contextos socioculturais |

Competência II, resolução de problemas e tomada de decisão:
| Código | Título |
|---|---|
| ENADE-FG-H2.1 | Identificar soluções para situações-problema, considerando a complexidade e as variáveis envolvidas |
| ENADE-FG-H2.2 | Classificar e selecionar informações relevantes para tomar decisões e resolver problemas |
| ENADE-FG-H2.3 | Organizar processos e recursos a fim de implementar ações para resolução de problemas |
| ENADE-FG-H2.4 | Determinar abordagens adequadas para diferentes contextos de problemas, com base na análise profunda das condições envolvidas |
| ENADE-FG-H2.5 | Criar e aplicar estratégias inovadoras para atender às necessidades emergentes, utilizando raciocínio crítico e criatividade |

Objetos de conhecimento:
| Código | Título |
|---|---|
| ENADE-FG-OC01 | Ética, democracia, cidadania e direitos humanos |
| ENADE-FG-OC02 | Estado, sociedade e trabalho |
| ENADE-FG-OC03 | Educação e desenvolvimento humano e social |
| ENADE-FG-OC04 | Meio ambiente, mudanças climáticas e desafios socioambientais |
| ENADE-FG-OC05 | Desigualdades, opressões e explorações étnico-raciais, de classe, de gênero e de sexualidade |
| ENADE-FG-OC06 | Cultura, arte e comunicação |
| ENADE-FG-OC07 | Ciência, tecnologia e inovação |
| ENADE-FG-OC08 | Processos de globalização e política internacional |
| ENADE-FG-OC09 | Cidades, habitação e qualidade de vida |
| ENADE-FG-OC10 | Territórios, sociodiversidade e diversidade cultural |
| ENADE-FG-OC11 | Acessibilidade e inclusão social |
| ENADE-FG-OC12 | Promoção da saúde e prevenção de doenças |
