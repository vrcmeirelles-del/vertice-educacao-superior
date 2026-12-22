-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice) — o usuário
-- aplica à mão, como nas migrações anteriores deste módulo.
-- RECASAMENTO DE PENDÊNCIAS CONSUMINDO CONJUNTOS DE EQUIVALÊNCIAS
-- PUBLICADOS (regra 'equivalencia_publicada').
--
-- 1. A RPC public.vertice_student_transcripts é recriada por inteiro
--    (create or replace), com o corpo IDÊNTICO ao da migração
--    20261222200000 (a mais recente: re-vinculação direta), exceto os
--    blocos 'rematch_preview' e 'rematch_apply', que ganham UMA regra
--    nova de classificação (item 3). Aplicar DEPOIS da 20261222200000:
--    esta a sucede e a preserva. Migração, re-vinculação e recuperação
--    de leitura NÃO mudam de comportamento.
--
-- 2. O PROBLEMA (medido em produção em 2026-12-22): o recasamento só
--    usa as regras automáticas próprias (codigo_exato → code_period →
--    code_name → name_cross_code) e NÃO lê os conjuntos de
--    equivalências. O conjunto do Direito grade 02 → grade 01
--    (finalidade 'aproveitamento', PUBLICADO v1, 6 itens homologados:
--    D13→DIR24, D11→DIR30, D09→DIR15, D20→DIR14, D29→DIR22 e
--    D03→DIR04) projeta ZERO na prévia da GRADE 01, porque os nomes
--    das disciplinas diferem entre as codificações (no histórico,
--    "DIREITO PENAL I"; na GRADE 01, "TEORIA DO CRIME") e nenhuma
--    regra automática casa código ausente sem nome+CH+período
--    idênticos. Medição no corpus com os pares aplicados: os 5 pares
--    novos resolvem 242 das 1.543 pendências dos 98 históricos da
--    GRADE 01 do Direito. Faltava o motor consumir a decisão humana
--    já homologada e publicada.
--
-- 3. A REGRA NOVA ('equivalencia_publicada'), nas DUAS ações do
--    recasamento (a classificação é a mesma na prévia e na aplicação):
--      - vale para pendência cujo CÓDIGO é a ORIGEM (snapshot de
--        código de uma origem) de item HOMOLOGADO com componente de
--        destino, em conjunto PUBLICADO cuja matriz de DESTINO é a
--        matriz do histórico (target_matrix_id = matriz do
--        recasamento), na mesma instituição. Conjunto em rascunho ou
--        arquivado é ignorado. Item com destino em GRUPO (grupo_ch)
--        não resolve por esta regra: não aponta para um componente.
--        A finalidade do conjunto NÃO é filtro: 'aproveitamento',
--        'migracao' e 'alinhamento' valem igualmente — o caso aberto
--        é 'aproveitamento', e o que autoriza o uso é o conjunto
--        estar publicado com itens homologados. Itens homologados
--        com outcome 'parcial_complementacao' e componente de
--        destino também resolvem por esta regra (o casamento aponta
--        para o componente; a complementação segue registrada no
--        item do conjunto) — ponto declarado para revisão.
--      - PRECEDÊNCIA: depois de 'codigo_exato' (código exato único
--        nunca é sobrescrito) e ANTES das regras por nome
--        (code_period, code_name, name_cross_code): mapeamento
--        homologado por humano supera casamento difuso por nome.
--      - CONFLITO: se conjuntos publicados mapearem o mesmo código
--        de origem para componentes de destino DIFERENTES nesta
--        matriz, a pendência NÃO resolve por esta regra (as demais
--        regras seguem valendo) e a prévia a conta separadamente em
--        'equivalenceConflicts' — revisão humana dos conjuntos.
--        Mapeamentos para o MESMO componente vindos de mais de um
--        conjunto não são conflito: resolve, e a auditoria registra
--        o conjunto de maior versão (desempate determinístico).
--      - PRÉVIA: 'byRule' ganha o contador 'equivalencia_publicada',
--        'samples' ganha amostras da regra (com equivalenceSetId e
--        equivalenceSetVersion) e o retorno ganha
--        'equivalenceConflicts'.
--      - APLICAÇÃO: a disciplina vira 'automatico' com
--        match_rule='equivalencia_publicada' e evidência própria; o
--        evento de auditoria 'rematch' de cada disciplina carrega
--        'equivalence' {setId, setVersion, itemId, purpose} no
--        details, e o resumo por histórico inclui a regra no byRule.
--        A proposta de enriquecimento de CH divergente (genérica)
--        continua valendo; a de código divergente NÃO é gerada por
--        esta regra (o código do histórico é a codificação de origem
--        do conjunto, não um erro do componente).
--      - Como todo o recasamento, SÓ disciplinas em 'pendencia' são
--        reprocessadas: 'validado' e 'rejeitado' (decisão humana)
--        permanecem intocados.
--
-- 4. Sem esta migração, o cliente recebe a prévia SEM a regra nova do
--    servidor atual — a tela degrada (contador da regra nova
--    ausente) e nenhum dado é alterado. NENHUMA tabela nova: os
--    conjuntos já são legíveis no servidor (etapa 3a,
--    20261217200000).
--
-- Pós-checagem (rodar logado como Master, no SQL Editor ou via painel):
--   select public.vertice_student_transcripts(
--     '<institution_id>'::uuid, 'rematch_preview',
--     jsonb_build_object('matrixId','<grade01_direito_id>'::uuid));
--   (a prévia não grava nada; no caso do Direito, o esperado é
--    byRule.equivalencia_publicada = 242 e equivalenceConflicts = 0,
--    com as pendências da GRADE 01 caindo de 1.543 para ~1.301 na
--    aplicação.)
-- =====================================================================

begin;
do $$ begin
 if to_regclass('vertice_private.vertice_student_transcripts') is null then
  raise exception 'Pré-requisito ausente: históricos (20261217220000).'; end if;
 if to_regclass('vertice_private.vertice_student_transcript_entries') is null then
  raise exception 'Pré-requisito ausente: históricos (20261217220000).'; end if;
 if to_regclass('vertice_private.vertice_curricular_components') is null then
  raise exception 'Pré-requisito ausente: matrizes (20261217190000).'; end if;
 if not exists(select 1 from information_schema.columns
    where table_schema='vertice_private' and table_name='vertice_student_transcripts'
      and column_name='enrollment_semesters') then
  raise exception 'Pré-requisito ausente: semestres de vínculo (20261218180000).'; end if;
end $$;

create or replace function public.vertice_student_transcripts(p_institution uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); v_role text;
 v_write constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','coordenador','nde'];
 v_read constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa','coordenador','nde'];
 m vertice_private.vertice_curricular_matrices;
 v_course uuid; v_course_name text;
 t vertice_private.vertice_student_transcripts;
 e jsonb; v_entry uuid; v_comp uuid; v_auto int:=0; v_pend int:=0; v_prop int:=0; v_matches int; v_target uuid;
 r record; v_rule text; v_r_exact int:=0; v_r_period int:=0; v_r_name int:=0; v_r_cross int:=0; v_r_prop int:=0; v_r_eq int:=0;
 v_t_exact int; v_t_period int; v_t_name int; v_t_cross int; v_t_eq int;
 v_ideal int;
 m2 vertice_private.vertice_curricular_matrices;
 v_m_transcripts int:=0; v_m_conflicts int:=0; v_m_auto_kept int:=0; v_m_auto_unmatched int:=0;
 v_m_val_kept int:=0; v_m_val_unmatched int:=0; v_m_matched int:=0; v_m_prop int:=0;
 v_x_auto_kept int:=0; v_x_auto_unmatched int:=0; v_x_val_kept int:=0; v_x_val_unmatched int:=0; v_x_matched int:=0;
 v_relink_tx uuid;
 v_f_existing int:=0; v_f_kept int:=0; v_f_updated int:=0; v_f_codecorr int:=0; v_f_preserved int:=0;
 v_f_added int:=0; v_f_added_auto int:=0; v_f_added_pend int:=0; v_f_missing int:=0; v_f_prop int:=0;
 v_new_status text; v_changed boolean;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if p_action not in ('list','get','course_summary','course_demand','import_confirm','decide_pendency','revert_match','rematch_preview','rematch_apply','migrate_preview','migrate_apply','relink_preview','relink_apply','refresh_preview','refresh_apply') then
  raise exception 'Operação inválida.' using errcode='22023'; end if;
 if p_action in ('list','get','course_summary','course_demand') and not (v_role = any(v_read)) then
  raise exception 'Seu perfil não acessa históricos de alunos.' using errcode='42501'; end if;
 if p_action not in ('list','get','course_summary','course_demand') and not (v_role = any(v_write)) then
  raise exception 'Históricos são importados pela gestão, coordenação ou NDE.' using errcode='42501'; end if;

 if p_action='list' then
  return jsonb_build_object('canWrite', v_role=any(v_write), 'transcripts', coalesce((
   select jsonb_agg(jsonb_build_object('id',x.id,'matrixId',x.matrix_id,'courseId',x.course_id,
     'courseName',c.name,'matrixLabel',mm.label,'matrixVersion',x.matrix_version,
     'studentName',x.student_name,'enrollment',x.enrollment,'entrySemester',x.entry_semester,
     'entryMode',x.entry_mode,'declaredCompletedHours',x.declared_completed_hours,
     'classGroup',x.class_group,'overallAverage',x.overall_average,'failureCount',x.failure_count,'enrollmentSemesters',x.enrollment_semesters,
     'entryCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=x.id),
     'pendingCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=x.id and en.match_status='pendencia'),
     'createdAt',x.created_at) order by x.created_at desc)
   from vertice_private.vertice_student_transcripts x
   join public.vertice_courses c on c.id=x.course_id
   join vertice_private.vertice_curricular_matrices mm on mm.id=x.matrix_id
   where x.institution_id=p_institution
     and (v_role not in ('coordenador','nde') or exists(select 1 from public.vertice_learning_staff_scope s
       where s.user_id=uid and s.institution_id=p_institution and s.course_id=x.course_id and s.active))
  ),'[]'::jsonb));
 end if;

 if p_action='course_summary' then
  -- Raio-X do Curso: agregados SOMENTE dos históricos importados deste
  -- curso (snapshots do módulo Matrizes e Integralização 360°). A lista
  -- 'disciplines' (só disciplinas CASADAS, component_id preenchido)
  -- traz, desde 20261221090000, também alunos distintos (students),
  -- aprovados (approved: AD/AF/AC/EQ/TR, o mesmo conjunto do cliente) e
  -- a taxa de reprovação (failureRate = (RF+RN)/registros, em %), e
  -- volta COMPLETA, sem o corte de 80 — a tabela "Reprovações por
  -- disciplina" do Raio-X pagina no cliente. Leitura
  -- pura: nenhuma escrita, nenhuma tabela nova. Jubilamento calculado como
  -- na trajetória: vínculo (tempo corrido, sem desconto de trancamentos)
  -- contra a duração regular da matriz vinculada (maior período dos
  -- componentes), limite = duração × 1,5 (parâmetro a confirmar pelo
  -- regimento, MAX_INTEGRALIZATION_FACTOR no cliente).
  v_course := nullif(p_payload->>'courseId','')::uuid;
  if v_course is null then raise exception 'Curso não informado.' using errcode='22023'; end if;
  select c.name into v_course_name from public.vertice_courses c
   where c.id=v_course and c.institution_id=p_institution;
  if not found then raise exception 'Curso não encontrado nesta instituição.' using errcode='42501'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=v_course and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;
  return (
   with tx as (
    select x.* from vertice_private.vertice_student_transcripts x
     where x.institution_id=p_institution and x.course_id=v_course),
   en as (
    select en.* from vertice_private.vertice_student_transcript_entries en
     join tx on tx.id=en.transcript_id),
   jb as (
    select tx.enrollment_semesters,
      (select max(k.period) from vertice_private.vertice_curricular_components k
        where k.matrix_id=tx.matrix_id) as regular
     from tx),
   disc as (
    select k.code, k.name, k.period, count(*) as entries,
      count(distinct en.transcript_id) as students, count(en.grade) as graded,
      round(avg(en.grade),2) as avg_grade,
      count(*) filter (where en.situation = any(array['AD','AF','AC','EQ','TR'])) as approved,
      count(*) filter (where en.situation='RF') as rf,
      count(*) filter (where en.situation='RN') as rn
     from en join vertice_private.vertice_curricular_components k on k.id=en.component_id
     group by k.id, k.code, k.name, k.period)
   select jsonb_build_object(
    'courseId', v_course, 'courseName', v_course_name,
    'transcripts', (select count(*) from tx),
    'totalEntries', (select count(*) from en),
    'automaticEntries', (select count(*) from en where en.match_status='automatico'),
    'validatedEntries', (select count(*) from en where en.match_status='validado'),
    'rejectedEntries', (select count(*) from en where en.match_status='rejeitado'),
    'pendingEntries', (select count(*) from en where en.match_status='pendencia'),
    'studentsWithPending', (select count(distinct transcript_id) from en where en.match_status='pendencia'),
    'unmatchedEntries', (select count(*) from en where en.component_id is null),
    'failuresRf', (select count(*) from en where en.situation='RF'),
    'failuresRn', (select count(*) from en where en.situation='RN'),
    'studentsWithFailures', (select count(distinct transcript_id) from en where en.situation in ('RF','RN')),
    'avgOverall', (select round(avg(overall_average),2) from tx where overall_average is not null),
    'studentsWithAverage', (select count(*) from tx where overall_average is not null),
    'studentsNoAverage', (select count(*) from tx where overall_average is null),
    'studentsZeroAverage', (select count(*) from tx where overall_average = 0),
    'jubilamento', (select jsonb_build_object(
       'regular', count(*) filter (where st='regular'),
       'lastYear', count(*) filter (where st='ultimo_ano'),
       'exceeded', count(*) filter (where st='excedido'),
       'noData', count(*) filter (where st='sem_dados'))
     from (select case
        when enrollment_semesters is null or regular is null or regular<=0 then 'sem_dados'
        when ceil(regular*1.5) - enrollment_semesters < 0 then 'excedido'
        when ceil(regular*1.5) - enrollment_semesters <= 2 then 'ultimo_ano'
        else 'regular' end as st from jb) s),
    'coverageByPeriod', coalesce((select jsonb_agg(jsonb_build_object(
        'period',period,'entries',entries,'students',students) order by period)
       from (select period, count(*) as entries, count(distinct transcript_id) as students
              from en group by period) cp),'[]'::jsonb),
    'disciplines', coalesce((select jsonb_agg(jsonb_build_object(
        'code',code,'name',name,'period',period,'entries',entries,'students',students,
        'graded',graded,'approved',approved,'avgGrade',avg_grade,'rf',rf,'rn',rn,
        'failureRate', case when entries>0 then round(100.0*(rf+rn)/entries,1) end)
       order by (rf+rn) desc, entries desc, name) from disc),'[]'::jsonb),
    'latestImportAt', (select max(updated_at) from tx)
   ));
 end if;

 if p_action='course_demand' then
  -- Ensalamento — demanda e dimensionamento (Etapa 1): por matriz
  -- publicada do curso com históricos importados, quantos alunos ainda
  -- devem cada componente (não aprovaram) e quantas turmas de tamanho
  -- ideal essa demanda pede. Leitura pura; mesmos papéis e escopo da
  -- 'course_summary'. O ideal é PARÂMETRO ÚNICO: vem do payload
  -- ('idealClassSize') ou é 35 (decisão do usuário de 2026-12-20:
  -- ensalamento ideal = 35 alunos por turma). Atividades
  -- Complementares não formam turma: contadas à parte, fora do cálculo
  -- de turmas. É demanda POTENCIAL derivada dos históricos — não é a
  -- oferta oficial do semestre.
  v_course := nullif(p_payload->>'courseId','')::uuid;
  if v_course is null then raise exception 'Curso não informado.' using errcode='22023'; end if;
  v_ideal := coalesce(nullif(p_payload->>'idealClassSize','')::int, 35);
  if v_ideal < 1 or v_ideal > 500 then
   raise exception 'Tamanho ideal de turma inválido (1 a 500).' using errcode='22023'; end if;
  select c.name into v_course_name from public.vertice_courses c
   where c.id=v_course and c.institution_id=p_institution;
  if not found then raise exception 'Curso não encontrado nesta instituição.' using errcode='42501'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=v_course and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;
  return (
   with mats as (
    select mm.id, mm.label, mm.version
     from vertice_private.vertice_curricular_matrices mm
     where mm.institution_id=p_institution and mm.course_id=v_course and mm.status='published'
       and exists(select 1 from vertice_private.vertice_student_transcripts x
                   where x.institution_id=p_institution and x.matrix_id=mm.id)),
   students as (
    select x.matrix_id, count(*) as n
     from vertice_private.vertice_student_transcripts x
     join mats on mats.id=x.matrix_id
     where x.institution_id=p_institution
     group by x.matrix_id),
   approved as (
    select k.matrix_id, k.id as component_id,
      count(distinct en.transcript_id) as n
     from vertice_private.vertice_curricular_components k
     join vertice_private.vertice_student_transcript_entries en on en.component_id=k.id
     where en.situation in ('AD','AF','AC','EQ')
     group by k.matrix_id, k.id),
   failed as (
    -- reprovou SEM aprovar: tem RF/RN casado na disciplina e nenhuma
    -- aprovação nela (quem reprovou e depois aprovou conta só aprovado)
    select k.matrix_id, k.id as component_id,
      count(distinct en.transcript_id) as n
     from vertice_private.vertice_curricular_components k
     join vertice_private.vertice_student_transcript_entries en on en.component_id=k.id
     where en.situation in ('RF','RN')
       and not exists(select 1 from vertice_private.vertice_student_transcript_entries e2
                       where e2.transcript_id=en.transcript_id and e2.component_id=k.id
                         and e2.situation in ('AD','AF','AC','EQ'))
     group by k.matrix_id, k.id),
   comp as (
    select k.matrix_id, k.id as component_id, k.code, k.name, k.period, k.kind, k.hours_total,
      s.n as students,
      coalesce(ap.n,0) as approved,
      coalesce(fa.n,0) as failed,
      s.n - coalesce(ap.n,0) - coalesce(fa.n,0) as not_taken,
      s.n - coalesce(ap.n,0) as demand,
      ceil((s.n - coalesce(ap.n,0))::numeric / v_ideal)::int as classes_needed
     from vertice_private.vertice_curricular_components k
     join students s on s.matrix_id=k.matrix_id
     left join approved ap on ap.component_id=k.id
     left join failed fa on fa.component_id=k.id)
   select jsonb_build_object(
    'courseId', v_course, 'courseName', v_course_name, 'idealClassSize', v_ideal,
    'matrices', coalesce((select jsonb_agg(mj order by mj->>'matrixLabel') from (
      select jsonb_build_object(
       'matrixId', mt.id, 'matrixLabel', mt.label, 'matrixVersion', mt.version,
       'students', st.n,
       'components', coalesce((select jsonb_agg(jsonb_build_object(
          'componentId',cp.component_id,'code',cp.code,'name',cp.name,'period',cp.period,
          'kind',cp.kind,'hoursTotal',cp.hours_total,'approved',cp.approved,'failed',cp.failed,
          'notTaken',cp.not_taken,'demand',cp.demand,'classesNeeded',cp.classes_needed)
          order by cp.period, cp.name)
         from comp cp where cp.matrix_id=mt.id and cp.kind<>'atividades_complementares'),'[]'::jsonb),
       'complementary', coalesce((select jsonb_agg(jsonb_build_object(
          'componentId',cp.component_id,'code',cp.code,'name',cp.name,'period',cp.period,
          'hoursTotal',cp.hours_total,'approved',cp.approved) order by cp.period, cp.name)
         from comp cp where cp.matrix_id=mt.id and cp.kind='atividades_complementares'),'[]'::jsonb),
       'totals', (select jsonb_build_object(
          'approved',coalesce(sum(cp.approved),0),'failed',coalesce(sum(cp.failed),0),
          'notTaken',coalesce(sum(cp.not_taken),0),'demand',coalesce(sum(cp.demand),0),
          'classesNeeded',coalesce(sum(cp.classes_needed),0))
         from comp cp where cp.matrix_id=mt.id and cp.kind<>'atividades_complementares')
      ) as mj
      from mats mt join students st on st.matrix_id=mt.id) q),'[]'::jsonb),
    'totals', jsonb_build_object(
       'students', coalesce((select sum(n) from students),0),
       'demand', coalesce((select sum(demand) from comp where kind<>'atividades_complementares'),0),
       'classesNeeded', coalesce((select sum(classes_needed) from comp where kind<>'atividades_complementares'),0))
   ));
 end if;

 if p_action in ('rematch_preview','rematch_apply') then
  -- Recasamento de pendências por matriz: reprocessa SOMENTE as
  -- disciplinas hoje em pendência dos históricos vinculados à matriz
  -- publicada, com as regras codigo_exato → equivalencia_publicada →
  -- code_period → code_name → name_cross_code (PR B: código ausente na
  -- matriz; nome exato + mesma CH + mesmo período, candidato único).
  -- PR C: nas regras de nome (code_name e name_cross_code), a
  -- comparação ignora TODOS os espaços dos dois lados — o parser do
  -- hisd funde palavras do nome gravado ("ANATOMIAHUMANA") e a matriz
  -- tem o nome limpo. equivalencia_publicada (migração 20261222210000):
  -- código do histórico que é ORIGEM de item homologado de conjunto
  -- PUBLICADO com destino nesta matriz resolve para o componente do
  -- item; conflito entre conjuntos (mesmo código, destinos
  -- diferentes) não resolve por esta regra e a prévia o conta em
  -- 'equivalenceConflicts'.
  -- A classificação é a MESMA na prévia (sem escrita) e na aplicação.
  select * into m from vertice_private.vertice_curricular_matrices
   where id=(p_payload->>'matrixId')::uuid and institution_id=p_institution;
  if not found then raise exception 'Matriz não encontrada nesta instituição.' using errcode='42501'; end if;
  if m.status<>'published' then raise exception 'Recasamento só em matriz publicada.' using errcode='22023'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=m.course_id and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;

  if p_action='rematch_preview' then
   return (
    with pend as (
     select en.id as entry_id, en.transcript_id, en.period, en.code, en.name, en.hours,
            tx.student_name, tx.enrollment
      from vertice_private.vertice_student_transcript_entries en
      join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
      where tx.institution_id=p_institution and tx.matrix_id=m.id and en.match_status='pendencia'),
    cand as (
     select p.*,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code) as n_code,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code) as code_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.period=p.period) as n_period,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.period=p.period) as period_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_name,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as name_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_cross,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target,
      (select count(distinct i.target_component_id)
         from vertice_private.vertice_equivalence_sets s
         join vertice_private.vertice_equivalence_items i on i.set_id=s.id
           and i.state='homologada' and i.target_component_id is not null
         join vertice_private.vertice_equivalence_item_sources o on o.item_id=i.id
        where s.institution_id=p_institution and s.status='published' and s.target_matrix_id=m.id
          and upper(btrim(o.source_code_snapshot))=upper(btrim(p.code))) as n_eq,
      (select (array_agg(i.target_component_id order by s.version desc, s.published_at desc))[1]
         from vertice_private.vertice_equivalence_sets s
         join vertice_private.vertice_equivalence_items i on i.set_id=s.id
           and i.state='homologada' and i.target_component_id is not null
         join vertice_private.vertice_equivalence_item_sources o on o.item_id=i.id
        where s.institution_id=p_institution and s.status='published' and s.target_matrix_id=m.id
          and upper(btrim(o.source_code_snapshot))=upper(btrim(p.code))) as eq_target,
      (select (array_agg(jsonb_build_object('setId',s.id,'setVersion',s.version,'itemId',i.id,'purpose',s.purpose)
                order by s.version desc, s.published_at desc))[1]
         from vertice_private.vertice_equivalence_sets s
         join vertice_private.vertice_equivalence_items i on i.set_id=s.id
           and i.state='homologada' and i.target_component_id is not null
         join vertice_private.vertice_equivalence_item_sources o on o.item_id=i.id
        where s.institution_id=p_institution and s.status='published' and s.target_matrix_id=m.id
          and upper(btrim(o.source_code_snapshot))=upper(btrim(p.code))) as eq_info
     from pend p),
    classified as (
     select c.*,
      case when c.n_code=1 then 'codigo_exato'
           when c.n_eq=1 then 'equivalencia_publicada'
           when c.n_code>1 and c.n_period=1 then 'code_period'
           when c.n_code>1 and c.n_name=1 then 'code_name'
           when c.n_code=0 and c.n_cross=1 then 'name_cross_code' end as rule,
      case when c.n_code=1 then c.code_target
           when c.n_eq=1 then c.eq_target
           when c.n_code>1 and c.n_period=1 then c.period_target
           when c.n_code>1 and c.n_name=1 then c.name_target
           when c.n_code=0 and c.n_cross=1 then c.cross_target end as target_id
     from cand c)
    select jsonb_build_object(
     'matrixId', m.id, 'courseId', m.course_id,
     'courseName', (select c.name from public.vertice_courses c where c.id=m.course_id),
     'matrixLabel', m.label, 'matrixVersion', m.version,
     'totalPending', (select count(*) from classified),
     'resolvable', (select count(*) from classified where rule is not null),
     'stillPending', (select count(*) from classified where rule is null),
     'byRule', jsonb_build_object(
       'codigo_exato', (select count(*) from classified where rule='codigo_exato'),
       'code_period', (select count(*) from classified where rule='code_period'),
       'code_name', (select count(*) from classified where rule='code_name'),
       'name_cross_code', (select count(*) from classified where rule='name_cross_code'),
       'equivalencia_publicada', (select count(*) from classified where rule='equivalencia_publicada')),
     'equivalenceConflicts', (select count(*) from classified where n_eq>1),
     'samples', jsonb_build_object(
       'codigo_exato', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.rule='codigo_exato' limit 5) q),'[]'::jsonb),
       'code_period', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.rule='code_period' limit 5) q),'[]'::jsonb),
       'code_name', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.rule='code_name' limit 5) q),'[]'::jsonb),
       'name_cross_code', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.rule='name_cross_code' limit 5) q),'[]'::jsonb),
       'equivalencia_publicada', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total,
            'equivalenceSetId',cl.eq_info->>'setId','equivalenceSetVersion',(cl.eq_info->>'setVersion')::int) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.rule='equivalencia_publicada' limit 5) q),'[]'::jsonb))
    ));
  end if;

  -- rematch_apply: mesma classificação, histórico a histórico, para
  -- gravar a auditoria por disciplina e o resumo por histórico.
  v_r_exact:=0; v_r_period:=0; v_r_name:=0; v_r_cross:=0; v_r_prop:=0; v_r_eq:=0;
  for t in select distinct tx.* from vertice_private.vertice_student_transcripts tx
     join vertice_private.vertice_student_transcript_entries en on en.transcript_id=tx.id
     where tx.institution_id=p_institution and tx.matrix_id=m.id and en.match_status='pendencia'
   loop
   v_t_exact:=0; v_t_period:=0; v_t_name:=0; v_t_cross:=0; v_t_eq:=0;
   for r in
    with pend as (
     select en.id as entry_id, en.period, en.code, en.name, en.hours
      from vertice_private.vertice_student_transcript_entries en
      where en.transcript_id=t.id and en.match_status='pendencia'),
    cand as (
     select p.*,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code) as n_code,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code) as code_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.period=p.period) as n_period,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.period=p.period) as period_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_name,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as name_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_cross,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target,
      (select count(distinct i.target_component_id)
         from vertice_private.vertice_equivalence_sets s
         join vertice_private.vertice_equivalence_items i on i.set_id=s.id
           and i.state='homologada' and i.target_component_id is not null
         join vertice_private.vertice_equivalence_item_sources o on o.item_id=i.id
        where s.institution_id=p_institution and s.status='published' and s.target_matrix_id=m.id
          and upper(btrim(o.source_code_snapshot))=upper(btrim(p.code))) as n_eq,
      (select (array_agg(i.target_component_id order by s.version desc, s.published_at desc))[1]
         from vertice_private.vertice_equivalence_sets s
         join vertice_private.vertice_equivalence_items i on i.set_id=s.id
           and i.state='homologada' and i.target_component_id is not null
         join vertice_private.vertice_equivalence_item_sources o on o.item_id=i.id
        where s.institution_id=p_institution and s.status='published' and s.target_matrix_id=m.id
          and upper(btrim(o.source_code_snapshot))=upper(btrim(p.code))) as eq_target,
      (select (array_agg(jsonb_build_object('setId',s.id,'setVersion',s.version,'itemId',i.id,'purpose',s.purpose)
                order by s.version desc, s.published_at desc))[1]
         from vertice_private.vertice_equivalence_sets s
         join vertice_private.vertice_equivalence_items i on i.set_id=s.id
           and i.state='homologada' and i.target_component_id is not null
         join vertice_private.vertice_equivalence_item_sources o on o.item_id=i.id
        where s.institution_id=p_institution and s.status='published' and s.target_matrix_id=m.id
          and upper(btrim(o.source_code_snapshot))=upper(btrim(p.code))) as eq_info
     from pend p),
    classified as (
     select c.*,
      case when c.n_code=1 then 'codigo_exato'
           when c.n_eq=1 then 'equivalencia_publicada'
           when c.n_code>1 and c.n_period=1 then 'code_period'
           when c.n_code>1 and c.n_name=1 then 'code_name'
           when c.n_code=0 and c.n_cross=1 then 'name_cross_code' end as rule,
      case when c.n_code=1 then c.code_target
           when c.n_eq=1 then c.eq_target
           when c.n_code>1 and c.n_period=1 then c.period_target
           when c.n_code>1 and c.n_name=1 then c.name_target
           when c.n_code=0 and c.n_cross=1 then c.cross_target end as target_id
     from cand c)
    select cl.*, k.code as target_code, k.hours_total as target_hours
     from classified cl
     left join vertice_private.vertice_curricular_components k on k.id=cl.target_id
     where cl.rule is not null
   loop
    update vertice_private.vertice_student_transcript_entries
     set match_status='automatico', component_id=r.target_id, match_rule=r.rule,
         evidence=case r.rule
           when 'codigo_exato' then 'Recasamento: código exato único na matriz publicada.'
           when 'code_period' then 'Recasamento: código duplicado na matriz; o período cursado ('||r.period||'º) aponta um único candidato.'
           when 'code_name' then 'Recasamento: código duplicado na matriz; nome (comparação sem espaços) e mesma CH apontam um único candidato.'
           when 'name_cross_code' then 'Recasamento: código do histórico não consta na matriz; nome (comparação sem espaços), mesma CH e mesmo período cursado ('||r.period||'º) apontam um único candidato (codificação de outra geração).'
           when 'equivalencia_publicada' then 'Recasamento: código do histórico é origem de item homologado em conjunto de equivalências publicado (conjunto v'||(r.eq_info->>'setVersion')||') para este componente.'
           end
     where id=r.entry_id and match_status='pendencia';
    if not found then continue; end if;
    -- enriquecimento: CH do histórico diverge da matriz casada por código
    insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
    select p_institution,m.id,k.id,'hours',k.hours_total::text,r.hours::text,'Recasamento: histórico informa CH divergente para o mesmo código.'
      from vertice_private.vertice_curricular_components k where k.id=r.target_id and k.hours_total<>r.hours
    on conflict do nothing;
    if found then v_r_prop:=v_r_prop+1; end if;
    -- enriquecimento: casamento por nome com código divergente registra
    -- o código do histórico como proposta para o componente (como o
    -- casamento 'nome_ch' do import_confirm faz)
    insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
    select p_institution,m.id,k.id,'code',k.code,r.code,'Recasamento: histórico informa código divergente para a mesma disciplina (nome, CH e período idênticos).'
      from vertice_private.vertice_curricular_components k where k.id=r.target_id and r.rule='name_cross_code'
    on conflict do nothing;
    if found then v_r_prop:=v_r_prop+1; end if;
    insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
    values(t.id,r.entry_id,'rematch',uid,jsonb_build_object('rule',r.rule,'componentId',r.target_id,
      'componentCode',r.target_code,'via','rematch_apply')
      || case when r.rule in ('code_name','name_cross_code')
           then jsonb_build_object('nameComparison','sem_espacos') else '{}'::jsonb end
      || case when r.rule='equivalencia_publicada'
           then jsonb_build_object('equivalence',r.eq_info) else '{}'::jsonb end);
    if r.rule='codigo_exato' then v_r_exact:=v_r_exact+1; v_t_exact:=v_t_exact+1;
    elsif r.rule='code_period' then v_r_period:=v_r_period+1; v_t_period:=v_t_period+1;
    elsif r.rule='code_name' then v_r_name:=v_r_name+1; v_t_name:=v_t_name+1;
    elsif r.rule='equivalencia_publicada' then v_r_eq:=v_r_eq+1; v_t_eq:=v_t_eq+1;
    else v_r_cross:=v_r_cross+1; v_t_cross:=v_t_cross+1; end if;
   end loop;
   if v_t_exact+v_t_period+v_t_name+v_t_cross+v_t_eq>0 then
    insert into vertice_private.vertice_student_transcript_audit(transcript_id,action,actor_id,details)
    values(t.id,'rematch',uid,jsonb_build_object('summary',true,'matched',v_t_exact+v_t_period+v_t_name+v_t_cross+v_t_eq,
      'byRule',jsonb_build_object('codigo_exato',v_t_exact,'code_period',v_t_period,'code_name',v_t_name,'name_cross_code',v_t_cross,'equivalencia_publicada',v_t_eq)));
   end if;
  end loop;
  return jsonb_build_object('matrixId',m.id,'matched',v_r_exact+v_r_period+v_r_name+v_r_cross+v_r_eq,
   'byRule',jsonb_build_object('codigo_exato',v_r_exact,'code_period',v_r_period,'code_name',v_r_name,'name_cross_code',v_r_cross,'equivalencia_publicada',v_r_eq),
   'proposals',v_r_prop,
   'stillPending',(select count(*) from vertice_private.vertice_student_transcript_entries en
     join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
     where tx.institution_id=p_institution and tx.matrix_id=m.id and en.match_status='pendencia'));
 end if;

 if p_action in ('migrate_preview','migrate_apply') then
  -- Migração de históricos entre versões da mesma grade: re-vincula os
  -- históricos da matriz de ORIGEM (tipicamente a versão arquivada) à
  -- matriz de DESTINO (a publicada atual) e REFAZ o casamento no lugar,
  -- sem criar nenhum registro novo de histórico. A classificação é a
  -- do recasamento (codigo_exato → code_period → code_name →
  -- name_cross_code, nomes sem espaços), calculada contra os
  -- componentes do DESTINO:
  --   pendencia  → resolvida vira 'automatico' (como no rematch_apply,
  --     com propostas de enriquecimento e auditoria 'rematch' com
  --     via='matrix_migration'); não resolvida segue pendência;
  --   automatico → resolvida aponta para o componente correspondente
  --     do destino e segue 'automatico'; não resolvida volta a
  --     'pendencia' (o componente da versão antiga não existe na nova);
  --   validado   → resolvida aponta para o componente do destino e a
  --     DECISÃO HUMANA fica intacta (status, decided_by/at e
  --     justificativa não mudam); não resolvida volta a 'pendencia'
  --     com a decisão anterior preservada no details da auditoria;
  --   rejeitado  → decisão humana de não vincular: não é tocada, só o
  --     histórico muda de versão.
  -- Histórico cuja matrícula JÁ tem registro na matriz de destino
  -- (ex.: duplicata de reimportação) é PULADO e contado em
  -- 'conflicts' — a migração nunca duplica nem funde registros.
  select * into m from vertice_private.vertice_curricular_matrices
   where id=(p_payload->>'fromMatrixId')::uuid and institution_id=p_institution;
  if not found then raise exception 'Matriz de origem não encontrada nesta instituição.' using errcode='42501'; end if;
  select * into m2 from vertice_private.vertice_curricular_matrices
   where id=(p_payload->>'toMatrixId')::uuid and institution_id=p_institution;
  if not found then raise exception 'Matriz de destino não encontrada nesta instituição.' using errcode='42501'; end if;
  if m2.id=m.id then raise exception 'Origem e destino são a mesma matriz.' using errcode='22023'; end if;
  if m2.course_id<>m.course_id or m2.label<>m.label then
   raise exception 'A migração só vale entre versões da mesma grade (mesmo curso e mesmo rótulo).' using errcode='22023'; end if;
  if m2.status<>'published' then raise exception 'A matriz de destino precisa estar publicada.' using errcode='22023'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=m.course_id and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;

  if p_action='migrate_preview' then
   return (
    with src as (
     select tx.* from vertice_private.vertice_student_transcripts tx
      where tx.institution_id=p_institution and tx.matrix_id=m.id),
    mig as (
     select s.* from src s
      where not exists(select 1 from vertice_private.vertice_student_transcripts d
        where d.institution_id=p_institution and d.matrix_id=m2.id and d.enrollment=s.enrollment)),
    base as (
     select en.id as entry_id, en.transcript_id, en.match_status, en.period, en.code, en.name, en.hours,
            tx.student_name, tx.enrollment
      from vertice_private.vertice_student_transcript_entries en
      join mig tx on tx.id=en.transcript_id
      where en.match_status in ('pendencia','automatico','validado')),
    cand as (
     select p.*,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as n_code,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as code_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as n_period,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as period_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_name,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as name_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_cross,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target
     from base p),
    classified as (
     select c.*,
      case when c.n_code=1 then 'codigo_exato'
           when c.n_code>1 and c.n_period=1 then 'code_period'
           when c.n_code>1 and c.n_name=1 then 'code_name'
           when c.n_code=0 and c.n_cross=1 then 'name_cross_code' end as rule,
      case when c.n_code=1 then c.code_target
           when c.n_code>1 and c.n_period=1 then c.period_target
           when c.n_code>1 and c.n_name=1 then c.name_target
           when c.n_code=0 and c.n_cross=1 then c.cross_target end as target_id
     from cand c)
    select jsonb_build_object(
     'fromMatrixId', m.id, 'fromVersion', m.version,
     'toMatrixId', m2.id, 'toVersion', m2.version,
     'courseId', m.course_id,
     'courseName', (select c.name from public.vertice_courses c where c.id=m.course_id),
     'matrixLabel', m.label,
     'transcripts', (select count(*) from src),
     'conflicts', (select count(*) from src) - (select count(*) from mig),
     'migratable', (select count(*) from mig),
     'automaticKept', (select count(*) from classified where match_status='automatico' and rule is not null),
     'automaticUnmatched', (select count(*) from classified where match_status='automatico' and rule is null),
     'validatedKept', (select count(*) from classified where match_status='validado' and rule is not null),
     'validatedUnmatched', (select count(*) from classified where match_status='validado' and rule is null),
     'rejectedPreserved', (select count(*) from vertice_private.vertice_student_transcript_entries en
        join mig tx on tx.id=en.transcript_id where en.match_status='rejeitado'),
     'pendingBefore', (select count(*) from classified where match_status='pendencia'),
     'pendingResolved', (select count(*) from classified where match_status='pendencia' and rule is not null),
     'pendingAfter', (select count(*) from classified where rule is null),
     'byRule', jsonb_build_object(
       'codigo_exato', (select count(*) from classified where rule='codigo_exato'),
       'code_period', (select count(*) from classified where rule='code_period'),
       'code_name', (select count(*) from classified where rule='code_name'),
       'name_cross_code', (select count(*) from classified where rule='name_cross_code')),
     'samples', jsonb_build_object(
       'codigo_exato', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='codigo_exato' limit 5) q),'[]'::jsonb),
       'code_period', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='code_period' limit 5) q),'[]'::jsonb),
       'code_name', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='code_name' limit 5) q),'[]'::jsonb),
       'name_cross_code', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='name_cross_code' limit 5) q),'[]'::jsonb))
    ));
  end if;

  -- migrate_apply: mesma classificação, histórico a histórico.
  v_m_transcripts:=0; v_m_conflicts:=0; v_m_auto_kept:=0; v_m_auto_unmatched:=0;
  v_m_val_kept:=0; v_m_val_unmatched:=0; v_m_matched:=0; v_m_prop:=0;
  v_r_exact:=0; v_r_period:=0; v_r_name:=0; v_r_cross:=0;
  select count(*) into v_m_conflicts from vertice_private.vertice_student_transcripts tx
   where tx.institution_id=p_institution and tx.matrix_id=m.id
     and exists(select 1 from vertice_private.vertice_student_transcripts d
       where d.institution_id=p_institution and d.matrix_id=m2.id and d.enrollment=tx.enrollment);
  for t in select tx.* from vertice_private.vertice_student_transcripts tx
     where tx.institution_id=p_institution and tx.matrix_id=m.id
       and not exists(select 1 from vertice_private.vertice_student_transcripts d
         where d.institution_id=p_institution and d.matrix_id=m2.id and d.enrollment=tx.enrollment)
   loop
   v_x_auto_kept:=0; v_x_auto_unmatched:=0; v_x_val_kept:=0; v_x_val_unmatched:=0; v_x_matched:=0;
   for r in
    with base as (
     select en.id as entry_id, en.match_status, en.component_id as old_component_id,
            en.decided_by as old_decided_by, en.justification as old_justification,
            en.period, en.code, en.name, en.hours
      from vertice_private.vertice_student_transcript_entries en
      where en.transcript_id=t.id and en.match_status in ('pendencia','automatico','validado')),
    cand as (
     select p.*,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as n_code,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as code_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as n_period,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as period_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_name,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as name_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_cross,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target
     from base p),
    classified as (
     select c.*,
      case when c.n_code=1 then 'codigo_exato'
           when c.n_code>1 and c.n_period=1 then 'code_period'
           when c.n_code>1 and c.n_name=1 then 'code_name'
           when c.n_code=0 and c.n_cross=1 then 'name_cross_code' end as rule,
      case when c.n_code=1 then c.code_target
           when c.n_code>1 and c.n_period=1 then c.period_target
           when c.n_code>1 and c.n_name=1 then c.name_target
           when c.n_code=0 and c.n_cross=1 then c.cross_target end as target_id
     from cand c)
    select cl.*, k.code as target_code, k.hours_total as target_hours
     from classified cl
     left join vertice_private.vertice_curricular_components k on k.id=cl.target_id
   loop
    if r.match_status='validado' then
     if r.target_id is not null then
      update vertice_private.vertice_student_transcript_entries
       set component_id=r.target_id where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_migration',uid,jsonb_build_object('kind','validated_remapped',
        'rule',r.rule,'fromComponentId',r.old_component_id,'toComponentId',r.target_id,
        'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_val_kept:=v_m_val_kept+1; v_x_val_kept:=v_x_val_kept+1;
     else
      update vertice_private.vertice_student_transcript_entries
       set match_status='pendencia', component_id=null, decided_by=null, decided_at=null, justification=null,
           match_rule='divergente',
           evidence='Migração de matriz: o componente validado não foi encontrado na nova versão; a decisão humana anterior está preservada na auditoria.'
       where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_migration',uid,jsonb_build_object('kind','validated_unmatched',
        'previousComponentId',r.old_component_id,'previousDecidedBy',r.old_decided_by,
        'previousJustification',r.old_justification,'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_val_unmatched:=v_m_val_unmatched+1; v_x_val_unmatched:=v_x_val_unmatched+1;
     end if;
    elsif r.match_status='automatico' then
     if r.target_id is not null then
      update vertice_private.vertice_student_transcript_entries
       set component_id=r.target_id, match_rule=r.rule,
           evidence='Migração de matriz: casamento refeito na nova versão da grade ('||r.rule||').'
       where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_migration',uid,jsonb_build_object('kind','automatic_remapped',
        'rule',r.rule,'fromComponentId',r.old_component_id,'toComponentId',r.target_id,
        'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_auto_kept:=v_m_auto_kept+1; v_x_auto_kept:=v_x_auto_kept+1;
     else
      update vertice_private.vertice_student_transcript_entries
       set match_status='pendencia', component_id=null, match_rule='divergente',
           evidence='Migração de matriz: sem candidato único na nova versão da grade; validação humana necessária.'
       where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_migration',uid,jsonb_build_object('kind','automatic_unmatched',
        'previousComponentId',r.old_component_id,'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_auto_unmatched:=v_m_auto_unmatched+1; v_x_auto_unmatched:=v_x_auto_unmatched+1;
     end if;
    elsif r.target_id is not null then
     -- pendencia resolvida pela classificação: mesmo tratamento do
     -- rematch_apply (status, evidência, propostas, auditoria 'rematch').
     update vertice_private.vertice_student_transcript_entries
      set match_status='automatico', component_id=r.target_id, match_rule=r.rule,
          evidence=case r.rule
            when 'codigo_exato' then 'Recasamento: código exato único na matriz publicada.'
            when 'code_period' then 'Recasamento: código duplicado na matriz; o período cursado ('||r.period||'º) aponta um único candidato.'
            when 'code_name' then 'Recasamento: código duplicado na matriz; nome (comparação sem espaços) e mesma CH apontam um único candidato.'
            when 'name_cross_code' then 'Recasamento: código do histórico não consta na matriz; nome (comparação sem espaços), mesma CH e mesmo período cursado ('||r.period||'º) apontam um único candidato (codificação de outra geração).'
            end
      where id=r.entry_id and match_status='pendencia';
     if not found then continue; end if;
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,m2.id,k.id,'hours',k.hours_total::text,r.hours::text,'Recasamento: histórico informa CH divergente para o mesmo código.'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and k.hours_total<>r.hours
     on conflict do nothing;
     if found then v_m_prop:=v_m_prop+1; end if;
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,m2.id,k.id,'code',k.code,r.code,'Recasamento: histórico informa código divergente para a mesma disciplina (nome, CH e período idênticos).'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and r.rule='name_cross_code'
     on conflict do nothing;
     if found then v_m_prop:=v_m_prop+1; end if;
     insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
     values(t.id,r.entry_id,'rematch',uid,jsonb_build_object('rule',r.rule,'componentId',r.target_id,
       'componentCode',r.target_code,'via','matrix_migration')
       || case when r.rule in ('code_name','name_cross_code')
            then jsonb_build_object('nameComparison','sem_espacos') else '{}'::jsonb end);
     if r.rule='codigo_exato' then v_r_exact:=v_r_exact+1;
     elsif r.rule='code_period' then v_r_period:=v_r_period+1;
     elsif r.rule='code_name' then v_r_name:=v_r_name+1;
     else v_r_cross:=v_r_cross+1; end if;
     v_m_matched:=v_m_matched+1; v_x_matched:=v_x_matched+1;
    end if;
   end loop;
   update vertice_private.vertice_student_transcripts
    set matrix_id=m2.id, matrix_version=m2.version, updated_at=now()
    where id=t.id;
   v_m_transcripts:=v_m_transcripts+1;
   insert into vertice_private.vertice_student_transcript_audit(transcript_id,action,actor_id,details)
   values(t.id,'matrix_migration',uid,jsonb_build_object('summary',true,
     'fromMatrixId',m.id,'fromVersion',m.version,'toMatrixId',m2.id,'toVersion',m2.version,
     'automaticKept',v_x_auto_kept,'automaticUnmatched',v_x_auto_unmatched,
     'validatedKept',v_x_val_kept,'validatedUnmatched',v_x_val_unmatched,'matched',v_x_matched,
     'stillPending',(select count(*) from vertice_private.vertice_student_transcript_entries en
       where en.transcript_id=t.id and en.match_status='pendencia')));
  end loop;
  return jsonb_build_object('fromMatrixId',m.id,'fromVersion',m.version,
   'toMatrixId',m2.id,'toVersion',m2.version,
   'transcriptsMigrated',v_m_transcripts,'conflictsSkipped',v_m_conflicts,
   'automaticKept',v_m_auto_kept,'automaticUnmatched',v_m_auto_unmatched,
   'validatedKept',v_m_val_kept,'validatedUnmatched',v_m_val_unmatched,
   'matched',v_m_matched,
   'byRule',jsonb_build_object('codigo_exato',v_r_exact,'code_period',v_r_period,'code_name',v_r_name,'name_cross_code',v_r_cross),
   'proposals',v_m_prop,
   'stillPending',(select count(*) from vertice_private.vertice_student_transcript_entries en
     join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
     where tx.institution_id=p_institution and tx.matrix_id=m2.id and en.match_status='pendencia'));
 end if;

 if p_action in ('relink_preview','relink_apply') then
  -- Re-vinculação direta de históricos a OUTRA MATRIZ do mesmo
  -- curso (erro de vínculo de grade): re-vincula os históricos da
  -- matriz de ORIGEM à matriz de DESTINO publicada e REFAZ o
  -- casamento no lugar, sem criar nenhum registro novo de histórico.
  -- Diferente da migração entre versões (migrate_*), o rótulo é
  -- livre: origem e destino são GRADES diferentes do mesmo curso.
  -- A classificação é a do recasamento (codigo_exato → code_period →
  -- code_name → name_cross_code, nomes sem espaços), calculada
  -- contra os componentes do DESTINO, com o mesmo tratamento da
  -- migração entre versões:
  --   pendencia  → resolvida vira 'automatico' (como no
  --     rematch_apply, com propostas de enriquecimento e auditoria
  --     'rematch' com via='matrix_relink'); não resolvida segue
  --     pendência — nunca é apagada;
  --   automatico → resolvida aponta para o componente correspondente
  --     do destino e segue 'automatico'; não resolvida volta a
  --     'pendencia' (o componente da grade antiga não existe no
  --     destino);
  --   validado   → resolvida aponta para o componente do destino e
  --     a DECISÃO HUMANA fica intacta (status, decided_by/at e
  --     justificativa não mudam); não resolvida vira PENDÊNCIA
  --     SINALIZADA: volta a 'pendencia' com evidência própria e a
  --     decisão anterior preservada no details da auditoria — a
  --     prévia a sinaliza por histórico (validatedUnmatched);
  --   rejeitado  → decisão humana de não vincular: não é tocada, só
  --     o histórico muda de matriz.
  -- Histórico cuja matrícula JÁ tem registro na matriz de destino
  -- (ex.: duplicata de reimportação) é PULADO e contado em
  -- 'conflicts' no lote — a re-vinculação nunca duplica nem funde
  -- registros; no modo individual (transcriptId no payload), o
  -- conflito recusa a aplicação.
  select * into m from vertice_private.vertice_curricular_matrices
   where id=(p_payload->>'fromMatrixId')::uuid and institution_id=p_institution;
  if not found then raise exception 'Matriz de origem não encontrada nesta instituição.' using errcode='42501'; end if;
  select * into m2 from vertice_private.vertice_curricular_matrices
   where id=(p_payload->>'toMatrixId')::uuid and institution_id=p_institution;
  if not found then raise exception 'Matriz de destino não encontrada nesta instituição.' using errcode='42501'; end if;
  if m2.id=m.id then raise exception 'Origem e destino são a mesma matriz.' using errcode='22023'; end if;
  if m2.course_id<>m.course_id then
   raise exception 'A re-vinculação só vale entre matrizes do mesmo curso (a troca de curso é outro ato acadêmico).' using errcode='22023'; end if;
  if m2.status<>'published' then raise exception 'A matriz de destino precisa estar publicada.' using errcode='22023'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=m.course_id and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;

  -- Modo individual: transcriptId no payload restringe a operação a
  -- UM histórico. Ele precisa estar na ORIGEM: já no destino ou fora
  -- dela, a operação recusa (aplicar de novo não muda nada).
  v_relink_tx := nullif(p_payload->>'transcriptId','')::uuid;
  if v_relink_tx is not null then
   if exists(select 1 from vertice_private.vertice_student_transcripts tx
        where tx.id=v_relink_tx and tx.institution_id=p_institution and tx.matrix_id=m2.id) then
    raise exception 'O histórico já está vinculado à matriz de destino.' using errcode='22023'; end if;
   if not exists(select 1 from vertice_private.vertice_student_transcripts tx
        where tx.id=v_relink_tx and tx.institution_id=p_institution and tx.matrix_id=m.id) then
    raise exception 'Histórico não encontrado na matriz de origem.' using errcode='42501'; end if;
  end if;

  if p_action='relink_preview' then
   return (
    with src as (
     select tx.* from vertice_private.vertice_student_transcripts tx
      where tx.institution_id=p_institution and tx.matrix_id=m.id
        and (v_relink_tx is null or tx.id=v_relink_tx)),
    mig as (
     select s.* from src s
      where not exists(select 1 from vertice_private.vertice_student_transcripts d
        where d.institution_id=p_institution and d.matrix_id=m2.id and d.enrollment=s.enrollment)),
    base as (
     select en.id as entry_id, en.transcript_id, en.match_status, en.period, en.code, en.name, en.hours,
            tx.student_name, tx.enrollment
      from vertice_private.vertice_student_transcript_entries en
      join mig tx on tx.id=en.transcript_id
      where en.match_status in ('pendencia','automatico','validado')),
    cand as (
     select p.*,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as n_code,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as code_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as n_period,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as period_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_name,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as name_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_cross,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target
     from base p),
    classified as (
     select c.*,
      case when c.n_code=1 then 'codigo_exato'
           when c.n_code>1 and c.n_period=1 then 'code_period'
           when c.n_code>1 and c.n_name=1 then 'code_name'
           when c.n_code=0 and c.n_cross=1 then 'name_cross_code' end as rule,
      case when c.n_code=1 then c.code_target
           when c.n_code>1 and c.n_period=1 then c.period_target
           when c.n_code>1 and c.n_name=1 then c.name_target
           when c.n_code=0 and c.n_cross=1 then c.cross_target end as target_id
     from cand c),
    per_tx as (
     select cl.transcript_id,
       count(*) filter (where cl.rule is not null) as matched,
       count(*) filter (where cl.rule is null) as still_pending,
       count(*) filter (where cl.match_status='validado' and cl.rule is not null) as val_kept,
       count(*) filter (where cl.match_status='validado' and cl.rule is null) as val_unmatched
      from classified cl group by cl.transcript_id),
    rej as (
     select en.transcript_id, count(*) as n
      from vertice_private.vertice_student_transcript_entries en
      join mig tx on tx.id=en.transcript_id
      where en.match_status='rejeitado' group by en.transcript_id)
    select jsonb_build_object(
     'fromMatrixId', m.id, 'fromVersion', m.version,
     'toMatrixId', m2.id, 'toVersion', m2.version,
     'courseId', m.course_id,
     'courseName', (select c.name from public.vertice_courses c where c.id=m.course_id),
     'fromLabel', m.label, 'toLabel', m2.label,
     'transcripts', (select count(*) from src),
     'conflicts', (select count(*) from src) - (select count(*) from mig),
     'relinkable', (select count(*) from mig),
     'automaticKept', (select count(*) from classified where match_status='automatico' and rule is not null),
     'automaticUnmatched', (select count(*) from classified where match_status='automatico' and rule is null),
     'validatedKept', (select count(*) from classified where match_status='validado' and rule is not null),
     'validatedUnmatched', (select count(*) from classified where match_status='validado' and rule is null),
     'rejectedPreserved', (select count(*) from vertice_private.vertice_student_transcript_entries en
        join mig tx on tx.id=en.transcript_id where en.match_status='rejeitado'),
     'pendingBefore', (select count(*) from classified where match_status='pendencia'),
     'pendingResolved', (select count(*) from classified where match_status='pendencia' and rule is not null),
     'pendingAfter', (select count(*) from classified where rule is null),
     'byRule', jsonb_build_object(
       'codigo_exato', (select count(*) from classified where rule='codigo_exato'),
       'code_period', (select count(*) from classified where rule='code_period'),
       'code_name', (select count(*) from classified where rule='code_name'),
       'name_cross_code', (select count(*) from classified where rule='name_cross_code')),
     'samples', jsonb_build_object(
       'codigo_exato', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='codigo_exato' limit 5) q),'[]'::jsonb),
       'code_period', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='code_period' limit 5) q),'[]'::jsonb),
       'code_name', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='code_name' limit 5) q),'[]'::jsonb),
       'name_cross_code', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('enrollment',cl.enrollment,'studentName',cl.student_name,
            'entryCode',cl.code,'entryName',cl.name,'entryPeriod',cl.period,'entryHours',cl.hours,
            'componentCode',k.code,'componentName',k.name,'componentPeriod',k.period,'componentHours',k.hours_total) as s
           from classified cl join vertice_private.vertice_curricular_components k on k.id=cl.target_id
           where cl.match_status='pendencia' and cl.rule='name_cross_code' limit 5) q),'[]'::jsonb)),
     'transcriptsDetail', coalesce((select jsonb_agg(td order by td->>'enrollment') from (
        select jsonb_build_object(
          'transcriptId', s.id, 'enrollment', s.enrollment,
          'conflict', not exists(select 1 from mig g where g.id=s.id),
          'entries', (select count(*) from vertice_private.vertice_student_transcript_entries en
            where en.transcript_id=s.id),
          'matched', coalesce(pt.matched,0), 'stillPending', coalesce(pt.still_pending,0),
          'validatedKept', coalesce(pt.val_kept,0), 'validatedUnmatched', coalesce(pt.val_unmatched,0),
          'rejectedPreserved', coalesce(rj.n,0)) as td
         from src s
         left join per_tx pt on pt.transcript_id=s.id
         left join rej rj on rj.transcript_id=s.id) q),'[]'::jsonb),
     'coursePendingBefore', (select count(*) from vertice_private.vertice_student_transcript_entries en
       join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
       where tx.institution_id=p_institution and tx.course_id=m.course_id and en.match_status='pendencia'),
     'coursePendingAfter', (select count(*) from vertice_private.vertice_student_transcript_entries en
       join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
       where tx.institution_id=p_institution and tx.course_id=m.course_id and en.match_status='pendencia')
       - (select count(*) from classified where match_status='pendencia' and rule is not null)
       + (select count(*) from classified where match_status in ('automatico','validado') and rule is null)
    ));
  end if;

  -- relink_apply: mesma classificação, histórico a histórico.
  v_m_transcripts:=0; v_m_conflicts:=0; v_m_auto_kept:=0; v_m_auto_unmatched:=0;
  v_m_val_kept:=0; v_m_val_unmatched:=0; v_m_matched:=0; v_m_prop:=0;
  v_r_exact:=0; v_r_period:=0; v_r_name:=0; v_r_cross:=0;
  select count(*) into v_m_conflicts from vertice_private.vertice_student_transcripts tx
   where tx.institution_id=p_institution and tx.matrix_id=m.id
     and (v_relink_tx is null or tx.id=v_relink_tx)
     and exists(select 1 from vertice_private.vertice_student_transcripts d
       where d.institution_id=p_institution and d.matrix_id=m2.id and d.enrollment=tx.enrollment);
  if v_relink_tx is not null and v_m_conflicts>0 then
   raise exception 'A matrícula já tem histórico na matriz de destino — a re-vinculação nunca duplica nem funde registros; trate a duplicidade antes.' using errcode='22023'; end if;
  for t in select tx.* from vertice_private.vertice_student_transcripts tx
     where tx.institution_id=p_institution and tx.matrix_id=m.id
       and (v_relink_tx is null or tx.id=v_relink_tx)
       and not exists(select 1 from vertice_private.vertice_student_transcripts d
         where d.institution_id=p_institution and d.matrix_id=m2.id and d.enrollment=tx.enrollment)
   loop
   v_x_auto_kept:=0; v_x_auto_unmatched:=0; v_x_val_kept:=0; v_x_val_unmatched:=0; v_x_matched:=0;
   for r in
    with base as (
     select en.id as entry_id, en.match_status, en.component_id as old_component_id,
            en.decided_by as old_decided_by, en.justification as old_justification,
            en.period, en.code, en.name, en.hours
      from vertice_private.vertice_student_transcript_entries en
      where en.transcript_id=t.id and en.match_status in ('pendencia','automatico','validado')),
    cand as (
     select p.*,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as n_code,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code) as code_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as n_period,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.period=p.period) as period_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_name,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and upper(btrim(k.code))=p.code and k.hours_total=p.hours
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as name_target,
      (select count(*) from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as n_cross,
      (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
        where k.matrix_id=m2.id and k.hours_total=p.hours and k.period=p.period
          and replace(k.name_norm,' ','')=replace(btrim(lower(regexp_replace(translate(p.name,
            'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target
     from base p),
    classified as (
     select c.*,
      case when c.n_code=1 then 'codigo_exato'
           when c.n_code>1 and c.n_period=1 then 'code_period'
           when c.n_code>1 and c.n_name=1 then 'code_name'
           when c.n_code=0 and c.n_cross=1 then 'name_cross_code' end as rule,
      case when c.n_code=1 then c.code_target
           when c.n_code>1 and c.n_period=1 then c.period_target
           when c.n_code>1 and c.n_name=1 then c.name_target
           when c.n_code=0 and c.n_cross=1 then c.cross_target end as target_id
     from cand c)
    select cl.*, k.code as target_code, k.hours_total as target_hours
     from classified cl
     left join vertice_private.vertice_curricular_components k on k.id=cl.target_id
   loop
    if r.match_status='validado' then
     if r.target_id is not null then
      update vertice_private.vertice_student_transcript_entries
       set component_id=r.target_id where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_relink',uid,jsonb_build_object('kind','validated_remapped',
        'rule',r.rule,'fromComponentId',r.old_component_id,'toComponentId',r.target_id,
        'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_val_kept:=v_m_val_kept+1; v_x_val_kept:=v_x_val_kept+1;
     else
      update vertice_private.vertice_student_transcript_entries
       set match_status='pendencia', component_id=null, decided_by=null, decided_at=null, justification=null,
           match_rule='divergente',
           evidence='Re-vinculação de matriz: o componente validado não foi encontrado na matriz de destino; a disciplina fica como pendência sinalizada e a decisão humana anterior está preservada na auditoria.'
       where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_relink',uid,jsonb_build_object('kind','validated_unmatched',
        'previousComponentId',r.old_component_id,'previousDecidedBy',r.old_decided_by,
        'previousJustification',r.old_justification,'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_val_unmatched:=v_m_val_unmatched+1; v_x_val_unmatched:=v_x_val_unmatched+1;
     end if;
    elsif r.match_status='automatico' then
     if r.target_id is not null then
      update vertice_private.vertice_student_transcript_entries
       set component_id=r.target_id, match_rule=r.rule,
           evidence='Re-vinculação de matriz: casamento refeito contra a matriz de destino ('||r.rule||').'
       where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_relink',uid,jsonb_build_object('kind','automatic_remapped',
        'rule',r.rule,'fromComponentId',r.old_component_id,'toComponentId',r.target_id,
        'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_auto_kept:=v_m_auto_kept+1; v_x_auto_kept:=v_x_auto_kept+1;
     else
      update vertice_private.vertice_student_transcript_entries
       set match_status='pendencia', component_id=null, match_rule='divergente',
           evidence='Re-vinculação de matriz: sem candidato único na matriz de destino; validação humana necessária.'
       where id=r.entry_id;
      insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
      values(t.id,r.entry_id,'matrix_relink',uid,jsonb_build_object('kind','automatic_unmatched',
        'previousComponentId',r.old_component_id,'fromMatrixId',m.id,'toMatrixId',m2.id));
      v_m_auto_unmatched:=v_m_auto_unmatched+1; v_x_auto_unmatched:=v_x_auto_unmatched+1;
     end if;
    elsif r.target_id is not null then
     -- pendencia resolvida pela classificação: mesmo tratamento do
     -- rematch_apply (status, evidência, propostas, auditoria 'rematch').
     update vertice_private.vertice_student_transcript_entries
      set match_status='automatico', component_id=r.target_id, match_rule=r.rule,
          evidence=case r.rule
            when 'codigo_exato' then 'Recasamento: código exato único na matriz publicada.'
            when 'code_period' then 'Recasamento: código duplicado na matriz; o período cursado ('||r.period||'º) aponta um único candidato.'
            when 'code_name' then 'Recasamento: código duplicado na matriz; nome (comparação sem espaços) e mesma CH apontam um único candidato.'
            when 'name_cross_code' then 'Recasamento: código do histórico não consta na matriz; nome (comparação sem espaços), mesma CH e mesmo período cursado ('||r.period||'º) apontam um único candidato (codificação de outra geração).'
            end
      where id=r.entry_id and match_status='pendencia';
     if not found then continue; end if;
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,m2.id,k.id,'hours',k.hours_total::text,r.hours::text,'Recasamento: histórico informa CH divergente para o mesmo código.'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and k.hours_total<>r.hours
     on conflict do nothing;
     if found then v_m_prop:=v_m_prop+1; end if;
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,m2.id,k.id,'code',k.code,r.code,'Recasamento: histórico informa código divergente para a mesma disciplina (nome, CH e período idênticos).'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and r.rule='name_cross_code'
     on conflict do nothing;
     if found then v_m_prop:=v_m_prop+1; end if;
     insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
     values(t.id,r.entry_id,'rematch',uid,jsonb_build_object('rule',r.rule,'componentId',r.target_id,
       'componentCode',r.target_code,'via','matrix_relink')
       || case when r.rule in ('code_name','name_cross_code')
            then jsonb_build_object('nameComparison','sem_espacos') else '{}'::jsonb end);
     if r.rule='codigo_exato' then v_r_exact:=v_r_exact+1;
     elsif r.rule='code_period' then v_r_period:=v_r_period+1;
     elsif r.rule='code_name' then v_r_name:=v_r_name+1;
     else v_r_cross:=v_r_cross+1; end if;
     v_m_matched:=v_m_matched+1; v_x_matched:=v_x_matched+1;
    end if;
   end loop;
   update vertice_private.vertice_student_transcripts
    set matrix_id=m2.id, matrix_version=m2.version, updated_at=now()
    where id=t.id;
   v_m_transcripts:=v_m_transcripts+1;
   insert into vertice_private.vertice_student_transcript_audit(transcript_id,action,actor_id,details)
   values(t.id,'matrix_relink',uid,jsonb_build_object('summary',true,
     'fromMatrixId',m.id,'fromVersion',m.version,'toMatrixId',m2.id,'toVersion',m2.version,
     'automaticKept',v_x_auto_kept,'automaticUnmatched',v_x_auto_unmatched,
     'validatedKept',v_x_val_kept,'validatedUnmatched',v_x_val_unmatched,'matched',v_x_matched,
     'stillPending',(select count(*) from vertice_private.vertice_student_transcript_entries en
       where en.transcript_id=t.id and en.match_status='pendencia')));
  end loop;
  return jsonb_build_object('fromMatrixId',m.id,'fromVersion',m.version,'fromLabel',m.label,
   'toMatrixId',m2.id,'toVersion',m2.version,'toLabel',m2.label,
   'transcriptsRelinked',v_m_transcripts,'conflictsSkipped',v_m_conflicts,
   'automaticKept',v_m_auto_kept,'automaticUnmatched',v_m_auto_unmatched,
   'validatedKept',v_m_val_kept,'validatedUnmatched',v_m_val_unmatched,
   'matched',v_m_matched,
   'byRule',jsonb_build_object('codigo_exato',v_r_exact,'code_period',v_r_period,'code_name',v_r_name,'name_cross_code',v_r_cross),
   'proposals',v_m_prop,
   'stillPending',(select count(*) from vertice_private.vertice_student_transcript_entries en
     join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
     where tx.institution_id=p_institution and tx.matrix_id=m2.id and en.match_status='pendencia'),
   'coursePendingAfter',(select count(*) from vertice_private.vertice_student_transcript_entries en
     join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
     where tx.institution_id=p_institution and tx.course_id=m.course_id and en.match_status='pendencia'));
 end if;

 if p_action in ('refresh_preview','refresh_apply') then
  -- Recuperação de leitura de UM histórico já importado: a leitura nova
  -- do mesmo PDF (parser corrigido) é confrontada com as disciplinas
  -- JÁ GRAVADAS do histórico, disciplina a disciplina. Identidade, um
  -- para um (a k-ésima ocorrência de um lado casa com a k-ésima do
  -- outro — a fonte tem linhas duplicadas exatas), nesta ordem:
  --   1. raw_line idêntica (a linha do documento é a mesma; o que o
  --      leitor corrigiu foi a interpretação dela);
  --   2. semestre + período + código + nome (sem espaços) + CH;
  --   3. semestre + período + nome (sem espaços) + CH (o código pode
  --      ter sido corrigido pela leitura nova: E1 → E11).
  -- Classificação de cada disciplina da leitura nova:
  --   preservada — já gravada com decisão humana (validado/rejeitado):
  --     NÃO é tocada, nem no código;
  --   mantida — já gravada (automatico/pendencia): a linha é mantida
  --     (mesmo id) e os campos de leitura e o casamento são
  --     recalculados com as regras da importação (codigo_exato →
  --     nome_ch sem espaços) contra os componentes da matriz
  --     vinculada ao histórico;
  --   adicionada — a leitura antiga a descartou (ex.: código fatiado
  --     no fluxo do PDF): entra como disciplina nova DESTE histórico,
  --     com o casamento e as propostas de enriquecimento da importação.
  -- Disciplina gravada que a leitura nova não reencontra NUNCA é
  -- apagada: é contada em 'missing' e listada nas amostras da prévia.
  -- Auditoria: 'refresh' por disciplina mantida alterada (de/para de
  -- código e de casamento), 'match' por adicionada (como na
  -- importação) e um 'refresh'-resumo por histórico. Reversão: as
  -- adicionadas podem ser rejeitadas pela decisão humana comum e os
  -- casamentos refeitos, revertidos um a um (revert_match) — nada é
  -- apagado, então não há o que "desfazer" em bloco.
  select x.* into t from vertice_private.vertice_student_transcripts x
   where x.institution_id=p_institution and x.id=nullif(p_payload->>'transcriptId','')::uuid;
  if not found then raise exception 'Histórico não encontrado nesta instituição.' using errcode='42501'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=t.course_id and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;
  if jsonb_typeof(p_payload->'entries')<>'array' or jsonb_array_length(p_payload->'entries')=0 then
   raise exception 'Nova leitura sem disciplinas para conferir.' using errcode='22023'; end if;
  if nullif(btrim(p_payload->>'enrollment'),'') is not null and btrim(p_payload->>'enrollment')<>t.enrollment then
   raise exception 'A matrícula da nova leitura não é a deste histórico.' using errcode='22023'; end if;
  select * into m from vertice_private.vertice_curricular_matrices where id=t.matrix_id;

  if p_action='refresh_preview' then
   return (
    with payload as (
     select (u.ord-1)::int as idx,
       (u.e->>'period')::int as period, u.e->>'semester' as semester,
       upper(btrim(u.e->>'code')) as code, u.e->>'name' as name,
       (u.e->>'hours')::int as hours,
       nullif(u.e->>'grade','')::numeric as grade,
       nullif(u.e->>'absences','')::int as absences,
       u.e->>'situation' as situation, u.e->>'rawLine' as raw_line,
       replace(btrim(lower(regexp_replace(translate(u.e->>'name',
         'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
         'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','') as nkey
      from jsonb_array_elements(p_payload->'entries') with ordinality as u(e, ord)
    ),
    existing as (
     select en.*, btrim(en.raw_line) as raw_key,
       replace(btrim(lower(regexp_replace(translate(en.name,
         'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
         'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','') as nkey
      from vertice_private.vertice_student_transcript_entries en
      where en.transcript_id=t.id
    ),
    p_raw as (select p.*, row_number() over (partition by btrim(p.raw_line) order by p.idx) as occ from payload p),
    x_raw as (select x.*, row_number() over (partition by x.raw_key order by x.created_at, x.id) as occ from existing x),
    pair_raw as (select pr.idx, xr.id as entry_id from p_raw pr
      join x_raw xr on xr.raw_key=btrim(pr.raw_line) and xr.occ=pr.occ),
    p_r1 as (select * from payload where idx not in (select idx from pair_raw)),
    x_r1 as (select * from existing where id not in (select entry_id from pair_raw)),
    p_k2 as (select p.*, row_number() over (partition by coalesce(p.semester,''), p.period, p.code, p.nkey, p.hours order by p.idx) as occ from p_r1 p),
    x_k2 as (select x.*, row_number() over (partition by coalesce(x.semester,''), x.period, upper(btrim(x.code)), x.nkey, x.hours order by x.created_at, x.id) as occ from x_r1 x),
    pair_k2 as (select pk.idx, xk.id as entry_id from p_k2 pk join x_k2 xk
      on coalesce(xk.semester,'')=coalesce(pk.semester,'') and xk.period=pk.period
        and upper(btrim(xk.code))=pk.code and xk.nkey=pk.nkey and xk.hours=pk.hours and xk.occ=pk.occ),
    p_r2 as (select * from p_r1 where idx not in (select idx from pair_k2)),
    x_r2 as (select * from x_r1 where id not in (select entry_id from pair_k2)),
    p_k3 as (select p.*, row_number() over (partition by coalesce(p.semester,''), p.period, p.nkey, p.hours order by p.idx) as occ from p_r2 p),
    x_k3 as (select x.*, row_number() over (partition by coalesce(x.semester,''), x.period, x.nkey, x.hours order by x.created_at, x.id) as occ from x_r2 x),
    pair_k3 as (select pk.idx, xk.id as entry_id from p_k3 pk join x_k3 xk
      on coalesce(xk.semester,'')=coalesce(pk.semester,'') and xk.period=pk.period
        and xk.nkey=pk.nkey and xk.hours=pk.hours and xk.occ=pk.occ),
    pairs as (select * from pair_raw union all select * from pair_k2 union all select * from pair_k3),
    classified as (
     select p.*, pr.entry_id,
       x.match_status as old_status, x.code as old_code,
       case when pr.entry_id is null then 'adicionada'
            when x.match_status in ('validado','rejeitado') then 'preservada'
            else 'mantida' end as action,
       (select count(*) from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and upper(btrim(k.code))=p.code) as n_code,
       (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and upper(btrim(k.code))=p.code) as code_target,
       (select count(*) from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and k.hours_total=p.hours
           and replace(k.name_norm,' ','')=p.nkey) as n_name,
       (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and k.hours_total=p.hours
           and replace(k.name_norm,' ','')=p.nkey) as name_target
      from payload p
      left join pairs pr on pr.idx=p.idx
      left join existing x on x.id=pr.entry_id
    ),
    scored as (
     select c.*,
       case when c.n_code=1 then 'codigo_exato' when c.n_name=1 then 'nome_ch' end as rule,
       case when c.n_code=1 then c.code_target when c.n_name=1 then c.name_target end as target_id
      from classified c
    )
    select jsonb_build_object(
     'transcriptId', t.id, 'enrollment', t.enrollment, 'studentName', t.student_name,
     'courseId', t.course_id,
     'courseName', (select c.name from public.vertice_courses c where c.id=t.course_id),
     'matrixId', t.matrix_id, 'matrixLabel', m.label, 'matrixVersion', t.matrix_version,
     'existing', (select count(*) from existing),
     'read', (select count(*) from scored),
     'kept', (select count(*) from scored where action='mantida'),
     'preservedHuman', (select count(*) from scored where action='preservada'),
     'added', (select count(*) from scored where action='adicionada'),
     'addedAutomatic', (select count(*) from scored where action='adicionada' and rule is not null),
     'addedPending', (select count(*) from scored where action='adicionada' and rule is null),
     'codeCorrections', (select count(*) from scored where action='mantida' and upper(btrim(old_code))<>code),
     'missing', (select count(*) from existing x where x.id not in (select entry_id from pairs)),
     'samples', jsonb_build_object(
       'added', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('code',sc.code,'name',sc.name,'period',sc.period,
            'semester',sc.semester,'hours',sc.hours,'rule',sc.rule) as s
           from scored sc where sc.action='adicionada' order by sc.idx limit 10) q),'[]'::jsonb),
       'corrected', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('fromCode',sc.old_code,'toCode',sc.code,'name',sc.name,
            'period',sc.period) as s
           from scored sc where sc.action='mantida' and upper(btrim(sc.old_code))<>sc.code
           order by sc.idx limit 10) q),'[]'::jsonb),
       'missing', coalesce((select jsonb_agg(s) from (
          select jsonb_build_object('code',x.code,'name',x.name,'period',x.period,
            'semester',x.semester) as s
           from existing x where x.id not in (select entry_id from pairs)
           order by x.period, x.code limit 10) q),'[]'::jsonb))
    ));
  end if;

  -- refresh_apply: mesma classificação, disciplina a disciplina.
  select count(*) into v_f_existing from vertice_private.vertice_student_transcript_entries
   where transcript_id=t.id;
  v_f_kept:=0; v_f_updated:=0; v_f_codecorr:=0; v_f_preserved:=0;
  v_f_added:=0; v_f_added_auto:=0; v_f_added_pend:=0; v_f_prop:=0;
  for r in
    with payload as (
     select (u.ord-1)::int as idx,
       (u.e->>'period')::int as period, u.e->>'semester' as semester,
       upper(btrim(u.e->>'code')) as code, u.e->>'name' as name,
       (u.e->>'hours')::int as hours,
       nullif(u.e->>'grade','')::numeric as grade,
       nullif(u.e->>'absences','')::int as absences,
       u.e->>'situation' as situation, u.e->>'rawLine' as raw_line,
       replace(btrim(lower(regexp_replace(translate(u.e->>'name',
         'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
         'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','') as nkey
      from jsonb_array_elements(p_payload->'entries') with ordinality as u(e, ord)
    ),
    existing as (
     select en.*, btrim(en.raw_line) as raw_key,
       replace(btrim(lower(regexp_replace(translate(en.name,
         'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
         'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','') as nkey
      from vertice_private.vertice_student_transcript_entries en
      where en.transcript_id=t.id
    ),
    p_raw as (select p.*, row_number() over (partition by btrim(p.raw_line) order by p.idx) as occ from payload p),
    x_raw as (select x.*, row_number() over (partition by x.raw_key order by x.created_at, x.id) as occ from existing x),
    pair_raw as (select pr.idx, xr.id as entry_id from p_raw pr
      join x_raw xr on xr.raw_key=btrim(pr.raw_line) and xr.occ=pr.occ),
    p_r1 as (select * from payload where idx not in (select idx from pair_raw)),
    x_r1 as (select * from existing where id not in (select entry_id from pair_raw)),
    p_k2 as (select p.*, row_number() over (partition by coalesce(p.semester,''), p.period, p.code, p.nkey, p.hours order by p.idx) as occ from p_r1 p),
    x_k2 as (select x.*, row_number() over (partition by coalesce(x.semester,''), x.period, upper(btrim(x.code)), x.nkey, x.hours order by x.created_at, x.id) as occ from x_r1 x),
    pair_k2 as (select pk.idx, xk.id as entry_id from p_k2 pk join x_k2 xk
      on coalesce(xk.semester,'')=coalesce(pk.semester,'') and xk.period=pk.period
        and upper(btrim(xk.code))=pk.code and xk.nkey=pk.nkey and xk.hours=pk.hours and xk.occ=pk.occ),
    p_r2 as (select * from p_r1 where idx not in (select idx from pair_k2)),
    x_r2 as (select * from x_r1 where id not in (select entry_id from pair_k2)),
    p_k3 as (select p.*, row_number() over (partition by coalesce(p.semester,''), p.period, p.nkey, p.hours order by p.idx) as occ from p_r2 p),
    x_k3 as (select x.*, row_number() over (partition by coalesce(x.semester,''), x.period, x.nkey, x.hours order by x.created_at, x.id) as occ from x_r2 x),
    pair_k3 as (select pk.idx, xk.id as entry_id from p_k3 pk join x_k3 xk
      on coalesce(xk.semester,'')=coalesce(pk.semester,'') and xk.period=pk.period
        and xk.nkey=pk.nkey and xk.hours=pk.hours and xk.occ=pk.occ),
    pairs as (select * from pair_raw union all select * from pair_k2 union all select * from pair_k3),
    classified as (
     select p.*, pr.entry_id,
       x.match_status as old_status, x.code as old_code, x.name as old_name,
       x.hours as old_hours, x.grade as old_grade, x.absences as old_absences,
       x.situation as old_situation, x.semester as old_semester, x.period as old_period,
       x.component_id as old_component_id,
       case when pr.entry_id is null then 'adicionada'
            when x.match_status in ('validado','rejeitado') then 'preservada'
            else 'mantida' end as action,
       (select count(*) from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and upper(btrim(k.code))=p.code) as n_code,
       (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and upper(btrim(k.code))=p.code) as code_target,
       (select count(*) from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and k.hours_total=p.hours
           and replace(k.name_norm,' ','')=p.nkey) as n_name,
       (select (array_agg(k.id))[1] from vertice_private.vertice_curricular_components k
         where k.matrix_id=t.matrix_id and k.hours_total=p.hours
           and replace(k.name_norm,' ','')=p.nkey) as name_target
      from payload p
      left join pairs pr on pr.idx=p.idx
      left join existing x on x.id=pr.entry_id
    ),
    scored as (
     select c.*,
       case when c.n_code=1 then 'codigo_exato' when c.n_name=1 then 'nome_ch' end as rule,
       case when c.n_code=1 then c.code_target when c.n_name=1 then c.name_target end as target_id
      from classified c
    )
    select * from scored order by idx
   loop
   if r.action='preservada' then
    v_f_preserved:=v_f_preserved+1;
    continue;
   end if;
   if r.action='adicionada' then
    insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,name_norm,hours,grade,absences,situation,raw_line,match_status,component_id,match_rule,evidence)
    values(t.id,r.period,r.semester,r.code,r.name,
      lower(regexp_replace(r.name,'[^a-zA-Z0-9]+',' ','g')),r.hours,
      r.grade,r.absences,r.situation,r.raw_line,
      case when r.rule is not null then 'automatico' else 'pendencia' end,
      case when r.rule is not null then r.target_id else null end,
      coalesce(r.rule,'divergente'),
      case r.rule
        when 'codigo_exato' then 'Código exato na matriz publicada.'
        when 'nome_ch' then 'Nome exato e mesma CH, candidato único.'
        else 'Sem candidato único por código nem por nome+CH: validação humana necessária.' end)
    returning id into v_entry;
    if r.rule='codigo_exato' then
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,t.matrix_id,k.id,'hours',k.hours_total::text,r.hours::text,'Histórico informa CH divergente para o mesmo código.'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and k.hours_total<>r.hours
     on conflict do nothing;
     if found then v_f_prop:=v_f_prop+1; end if;
    elsif r.rule='nome_ch' then
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,t.matrix_id,k.id,'code',k.code,r.code,'Histórico informa código oficial divergente do código da grade.'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and upper(k.code)<>r.code
     on conflict do nothing;
     if found then v_f_prop:=v_f_prop+1; end if;
    end if;
    insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
    values(t.id,v_entry,'match',uid,jsonb_build_object('automatic',r.rule is not null,'via','refresh_apply'));
    v_f_added:=v_f_added+1;
    if r.rule is not null then v_f_added_auto:=v_f_added_auto+1; else v_f_added_pend:=v_f_added_pend+1; end if;
    continue;
   end if;
   -- mantida: mantém a linha (mesmo id) e recalcula leitura e casamento.
   v_f_kept:=v_f_kept+1;
   v_new_status:=case when r.rule is not null then 'automatico' else 'pendencia' end;
   v_changed:= upper(btrim(r.old_code))<>r.code or r.old_name<>r.name or r.old_hours<>r.hours
     or r.old_grade is distinct from r.grade or r.old_absences is distinct from r.absences
     or r.old_situation<>r.situation or r.old_semester is distinct from r.semester or r.old_period<>r.period
     or (v_new_status='automatico' and (r.old_status<>'automatico' or r.old_component_id is distinct from r.target_id))
     or (v_new_status='pendencia' and (r.old_status<>'pendencia' or r.old_component_id is not null));
   if v_changed then
    update vertice_private.vertice_student_transcript_entries
     set period=r.period, semester=r.semester, code=r.code, name=r.name,
         name_norm=lower(regexp_replace(r.name,'[^a-zA-Z0-9]+',' ','g')),
         hours=r.hours, grade=r.grade, absences=r.absences, situation=r.situation,
         raw_line=r.raw_line, match_status=v_new_status,
         component_id=case when v_new_status='automatico' then r.target_id else null end,
         match_rule=coalesce(r.rule,'divergente'),
         evidence=case r.rule
           when 'codigo_exato' then 'Código exato na matriz publicada.'
           when 'nome_ch' then 'Nome exato e mesma CH, candidato único.'
           else 'Sem candidato único por código nem por nome+CH: validação humana necessária.' end,
         decided_by=null, decided_at=null, justification=null
     where id=r.entry_id;
    if r.rule='codigo_exato' then
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,t.matrix_id,k.id,'hours',k.hours_total::text,r.hours::text,'Histórico informa CH divergente para o mesmo código.'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and k.hours_total<>r.hours
     on conflict do nothing;
     if found then v_f_prop:=v_f_prop+1; end if;
    elsif r.rule='nome_ch' then
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,t.matrix_id,k.id,'code',k.code,r.code,'Histórico informa código oficial divergente do código da grade.'
       from vertice_private.vertice_curricular_components k where k.id=r.target_id and upper(k.code)<>r.code
     on conflict do nothing;
     if found then v_f_prop:=v_f_prop+1; end if;
    end if;
    insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
    values(t.id,r.entry_id,'refresh',uid,jsonb_build_object('kind','atualizada','via','refresh_apply',
      'fromCode',r.old_code,'toCode',r.code,'fromStatus',r.old_status,'toStatus',v_new_status,
      'fromComponentId',r.old_component_id,'toComponentId',case when v_new_status='automatico' then r.target_id else null end));
    v_f_updated:=v_f_updated+1;
    if upper(btrim(r.old_code))<>r.code then v_f_codecorr:=v_f_codecorr+1; end if;
   end if;
  end loop;
  v_f_missing:=v_f_existing - v_f_kept - v_f_preserved;
  update vertice_private.vertice_student_transcripts set
    source_filename=coalesce(nullif(p_payload->>'sourceFilename',''), source_filename),
    source_sha256=coalesce(nullif(p_payload->>'sourceSha256',''), source_sha256),
    entry_semester=coalesce(nullif(p_payload->>'entrySemester',''), entry_semester),
    entry_mode=coalesce(nullif(p_payload->>'entryMode',''), entry_mode),
    declared_completed_hours=coalesce(nullif(p_payload->>'declaredCompletedHours','')::int, declared_completed_hours),
    overall_average=coalesce(nullif(p_payload->>'overallAverage','')::numeric, overall_average),
    failure_count=coalesce(nullif(p_payload->>'failureCount','')::int, failure_count),
    enrollment_semesters=coalesce(nullif(p_payload->>'enrollmentSemesters','')::int, enrollment_semesters),
    updated_at=now()
   where id=t.id;
  insert into vertice_private.vertice_student_transcript_audit(transcript_id,action,actor_id,details)
  values(t.id,'refresh',uid,jsonb_build_object('summary',true,'via','refresh_apply',
    'existing',v_f_existing,'read',jsonb_array_length(p_payload->'entries'),
    'kept',v_f_kept,'updated',v_f_updated,'codeCorrections',v_f_codecorr,
    'preservedHuman',v_f_preserved,'added',v_f_added,'addedAutomatic',v_f_added_auto,
    'addedPending',v_f_added_pend,'missing',v_f_missing,'proposals',v_f_prop,
    'sourceSha256',p_payload->>'sourceSha256'));
  return jsonb_build_object('transcriptId',t.id,'existing',v_f_existing,
   'read',jsonb_array_length(p_payload->'entries'),'kept',v_f_kept,'updated',v_f_updated,
   'codeCorrections',v_f_codecorr,'preservedHuman',v_f_preserved,'added',v_f_added,
   'addedAutomatic',v_f_added_auto,'addedPending',v_f_added_pend,'missing',v_f_missing,
   'proposals',v_f_prop);
 end if;

 if p_action='import_confirm' then
  select * into m from vertice_private.vertice_curricular_matrices
   where id=(p_payload->>'matrixId')::uuid and institution_id=p_institution;
  if not found then raise exception 'Matriz não encontrada nesta instituição.' using errcode='42501'; end if;
  if m.status<>'published' then raise exception 'Vincule o aluno a uma matriz publicada.' using errcode='22023'; end if;
  if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
      where s.user_id=uid and s.institution_id=p_institution and s.course_id=m.course_id and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;
  if jsonb_typeof(p_payload->'entries')<>'array' or jsonb_array_length(p_payload->'entries')=0 then
   raise exception 'Histórico sem disciplinas para confirmar.' using errcode='22023'; end if;
  insert into vertice_private.vertice_student_transcripts(institution_id,course_id,matrix_id,matrix_version,
    student_name,enrollment,entry_semester,entry_mode,declared_completed_hours,class_group,overall_average,failure_count,enrollment_semesters,source_filename,source_sha256,created_by)
  values(p_institution,m.course_id,m.id,m.version,btrim(p_payload->>'studentName'),btrim(p_payload->>'enrollment'),
    nullif(p_payload->>'entrySemester',''),nullif(p_payload->>'entryMode',''),
    nullif(p_payload->>'declaredCompletedHours','')::int,nullif(btrim(p_payload->>'classGroup'),''),
    nullif(p_payload->>'overallAverage','')::numeric,nullif(p_payload->>'failureCount','')::int,nullif(p_payload->>'enrollmentSemesters','')::int,nullif(p_payload->>'sourceFilename',''),
    nullif(p_payload->>'sourceSha256',''),uid)
  on conflict (institution_id,enrollment,matrix_id) do update set student_name=excluded.student_name,
    entry_semester=excluded.entry_semester, entry_mode=excluded.entry_mode,
    declared_completed_hours=excluded.declared_completed_hours, class_group=excluded.class_group,
    overall_average=excluded.overall_average, failure_count=excluded.failure_count, enrollment_semesters=excluded.enrollment_semesters, source_filename=excluded.source_filename,
    source_sha256=excluded.source_sha256, updated_at=now()
  returning * into t;
  delete from vertice_private.vertice_student_transcript_entries where transcript_id=t.id;
  for e in select * from jsonb_array_elements(p_payload->'entries') loop
   -- casamento lógico: código exato único, senão nome normalizado + mesma CH único
   select count(*), (array_agg(k.id))[1] into v_matches, v_target
     from vertice_private.vertice_curricular_components k
     where k.matrix_id=m.id and upper(btrim(k.code))=upper(btrim(e->>'code'));
   if v_matches=1 then
    insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,name_norm,hours,grade,absences,situation,raw_line,match_status,component_id,match_rule,evidence)
    values(t.id,(e->>'period')::int,e->>'semester',upper(btrim(e->>'code')),e->>'name',
      lower(regexp_replace(e->>'name','[^a-zA-Z0-9]+',' ','g')),(e->>'hours')::int,
      nullif(e->>'grade','')::numeric,nullif(e->>'absences','')::int,e->>'situation',e->>'rawLine','automatico',v_target,'codigo_exato',
      'Código exato na matriz publicada.') returning id into v_entry;
    v_auto:=v_auto+1;
    -- enriquecimento: CH do histórico diverge da matriz casada por código
    insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
    select p_institution,m.id,k.id,'hours',k.hours_total::text,(e->>'hours'), 'Histórico informa CH divergente para o mesmo código.'
      from vertice_private.vertice_curricular_components k where k.id=v_target and k.hours_total<>(e->>'hours')::int
    on conflict do nothing;
    if found then v_prop:=v_prop+1; end if;
   else
    select count(*), (array_agg(k.id))[1] into v_matches, v_target
      from vertice_private.vertice_curricular_components k
      where k.matrix_id=m.id and k.hours_total=(e->>'hours')::int
        and replace(k.name_norm,' ','') = replace(lower(regexp_replace(
          translate(e->>'name','áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ','aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),
          '[^a-zA-Z0-9]+',' ','g')),' ','');
    if v_matches=1 then
     insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,name_norm,hours,grade,absences,situation,raw_line,match_status,component_id,match_rule,evidence)
     values(t.id,(e->>'period')::int,e->>'semester',upper(btrim(e->>'code')),e->>'name',
       lower(regexp_replace(e->>'name','[^a-zA-Z0-9]+',' ','g')),(e->>'hours')::int,
       nullif(e->>'grade','')::numeric,nullif(e->>'absences','')::int,e->>'situation',e->>'rawLine','automatico',v_target,'nome_ch',
       'Nome exato e mesma CH, candidato único.') returning id into v_entry;
     v_auto:=v_auto+1;
     insert into vertice_private.vertice_matrix_enrichment_proposals(institution_id,matrix_id,component_id,field,current_value,proposed_value,evidence)
     select p_institution,m.id,k.id,'code',k.code,upper(btrim(e->>'code')),'Histórico informa código oficial divergente do código da grade.'
       from vertice_private.vertice_curricular_components k where k.id=v_target and upper(k.code)<>upper(btrim(e->>'code'))
     on conflict do nothing;
     if found then v_prop:=v_prop+1; end if;
    else
     insert into vertice_private.vertice_student_transcript_entries(transcript_id,period,semester,code,name,name_norm,hours,grade,absences,situation,raw_line,match_status,match_rule,evidence)
     values(t.id,(e->>'period')::int,e->>'semester',upper(btrim(e->>'code')),e->>'name',
       lower(regexp_replace(e->>'name','[^a-zA-Z0-9]+',' ','g')),(e->>'hours')::int,
       nullif(e->>'grade','')::numeric,nullif(e->>'absences','')::int,e->>'situation',e->>'rawLine','pendencia','divergente',
       'Sem candidato único por código nem por nome+CH: validação humana necessária.') returning id into v_entry;
     v_pend:=v_pend+1;
    end if;
   end if;
   insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
   values(t.id,v_entry,'match',uid,jsonb_build_object('automatic',v_matches=1));
  end loop;
  insert into vertice_private.vertice_student_transcript_audit(transcript_id,action,actor_id,details)
  values(t.id,'import_confirm',uid,jsonb_build_object('automatic',v_auto,'pending',v_pend,'proposals',v_prop,
   'overallAverage',t.overall_average,'failureCount',t.failure_count,'enrollmentSemesters',t.enrollment_semesters,'classGroup',t.class_group));
  return jsonb_build_object('transcriptId',t.id,'automatic',v_auto,'pending',v_pend,'proposals',v_prop);
 end if;

 -- get / decide / revert precisam do histórico no escopo
 select x.* into t from vertice_private.vertice_student_transcripts x
  where x.institution_id=p_institution and (
    x.id=nullif(p_payload->>'transcriptId','')::uuid
    or x.id=(select en.transcript_id from vertice_private.vertice_student_transcript_entries en
             where en.id=nullif(p_payload->>'entryId','')::uuid));
 if not found then raise exception 'Histórico não encontrado nesta instituição.' using errcode='42501'; end if;
 if v_role in ('coordenador','nde') and not exists(select 1 from public.vertice_learning_staff_scope s
     where s.user_id=uid and s.institution_id=p_institution and s.course_id=t.course_id and s.active) then
  raise exception 'Seu vínculo com este curso precisa ser validado.' using errcode='42501'; end if;

 if p_action='decide_pendency' then
  if length(btrim(coalesce(p_payload->>'justification','')))<10 then
   raise exception 'Fundamento da decisão é obrigatório (mín. 10 caracteres).' using errcode='22023'; end if;
  v_comp := nullif(p_payload->>'componentId','')::uuid;
  if v_comp is not null and not exists(select 1 from vertice_private.vertice_curricular_components k
      where k.id=v_comp and k.matrix_id=t.matrix_id) then
   raise exception 'Componente não pertence à matriz do histórico.' using errcode='22023'; end if;
  update vertice_private.vertice_student_transcript_entries
   set match_status=case when v_comp is null then 'rejeitado' else 'validado' end,
       component_id=v_comp, decided_by=uid, decided_at=now(), justification=p_payload->>'justification'
   where id=(p_payload->>'entryId')::uuid and transcript_id=t.id and match_status='pendencia';
  if not found then raise exception 'Pendência não encontrada ou já decidida.' using errcode='22023'; end if;
  insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
  values(t.id,(p_payload->>'entryId')::uuid,'decide_pendency',uid,jsonb_build_object('linked',v_comp is not null));
  return jsonb_build_object('ok',true);
 end if;
 if p_action='revert_match' then
  if length(btrim(coalesce(p_payload->>'justification','')))<10 then
   raise exception 'Fundamento da reversão é obrigatório (mín. 10 caracteres).' using errcode='22023'; end if;
  update vertice_private.vertice_student_transcript_entries
   set match_status='pendencia', component_id=null, decided_by=uid, decided_at=now(),
       justification=p_payload->>'justification', evidence='Casamento revertido: aguarda validação humana.'
   where id=(p_payload->>'entryId')::uuid and transcript_id=t.id and match_status in ('automatico','validado');
  if not found then raise exception 'Casamento não encontrado para reverter.' using errcode='22023'; end if;
  insert into vertice_private.vertice_student_transcript_audit(transcript_id,entry_id,action,actor_id,details)
  values(t.id,(p_payload->>'entryId')::uuid,'revert_match',uid,'{}'::jsonb);
  return jsonb_build_object('ok',true);
 end if;

 -- get: histórico + linhas + componentes da versão vinculada + propostas + auditoria
 return jsonb_build_object('canWrite', v_role=any(v_write),
  'transcript', jsonb_build_object('id',t.id,'matrixId',t.matrix_id,'courseId',t.course_id,
    'courseName',(select c.name from public.vertice_courses c where c.id=t.course_id),
    'matrixLabel',(select mm.label from vertice_private.vertice_curricular_matrices mm where mm.id=t.matrix_id),
    'matrixVersion',t.matrix_version,'studentName',t.student_name,'enrollment',t.enrollment,
    'entrySemester',t.entry_semester,'entryMode',t.entry_mode,'declaredCompletedHours',t.declared_completed_hours,
    'classGroup',t.class_group,'overallAverage',t.overall_average,'failureCount',t.failure_count,'enrollmentSemesters',t.enrollment_semesters,
    'entryCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=t.id),
    'pendingCount',(select count(*) from vertice_private.vertice_student_transcript_entries en where en.transcript_id=t.id and en.match_status='pendencia'),
    'createdAt',t.created_at),
  'entries', coalesce((select jsonb_agg(jsonb_build_object('id',en.id,'period',en.period,'semester',en.semester,
      'code',en.code,'name',en.name,'hours',en.hours,'grade',en.grade,'absences',en.absences,'situation',en.situation,'rawLine',en.raw_line,
      'matchStatus',en.match_status,'componentId',en.component_id,
      'componentCode',(select k.code from vertice_private.vertice_curricular_components k where k.id=en.component_id),
      'matchRule',en.match_rule,'evidence',en.evidence,'decidedBy',en.decided_by) order by en.semester,en.period,en.code)
    from vertice_private.vertice_student_transcript_entries en where en.transcript_id=t.id),'[]'::jsonb),
  'components', coalesce((select jsonb_agg(jsonb_build_object('id',k.id,'code',k.code,'name',k.name,'period',k.period,
      'kind',k.kind,'hoursTotal',k.hours_total,'repeatable',k.repeatable,
      'prerequisites',coalesce((select jsonb_agg(jsonb_build_object('rawText',pr.raw_text,
        'prerequisiteCode',(select t2.code from vertice_private.vertice_curricular_components t2 where t2.id=pr.prerequisite_component_id)))
        from vertice_private.vertice_curricular_prerequisites pr where pr.component_id=k.id),'[]'::jsonb))
      order by k.period,k.sort_order)
    from vertice_private.vertice_curricular_components k where k.matrix_id=t.matrix_id),'[]'::jsonb),
  'enrichmentProposals', coalesce((select jsonb_agg(jsonb_build_object('id',pr.id,
      'componentCode',(select k.code from vertice_private.vertice_curricular_components k where k.id=pr.component_id),
      'field',pr.field,'currentValue',pr.current_value,'proposedValue',pr.proposed_value,
      'evidence',pr.evidence,'status',pr.status) order by pr.created_at)
    from vertice_private.vertice_matrix_enrichment_proposals pr where pr.matrix_id=t.matrix_id),'[]'::jsonb),
  'auditEvents', coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'action',a.action,'details',a.details,
      'createdAt',a.created_at) order by a.created_at desc)
    from (select * from vertice_private.vertice_student_transcript_audit where transcript_id=t.id order by created_at desc limit 100) a),'[]'::jsonb));
end $$;

revoke all on function public.vertice_student_transcripts(uuid,text,jsonb) from public, anon;
grant execute on function public.vertice_student_transcripts(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
