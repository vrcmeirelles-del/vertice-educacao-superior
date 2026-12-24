-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice).
-- EVIDÊNCIA DE FREQUÊNCIA PARA A ÁREA DE FANTASMAS (Vértice Gestão,
-- Fase 1, fatia 1.1). SOMENTE LEITURA: cria uma função e nada mais.
--
-- 1. O PROBLEMA: a área "Fantasmas e anomalias" (PR #403) recebe da
--    ação 'list' só os resumos dos históricos. Sem as contagens por
--    situação, "Todas RF" e "Sinal fraco" aparecem como "—" e o sinal
--    forte conta só a média 0,00. Os históricos importados, porém, já
--    trazem situação, CH e FALTAS por disciplina
--    (vertice_student_transcript_entries.absences).
--
-- 2. O DESENHO: public.vertice_ghost_evidence(instituição) devolve, por
--    histórico, contagens agregadas de duas fontes mantidas SEPARADAS:
--      - 'transcript': disciplinas do histórico (situação, notas > 0,
--        faltas declaradas, disciplinas com faltas acima de 25% da CH);
--      - 'summary': linhas do Resumo final (PR #408) da mesma matrícula
--        no mesmo curso; null enquanto não houver importação.
--    Sem nome nem matrícula no retorno: só o id do histórico, que a tela
--    já tem. Falta sem declaração (null) não conta como zero.
--    Papéis e escopo de curso idênticos aos da leitura dos históricos.
--    A função NÃO decide quem é fantasma: a confirmação continua humana.
--
-- 3. Sem esta migração, a tela mantém o comportamento atual e avisa que
--    a evidência não foi carregada.
--
-- Reversão: drop function public.vertice_ghost_evidence(uuid);
-- =====================================================================
begin;
do $$ begin
 if to_regclass('vertice_private.vertice_student_transcripts') is null
    or to_regclass('vertice_private.vertice_student_transcript_entries') is null
    or to_regclass('vertice_private.vertice_student_attendance_imports') is null
    or to_regclass('vertice_private.vertice_student_attendance_entries') is null
    or to_regclass('public.vertice_learning_staff_scope') is null then
  raise exception 'Pré-requisito ausente: históricos, receptor do Resumo final (20261223120000) ou vínculo de curso.'; end if;
 if to_regprocedure('vertice_private.member_role(uuid)') is null then
  raise exception 'Pré-requisito ausente: member_role(uuid).'; end if;
end $$;

create or replace function public.vertice_ghost_evidence(p_institution uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); v_role text;
 v_read constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa','coordenador','nde'];
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if not (v_role = any(v_read)) then
  raise exception 'Seu perfil não acessa históricos de alunos.' using errcode='42501'; end if;

 return (
  with scope as (
   select x.id, x.course_id, x.enrollment
     from vertice_private.vertice_student_transcripts x
    where x.institution_id = p_institution
      and (v_role not in ('coordenador','nde') or exists(
        select 1 from public.vertice_learning_staff_scope s
         where s.user_id = uid and s.institution_id = p_institution
           and s.course_id = x.course_id and s.active))
  ), h as (
   select e.transcript_id,
          count(*) as total,
          count(*) filter (where e.situation in ('AD','AF','AC','EQ','TR')) as approved,
          count(*) filter (where e.situation = 'CU') as in_progress,
          count(*) filter (where e.situation = 'RF') as rf,
          count(*) filter (where e.grade > 0) as graded,
          count(e.absences) as declared,
          coalesce(sum(e.absences),0) as absences,
          count(*) filter (where e.hours > 0 and e.absences > 0.25 * e.hours) as over_limit
     from vertice_private.vertice_student_transcript_entries e
     join scope on scope.id = e.transcript_id
    group by e.transcript_id
  ), r as (
   -- No Resumo final, TR é TRANCADO (no histórico, TR é transferido e
   -- conta como aprovado): por isso aqui só AP conta como aprovação.
   select i.course_id, e.enrollment,
          count(*) as total,
          count(*) filter (where e.situation = 'AP') as approved,
          count(*) filter (where e.situation = 'RF') as rf,
          count(*) filter (where greatest(e.grade_av1,e.grade_av2,e.grade_ef,e.grade_mf,e.grade_rf) > 0) as graded,
          count(e.absences) as declared,
          coalesce(sum(e.absences),0) as absences
     from vertice_private.vertice_student_attendance_entries e
     join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
    where i.institution_id = p_institution
    group by i.course_id, e.enrollment
  )
  select jsonb_build_object(
   'generatedAt', now(),
   'records', coalesce(jsonb_agg(jsonb_build_object(
     'id', scope.id,
     'transcript', jsonb_build_object(
       'total', coalesce(h.total,0), 'approved', coalesce(h.approved,0),
       'inProgress', coalesce(h.in_progress,0), 'rf', coalesce(h.rf,0),
       'graded', coalesce(h.graded,0), 'declared', coalesce(h.declared,0),
       'absences', coalesce(h.absences,0), 'overLimit', coalesce(h.over_limit,0)),
     'summary', case when r.total is null then null else jsonb_build_object(
       'total', r.total, 'approved', r.approved, 'rf', r.rf,
       'graded', r.graded, 'declared', r.declared, 'absences', r.absences) end
     )), '[]'::jsonb))
    from scope
    left join h on h.transcript_id = scope.id
    left join r on r.course_id = scope.course_id and r.enrollment = scope.enrollment);
end $$;

revoke all on function public.vertice_ghost_evidence(uuid) from public, anon;
grant execute on function public.vertice_ghost_evidence(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
