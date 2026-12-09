-- Os dados do e-ORBIT (vertice_eorbit_*) são gravados com o id da instituição
-- no e-ORBIT, diferente do id da instituição na Vértice. O de-para existe em
-- vertice_eorbit_institution_map, mas só o master consegue lê-lo, e a RLS das
-- tabelas e-ORBIT só libera leitura a quem é membro do id do e-ORBIT.
-- Resultado: para a equipe da IES os BIs com dados do e-ORBIT vinham vazios.

-- 1) RPC: dado o id Vértice, devolve o id e-ORBIT (ou o próprio id, se não houver mapa).
create or replace function public.vertice_eorbit_instituicao(p_institution_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when vertice_private.can_read_institution(p_institution_id) then
      coalesce(
        (select m.eorbit_instituicao_id from public.vertice_eorbit_institution_map m
          where m.institution_id = p_institution_id limit 1),
        p_institution_id)
    else null
  end;
$$;
revoke all on function public.vertice_eorbit_instituicao(uuid) from public, anon;
grant execute on function public.vertice_eorbit_instituicao(uuid) to authenticated;

-- 2) Leitura: membro da instituição Vértice também lê o id e-ORBIT mapeado a ela.
create or replace function vertice_private.can_read_institution(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    vertice_private.is_master()
    or exists (
      select 1 from public.vertice_memberships
      where user_id = (select auth.uid()) and institution_id = target)
    or exists (
      select 1 from public.vertice_eorbit_institution_map m
      join public.vertice_memberships vm on vm.institution_id = m.institution_id
      where m.eorbit_instituicao_id = target and vm.user_id = (select auth.uid()));
$$;
