# CPA — acesso discente com matrícula + CPF (UNITOP 2026/2)

**Estado:** proposta para homologação; não aplicada em produção. Nenhuma campanha aberta.
A fonte oficial definida é a relação atualizada da Secretaria Acadêmica. A consulta de
16/12/2026 encontrou 250 pares no cadastro global da UNITOP, nenhum marcado como
verificado, e cobertura incompleta da tabela e-ORBIT. Não se utiliza essa base para
habilitar alunos automaticamente.

## Operação (somente operador institucional autorizado)

1. Receber o arquivo oficial no canal institucional protegido, confirmar semestre
   2026/2, situação matriculado e total por público. Não usar lista de candidatos,
   alunos de semestres anteriores, nem enviar CPFs para o GitHub, chats ou logs.
2. Criar uma campanha em rascunho para cada instrumento discente publicado. Curso e
   instituição: estudantes elegíveis da campanha; EaD/semipresencial: somente o
   público correspondente; professor: uma campanha por docente/componente/turma,
   com lista oficial específica. Não existe dedução automática desse vínculo.
   Se um estudante tiver múltiplas matrículas elegíveis no mesmo instrumento/campanha,
   a Secretaria deve definir a matrícula válida; 1 resposta por pessoa/campanha.
3. Em máquina institucional autorizada, exportar CSV UTF-8 com colunas
   `matricula,cpf,course_id` (matrícula como texto; zeros iniciais preservados).
   `course_id` é UUID de curso da Vértice, obrigatório quando a campanha ou
   instrumento filtra curso; pode ficar vazio na campanha institucional geral.
   Mantenha os originais no cofre institucional. Configurar uma chave aleatória
   de 32 bytes em hexadecimal chamada `CPA_ROSTER_SECRET` no ambiente seguro do
   importador e na Edge Function existente; nunca gravar a chave no Git ou no chat.
   HMACs são dados pseudonimizados, não dados irrestritos.
4. Rodar `scripts/cpa_prepare_student_roster.py` em ambiente local, com argumentos
   `--campaign UUID --institution UUID --semester 2026/2 --source REFERENCIA --expected TOTAL`.
   O argumento posicional é o caminho do CSV. Usar referência administrativa sem
   nomes/CPFs. Validar divergências e duplicidades na Secretaria. O SQL de saída
   contém somente HMACs com escopo de campanha, UUIDs e metadados. Aplicar em
   conexão autorizada e protegida com parada em erro. A configuração fica
   desabilitada; repetir a importação não sobrescreve participantes ou consumo.
5. Conferir total e público sem expor linhas nominativas; homologar a base e revisar
   acesso. Somente após aprovação expressa do operador autorizado habilitar a
   configuração da campanha (`enabled=true, approved_at=now()`) e ativá-la.
   Campanhas não aprovadas ficam bloqueadas no servidor. Não ativar se a relação
   não for integral. A publicação de instrumentos de 1–6 depende também da
   migração de agregação da PR #335 e da homologação de compatibilidade da PR #336.
6. Copiar o link já existente na área CPA para cada campanha. O aluno informa matrícula
   e CPF; recebe sessão temporária exclusiva em memória e responde. Não há login
   global, retorno de nome ou envio de emails. A sessão expira após 30 minutos.
   Uma segunda submissão não é aceita. Se o envio concluiu e a conexão caiu,
   a tentativa seguinte pode ser recusada; procurar suporte, não redefinir consumo.

## Proteções e limites

- HMAC do par e HMAC de pessoa são exclusivos por campanha; a chave só existe no
  ambiente protegido. O portal usa o rate limiter existente com domínio próprio
  por IP e por matrícula (o último HMAC). Homologar o cabeçalho IP real do proxy,
  as tentativas simultâneas, os limites no Wi-Fi da IES e a proteção anti-enumeração.
- A autenticação com matrícula + CPF não é prova forte da identidade de quem digita.
  Restringe-se à pesquisa de baixa exposição; não concede acesso a dados acadêmicos.
  Se houver risco de fraude significativo, adicionar segundo fator ou código individual.
- Elegibilidade e respostas ficam em tabelas separadas; não existe FK da resposta
  para o participante, CPF, HMAC, matrícula ou sessão. O consumo apaga o token e
  utiliza timestamps de resposta arredondados ao dia. Isso reduz vinculação,
  mas não representa promessa de anonimato absoluto contra administrador, logs ou
  informações espontaneamente inseridas pelo respondente em comentários.
- RLS/ACL restringem a elegibilidade ao serviço. A RPC exclusiva do service_role
  valida campanha, tipo de instrumento, janela, respostas obrigatórias, dados de
  escala, duplicidade e token. A resposta e seu consumo são uma transação.
  Ações autorizadas de gestão não são usadas como endpoint público de coleta.
- Não usar WhatsApp/email ou horas complementares nas campanhas discentes desta
  versão. Campanhas com público misto demandam definição separada.
- Não divulgar comentários brutos nem grupos com menos de 5 respostas válidas.
  Antes de ativar, verificar também permissões dos relatórios e agregação. Não
  manter objetos de elegibilidade indefinidamente; definir retenção institucional
  para desativar/remover a lista após encerrar e auditar a participação agregada.
- Se a lista mudar antes de abrir, reconciliar em transação, sem redefinir consumo.
  Após início, não substituir HMAC de participante consumido. Pausar se houver
  divergência ou suspeita de incidente.

## Ordem de homologação e implantação

- Executar testes sintéticos em banco descartável (fixture em supabase/tests e CI),
  além de testes concorrentes, isolamento real por IES, CPF inválido, token expirado,
  vínculo de curso, MFA do backoffice e acesso não estudantil. Inspecionar logs para
  confirmar ausência de credenciais ou respostas identificáveis.
- Homologar a migração pendente de resultados agregados da PR #335/compatibilidade
  #336 e a nova migração; não aplicar DDL no banco de produção por esta PR de rascunho.
- Aplicar migrações aprovadas; validar permissões e marcar histórico conforme
  supabase/MIGRACOES.md. Implantar a função `vertice-student-portal` existente, após
  configurar o segredo. Só então publicar a interface; validar todos os fluxos
  preexistentes de AC, Estágio, Extensão e Conecta.
- Com dados oficiais e aprovação da IES, conciliar os públicos, abrir a campanha e
  testar um aluno autorizado com procedimento de homologação que não misture dados
  sintéticos e reais. Confirmar o link e monitorar somente totais agregados.
