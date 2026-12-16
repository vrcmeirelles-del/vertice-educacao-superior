# CPA — acesso discente com matrícula e curso (UNITOP 2026/2)

**Estado em 16/12/2026:** migrações aplicadas, PR #337 mesclada. Campanhas Curso e Instituição (3.365) e EaD/Semipresencial (713) ativas até 29/12/2026, 23h59 em Palmas. Avaliação da docência criada em rascunho, aguardando definição de abordagem individual ou coletiva.
A fonte escolhida é o arquivo institucional UNITOP_Alunos_Matriculados_2026-2.xlsx
fornecido em 16/12/2026. A conferência local encontrou 3.365 matrículas distintas,
50 rótulos de cursos, nenhum par duplicado ou campo obrigatório vazio; todas as
matrículas são texto de oito caracteres. A planilha contém nome, que é ignorado.
Não se usa CPF, nome, email ou cadastro pessoal para validação da CPA. Não se
altera o cadastro acadêmico global. A lista integral passou no teste seco do
importador com segredo e campanha efêmeros, sem gravação no banco.

## Operação (somente operador institucional autorizado)

1. Confirmar fonte oficial, semestre, situação matriculado e total por público.
   Não enviar a lista de matrículas ao GitHub, chats ou logs.
2. Criar campanha em rascunho para cada instrumento discente publicado. Na
   campanha geral, usar os 3.365 registros. A planilha indica modalidade nos
   rótulos EaD/semipresenciais; recortar lista para esse público e confirmar
   variantes. Professor: campanha por docente/componente/turma, com lista
   oficial específica. A planilha geral não comprova esse vínculo.
   Preservar a denominação oficial de curso; aliases e duplicidades do cadastro
   de cursos da Vértice exigem conciliação antes de filtrar por course_id.
   Uma matrícula corresponde a uma resposta por campanha.
3. Em ambiente institucional protegido, exportar CSV UTF-8 com colunas
   `matricula,curso` (matrícula como texto com zeros iniciais; curso conforme
   arquivo oficial). O importador aceita cabeçalhos Matrícula e Curso e ignora
   demais colunas. `course_id` opcional para campanha geral, obrigatório
   quando campanha ou instrumento filtra UUID de curso: mapear de forma
   verificável e nunca inferir UUIDs de nomes ambíguos. Os rótulos do curso
   são mostrados no seletor, sem alunos ou contagens nominativas.
4. A migração cria no Supabase Vault a chave aleatória de 32 bytes em
   hexadecimal, com o nome `vertice_cpa_roster_secret`. A Edge Function obtém
   a chave em memória pela RPC restrita ao serviço. O operador institucional
   deve obter a chave para o importador exclusivamente por transferência
   criptografada: gerar chave OpenPGP efêmera em ambiente protegido, cifrar
   a chave do Vault usando apenas a chave pública OpenPGP no SQL e decifrar
   localmente, passando-a ao processo via `CPA_ROSTER_SECRET`. Não imprimir,
   persistir, enviar ao chat/Git ou consultar a chave em claro. Descartar as
   chaves efêmeras e artefatos do importador depois da verificação. Rodar
   `scripts/cpa_prepare_student_roster.py` com caminho do CSV e argumentos
   `--campaign UUID --institution UUID --semester 2026/2 --source REFERENCIA --expected TOTAL`.
   Resultado: HMAC de matrícula e HMAC do par matrícula/curso com escopo de
   campanha, rótulo de curso e UUID opcional. O SQL não contém matrícula em
   claro. A configuração fica desabilitada; importar novamente não sobrescreve
   participação nem consumo. Tratar os HMACs como dados pseudonimizados.
5. Conferir total e público sem expor linhas nominativas. Apenas após
   homologação da base e aprovação da instituição, habilitar a configuração
   (`enabled=true, approved_at=now()`) e ativar a campanha. A publicação
   de instrumentos 1–6 também depende da migração de agregação da PR #335 e
   homologação de compatibilidade da #336.
6. Copiar o link da campanha no painel CPA. O aluno informa matrícula, escolhe
   o curso e recebe sessão temporária exclusiva em memória. Sem login global,
   retorno de nome, envio de emails ou coleta de CPF. Sessão de 30 minutos.
   A segunda submissão da mesma matrícula não é aceita. Se a rede cair depois
   do envio, a tentativa posterior pode ser recusada: procurar suporte, não
   redefinir o consumo.

## Proteções e limites

- Matrícula e curso não são segredo forte e não comprovam quem está digitando.
  O acesso é exclusivamente ao questionário, sem leitura de dados acadêmicos.
  Para risco de fraude significativo, usar código individual ou segundo fator.
- HMAC por campanha, limitação de tentativas existente por IP e matrícula,
  erros genéricos e sessão temporária. Homologar o cabeçalho IP real, uso
  simultâneo, Wi-Fi compartilhado e proteção contra enumeração.
- Resposta e participação são tabelas separadas; sem FK da resposta para
  matrícula, curso de validação, HMAC ou token. O consumo apaga o token, e os
  horários de resposta são arredondados ao dia. Não prometer anonimato absoluto
  ante acesso privilegiado a logs ou comentários que contenham dados pessoais.
- RLS/ACL restringem a lista ao serviço; a RPC exige campanha, janela, público,
  tipos de pergunta, escala, obrigatoriedade e token válidos. Consumo e
  resposta são uma transação.
- Nesta versão discente não usar WhatsApp/email ou horas complementares.
  Não divulgar comentários brutos nem grupos com menos de 5 respostas válidas.
  Definir retenção da lista de elegibilidade após a coleta. Se a lista mudar,
  reconciliar em transação; não redefinir consumo após respostas.

## Implantação

- Executar testes sintéticos em banco descartável, testar matrícula/curso
  incompatível, duplicidade, token expirado, concorrência, isolamento por IES,
  logs e MFA do backoffice. Validar os fluxos não discentes.
- Aplicar somente migrações homologadas, registrar histórico conforme
  supabase/MIGRACOES.md. Implantar a função existente vertice-student-portal
  após criação do segredo no Vault e conferência das ACLs; então publicar a interface.
- Com a base aprovada e os públicos conciliados, abrir a campanha, testar o
  link e monitorar totais agregados.
