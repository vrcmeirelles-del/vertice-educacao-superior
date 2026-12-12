-- Scoped e-ORBIT read authorization. Never replace the global institution helper.
-- Existing direct access remains intact; mapped access requires an authenticated membership.
create or replace function vertice_private.can_read_eorbit(target uuid, allowed_roles text[] default null)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    (vertice_private.can_read_institution(target) and
      (allowed_roles is null or vertice_private.has_role(target, allowed_roles)))
    or exists (
      select 1 from public.vertice_eorbit_institution_map m
      where m.eorbit_instituicao_id = target
        and vertice_private.can_read_institution(m.institution_id)
        and (allowed_roles is null or vertice_private.has_role(m.institution_id, allowed_roles))
    )
  );
$$;
revoke all on function vertice_private.can_read_eorbit(uuid,text[]) from public, anon;
grant execute on function vertice_private.can_read_eorbit(uuid,text[]) to authenticated;

create or replace function public.vertice_eorbit_instituicao(p_institution_id uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select case when (select auth.uid()) is not null
    and vertice_private.can_read_institution(p_institution_id)
    then case when count(m.eorbit_instituicao_id) > 1 then null
      else coalesce((array_agg(m.eorbit_instituicao_id) filter (where m.eorbit_instituicao_id is not null))[1], p_institution_id) end
    else null end
  from public.vertice_eorbit_institution_map m
  where m.institution_id = p_institution_id;
$$;
revoke all on function public.vertice_eorbit_instituicao(uuid) from public, anon;
grant execute on function public.vertice_eorbit_instituicao(uuid) to authenticated;

-- Explicit allowlist: only existing e-ORBIT SELECT policies; no global or write changes.
alter policy vx_secure_vertice_eorbit_biblioteca_area on public.vertice_eorbit_biblioteca_area using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_biblioteca_cdd on public.vertice_eorbit_biblioteca_cdd using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_biblioteca_decada on public.vertice_eorbit_biblioteca_decada using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_biblioteca_resumo on public.vertice_eorbit_biblioteca_resumo using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_compliance_notas on public.vertice_eorbit_compliance_notas using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_compliance_notas_detalhe on public.vertice_eorbit_compliance_notas_detalhe using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_compliance_plano on public.vertice_eorbit_compliance_plano using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_compliance_plano_detalhe on public.vertice_eorbit_compliance_plano_detalhe using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_cursos on public.vertice_eorbit_cursos using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_cursos_normalizados on public.vertice_eorbit_cursos_normalizados using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_diario_classe on public.vertice_eorbit_diario_classe using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_frequencia_conteudo on public.vertice_eorbit_frequencia_conteudo using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_professores on public.vertice_eorbit_professores using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_quantitativo on public.vertice_eorbit_quantitativo using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_semestres on public.vertice_eorbit_semestres using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_vestibular_cursos on public.vertice_eorbit_vestibular_cursos using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_vestibular_editais on public.vertice_eorbit_vestibular_editais using (vertice_private.can_read_eorbit(instituicao_id));
alter policy vx_secure_vertice_eorbit_grades on public.vertice_eorbit_grades using (exists (select 1 from public.vertice_eorbit_cursos p where p.id = vertice_eorbit_grades.curso_id and vertice_private.can_read_eorbit(p.instituicao_id)));
alter policy vx_secure_vertice_eorbit_turmas on public.vertice_eorbit_turmas using (exists (select 1 from public.vertice_eorbit_quantitativo p where p.id = vertice_eorbit_turmas.quantitativo_id and vertice_private.can_read_eorbit(p.instituicao_id)));
alter policy eorbit_alunos_reitor_read on public.vertice_eorbit_alunos to authenticated using (vertice_private.can_read_eorbit(instituicao_id, array['gestor','reitor','diretor_geral','diretor_pedagogico','master']));
alter policy eorbit_enade_enade360_read on public.vertice_eorbit_enade using (vertice_private.can_read_eorbit(instituicao_id, array['gestor','equipe','reitor','diretor_geral','diretor_pedagogico','procurador','cpa']));
alter policy vx_secure_vertice_eorbit_enade_habilitados on public.vertice_eorbit_enade_habilitados using (vertice_private.can_read_eorbit(instituicao_id, array['gestor','equipe','reitor','diretor_geral','diretor_pedagogico','procurador','cpa']));
-- Raio X uses the native institution_id; map administration is unchanged.
