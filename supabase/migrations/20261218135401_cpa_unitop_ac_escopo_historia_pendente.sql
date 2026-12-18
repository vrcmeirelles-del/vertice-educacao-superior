begin;
-- História: manter a declaração baseada na matrícula elegível, sem vincular curso interno ainda não homologado.
ALTER TABLE vertice_private.cpa_unitop_ac_roster ALTER COLUMN course_id DROP NOT NULL;
ALTER TABLE vertice_private.cpa_unitop_ac_roster ADD CONSTRAINT cpa_unitop_ac_course_scope_pending CHECK (course_id IS NOT NULL OR course_label='HISTÓRIA - SEMIPRESENCIAL');
create or replace function public.vertice_cpa_unitop_ac_import(p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare n integer; secret text;
begin
 if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)<>3365 then raise exception 'Base incompleta'; end if;
 if exists(select 1 from vertice_private.cpa_unitop_ac_roster) then raise exception 'Base já importada'; end if;
 secret:= public.vertice_cpa_roster_secret();
 if secret is null then raise exception 'Chave indisponível'; end if;
 insert into vertice_private.cpa_unitop_ac_roster(enrollment,full_name,course_label,course_id,primary_participant,ead_participant,teaching_participant)
 select upper(btrim(r.enrollment)),btrim(r.full_name),upper(normalize(btrim(r.course_label),NFC)),c.id,a.participant_id,e.participant_id,t.participant_id
 from jsonb_to_recordset(p_rows) r(enrollment text,full_name text,course_label text,course_id uuid)
 left join public.vertice_courses c on c.id=r.course_id and c.institution_id='1f5fd5b4-93c6-4626-834d-136884915587'
 join public.vertice_cpa_student_eligibility a on a.campaign_id='0f075661-4566-4292-88db-9be11fd95972'
   and a.course_label=upper(normalize(btrim(r.course_label),NFC))
   and a.credential_hash=encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',a.campaign_id::text,upper(btrim(r.enrollment)),a.course_label),secret,'sha256'),'hex')
 left join public.vertice_cpa_student_eligibility e on e.campaign_id='acae7184-3644-461a-b42a-6f12caada147'
   and e.course_label=a.course_label and e.credential_hash=encode(extensions.hmac(concat_ws(chr(10),'cpa-enrollment-course-v2',e.campaign_id::text,upper(btrim(r.enrollment)),a.course_label),secret,'sha256'),'hex')
 left join public.vertice_cpa_student_eligibility t on t.campaign_id='c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a'
   and t.course_label=a.course_label and t.credential_hash=encode(extensions.digest(concat_ws(chr(10),'cpa-teaching-v1',t.campaign_id::text,a.credential_hash),'sha256'),'hex')
 where length(btrim(r.full_name))>0
 and (c.id is not null or (r.course_id is null and a.course_label='HISTÓRIA - SEMIPRESENCIAL'));
 get diagnostics n=row_count;
 if n<>3365 or (select count(ead_participant) from vertice_private.cpa_unitop_ac_roster)<>713
 or (select count(teaching_participant) from vertice_private.cpa_unitop_ac_roster)<>3201 then
   raise exception 'Cobertura não coincide com as três listas homologadas'; end if;
 perform public.vertice_cpa_unitop_ac_reconcile();
 return n;
end $$;
revoke all on function public.vertice_cpa_unitop_ac_import(jsonb) from public,anon,authenticated;
grant execute on function public.vertice_cpa_unitop_ac_import(jsonb) to service_role;


commit;