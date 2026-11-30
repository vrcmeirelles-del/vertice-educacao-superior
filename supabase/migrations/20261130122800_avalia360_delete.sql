begin;

-- The existing audit trail records the administrator and each deleted assessment.
create trigger avalia_drafts_delete_audit
after delete on public.vertice_avalia_drafts
for each row execute function vertice_private.audit_change();

create function public.vertice_avalia_delete(
 p_institution uuid, p_draft uuid, p_action text, p_expected text default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 drafts uuid[];
 apps uuid[];
 papers uuid[];
 sheets uuid[];
 scope_hash text;
 summary jsonb;
begin
 if auth.uid() is null or not coalesce(vertice_private.is_master(),false) then
  raise exception 'Exclusão de avaliações restrita ao perfil Master com MFA.' using errcode='42501';
 end if;
 if p_action is null or p_action not in ('preview','delete') or p_institution is null then
  raise exception 'Informe a instituição e a operação.' using errcode='22023';
 end if;

 -- Lock the assessments and applications in order. Foreign keys prevent new
 -- dependent records from being linked to a row while it is being deleted.
 drafts := array(select d.id from public.vertice_avalia_drafts d
  where d.institution_id=p_institution and (p_draft is null or d.id=p_draft)
  order by d.id for update);
 if p_draft is not null and cardinality(drafts)=0 then
  raise exception 'Avaliação não localizada nesta instituição.' using errcode='P0002';
 end if;
 apps := array(select a.id from public.vertice_avalia_applications a
  where a.institution_id=p_institution and a.draft_id=any(drafts) order by a.id for update);
 papers := array(select p.id from public.vertice_avalia_issued_papers p
  where p.application_id=any(apps) order by p.id for update);
 sheets := array(select s.id from public.vertice_avalia_sheets s
  where s.application_id=any(apps) order by s.id for update);

 scope_hash := md5(jsonb_build_array(p_institution, drafts, apps, papers, sheets)::text);
 summary := jsonb_build_object('token',scope_hash,'assessments',cardinality(drafts),
  'applications',cardinality(apps),'papers',cardinality(papers),'sheets',cardinality(sheets));
 if p_action='preview' then return summary; end if;
 if p_expected is distinct from scope_hash then
  raise exception 'A lista mudou. Confira os números atualizados antes de excluir.' using errcode='40001';
 end if;

 delete from public.vertice_avalia_issued_papers where id=any(papers);
 -- Excluir a folha remove também os itens corrigidos e as segundas correções.
 delete from public.vertice_avalia_sheets where id=any(sheets);
 delete from public.vertice_avalia_applications where id=any(apps);
 delete from public.vertice_avalia_reviews where draft_id=any(drafts);
 delete from public.vertice_avalia_draft_revisions where draft_id=any(drafts);
 delete from public.vertice_avalia_drafts where institution_id=p_institution and id=any(drafts);
 return summary;
end;
$$;
revoke all on function public.vertice_avalia_delete(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.vertice_avalia_delete(uuid,uuid,text,text) to authenticated;

commit;
