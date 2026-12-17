# Banco de equivalências curriculares — proposta para homologação

Não executar a proposta SQL automaticamente. Não há dados reais ou decisões pré-homologadas.
A identidade é por IES de destino, curso, matriz, IES/curso/matriz de origem, conjunto de códigos de origem e código de destino. Normalizar códigos e ordenar/deduplicar componentes antes de cadastrar; reforçar essa invariância no banco antes da produção. A matriz informada deve ser conferida com o catálogo oficial; a FK de curso não comprova a versão curricular.
O registro é referência para triagem, nunca concessão individual automática. Evidência e fundamento devem excluir dados pessoais de alunos. A cobertura de conteúdo é opcional; política acadêmica é referência explícita, sem limiar universal.
A autorização usa a função institucional existente has_role e exige aal2; validar alcance de master/gestor e atribuição por curso antes de liberar. Não conceder acesso ao perfil aluno. Versões append-only para authenticated; administradores privilegiados não são abrangidos por essa garantia.
## Gates de aceitação em PostgreSQL isolado
- IES A não lê nem grava registros da IES B; curso de B não pode ser vinculado a A.
- Sem MFA, sem leitura ou escrita; anon sem acesso.
- Gestor com MFA cria candidata; não cria homologada como versão inicial.
- Versão 2 homologada aparece na consulta; versão 3 revogada desaparece; histórico permanece.
- UPDATE/DELETE direto por authenticated negado; ator e data não podem ser forjados por insert.
- Versão pulada, duplicada, transição inválida, horas não positivas e porcentagem fora da faixa rejeitadas.
- Duas gravações concorrentes da mesma versão: uma falha sem sobrescrever.
- Testar códigos normalizados, equivalências compostas, vínculo de matriz oficial, autorização de coordenador por curso e ausência de dados pessoais.
## Próxima integração
Tela de consulta e revisão na Central 360, API com sessão do usuário, busca exata por matriz e códigos, comparação de ementas, revisão de precedentes e prevenção de dupla utilização de componentes no processo individual. Não usar a view como deferimento de aluno.
