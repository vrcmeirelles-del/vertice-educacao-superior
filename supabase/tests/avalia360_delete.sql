-- Requer fixtures/avalia360_stubs.sql e as migrações de persistência, revisão,
-- aplicações, segunda correção, QR e exclusão.
begin;
create or replace function vertice_private.is_master() returns boolean language sql stable as
$$ select auth.uid()='33333333-3333-3333-3333-333333333333'::uuid and auth.jwt()->>'aal'='aal2' $$;
do $$
declare
 inst constant uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
 other_inst constant uuid := 'aaaaaaaa-0000-0000-0000-000000000002';
 course constant uuid := 'cccccccc-0000-0000-0000-000000000001';
 other_course constant uuid := 'cccccccc-0000-0000-0000-000000000002';
 actor constant uuid := '33333333-3333-3333-3333-333333333333';
 assessment uuid;
 other_assessment uuid;
 app uuid;
 sheet uuid;
 snapshot jsonb;
begin
 insert into public.vertice_institutions(id,tier) values(other_inst,'superior');
 insert into public.vertice_courses(id,institution_id) values(other_course,other_inst);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'aal','aal1')::text,true);
 begin
  perform public.vertice_avalia_delete(inst,null,'preview');
  raise exception 'Sessão sem MFA foi aceita.';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub','11111111-1111-1111-1111-111111111111','aal','aal2')::text,true);
 begin
  perform public.vertice_avalia_delete(inst,null,'preview');
  raise exception 'Docente obteve permissão de exclusão.';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'aal','aal2')::text,true);
 insert into public.vertice_avalia_drafts(institution_id,course_id,discipline,title,semester,purpose,status,question_count,snapshot)
 values(inst,course,'Civil','Avaliação sintética','2026/2','formativa','validated',1,'{}') returning id into assessment;
 insert into public.vertice_avalia_drafts(institution_id,course_id,discipline,title,semester,purpose,question_count,snapshot)
 values(other_inst,other_course,'Civil','Outra instituição','2026/2','formativa',1,'{}') returning id into other_assessment;
 insert into public.vertice_avalia_draft_revisions(draft_id,revision,snapshot,saved_by) values(assessment,1,'{}',actor);
 insert into public.vertice_avalia_reviews(draft_id,institution_id,course_id,revision,action,actor) values(assessment,inst,course,1,'submitted',actor);
 insert into public.vertice_avalia_applications(draft_id,revision,institution_id,course_id,discipline,class_label,applied_on,variant_map,variant_count)
 values(assessment,1,inst,course,'Civil','2A',current_date,'{}',1) returning id into app;
 insert into public.vertice_avalia_sheets(application_id,student_label,student_key,variant,total_score,max_score,entered_by)
 values(app,'Aluno teste','label:aluno teste','A',1,1,actor) returning id into sheet;
 insert into public.vertice_avalia_item_scores(sheet_id,application_id,question_id,kind,display_number,outcome,score,max_score)
 values(sheet,app,'q','objetiva',1,'correct',1,1);
 insert into public.vertice_avalia_issued_papers(application_id,token_hash,short_code,variant,student_label,student_key,sheet_id)
 values(app,repeat('a',64),'ABCD2345','A','Aluno teste','label:aluno teste',sheet);

 begin
  perform public.vertice_avalia_delete(inst,other_assessment,'preview');
  raise exception 'Avaliação de outra instituição foi aceita.';
 exception when no_data_found then null; end;
 snapshot := public.vertice_avalia_delete(inst,assessment,'preview');
 if snapshot - 'token' <> '{"assessments":1,"applications":1,"papers":1,"sheets":1}'::jsonb then
  raise exception 'Contagem inválida: %',snapshot;
 end if;
 begin
  perform public.vertice_avalia_delete(inst,assessment,'delete','prévia vencida');
  raise exception 'Confirmação inválida foi aceita.';
 exception when serialization_failure then null; end;
 perform public.vertice_avalia_delete(inst,assessment,'delete',snapshot->>'token');
 if (public.vertice_avalia_delete(inst,null,'preview')->>'assessments')::int<>0
  or not exists(select 1 from public.vertice_avalia_drafts where id=other_assessment)
  or exists(select 1 from public.vertice_avalia_item_scores where sheet_id=sheet)
  or exists(select 1 from public.vertice_avalia_issued_papers where application_id=app)
  or exists(select 1 from public.vertice_avalia_reviews where draft_id=assessment)
  or exists(select 1 from public.vertice_avalia_draft_revisions where draft_id=assessment)
 then raise exception 'A exclusão não respeitou o escopo ou deixou dependências.'; end if;
end;
$$;
rollback;
