-- Armazenamento de documentos (bucket vertice-documents) e pré-validação.
--
--   * exclusão: o portal nunca apaga arquivos deste bucket; sai a política doc_delete (só o servidor apaga);
--   * envio por caminho, lido com segurança por vertice_private.documents_path_allowed:
--       <ies>/...                     gestor ou equipe (vertice_private.instrumento_can_record);
--       ac/<ies>/...                  gestor ou equipe;
--       ac-regulations/<ies>/<curso>/ quem decide AC no curso (vertice_private.ac_can_decide); pode substituir;
--       teaching/<ies>/<curso>/...    quem registra Ensino no curso (vertice_private.teaching_access 'record').
--     Corrige o envio de evidências do Ensino, que nenhuma política cobria (sempre recusado);
--   * leitura: como antes, mais teaching/ por vertice_private.teaching_access 'read';
--   * pré-validação (vertice_doc_prevalidation e _tsv): resultado da rotina do servidor; leitura como antes,
--     sem inclusão, alteração ou exclusão por authenticated;
--   * corrige a expressão de UUID da leitura das validações de estrutura (vertice-validacoes-ies), que tinha
--     um grupo a menos e nunca liberava a leitura.
--
-- Reversão: recriar doc_upload, doc_read e doc_delete com a expressão anterior (pastas <uuid>, ac/<uuid> e
-- ac-regulations/<uuid> por vertice_private.can_read_institution); drop de doc_update e da função
-- vertice_private.documents_path_allowed; recriar pv_insert, pv_update e del_pv (can_read_institution) e devolver
-- insert/update/delete de vertice_doc_prevalidation a authenticated; vx_structure_check_storage_read pode ficar.

begin;

create or replace function vertice_private.documents_path_allowed(p_name text, p_mode text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(coalesce(p_name, ''), '/');
  re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  n int := coalesce(array_length(parts, 1), 0);
  inst uuid; course uuid;
begin
  if (select auth.uid()) is null or n < 2 or p_mode not in ('read', 'write', 'update') then return false; end if;
  if parts[1] ~ re then
    if p_mode = 'update' then return false; end if;
    inst := parts[1]::uuid;
    return case when p_mode = 'read' then vertice_private.can_read_institution(inst)
                else vertice_private.instrumento_can_record(inst) end;
  end if;
  if n < 3 or parts[2] !~ re then return false; end if;
  inst := parts[2]::uuid;
  if parts[1] = 'ac' then
    if p_mode = 'update' then return false; end if;
    return case when p_mode = 'read' then vertice_private.can_read_institution(inst)
                else vertice_private.instrumento_can_record(inst) end;
  end if;
  if parts[1] = 'ac-regulations' then
    if p_mode = 'read' then return vertice_private.can_read_institution(inst); end if;
    if n < 4 or parts[3] !~ re then return false; end if;
    return vertice_private.ac_can_decide(inst, parts[3]::uuid);
  end if;
  if parts[1] = 'teaching' then
    if n < 4 or parts[3] !~ re or p_mode = 'update' then return false; end if;
    course := parts[3]::uuid;
    return vertice_private.teaching_access(inst, course, case when p_mode = 'read' then 'read' else 'record' end);
  end if;
  return false;
end $$;
revoke all on function vertice_private.documents_path_allowed(text, text) from public, anon;
grant execute on function vertice_private.documents_path_allowed(text, text) to authenticated;

drop policy if exists doc_delete on storage.objects;
drop policy if exists doc_upload on storage.objects;
drop policy if exists doc_read on storage.objects;
drop policy if exists doc_update on storage.objects;
create policy doc_read on storage.objects for select to authenticated
  using (bucket_id = 'vertice-documents' and vertice_private.documents_path_allowed(name, 'read'));
create policy doc_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'vertice-documents' and vertice_private.documents_path_allowed(name, 'write'));
create policy doc_update on storage.objects for update to authenticated
  using (bucket_id = 'vertice-documents' and vertice_private.documents_path_allowed(name, 'update'))
  with check (bucket_id = 'vertice-documents' and vertice_private.documents_path_allowed(name, 'update'));

drop policy if exists vx_structure_check_storage_read on storage.objects;
create policy vx_structure_check_storage_read on storage.objects for select to authenticated
  using (bucket_id = 'vertice-validacoes-ies'
         and (storage.foldername(name))[1] ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
         and vertice_private.has_role(((storage.foldername(name))[1])::uuid, array['gestor']));

drop policy if exists pv_insert on public.vertice_doc_prevalidation;
drop policy if exists pv_update on public.vertice_doc_prevalidation;
drop policy if exists del_pv on public.vertice_doc_prevalidation;
revoke insert, update, delete, truncate on public.vertice_doc_prevalidation, public.vertice_doc_prevalidation_tsv from anon, authenticated;

do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'doc_delete') then
    raise exception 'doc_delete ainda presente';
  end if;
  if has_table_privilege('authenticated', 'public.vertice_doc_prevalidation', 'INSERT,UPDATE,DELETE') then
    raise exception 'authenticated ainda grava a pré-validação';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vertice_doc_prevalidation' and policyname = 'pv_read') then
    raise exception 'leitura da pré-validação foi afetada';
  end if;
end $$;

commit;
