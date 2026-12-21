-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice) — o usuário
-- aplica à mão, como nas migrações anteriores deste módulo. ENSALAMENTO
-- — DEMANDA E DIMENSIONAMENTO (Etapa 1): AÇÃO DE LEITURA 'course_demand'
-- NA RPC DOS HISTÓRICOS.
--
-- 1. A RPC public.vertice_student_transcripts é recriada por inteiro
--    (create or replace), com o corpo IDÊNTICO ao da migração
--    20261221090000 (a mais recente, do Raio-X de reprovações por
--    disciplina), exceto pelo acréscimo da ação de LEITURA
--    'course_demand' (e seu registro nas listas de ações/papéis de
--    leitura, ao lado de 'course_summary'). Aplicar DEPOIS da
--    20261221090000: esta a sucede e a preserva por inteiro.
-- 2. A ação recebe { courseId, idealClassSize? } e devolve, por MATRIZ
--    PUBLICADA do curso com pelo menos 1 histórico importado:
--      alunos = históricos vinculados à matriz;
--      por componente (exceto Atividades Complementares, que não
--      formam turma e são contadas à parte):
--        aprovaram   = alunos com disciplina CASADA (component_id) em
--                      situação de aprovação (AD/AF/AC/EQ);
--        reprovaram  = alunos com RF/RN na disciplina casada e NENHUMA
--                      aprovação nela (reprovou sem aprovar);
--        naoCursaram = alunos − aprovaram − reprovaram;
--        demanda     = alunos − aprovaram (quem ainda deve a
--                      disciplina: reprovados + quem nunca cursou);
--        turmas      = teto(demanda ÷ ideal).
--    Totais por matriz e do curso acompanham.
--    NOTA DE ESPECIFICAÇÃO: o conjunto de aprovações desta ação é
--    AD/AF/AC/EQ, como definido para esta frente — a situação TR
--    (disciplina aproveitada, parte do APPROVED_SITUATIONS do cliente
--    e da lista do Raio-X) NÃO conta como aprovação aqui; aluno com
--    TR no componente entra em naoCursaram/demanda. Se a coordenação
--    decidir o contrário, é um ajuste de uma linha nesta ação.
-- 3. O tamanho ideal de turma é PARÂMETRO ÚNICO: vem do payload
--    ('idealClassSize') e, quando ausente, o servidor usa 35 — decisão
--    do usuário de 2026-12-20 (ensalamento ideal = 35 alunos por
--    turma). Nenhum outro ponto do cálculo usa esse número. Valores
--    fora de 1–500 são recusados.
-- 4. É DEMANDA POTENCIAL derivada dos históricos importados (quem
--    ainda não aprovou cada componente), NÃO a oferta oficial do
--    semestre: ingressantes futuros, trancamentos e a oferta real
--    (e-ORBIT) não entram nesta conta. A tela declara isso.
-- 5. Papéis e escopo: os mesmos da leitura ('course_summary') —
--    papéis de leitura, com escopo de curso para coordenador/NDE.
--    Leitura pura: nenhuma escrita, nenhuma tabela nova.
-- 6. Sem esta migração, o cliente chama 'course_demand', o servidor
--    recusa a ação ("Operação inválida") e a aba Ensalamento degrada
--    em silêncio (mensagem de indisponibilidade) — nenhum dado é
--    alterado.
--
-- Pós-checagem (rodar logado como Master, no SQL Editor ou via painel):
--   select public.vertice_student_transcripts(
--     '<institution_id>'::uuid, 'course_demand',
--     jsonb_build_object('courseId','<course_id>'::uuid));
--   (devolve demanda e turmas necessárias por componente; nada é
--   gravado. Sem 'idealClassSize', o servidor aplica 35.)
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
 r record; v_rule text; v_r_exact int:=0; v_r_period int:=0; v_r_name int:=0; v_r_cross int:=0; v_r_prop int:=0;
 v_t_exact int; v_t_period int; v_t_name int; v_t_cross int;
 v_ideal int;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if p_action not in ('list','get','course_summary','course_demand','import_confirm','decide_pendency','revert_match','rematch_preview','rematch_apply') then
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
  -- publicada, com as regras codigo_exato → code_period → code_name →
  -- name_cross_code (PR B: código ausente na matriz; nome exato +
  -- mesma CH + mesmo período, candidato único). PR C: nas regras de
  -- nome (code_name e name_cross_code), a comparação ignora TODOS os
  -- espaços dos dois lados — o parser do hisd funde palavras do nome
  -- gravado ("ANATOMIAHUMANA") e a matriz tem o nome limpo.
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
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target
     from pend p),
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
       'name_cross_code', (select count(*) from classified where rule='name_cross_code')),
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
           where cl.rule='name_cross_code' limit 5) q),'[]'::jsonb))
    ));
  end if;

  -- rematch_apply: mesma classificação, histórico a histórico, para
  -- gravar a auditoria por disciplina e o resumo por histórico.
  v_r_exact:=0; v_r_period:=0; v_r_name:=0; v_r_cross:=0; v_r_prop:=0;
  for t in select distinct tx.* from vertice_private.vertice_student_transcripts tx
     join vertice_private.vertice_student_transcript_entries en on en.transcript_id=tx.id
     where tx.institution_id=p_institution and tx.matrix_id=m.id and en.match_status='pendencia'
   loop
   v_t_exact:=0; v_t_period:=0; v_t_name:=0; v_t_cross:=0;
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
            'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),'[^a-zA-Z0-9]+',' ','g'))),' ','')) as cross_target
     from pend p),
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
     where cl.rule is not null
   loop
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
           then jsonb_build_object('nameComparison','sem_espacos') else '{}'::jsonb end);
    if r.rule='codigo_exato' then v_r_exact:=v_r_exact+1; v_t_exact:=v_t_exact+1;
    elsif r.rule='code_period' then v_r_period:=v_r_period+1; v_t_period:=v_t_period+1;
    elsif r.rule='code_name' then v_r_name:=v_r_name+1; v_t_name:=v_t_name+1;
    else v_r_cross:=v_r_cross+1; v_t_cross:=v_t_cross+1; end if;
   end loop;
   if v_t_exact+v_t_period+v_t_name+v_t_cross>0 then
    insert into vertice_private.vertice_student_transcript_audit(transcript_id,action,actor_id,details)
    values(t.id,'rematch',uid,jsonb_build_object('summary',true,'matched',v_t_exact+v_t_period+v_t_name+v_t_cross,
      'byRule',jsonb_build_object('codigo_exato',v_t_exact,'code_period',v_t_period,'code_name',v_t_name,'name_cross_code',v_t_cross)));
   end if;
  end loop;
  return jsonb_build_object('matrixId',m.id,'matched',v_r_exact+v_r_period+v_r_name+v_r_cross,
   'byRule',jsonb_build_object('codigo_exato',v_r_exact,'code_period',v_r_period,'code_name',v_r_name,'name_cross_code',v_r_cross),
   'proposals',v_r_prop,
   'stillPending',(select count(*) from vertice_private.vertice_student_transcript_entries en
     join vertice_private.vertice_student_transcripts tx on tx.id=en.transcript_id
     where tx.institution_id=p_institution and tx.matrix_id=m.id and en.match_status='pendencia'));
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
        and k.name_norm = lower(regexp_replace(
          translate(e->>'name','áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ','aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'),
          '[^a-zA-Z0-9]+',' ','g'));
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
