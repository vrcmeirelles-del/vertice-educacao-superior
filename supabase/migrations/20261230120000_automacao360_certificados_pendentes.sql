-- Automação 360°: regras de certificado pendente (teaching.pending e extension.certificates) ligadas aos
-- certificados emitidos (20261125230000). O leitor acadêmico passa a enviar um registro por atividade de ensino
-- validada e por projeto de extensão vinculado ao curso, com quantos participantes têm direito e quantos já
-- têm certificado vigente. Motor acadêmico 2026.12-academic.2 (módulos próprios para certificados).
-- Parte do texto vigente em produção (mesmo hash do repositório em 30/12/2026); o restante do leitor não muda.

create or replace function public.vertice_automation_source_academic(p_institution uuid, p_course uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_now text := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'); v_entries jsonb;
begin
  if not (auth.role() = 'service_role') then raise exception 'acesso negado' using errcode = '42501'; end if;
  if p_course is null then raise exception 'escopo de curso obrigatório' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(e order by e->>'module', e->>'id'), '[]'::jsonb) into v_entries from (
    -- TCC: prazo da etapa atual.
    select jsonb_build_object('institutionId', w.institution_id, 'courseId', w.course_id, 'module', 'tcc', 'id', 'tcc:' || w.id,
      'revision', left(md5(concat_ws('|', w.stage, w.stage_deadline, w.version, w.updated_at)), 32),
      'status', case when w.stage = 'changes_requested' then 'returned'
                     when w.stage in ('final_validated','deposited','archived') then 'closed'
                     when w.stage in ('suspended','cancelled') then 'cancelled' else 'open' end,
      'dueDate', to_char(w.stage_deadline, 'YYYY-MM-DD'), 'observedAt', v_now) e
    from public.vertice_tcc_works w
    where w.institution_id = p_institution and w.course_id = p_course
    union all
    -- Estágio: prazo de cada relatório, pelo curso do vínculo.
    select jsonb_build_object('institutionId', p.institution_id, 'courseId', p.course_id, 'module', 'internship', 'id', 'report:' || r.id,
      'revision', left(md5(concat_ws('|', r.status, r.due_date, r.submitted_at, r.reviewed_at)), 32),
      'status', case r.status when 'draft' then 'open' when 'revision_requested' then 'returned'
                              when 'submitted' then 'submitted' else 'validated' end,
      'dueDate', to_char(r.due_date, 'YYYY-MM-DD'), 'observedAt', v_now)
    from public.vertice_internship_reports r
    join public.vertice_internship_placements p on p.id = r.placement_id and p.institution_id = r.institution_id
    where r.institution_id = p_institution and p.course_id = p_course and p.lifecycle <> 'cancelled'
    union all
    -- Atividades de Ensino já realizadas e não validadas: checklist versionado de evidências.
    select jsonb_build_object('institutionId', a.institution_id, 'courseId', a.course_id, 'module', 'teaching', 'id', 'teaching:' || a.id,
      'revision', left(md5(concat_ws('|', a.status, a.updated_at, a.report_submitted_at)), 32),
      'status', case a.status when 'validada' then 'validated' else 'open' end, 'observedAt', v_now,
      'checklistComplete', true, 'checklistVersion', 'teaching-docs-v1',
      'requiredEvidence', '["fotos","presenca","relatorio"]'::jsonb,
      'linkedEvidence', to_jsonb(array_remove(array[
        case when jsonb_typeof(a.evidence_photos) = 'array' and jsonb_array_length(a.evidence_photos) > 0 then 'fotos' end,
        case when jsonb_typeof(a.evidence_attendance) = 'array' and jsonb_array_length(a.evidence_attendance) > 0 then 'presenca' end,
        case when a.report_submitted_at is not null then 'relatorio' end], null)))
    from public.vertice_teaching_activities a
    where a.institution_id = p_institution and a.course_id = p_course and a.activity_date <= current_date
    union all
    -- Certificados de Atividades de Ensino: atividade validada do curso com participante sem certificado vigente.
    select jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'teaching_certificates', 'id', 'teaching-cert:' || c.source_id,
      'revision', left(md5(concat_ws('|', c.eligible, c.issued)), 32), 'status', 'open', 'observedAt', v_now,
      'certificateRosterComplete', true, 'eligibleParticipants', c.eligible, 'issuedCertificates', c.issued)
    from (select a.id source_id, count(e.holder_ref)::int eligible,
                 count(e.holder_ref) filter (where exists (select 1 from public.vertice_certificates x where x.kind = 'ensino' and x.source_id = a.id
                   and x.holder_ref = e.holder_ref and x.status = 'emitido'))::int issued
          from public.vertice_teaching_activities a, lateral vertice_private.certificate_eligible('ensino', a.id) e
          where a.institution_id = p_institution and a.course_id = p_course and a.status = 'validada'
          group by a.id) c
    where c.eligible > 0
    union all
    -- Certificados de Extensão: projeto vinculado ao curso com participante sem certificado vigente.
    select jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'module', 'extension_certificates', 'id', 'extension-cert:' || c.source_id,
      'revision', left(md5(concat_ws('|', c.eligible, c.issued)), 32), 'status', 'open', 'observedAt', v_now,
      'certificateRosterComplete', true, 'eligibleParticipants', c.eligible, 'issuedCertificates', c.issued)
    from (select p.id source_id, count(e.holder_ref)::int eligible,
                 count(e.holder_ref) filter (where exists (select 1 from public.vertice_certificates x where x.kind = 'extensao' and x.source_id = p.id
                   and x.holder_ref = e.holder_ref and x.status = 'emitido'))::int issued
          from public.vertice_extension_projects p, lateral vertice_private.certificate_eligible('extensao', p.id) e
          where p.institution_id = p_institution and p.deleted_at is null and p_course = any(p.course_ids)
          group by p.id) c
    where c.eligible > 0
  ) s;
  if jsonb_array_length(v_entries) > 2000 then raise exception 'volume acima do lote: paginar antes de habilitar' using errcode = '54000'; end if;
  return jsonb_build_object('institutionId', p_institution, 'courseId', p_course, 'id', 'academic-v1', 'observedAt', v_now, 'complete', true, 'entries', v_entries);
end $$;

update vertice_automation.rules set source_status = 'identificada' where id in ('teaching.pending','extension.certificates') and source_status = 'pendente';
