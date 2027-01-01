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
