-- Proposta isolada: não executar em produção antes da homologação.
begin;
create table public.vertice_curricular_equivalencias (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 course_id uuid not null references public.vertice_courses(id),
 matriz_destino text not null check (btrim(matriz_destino) <> ''),
 ies_origem_codigo text not null check (btrim(ies_origem_codigo) <> ''),
 curso_origem_codigo text not null check (btrim(curso_origem_codigo) <> ''),
 matriz_origem text not null check (btrim(matriz_origem) <> ''),
 componentes_origem text[] not null check (cardinality(componentes_origem) between 1 and 20 and array_position(componentes_origem,null) is null),
 componente_destino text not null check (btrim(componente_destino) <> ''),
 created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid()
);
create unique index curricular_eq_identidade on public.vertice_curricular_equivalencias(institution_id,course_id,matriz_destino,ies_origem_codigo,curso_origem_codigo,matriz_origem,componentes_origem,componente_destino);
create table public.vertice_curricular_equivalencia_versoes (
 equivalencia_id uuid not null references public.vertice_curricular_equivalencias(id),
 versao integer not null check (versao>0),
 estado text not null check (estado in ('candidata','homologada','indeferida','revogada')),
 horas_origem numeric not null check (horas_origem>0),
 horas_destino numeric not null check (horas_destino>0),
 cobertura_conteudo numeric check (cobertura_conteudo between 0 and 100),
 politica_referencia text not null check (btrim(politica_referencia)<>''),
 evidencia_referencia text not null check (btrim(evidencia_referencia)<>''),
 fundamento text not null check (btrim(fundamento)<>''),
 registrado_por uuid not null default auth.uid(),
 registrado_em timestamptz not null default now(),
 primary key(equivalencia_id,versao)
);
alter table public.vertice_curricular_equivalencias enable row level security;
alter table public.vertice_curricular_equivalencia_versoes enable row level security;
revoke all on public.vertice_curricular_equivalencias,public.vertice_curricular_equivalencia_versoes from public,anon,authenticated;
grant select on public.vertice_curricular_equivalencias,public.vertice_curricular_equivalencia_versoes to authenticated;
grant insert(institution_id,course_id,matriz_destino,ies_origem_codigo,curso_origem_codigo,matriz_origem,componentes_origem,componente_destino) on public.vertice_curricular_equivalencias to authenticated;
grant insert(equivalencia_id,versao,estado,horas_origem,horas_destino,cobertura_conteudo,politica_referencia,evidencia_referencia,fundamento) on public.vertice_curricular_equivalencia_versoes to authenticated;
create policy curricular_eq_read on public.vertice_curricular_equivalencias for select to authenticated using (vertice_private.has_role(institution_id,array['gestor']::text[]) and (select auth.jwt()->>'aal')='aal2');
create policy curricular_eq_insert on public.vertice_curricular_equivalencias for insert to authenticated with check (created_by=(select auth.uid()) and (select auth.jwt()->>'aal')='aal2' and vertice_private.has_role(institution_id,array['gestor']::text[]) and exists(select 1 from public.vertice_courses c where c.id=course_id and c.institution_id=vertice_curricular_equivalencias.institution_id));
create policy curricular_eq_version_read on public.vertice_curricular_equivalencia_versoes for select to authenticated using (exists(select 1 from public.vertice_curricular_equivalencias e where e.id=equivalencia_id));
create policy curricular_eq_version_insert on public.vertice_curricular_equivalencia_versoes for insert to authenticated with check (registrado_por=(select auth.uid()) and (select auth.jwt()->>'aal')='aal2' and exists(select 1 from public.vertice_curricular_equivalencias e where e.id=equivalencia_id and vertice_private.has_role(e.institution_id,array['gestor']::text[])));
create function public.vertice_curricular_check_version() returns trigger language plpgsql security invoker set search_path='' as $$
declare anterior record;
begin
 select v.versao,v.estado into anterior from public.vertice_curricular_equivalencia_versoes v where v.equivalencia_id=new.equivalencia_id order by v.versao desc limit 1;
 if new.versao<>coalesce(anterior.versao,0)+1 then raise exception 'Versão não sequencial'; end if;
 if anterior.versao is null and new.estado<>'candidata' then raise exception 'Primeira versão deve ser candidata'; end if;
 if anterior.estado='candidata' and new.estado not in ('homologada','indeferida','candidata') then raise exception 'Transição inválida'; end if;
 if anterior.estado='homologada' and new.estado<>'revogada' then raise exception 'Revogue antes de revisar'; end if;
 if anterior.estado in ('indeferida','revogada') and new.estado<>'candidata' then raise exception 'Reabra como candidata'; end if;
 return new;
end; $$;
revoke all on function public.vertice_curricular_check_version() from public,anon,authenticated;
create trigger curricular_eq_version_guard before insert on public.vertice_curricular_equivalencia_versoes for each row execute function public.vertice_curricular_check_version();
create view public.vertice_curricular_equivalencias_vigentes with (security_invoker=true) as
 select e.*,v.versao,v.estado,v.horas_origem,v.horas_destino,v.cobertura_conteudo,v.politica_referencia,v.evidencia_referencia,v.fundamento,v.registrado_por,v.registrado_em
 from public.vertice_curricular_equivalencias e join lateral (select * from public.vertice_curricular_equivalencia_versoes x where x.equivalencia_id=e.id order by x.versao desc limit 1) v on true where v.estado='homologada';
revoke all on public.vertice_curricular_equivalencias_vigentes from public,anon,authenticated;
grant select on public.vertice_curricular_equivalencias_vigentes to authenticated;
commit;
