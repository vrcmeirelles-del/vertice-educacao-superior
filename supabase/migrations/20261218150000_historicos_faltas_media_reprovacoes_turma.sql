-- Matrizes e Integralização 360° — históricos: faltas por disciplina, média
-- global, nº de reprovações e turma/sala no registro do aluno.
-- Motivação (Virgilio, 2026-12-18): importar o histórico JÁ com nota e
-- faltas, pensando no Raio X, e gravar no registro do aluno a média global
-- e quantas reprovações ele tem; a turma/sala entra como campo do registro
-- para o ensalamento. Investigação do Raio X (CourseRaioX.tsx): hoje ele
-- consome indicadores AGREGADOS de espelho (v_course_raio_x,
-- vertice_turma_stats, vertice_offering_outcomes com avg_final da OFERTA e
-- class_label, vertice_roster_entries com a turma do aluno) e o próprio
-- código admite não ter dado por aluno ("we don't have per-student data
-- from outcomes"): o risco por aluno é heurística do status do roster +
-- risco da turma. Este PR grava o dado primário por aluno no histórico:
--   * entries.absences — coluna FALTAS do layout DETALHADO (hisd), que o
--     parser já lia na âncora da linha e descartava; layout simples (hist)
--     não declara faltas por disciplina e grava NULL. Nunca inventar.
--   * transcripts.overall_average — snapshot calculado na importação:
--     média aritmética das médias finais das disciplinas COM nota lançada
--     (AC/EQ sem nota, cursando e trancadas ficam fora); NULL sem notas.
--   * transcripts.failure_count — snapshot: nº de disciplinas em situação
--     de reprovação GRAVADA RF (por falta) ou RN (por nota); o RA do
--     e-ORBIT (reprovado após prova final) é mapeado para RN na leitura,
--     logo RA+RN+RF da fonte = RF+RN gravados. DP/CU/OU não contam.
--   * transcripts.class_group — turma/sala do aluno, OPCIONAL: o histórico
--     do e-ORBIT não a traz e a importação NÃO é bloqueada sem ela. A fonte
--     canônica da turma continua sendo a relação de alunos/ensalamento
--     (vertice_roster_entries.turma; agregados em vertice_turma_stats) —
--     nenhum ensalamento paralelo é criado; class_group é o slot do
--     snapshot no histórico, a ser alimentado daquela relação.
-- Registros anteriores ficam com os campos novos NULL (não calculado /
-- não alimentado) — nunca zero inventado.
-- A RPC vertice_student_transcripts é substituída pela versão que persiste
-- e devolve os campos novos (absences nas disciplinas; classGroup,
-- overallAverage e failureCount em list/get; snapshot também na auditoria
-- do import_confirm).
-- APLICAÇÃO MANUAL na Supabase após o merge, registrando a versão
-- (supabase/MIGRACOES.md). Idempotente.
begin;
do $$ begin
 if to_regclass('vertice_private.vertice_student_transcript_entries') is null then
  raise exception 'Pré-requisito ausente: históricos (20261217220000).'; end if;
 if to_regclass('vertice_private.vertice_student_transcripts') is null then
  raise exception 'Pré-requisito ausente: históricos (20261217220000).'; end if;
end $$;

alter table vertice_private.vertice_student_transcript_entries
 add column if not exists absences integer check (absences is null or absences >= 0);
alter table vertice_private.vertice_student_transcripts
 add column if not exists class_group text
   check (class_group is null or length(btrim(class_group)) between 1 and 60);
alter table vertice_private.vertice_student_transcripts
 add column if not exists overall_average numeric(4,2)
   check (overall_average is null or (overall_average >= 0 and overall_average <= 10));
alter table vertice_private.vertice_student_transcripts
 add column if not exists failure_count integer
   check (failure_count is null or failure_count >= 0);

create or replace function public.vertice_student_transcripts(p_institution uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); v_role text;
 v_write constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','coordenador','nde'];
 v_read constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa','coordenador','nde'];
 m vertice_private.vertice_curricular_matrices;
 t vertice_private.vertice_student_transcripts;
 e jsonb; v_entry uuid; v_comp uuid; v_auto int:=0; v_pend int:=0; v_prop int:=0; v_matches int; v_target uuid;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if p_action not in ('list','get','import_confirm','decide_pendency','revert_match') then
  raise exception 'Operação inválida.' using errcode='22023'; end if;
 if p_action in ('list','get') and not (v_role = any(v_read)) then
  raise exception 'Seu perfil não acessa históricos de alunos.' using errcode='42501'; end if;
 if p_action not in ('list','get') and not (v_role = any(v_write)) then
  raise exception 'Históricos são importados pela gestão, coordenação ou NDE.' using errcode='42501'; end if;

 if p_action='list' then
  return jsonb_build_object('canWrite', v_role=any(v_write), 'transcripts', coalesce((
   select jsonb_agg(jsonb_build_object('id',x.id,'matrixId',x.matrix_id,'courseId',x.course_id,
     'courseName',c.name,'matrixLabel',mm.label,'matrixVersion',x.matrix_version,
     'studentName',x.student_name,'enrollment',x.enrollment,'entrySemester',x.entry_semester,
     'entryMode',x.entry_mode,'declaredCompletedHours',x.declared_completed_hours,
     'classGroup',x.class_group,'overallAverage',x.overall_average,'failureCount',x.failure_count,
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
    student_name,enrollment,entry_semester,entry_mode,declared_completed_hours,class_group,overall_average,failure_count,source_filename,source_sha256,created_by)
  values(p_institution,m.course_id,m.id,m.version,btrim(p_payload->>'studentName'),btrim(p_payload->>'enrollment'),
    nullif(p_payload->>'entrySemester',''),nullif(p_payload->>'entryMode',''),
    nullif(p_payload->>'declaredCompletedHours','')::int,nullif(btrim(p_payload->>'classGroup'),''),
    nullif(p_payload->>'overallAverage','')::numeric,nullif(p_payload->>'failureCount','')::int,nullif(p_payload->>'sourceFilename',''),
    nullif(p_payload->>'sourceSha256',''),uid)
  on conflict (institution_id,enrollment,matrix_id) do update set student_name=excluded.student_name,
    entry_semester=excluded.entry_semester, entry_mode=excluded.entry_mode,
    declared_completed_hours=excluded.declared_completed_hours, class_group=excluded.class_group,
    overall_average=excluded.overall_average, failure_count=excluded.failure_count, source_filename=excluded.source_filename,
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
   'overallAverage',t.overall_average,'failureCount',t.failure_count,'classGroup',t.class_group));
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
    'classGroup',t.class_group,'overallAverage',t.overall_average,'failureCount',t.failure_count,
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
revoke all on function public.vertice_student_transcripts(uuid,text,jsonb) from public, anon;
grant execute on function public.vertice_student_transcripts(uuid,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
