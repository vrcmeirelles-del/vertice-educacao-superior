-- Exception only for separately provisioned Master user IDs. Default: nobody.
create table if not exists vertice_private.source_master_self_approval (
  user_id uuid primary key references public.vertice_admins(user_id) on delete cascade
);
alter table vertice_private.source_master_self_approval enable row level security;
revoke all on vertice_private.source_master_self_approval from public, anon, authenticated;

create or replace function vertice_private.source_master_may_self_approve()
returns boolean language sql stable security definer set search_path = '' as $$
  select vertice_private.is_master() and exists (
    select 1 from vertice_private.source_master_self_approval g
    where g.user_id=(select auth.uid())
  );
$$;
revoke all on function vertice_private.source_master_may_self_approve() from public, anon;
grant execute on function vertice_private.source_master_may_self_approve() to authenticated;

-- Exposes only the calling session's capability, not the allowlist.
create or replace function public.vertice_source_can_self_approve()
returns boolean language sql stable security invoker set search_path = '' as $$
  select vertice_private.source_master_may_self_approve();
$$;
revoke all on function public.vertice_source_can_self_approve() from public, anon;
grant execute on function public.vertice_source_can_self_approve() to authenticated;

CREATE OR REPLACE FUNCTION vertice_private.source_analysis_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE item jsonb; source_inst uuid; source_status text; j text;
BEGIN
 SELECT institution_id,upload_status INTO source_inst,source_status
 FROM public.vertice_source_uploads WHERE id=new.upload_id;
 IF NOT FOUND OR source_inst IS DISTINCT FROM new.institution_id OR source_status<>'recebido' THEN
  RAISE EXCEPTION 'uploaded_source_not_ready' USING errcode='23514';
 END IF;
 IF NOT vertice_private.has_role(new.institution_id,ARRAY['gestor']) THEN
  RAISE EXCEPTION 'not_authorized' USING errcode='42501';
 END IF;
 IF jsonb_array_length(new.candidate_rows)<>new.row_count THEN
  RAISE EXCEPTION 'rows_count_mismatch' USING errcode='23514';
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(new.candidate_rows) LOOP
  IF jsonb_typeof(item)<>'object'
     OR (SELECT count(*) FROM jsonb_object_keys(item))<>4
     OR NOT (item ?& ARRAY['indicador','periodo','valor','unidade'])
     OR jsonb_typeof(item->'indicador')<>'string'
     OR jsonb_typeof(item->'periodo')<>'string'
     OR jsonb_typeof(item->'unidade')<>'string'
     OR jsonb_typeof(item->'valor')<>'number'
     OR length(btrim(item->>'indicador')) NOT BETWEEN 3 AND 150
     OR (item->>'periodo') !~ '^20[0-9]{2}/0?[12]$'
     OR length(item->>'unidade')>30
     OR abs((item->>'valor')::numeric)>1000000000000
  THEN RAISE EXCEPTION 'invalid_indicator_row' USING errcode='23514'; END IF;
 END LOOP;
 IF EXISTS (
  SELECT 1 FROM jsonb_array_elements(new.candidate_rows) r
  GROUP BY lower(btrim(r->>'indicador')),r->>'periodo'
  HAVING count(*)>1
 ) THEN RAISE EXCEPTION 'duplicate_indicator_period' USING errcode='23505'; END IF;

 IF TG_OP='INSERT' THEN
  IF new.created_by IS DISTINCT FROM auth.uid() OR new.state<>'analisado'
    OR new.submitted_by IS NOT NULL OR new.reviewed_by IS NOT NULL
    OR new.submitted_at IS NOT NULL OR new.reviewed_at IS NOT NULL THEN
   RAISE EXCEPTION 'invalid_initial_analysis' USING errcode='42501';
  END IF;
 ELSE
  IF new.id IS DISTINCT FROM old.id OR new.upload_id IS DISTINCT FROM old.upload_id
    OR new.institution_id IS DISTINCT FROM old.institution_id OR new.created_by IS DISTINCT FROM old.created_by
    OR new.created_at IS DISTINCT FROM old.created_at THEN
   RAISE EXCEPTION 'immutable_analysis_identity' USING errcode='42501';
  END IF;
  IF old.state='aprovado' THEN RAISE EXCEPTION 'approved_analysis_immutable' USING errcode='42501';END IF;
  IF new.state='analisado' AND old.state IN ('analisado','devolvido') THEN
   IF auth.uid()<>old.created_by THEN RAISE EXCEPTION 'author_only' USING errcode='42501';END IF;
   new.submitted_by=NULL;new.submitted_at=NULL;new.reviewed_by=NULL;new.reviewed_at=NULL;new.review_note=NULL;
  ELSIF new.state='submetido' AND old.state IN ('analisado','devolvido') THEN
   IF auth.uid()<>old.created_by THEN RAISE EXCEPTION 'author_only' USING errcode='42501';END IF;
   new.submitted_by=auth.uid();new.submitted_at=now();
   new.reviewed_by=NULL;new.reviewed_at=NULL;new.review_note=NULL;
  ELSIF new.state IN ('aprovado','devolvido') AND old.state='submetido' THEN
   IF (auth.uid()=old.submitted_by AND
       (new.state<>'aprovado' OR NOT vertice_private.source_master_may_self_approve()))
      OR length(btrim(coalesce(new.review_note,'')))<8 THEN
    RAISE EXCEPTION 'independent_review_and_reason_required' USING errcode='42501';
   END IF;
   IF new.candidate_rows IS DISTINCT FROM old.candidate_rows OR new.file_sha256 IS DISTINCT FROM old.file_sha256
     OR new.row_count IS DISTINCT FROM old.row_count OR new.analysis_note IS DISTINCT FROM old.analysis_note THEN
    RAISE EXCEPTION 'cannot_change_submitted_analysis' USING errcode='23514';
   END IF;
   new.reviewed_by=auth.uid();new.reviewed_at=now();
  ELSE RAISE EXCEPTION 'invalid_analysis_transition' USING errcode='23514';END IF;
 END IF;
 new.updated_at=now();
 RETURN new;
END $function$;
notify pgrst, 'reload schema';
