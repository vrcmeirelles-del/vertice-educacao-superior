// Matriz de rastreabilidade das regras: fonte real verificada em produção (somente metadados)
// em 24/11/2026. Fonte "identificada" = tabela/visão existe com os campos necessários; não significa
// regra validada. Nenhuma regra é "validada" antes de comparação em modo sombra com dados autorizados.
// Gerador: scripts/automacao360/gerar-matriz.mjs (seed SQL e docs/automacao360/MATRIZ_REGRAS.md).
import { RULES } from './catalog.mjs';

const I = 'identificada', P = 'pendente';
const map = {
  'repo.overdue': ['documentary', I, 'public.vertice_repository_requests (due_date, active, not_applicable) + public.vertice_repository_files (status enviado/validado)', 'public.vertice_automation_source_documentary', 'Gestão documental; 5W2H por aprovação humana', 'Massa real: 1.461 solicitações ativas, 902 com prazo, 777 arquivos.'],
  'repo.due': ['documentary', I, 'mesma fonte de repo.overdue', 'public.vertice_automation_source_documentary', 'Responsável documental; 5W2H por aprovação humana', 'Status "devolvido" não existe nos dados atuais; 559 solicitações sem prazo são relatadas, não contadas como atraso.'],
  'sapiens.low': ['pedagogical', I, 'public.vertice_learning_course_metrics (competency, semester, graded, correct, paired_students)', null, 'Coordenação/NDE; Sapiens', 'Sem adaptador de propósito: a tabela não registra validação humana do agregado nem separa nota provisória (diretriz 9).'],
  'curriculum.gap': ['pedagogical', I, 'vertice_app.curriculum_builds (status published) + curriculum_competencies + curriculum_discipline_links', 'public.vertice_automation_source_pedagogical', 'NDE; Construção Curricular', 'Última matriz publicada do curso; lacuna = competência sem disciplina vinculada. Publicar é decisão do NDE.'],
  'avalia.recovery': ['pedagogical', I, 'public.vertice_avalia_recovery_plans (status active, rules_version)', 'public.vertice_automation_source_pedagogical', 'Docente; Avalia 360°', 'Planos ativos por versão de regra do Avalia; consome o motor existente, não recalcula.'],
  'enade.gap': ['pedagogical', P, 'public.vertice_enade_course_config + vertice_enade360_records; matriz oficial de competências não localizada', null, 'Coordenação', 'Sem matriz oficial versionada a regra se abstém.'],
  'enamed.gap': ['pedagogical', P, 'fo_enamed_items pertence ao Fato & Ordem (outro produto); sem matriz ENAMED na Vértice', null, 'Coordenação médica', 'Não usar dados do Fato & Ordem sem contrato próprio (AGENTS.md).'],
  'cpa.pending': ['cpa', I, 'public.vertice_cpa_actions (status, due_date, evidence_description, evidence_url) + vertice_cpa_findings', 'public.vertice_automation_source_planning', 'CPA', 'Mapeamento resolvido: ações da CPA sem evidência registrada.'],
  'retention.alert': ['pedagogical', I, 'vertice_app.alerts (status assigned/in_progress, rule_version)', 'public.vertice_automation_source_pedagogical', 'Permanência', 'Só alertas triados por pessoa (atribuídos ou em andamento), agregados por curso; nenhum dado individual sai do banco.'],
  'pei.overdue': ['planning', I, 'public.vertice_actions (due_date, status) vinculadas a public.vertice_goals institucionais', 'public.vertice_automation_source_planning', 'Gestor da meta', 'Mapeamento resolvido. PEI aqui = Planejamento Estratégico Institucional. pei_alerts e vertice_pei_alerts_refresh são do Plano Educacional Individualizado (homônimo) e não são fonte desta regra.'],
  'extension.pending': ['academic', I, 'public.vertice_extension_evidence + vertice_extension_projects', null, 'Extensão', ''],
  'teaching.pending': ['academic', I, 'public.vertice_certificates (kind ensino, status emitido) x vertice_private.certificate_eligible (atividade validada, minutos do estudante)', null, 'Ensino', 'Conta participantes com direito sem certificado vigente, por atividade validada do curso.'],
  'internship.due': ['academic', I, 'public.vertice_internship_reports (due_date, status) + vertice_internship_placements', 'public.vertice_automation_source_academic', 'Estágio', 'Relatório por curso do vínculo; vínculos cancelados fora.'],
  'tcc.overdue': ['academic', I, 'public.vertice_tcc_works (stage_deadline, stage)', 'public.vertice_automation_source_academic', 'Orientação', 'Mesmo critério de v_institutional_alerts (etapas encerradas, suspensas e canceladas fora); dias pelo fuso da IES. Sem prazo da etapa vira pendência de qualidade.'],
  'ac.duplicate': ['academic', I, 'public.vertice_ac_duplicate_checks (resolution)', null, 'AC', 'Sinaliza candidato; não indefere.'],
  'alumni.pending': ['strategic', I, 'public.vertice_alumni_survey_invitations (responded_at, delivery_status) + vertice_alumni_surveys', 'public.vertice_automation_source_strategic', 'Egressos', 'Convites entregues ou enviados sem resposta, por pesquisa ativa. Pesquisas sintéticas (is_synthetic) ficam fora; a única pesquisa existente em 25/11/2026 é sintética.'],
  'capture.stale': ['strategic', I, 'Matrícula 360° (CRM): bloco atendimento de rpc_api_indicadores gravado em public.vertice_m360_snapshots; leads ainda em novo, sem atendimento e com prazo de dias úteis vencido', 'public.vertice_automation_source_strategic', 'Captação', 'Política versionada no Matrícula 360° (captacao-sla-v1-2du, decisão de 01/01/2027); feriados não descontados. Sem vínculo ou sem instantâneo a regra se abstém.'],
  'market.new': ['strategic', P, 'vertice_market.sightings não tem registro de revisão por IES', null, 'Inteligência de Mercado', 'Sem estado de revisão por IES não há como afirmar "não revisada". Rotina vertice-market-public-discovery-daily já coleta; não duplicar.'],
  'due.pending': ['strategic', I, 'public.dd_requirements + dd_requirement_state', null, 'Due Diligence', ''],
  'school.attendance': ['schools', I, 'vertice_planning.school_student_events + public.vertice_school_indicators', null, 'Gestão escolar', 'Mapeamento resolvido; 0 eventos hoje. Só a IES de nível escolas.'],
  'finance.overdue': ['strategic', P, 'public.vertice_invoices é o faturamento da própria Vértice às IES, não a mensalidade de alunos', null, 'Financeiro', 'Divergência de semântica: não existe fonte de inadimplência de alunos.'],
  'internship.overdue': ['academic', I, 'public.vertice_internship_reports (due_date, status) + vertice_internship_placements', 'public.vertice_automation_source_academic', 'Estágio', 'Mesmo critério de v_institutional_alerts (overdue_report): relatórios revisados ou aprovados fora.'],
  'internship.hours': ['academic', I, 'public.vertice_internship_ledger_entries + vertice_internship_requirements', null, 'Estágio', ''],
  'internship.documents': ['academic', I, 'public.vertice_internship_forms + vertice_internship_requirements', null, 'Estágio', ''],
  'tcc.due': ['academic', I, 'public.vertice_tcc_works (stage_deadline, stage)', 'public.vertice_automation_source_academic', 'Orientação', 'Prazo da etapa nos próximos 7 dias.'],
  'tcc.documents': ['academic', I, 'public.vertice_tcc_forms + vertice_tcc_versions', null, 'Orientação', ''],
  'extension.hours': ['academic', I, 'public.vertice_extension_hour_entries (minutes, hour_state) + vertice_extension_policies', null, 'Extensão', ''],
  'extension.certificates': ['academic', I, 'public.vertice_certificates (kind extensao, status emitido) x vertice_private.certificate_eligible (horas validadas ou integralizadas)', null, 'Extensão', 'Conta participantes com direito sem certificado vigente, por projeto vinculado ao curso (course_ids).'],
  'teaching.hours': ['academic', I, 'public.vertice_teaching_activities (total_minutes, status) + vertice_private.teaching_activity_students', null, 'Ensino', ''],
  'teaching.documents': ['academic', I, 'public.vertice_teaching_activities (evidence_photos, evidence_attendance, report_submitted_at)', 'public.vertice_automation_source_academic', 'Ensino', 'Checklist teaching-docs-v1 (fotos, lista de presença, relatório) para atividades já realizadas e não validadas.'],
  'ac.hours': ['academic', I, 'public.vertice_ac_ledger_entries / v_ac_student_balance + vertice_ac_rules', null, 'AC', ''],
  'ac.documents': ['academic', I, 'public.vertice_ac_submissions; parada > 15 dias já em v_institutional_alerts', null, 'AC', ''],
  'capture.conversion': ['strategic', I, 'public.vertice_captacao_leads (etapa_funil lead→matricula)', null, 'Captação', 'Maturidade de coorte ainda não definida pela IES.'],
  'capture.sla': ['strategic', I, 'Matrícula 360° (CRM): prazos vencidos nos últimos 30 dias sem atendimento no prazo (mesmo instantâneo de capture.stale)', 'public.vertice_automation_source_strategic', 'Captação', 'Conta contato de saída da equipe ou tarefa de primeiro contato concluída; anotação, mensagem recebida e resposta do agente não contam.'],
  'competition.change': ['strategic', I, 'vertice_planning.competitive_findings (status approved, action_id)', 'public.vertice_automation_source_strategic', 'Planejamento', 'Conta achados aprovados por pessoa e ainda sem ação 5W2H vinculada; pendentes e rejeitados não contam.'],
  'market.transaction': ['strategic', I, 'vertice_market.operations', null, 'Inteligência de Mercado', 'Distingue descoberta (sightings) de operação (operations).'],
  'due.blocker': ['strategic', I, 'public.dd_findings + dd_finding_history', null, 'Due Diligence', ''],
  'finance.arrears': ['strategic', P, 'sem fonte de saldo devido/vencido de alunos', null, 'Financeiro', 'Mesma divergência de finance.overdue.'],
  'finance.cashgap': ['strategic', P, 'sem fonte conciliada de caixa', null, 'Financeiro', ''],
  'alumni.response': ['strategic', I, 'public.vertice_alumni_survey_invitations (responded_at, delivery_status)', null, 'Egressos', ''],
  'instrument.evidence': ['instrumental', I, 'public.vertice_instrument_catalog/objects (reconhecimento_curso 2017 por curso; recredenciamento_institucional 2017 na IES) + vertice_repository_requests (indicator, not_applicable) + vertice_repository_files (status validado, instrument_indicators)', 'public.vertice_automation_source_instrumental', 'Coordenação/NDE (curso); Procuradoria e CPA (IES)', 'Indicadores com solicitação ativa e nenhum arquivo validado. Sem catálogo no banco para o escopo, a regra se abstém.'],
  'instrument.stalled': ['instrumental', I, 'public.vertice_repository_files (status enviado, created_at) nas seções do instrumento', 'public.vertice_automation_source_instrumental', 'Responsável pela validação documental', 'Arquivos enviados há 15 dias ou mais sem validação (definição stalled-15d-v1).'],
  'instrument.uncovered': ['instrumental', I, 'catálogo do instrumento + vertice_repository_requests (indicator, not_applicable)', 'public.vertice_automation_source_instrumental', 'Coordenação/NDE (curso); Procuradoria (IES)', 'Indicador do catálogo sem solicitação ativa nem "não se aplica" registrado; marcar NSA é decisão humana.'],
  'instrument.unbacked': ['instrumental', I, 'public.vertice_avaliacao_simulada (conceito_atual) + arquivos validados do indicador', 'public.vertice_automation_source_instrumental', 'Coordenação/NDE', 'Conceito simulado 3 ou mais sem nenhuma evidência validada no indicador. Só curso.'],
  'instrument.unassigned': ['instrumental', I, 'public.vertice_instrumento_checklist (status nao_conforme/parcial, responsible)', 'public.vertice_automation_source_instrumental', 'Gestão do Novo Instrumento', 'Itens não conformes ou parciais sem responsável registrado.'],
  'instrument.milestone': ['instrumental', I, 'public.vertice_instrumento_ciclo (target_year, status)', 'public.vertice_automation_source_instrumental', 'Gestão do ciclo avaliativo', 'Marco não concluído com ano-alvo anterior ao ano corrente no fuso da IES. Só IES; o registro guarda só o ano.'],
  'goal.unmeasured': ['planning', I, 'public.vertice_goals (frequency, status, formula) + vertice_goal_measurements (measured_on)', 'public.vertice_automation_source_planning', 'Responsável pela meta', 'Metas abertas do escopo com medição atrasada para a própria frequência (mensal 31 dias a anual 366). Metas de checklist ficam fora: a rotina meta-checklist-v1 as mede todo dia. Frequência não reconhecida não conta como atraso.'],
};

export const SOURCE_MAP = Object.freeze(RULES.map((r) => {
  const m = map[r.id];
  if (!m) throw Error('regra sem mapeamento: ' + r.id);
  const [family, sourceStatus, source, adapter, destination, note] = m;
  return Object.freeze({ id: r.id, module: r.module, version: r.version, priority: r.priority, cadence: r.cadence, metric: r.metric, operator: r.op, threshold: r.threshold, minimum: r.minMetric ? { [r.minMetric]: r.min } : null, family, sourceStatus, source, adapter, destination, note });
}));
if (Object.keys(map).length !== RULES.length) throw Error('mapa com regra fora do catálogo');
