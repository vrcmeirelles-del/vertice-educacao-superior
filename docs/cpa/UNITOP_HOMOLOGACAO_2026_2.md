# Homologação da CPA UNITOP 2026/2

Rota exclusiva: `/cpa-avaliacao?instituicao=unitop&modo=homologacao`. O filtro `publico` aceita alunos, docentes, sociedade-civil, administrativo. O filtro `instrumento` aceita um dos sete UUIDs da campanha, sempre dentro do público selecionado.

O código compartilhado de homologação é de alta entropia, armazenado no repositório somente como SHA-256, com expiração em 01/02/2027 00h de Palmas. Não é uma credencial de autenticação no portal Vértice nem concede qualquer papel institucional. Para revogar, substitua o digest no handler e publique a Edge Function. Não coloque o código em URLs, logs, commits ou tickets.

O endpoint `cpa_review` valida código, prazo e rate limit antes de ler; consulta exclusivamente a UNITOP e os sete UUIDs permitidos. Retorna perguntas, escala, título e situação, inclusive rascunhos, sem elegibilidades, identidades, respostas ou resultados. O componente não chama RPC de participação nem qualquer endpoint de envio: simulações ficam apenas em memória. Avaliação da docência usa turma e professor fictícios; e-mail demonstrativo não é transmitido.

Validação: teste com mock do handler verificou código inválido rejeitado antes da leitura, sete instrumentos com código válido, duas consultas exclusivamente de leitura e projeção de campos. Antes da divulgação, conferir deploy, acesso válido e inválido e simulação no navegador. Não substituir o fluxo de respostas reais.
