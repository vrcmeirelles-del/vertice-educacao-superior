# Curadoria inicial — UNITOP Direito

Importação condicionada à homologação técnica e institucional. Não incluir documentos pessoais no Git.
1. Inventariar pareceres finais assinados ou decisão formal da Secretaria, inclusive anexos do correio institucional e repositório oficial.
2. Excluir minutas, solicitações, componentes cursando/reprovados, decisões revogadas e registros sem comprovação.
3. Extrair exclusivamente IES/curso/matriz de origem, códigos e nomes de componentes, carga horária, curso/matriz/código de destino, fundamento e referência documental opaca. Não extrair nome, CPF, matrícula, nota individual ou e-mail.
4. Conferir códigos com catálogo oficial e aplicar norma vigente na data da decisão. Não deduzir equivalência a partir de nomes semelhantes.
5. Agrupar códigos compostos em ordem canônica e deduplicar por identidade e versão. Conflitos vão para revisão, não para homologação automática.
6. Importar em staging como candidatas; coordenação valida a aplicabilidade geral do precedente, pois deferimento individual não equivale a regra geral.
7. Após aprovação da migração e dos controles de acesso, registrar a versão homologada com ator, data, evidência e política; conferir totais e rollback operacional.
## Checklist de aceite
- Zero identificadores de alunos no payload e no Git.
- Todos os precedentes possuem documento final verificável e códigos/matrizes confirmados.
- Nenhuma equivalência é aplicada automaticamente a aluno.
- Reconciliação: total examinado = aceito + descartado + pendente; duplicidades contabilizadas separadamente.
- Segregação entre IES e cursos, MFA, revogação e histórico testados.
