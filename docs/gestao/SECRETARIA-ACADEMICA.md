# Vértice Gestão · Secretaria acadêmica

## Bloco 1 — Protocolo de requerimentos (migração `20270101220000_gestao_secretaria_protocolo.sql`, aplicada em 01/01/2027)

Lançamento nativo, sem importação e sem IA. O aluno abre o requerimento na Área do Estudante, ou a secretaria registra no balcão.
A equipe analisa, pede complemento, defere, indefere ou atende. Cada etapa fica registrada com autor e horário.

### Princípios
- **A decisão é humana.** O sistema só controla a situação, o prazo e a trilha. Não há deferimento automático.
- **O cadastro acadêmico não é alterado.** Um deferimento (trancamento, cancelamento, transferência) não muda `academic_status`. O sistema oficial da IES pode ser outro, conforme o modo de operação. A providência fica registrada no protocolo.
- **Nada vira zero.** Instituição sem protocolo mostra "sem protocolos", e os indicadores sem base mostram "Sem base".
- **Separação por instituição.** Todas as funções validam a instituição, e o aluno só vê os próprios protocolos.
- **Regime especial** (exercícios domiciliares) continua no Acompanhamento Especial e não foi duplicado aqui.

### Regra `sec-protocolo-v1`
| Situação atual | Pode ir para |
|---|---|
| aberto | em análise, cancelado |
| em análise | aguardando o aluno, **deferido** (tipo "decisão") ou **atendido** (tipo "atendimento"), indeferido, cancelado |
| aguardando o aluno | em análise (também quando o aluno responde), cancelado |
| deferido, indeferido, atendido, cancelado | encerrado, sem mudança |

- Indeferimento, cancelamento e pedido de complemento exigem uma mensagem ao aluno (10 a 1.000 caracteres).
- A anotação interna nunca aparece para o aluno.
- **Prazo** em dias úteis, de segunda a sexta. Feriados não são conhecidos pelo sistema e não são descontados.
- **Numeração** `AAAA/NNNNNN` por instituição e ano, com fuso de São Paulo.
- **Limites do aluno:** só tipos liberados pela IES; no máximo 5 protocolos em 24 horas; um protocolo em andamento por tipo; cancelamento só antes da análise ou quando há pendência dele.

### Tipos padrão (a IES ajusta o prazo, a abertura pelo aluno e se o tipo está ativo)
| Tipo | Natureza | Prazo sugerido (dias úteis) |
|---|---|---|
| Declaração de matrícula | atendimento | 2 |
| Declaração de frequência ou vínculo | atendimento | 2 |
| Histórico escolar parcial | atendimento | 5 |
| Conteúdo programático ou plano de ensino | atendimento | 10 |
| Revisão de nota ou de prova | decisão | 5 |
| Segunda chamada de avaliação | decisão | 5 |
| Aproveitamento de estudos | decisão | 20 |
| Trancamento de matrícula | decisão | 10 |
| Cancelamento de matrícula | decisão | 10 |
| Transferência para outra instituição | decisão | 10 |
| Reabertura de matrícula | decisão | 10 |
| Colação de grau | decisão | 15 |
| Outro assunto | decisão | 10 |

Os prazos são sugestões de operação, não prazos legais. [Inferência] Prazos regimentais próprios da IES prevalecem e devem ser lançados em "Tipos e prazos".

### Acesso
- **Master e Gestor:** gestão completa, incluindo tipos e prazos e a equipe.
- **Operador da secretaria** (autorizado pela gestão): registra, analisa, decide, anota e atribui responsável.
- **Consulta:** só leitura.
- O cargo é só identificação e não dá acesso.
- O MFA segue a regra da instituição (`aal_efetivo`).
- As tabelas do esquema `vertice_secretaria` ficam fechadas ao cliente (RLS sem políticas). O acesso é só por funções.
- **Aluno:** só pela função de borda `vertice-student-portal` (ações `hub`, `request_open`, `request_action`), depois de validar a sessão acadêmica. As RPCs `vertice_student_portal_request*` são de uso exclusivo de `service_role`.

### Indicadores (`vertice_gestao_sec_overview`)
- em andamento, atrasados, aguardando o aluno e sem responsável;
- encerrados em 180 dias, percentual encerrado no prazo e tempo médio até o encerramento;
- distribuição por tipo.

### Verificação
- `scripts/tests/automacao360-sql/secretaria-protocolo.test.mjs`, em PGlite com dados sintéticos: dias úteis, acesso por nível, MFA, isolamento entre instituições, fluxo completo, trilha, limites do aluno, ocultação de anotações internas e ACL `service_role`.
- `client/src/lib/gestao-secretaria.spec.ts` e `GestaoSecretaria.ui.test.tsx`: transições, prazo, leitura restrita e formulários.
- `student-hub.spec.ts` e `StudentHubPortal.ui.test.tsx`: aba "Requerimentos", abertura, resposta a pendência e mensagens de erro.

### Reversão
```sql
drop schema vertice_secretaria cascade;
drop function public.vertice_gestao_sec_setup(uuid), public.vertice_gestao_sec_staff_set(uuid, uuid, text),
  public.vertice_gestao_sec_type_save(uuid, text, int, boolean, boolean), public.vertice_gestao_sec_request_open(uuid, uuid, text, text),
  public.vertice_gestao_sec_request_transition(uuid, uuid, text, text, text), public.vertice_gestao_sec_request_comment(uuid, uuid, text),
  public.vertice_gestao_sec_request_assign(uuid, uuid, uuid), public.vertice_gestao_sec_requests(uuid, text, boolean, text, date),
  public.vertice_gestao_sec_request(uuid, uuid), public.vertice_gestao_sec_overview(uuid, date),
  public.vertice_student_portal_requests(uuid, uuid), public.vertice_student_portal_request_open(uuid, uuid, text, text),
  public.vertice_student_portal_request_action(uuid, uuid, uuid, text, text);
drop function vertice_private.sec_open(uuid, uuid, text, text, text, uuid), vertice_private.sec_audit(uuid, text, uuid, text, jsonb),
  vertice_private.sec_require(uuid, text), vertice_private.sec_level(uuid), vertice_private.sec_add_business_days(date, int),
  vertice_private.sec_types(uuid), vertice_private.sec_type_catalog();
delete from public.vertice_module_catalog where code = 'GEST_SECRETARIA_ACADEMICA';
```
A função de borda anterior continua compatível: se a RPC faltar, o campo `requests` volta como `{unavailable: true}` e a aba não aparece.

## Bloco 2 — Declaração de matrícula (migração `20270101230000_secretaria_declaracao_matricula.sql`, aplicada em 01/01/2027)

A secretaria emite a declaração **a partir de um protocolo "Declaração de matrícula"** que esteja aberto ou em análise. Ao emitir, o protocolo passa a "atendido" e o aluno recebe o código e baixa o PDF na Área do Estudante.

### Regras (`sec-declaracao-v1`)
- **Fonte do texto.** Nome, matrícula, curso e semestre vêm do cadastro da instituição (`vertice_student_registry`). O período letivo e a finalidade (opcional) são informados por quem emite. Dado ausente no cadastro, como o semestre, é omitido; nada é presumido.
- **Só matrícula ativa.** Outra situação é recusada com a situação atual na mensagem; a equipe confere o cadastro ou indefere com justificativa.
- **Modo de apoio.** Quando a Vértice é sistema de apoio, quem emite confirma que conferiu a matrícula no sistema oficial. A confirmação fica gravada no documento e na trilha do protocolo.
- **Imutável.** O conteúdo tem sha256 e não pode ser alterado nem apagado. Só a gestão revoga, com justificativa de 10 a 1.000 caracteres.
- **Um documento vigente por protocolo.** Nova declaração exige novo protocolo.
- **Código e verificação pública.** O código usa o mesmo formato e alfabeto dos certificados (`vertice_private.certificate_code`) e é único nas duas tabelas. A verificação é feita na mesma página, `/verificar-certificado`, por `public.vertice_certificate_verify`, agora estendida: a resposta dos certificados é idêntica à anterior. Para a declaração, a página mostra nome, curso e semestre, período letivo, emissão, signatário e situação, **sem matrícula, CPF ou e-mail**.
- **Assinatura.** É a identificação do signatário informada por quem emite, e não assinatura digital ICP-Brasil; o rodapé do PDF diz isso.

### Frase-padrão do PDF (A4, com QR para a verificação)
"Declaramos[, para fins de FINALIDADE,] que NOME[, matrícula M,] está regularmente matriculado(a)[ no curso de CURSO][, Nº semestre,] no período letivo P, conforme o registro acadêmico desta instituição na data de emissão."

### Verificação
- `scripts/tests/automacao360-sql/secretaria-declaracao.test.mjs`, com 2 testes que cobrem:
  - permissões e conferência no modo de apoio;
  - formato do período, signatário e matrícula não ativa;
  - outro tipo de protocolo e protocolo encerrado;
  - emissão e protocolo atendido;
  - entrega ao aluno;
  - verificação pública com e sem matrícula, e certificados inalterados;
  - imutabilidade e revogação.
- `declaracao-pdf.test.ts`, `GestaoSecretaria.ui.test.tsx`, `StudentHubPortal.ui.test.tsx` e `VerificarCertificado.ui.test.tsx`.

## Bloco 3 — Declaração de frequência (migração `20270101240000_secretaria_declaracao_frequencia.sql`, aplicada em 01/01/2027)

Modelo **híbrido**, decidido pelo responsável. A secretaria emite a partir de um protocolo "Declaração de frequência ou vínculo" aberto ou em análise. O documento fica na mesma tabela da declaração de matrícula e tem as mesmas garantias: conteúdo imutável com sha256, código verificável, revogação pela gestão e um documento vigente por protocolo.

### Regra `sec-frequencia-v1`
- **Base "importada".** Vale quando há resumo de frequência importado para o período. O resumo vem de `vertice_student_attendance_imports/entries`, do Resumo final do diário, e é casado pela matrícula. Além disso, todas as disciplinas do aluno no período precisam trazer faltas e aulas dadas.
  - Frequência = 100 − (Σ faltas ÷ Σ aulas dadas × 100), com uma casa decimal e nunca abaixo de 0.
  - Só as aulas dadas da fonte entram no denominador. A carga horária do componente não é usada, porque pode estar em outra unidade.
- **Base "atestada".** Vale quando não há resumo, ou quando ele está incompleto. Nesse caso, quem emite atesta a frequência regular sob a responsabilidade da secretaria. A declaração sai sem percentual, e a atestação fica registrada no documento e na trilha do protocolo.
  - Dado parcial nunca vira percentual.
  - O banco impõe a forma do documento: "atestada" não aceita percentual, e "importada" exige percentual e o detalhe das disciplinas.
- **Prévia.** `vertice_gestao_sec_attendance_preview` informa à equipe, antes de emitir, se haverá percentual ou atestação. A prévia está disponível a partir do nível consulta.
- **Regras herdadas da declaração de matrícula:**
  - só matrícula ativa;
  - conferência no sistema oficial no modo de apoio;
  - período no formato 2027.1 ou 2027/1;
  - signatário e cargo obrigatórios.
- **Verificação pública.** Acrescenta a base e o percentual, sem matrícula. Certificados e declarações de matrícula respondem como antes.

### Frases do PDF
- **Importada:** "Declaramos[, para fins de FINALIDADE,] que NOME[, matrícula M,] está regularmente matriculado(a)[ no curso de CURSO][, Nº semestre,] e registra frequência de X,X% no período letivo P, apurada em N disciplinas do resumo de frequência desta instituição disponível na data de emissão."
- **Atestada:** "[…] e frequenta regularmente as atividades acadêmicas do período letivo P, conforme atestado pela secretaria acadêmica desta instituição na data de emissão."

### Verificação
- `scripts/tests/automacao360-sql/secretaria-frequencia.test.mjs`, com 2 testes que cobrem:
  - cálculo a partir de duas disciplinas, com outro período excluído;
  - prévia;
  - permissões;
  - entrega ao aluno;
  - verificação pública sem matrícula;
  - certificado e declaração de matrícula inalterados;
  - resumo incompleto, que exige atestação e não gera percentual;
  - recusas herdadas;
  - forma do documento imposta pelo banco;
  - bloqueio do acesso anônimo.
- `declaracao-pdf.test.ts`, `gestao-secretaria.spec.ts`, `GestaoSecretaria.ui.test.tsx` e `VerificarCertificado.ui.test.tsx`.

### Reversão
1. Apagar as funções `public.vertice_gestao_sec_attendance_*` e `vertice_private.sec_attendance`.
2. Recriar `vertice_private.sec_document_json`, `vertice_private.sec_document_guard` e `public.vertice_certificate_verify` com o texto da migração `20270101230000`.
3. Se nenhuma declaração de frequência tiver sido entregue, apagar os documentos `declaracao_frequencia`, remover as colunas `attendance_*` e restaurar o check de `kind`.

## Bloco 4 — Histórico escolar parcial (migração `20270102100000_secretaria_historico_parcial.sql`, aplicada em 02/01/2027)

A secretaria emite o documento a partir de um protocolo "Histórico escolar parcial" que esteja aberto ou em análise. Ele fica na mesma tabela das declarações e tem as mesmas garantias: conteúdo imutável com sha256, código verificável, revogação pela gestão e um documento vigente por protocolo.

### Regra `sec-historico-v1`
- **Fonte única.** O documento usa o histórico importado mais recente do aluno (`vertice_student_transcripts/entries`), casado pela matrícula do cadastro. É o mesmo histórico exibido na Área do Estudante. Sem histórico importado, ou com histórico sem disciplinas, a emissão é recusada e a equipe importa o histórico ou indefere com justificativa.
- **Cópia fiel.** O documento grava uma cópia das linhas do histórico: semestre, código, disciplina, carga horária, nota, faltas e situação. Grava também os totais **declarados pela fonte**: carga horária integralizada, média geral e reprovações.
  - A Vértice não recalcula nem completa nada. Nota ou semestre ausentes aparecem como "—".
  - O casamento com a matriz é interno e não entra no documento.
- **Reimportação.** Reimportar o histórico depois não altera o documento já emitido. Para refletir a nova importação, revogue o documento e emita outro por novo protocolo.
- **Extrato parcial.** O documento informa a data da importação do histórico e não é o histórico final de conclusão.
- **Situação no cadastro.** O documento é emitido em qualquer situação, porque registra o que foi cursado. No modo de apoio, quem emite confirma que conferiu o histórico no sistema oficial.
- **Verificação pública.** Mostra nome, curso, quantidade de disciplinas, totais declarados e data da importação, **sem matrícula e sem notas**. As notas constam só do documento impresso.
- **Prévia.** `vertice_gestao_sec_transcript_preview` informa à equipe, antes de emitir, a data da importação e a quantidade de disciplinas.

### PDF
Tem uma ou mais páginas A4, com:
- cabeçalho com estudante, curso, matriz curricular, ingresso e os totais declarados;
- tabela com semestre, código, disciplina, CH, nota, faltas e situação por extenso;
- nota de extrato parcial com a data da importação;
- signatário, QR code e código de verificação em todas as páginas.

### Verificação
- `scripts/tests/automacao360-sql/secretaria-historico.test.mjs`, com 2 testes que cobrem:
  - uso do histórico mais recente da mesma instituição e ordem das linhas;
  - campos ausentes preservados e casamento interno excluído;
  - prévia e permissões;
  - entrega ao aluno;
  - verificação pública sem matrícula e sem notas;
  - reimportação sem efeito no documento;
  - imutabilidade e revogação;
  - recusas por falta de histórico ou de linhas, por outro tipo de protocolo e por protocolo encerrado;
  - aluno trancado;
  - forma do documento imposta pelo banco;
  - bloqueio do acesso anônimo.
- `historico-pdf.test.ts`, incluindo o caso de várias páginas, `gestao-secretaria.spec.ts`, `GestaoSecretaria.ui.test.tsx` e `VerificarCertificado.ui.test.tsx`.

### Reversão
1. Apagar `public.vertice_gestao_sec_transcript_*` e `vertice_private.sec_transcript_snapshot`.
2. Recriar `sec_document_json`, `sec_document_guard` e `vertice_certificate_verify` com o texto da migração `20270101240000`.
3. Se nenhum histórico parcial tiver sido entregue, apagar os documentos `historico_parcial`, remover a coluna `transcript_snapshot` e restaurar os checks.
