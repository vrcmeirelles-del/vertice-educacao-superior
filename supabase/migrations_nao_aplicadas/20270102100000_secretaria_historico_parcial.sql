-- Vértice Gestão · Secretaria acadêmica, bloco 4: histórico escolar parcial.
-- Emitido a partir de um protocolo "Histórico escolar parcial" (historico_parcial), na mesma tabela e com as mesmas garantias das
-- declarações (vertice_secretaria.documents: imutável, sha256, código verificável, revogação pela gestão, um vigente por protocolo).
-- Regra sec-historico-v1:
--   * fonte única: o histórico importado mais recente do aluno (vertice_private.vertice_student_transcripts/entries), casado pela
--     matrícula do cadastro, o mesmo usado na Área do Estudante. Sem histórico importado, ou sem linhas, a emissão é recusada.
--   * o documento copia as linhas como estão na fonte (semestre, código, disciplina, carga horária, nota, faltas, situação) e os
--     totais DECLARADOS pela fonte (carga horária integralizada, média geral, reprovações). A Vértice não recalcula nem completa nada;
--     nota ou semestre ausentes ficam ausentes. O casamento com a matriz (match_status) é interno e não entra no documento.
--   * o documento diz a data da importação do histórico; é um extrato parcial, não o histórico final de conclusão.
--   * qualquer situação no cadastro pode pedir (o histórico registra o que foi cursado); modo apoio exige conferência no sistema oficial.
--   * verificação pública: nome, curso, quantidade de disciplinas, totais declarados e data da importação; sem matrícula e sem notas.
-- Reversão: drop de public.vertice_gestao_sec_transcript_issue e vertice_private.sec_transcript_snapshot; recriar
--   sec_document_json, sec_document_guard e vertice_certificate_verify da migração 20270101240000; apagar documentos
--   'historico_parcial' (só se nenhum tiver sido entregue), remover transcript_snapshot e restaurar os checks.
begin;

alter table vertice_secretaria.documents add column if not exists transcript_snapshot jsonb;
alter table vertice_secretaria.documents drop constraint if exists documents_kind_check;
alter table vertice_secretaria.documents add constraint documents_kind_check
  check (kind in ('declaracao_matricula', 'declaracao_frequencia', 'historico_parcial'));
alter table vertice_secretaria.documents drop constraint if exists documents_attendance_shape;
alter table vertice_secretaria.documents add constraint documents_attendance_shape check (
  (kind = 'declaracao_matricula' and attendance_basis is null and attendance_pct is null and attendance_detail is null and transcript_snapshot is null)
  or (kind = 'declaracao_frequencia' and transcript_snapshot is null and attendance_basis = 'importada' and attendance_pct is not null and attendance_detail is not null)
  or (kind = 'declaracao_frequencia' and transcript_snapshot is null and attendance_basis = 'atestada' and attendance_pct is null)
  or (kind = 'historico_parcial' and attendance_basis is null and attendance_pct is null and attendance_detail is null
      and jsonb_typeof(transcript_snapshot -> 'entries') = 'array' and jsonb_array_length(transcript_snapshot -> 'entries') > 0));

create or replace function vertice_private.sec_document_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'documento não pode ser apagado; revogue com justificativa' using errcode = '42501'; end if;
  if old.status = 'revogado' then raise exception 'documento revogado é imutável' using errcode = '42501'; end if;
  if (new.id, new.institution_id, new.request_id, new.student_id, new.kind, new.holder_name, new.enrollment_code, new.course_name,
      new.current_semester, new.academic_period, new.purpose, new.operating_mode, new.official_checked, new.code, new.content_sha256,
      new.signer_name, new.signer_role, new.issued_by, new.issued_at, new.attendance_basis, new.attendance_pct, new.attendance_detail,
      new.transcript_snapshot)
     is distinct from
     (old.id, old.institution_id, old.request_id, old.student_id, old.kind, old.holder_name, old.enrollment_code, old.course_name,
      old.current_semester, old.academic_period, old.purpose, old.operating_mode, old.official_checked, old.code, old.content_sha256,
      old.signer_name, old.signer_role, old.issued_by, old.issued_at, old.attendance_basis, old.attendance_pct, old.attendance_detail,
      old.transcript_snapshot) then
    raise exception 'conteúdo do documento é imutável' using errcode = '42501';
  end if;
  return new;
end $$;

-- JSON do documento para a equipe e para o próprio aluno (o PDF do histórico precisa das linhas).
create or replace function vertice_private.sec_document_json(d vertice_secretaria.documents)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'code', d.code, 'status', d.status, 'holderName', d.holder_name,
    'enrollmentCode', d.enrollment_code, 'courseName', d.course_name, 'semester', d.current_semester, 'academicPeriod', d.academic_period,
    'purpose', d.purpose, 'signerName', d.signer_name, 'signerRole', d.signer_role, 'issuedAt', d.issued_at, 'contentSha256', d.content_sha256,
    'institution', (select i.name from public.vertice_institutions i where i.id = d.institution_id), 'revokedAt', d.revoked_at,
    'attendanceBasis', d.attendance_basis, 'attendancePct', d.attendance_pct,
    'attendanceDisciplines', case when d.attendance_detail is null then null else jsonb_array_length(d.attendance_detail) end,
    'transcript', d.transcript_snapshot)
$$;

-- Cópia fiel do histórico importado mais recente do aluno. state: sem_historico | sem_linhas | ok.
create or replace function vertice_private.sec_transcript_snapshot(p_institution uuid, p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare st public.vertice_student_registry; t vertice_private.vertice_student_transcripts; rows jsonb; n int;
begin
  select * into st from public.vertice_student_registry where id = p_student and institution_id = p_institution;
  if not found or st.enrollment_code is null then return jsonb_build_object('state', 'sem_historico'); end if;
  select x.* into t from vertice_private.vertice_student_transcripts x
   where x.institution_id = p_institution and upper(btrim(x.enrollment)) = upper(btrim(st.enrollment_code))
   order by x.created_at desc limit 1;
  if not found then return jsonb_build_object('state', 'sem_historico'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('semester', en.semester, 'period', en.period, 'code', en.code, 'name', en.name,
           'hours', en.hours, 'grade', en.grade, 'absences', en.absences, 'situation', en.situation)
           order by en.semester nulls last, en.period, en.code, en.name), '[]'::jsonb), count(*)
    into rows, n
  from vertice_private.vertice_student_transcript_entries en where en.transcript_id = t.id;
  if n = 0 then return jsonb_build_object('state', 'sem_linhas', 'importedAt', coalesce(t.updated_at, t.created_at)); end if;
  return jsonb_build_object('state', 'ok', 'rulesVersion', 'sec-historico-v1', 'transcriptId', t.id, 'sourceSha256', t.source_sha256,
    'importedAt', coalesce(t.updated_at, t.created_at),
    'matrixLabel', (select m.label from vertice_private.vertice_curricular_matrices m where m.id = t.matrix_id),
    'entrySemester', t.entry_semester, 'entryMode', t.entry_mode, 'declaredCompletedHours', t.declared_completed_hours,
    'overallAverage', t.overall_average, 'failureCount', t.failure_count, 'disciplines', n, 'entries', rows);
end $$;
revoke all on function vertice_private.sec_transcript_snapshot(uuid, uuid) from public, anon, authenticated;

-- Prévia para a equipe: diz antes de emitir se há histórico importado e de quando.
create or replace function public.vertice_gestao_sec_transcript_preview(p_institution uuid, p_request uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r vertice_secretaria.requests; x jsonb;
begin
  perform vertice_private.sec_require(p_institution, 'consulta');
  select * into r from vertice_secretaria.requests where id = p_request and institution_id = p_institution;
  if not found then raise exception 'Protocolo não encontrado.' using errcode = '42501'; end if;
  x := vertice_private.sec_transcript_snapshot(p_institution, r.student_id);
  return x - 'entries' - 'transcriptId' - 'sourceSha256';
end $$;

create or replace function public.vertice_gestao_sec_transcript_issue(p_institution uuid, p_request uuid, p_purpose text,
  p_signer_name text, p_signer_role text, p_official_checked boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r vertice_secretaria.requests; st public.vertice_student_registry; v_mode text; v_course text; v_code text; v_hash text; snap jsonb;
  v_purpose text := nullif(btrim(coalesce(p_purpose, '')), ''); d vertice_secretaria.documents; v_period text;
begin
  perform vertice_private.sec_require(p_institution, 'operador');
  select * into r from vertice_secretaria.requests where id = p_request and institution_id = p_institution for update;
  if not found then raise exception 'Protocolo não encontrado.' using errcode = '42501'; end if;
  if r.type_code <> 'historico_parcial' then raise exception 'Este protocolo não é de histórico escolar parcial.' using errcode = '22023'; end if;
  if r.status not in ('aberto', 'em_analise') then raise exception 'Protocolo na situação "%" não permite emissão.', r.status using errcode = '22023'; end if;
  select * into st from public.vertice_student_registry where id = r.student_id and institution_id = p_institution;
  if not found then raise exception 'Estudante não encontrado no cadastro.' using errcode = '22023'; end if;
  if v_purpose is not null and length(v_purpose) not between 3 and 200 then raise exception 'Finalidade entre 3 e 200 caracteres.' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_signer_name, ''))) < 3 or length(btrim(coalesce(p_signer_role, ''))) < 3 then
    raise exception 'Signatário e cargo são obrigatórios.' using errcode = '22023'; end if;
  select coalesce(i.operating_mode, 'apoio') into v_mode from public.vertice_institutions i where i.id = p_institution;
  if v_mode = 'apoio' and not coalesce(p_official_checked, false) then
    raise exception 'A Vértice é sistema de apoio nesta instituição: confirme que conferiu o histórico no sistema oficial.' using errcode = '22023'; end if;
  snap := vertice_private.sec_transcript_snapshot(p_institution, st.id);
  if snap->>'state' <> 'ok' then
    raise exception 'Não há histórico importado com disciplinas para esta matrícula. Importe o histórico do aluno antes de emitir ou indefira com justificativa.'
      using errcode = '22023';
  end if;
  snap := snap - 'state';
  -- Período letivo do documento: data de emissão (o histórico é um extrato até a data).
  v_period := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY') || '.' ||
    case when extract(month from now() at time zone 'America/Sao_Paulo') <= 6 then '1' else '2' end;
  select c.name into v_course from public.vertice_courses c where c.id = st.course_id;
  loop
    v_code := vertice_private.certificate_code();
    exit when not exists (select 1 from public.vertice_certificates where code = v_code)
      and not exists (select 1 from vertice_secretaria.documents where code = v_code);
  end loop;
  v_hash := encode(extensions.digest(convert_to(jsonb_build_array('historico_parcial', p_institution, r.id, st.id, st.full_name, st.enrollment_code,
    v_course, st.current_semester, v_period, v_purpose, snap, v_code, btrim(p_signer_name), btrim(p_signer_role))::text, 'UTF8'), 'sha256'), 'hex');
  insert into vertice_secretaria.documents(institution_id, request_id, student_id, kind, holder_name, enrollment_code, course_name, current_semester,
    academic_period, purpose, operating_mode, official_checked, code, content_sha256, signer_name, signer_role, issued_by, transcript_snapshot)
  values (p_institution, r.id, st.id, 'historico_parcial', btrim(st.full_name), st.enrollment_code, v_course, st.current_semester,
    v_period, v_purpose, v_mode, coalesce(p_official_checked, false), v_code, v_hash, btrim(p_signer_name), btrim(p_signer_role), auth.uid(), snap)
  returning * into d;
  update vertice_secretaria.requests set status = 'atendido', closed_at = now(), closed_by = auth.uid(), assigned_to = coalesce(assigned_to, auth.uid())
  where id = r.id;
  insert into vertice_secretaria.request_events(request_id, institution_id, kind, from_status, to_status, note_internal, note_student, actor_kind, actor_id)
  values (r.id, p_institution, 'status', r.status, 'atendido',
    concat_ws(' ', 'Histórico parcial extraído do histórico importado em ' || to_char((snap->>'importedAt')::timestamptz at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || '.',
              case when v_mode = 'apoio' then 'Histórico conferido no sistema oficial por quem emitiu.' end),
    'Histórico escolar parcial emitido. Código de verificação ' || v_code || '. Baixe o PDF nesta página.', 'equipe', auth.uid());
  perform vertice_private.sec_audit(p_institution, 'document', d.id, 'emitido',
    jsonb_build_object('request', r.id, 'code', v_code, 'mode', v_mode, 'kind', 'historico_parcial', 'transcript', snap->>'transcriptId'));
  return vertice_private.sec_document_json(d);
end $$;

revoke all on function public.vertice_gestao_sec_transcript_preview(uuid, uuid),
  public.vertice_gestao_sec_transcript_issue(uuid, uuid, text, text, text, boolean) from public, anon;
grant execute on function public.vertice_gestao_sec_transcript_preview(uuid, uuid),
  public.vertice_gestao_sec_transcript_issue(uuid, uuid, text, text, text, boolean) to authenticated;

-- Verificação pública: igual à migração 20270101240000, com o resumo do histórico parcial (sem matrícula e sem notas).
create or replace function public.vertice_certificate_verify(p_code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object(
      'found', true, 'status', c.status, 'kind', c.kind, 'holderName', c.holder_name, 'activityTitle', c.activity_title,
      'minutes', c.minutes, 'periodStart', c.period_start, 'periodEnd', c.period_end, 'issuedAt', c.issued_at,
      'signerName', c.signer_name, 'signerRole', c.signer_role, 'institution', i.name, 'contentSha256', c.content_sha256,
      'revokedAt', c.revoked_at)
     from public.vertice_certificates c left join public.vertice_institutions i on i.id = c.institution_id
     where c.code = upper(btrim(coalesce(p_code, '')))),
    (select jsonb_build_object(
      'found', true, 'status', d.status, 'kind', d.kind, 'holderName', d.holder_name, 'courseName', d.course_name,
      'semester', d.current_semester, 'academicPeriod', d.academic_period, 'issuedAt', d.issued_at,
      'signerName', d.signer_name, 'signerRole', d.signer_role, 'institution', i.name, 'contentSha256', d.content_sha256,
      'revokedAt', d.revoked_at)
      || case when d.kind = 'declaracao_frequencia' then jsonb_build_object('attendanceBasis', d.attendance_basis, 'attendancePct', d.attendance_pct) else '{}'::jsonb end
      || case when d.kind = 'historico_parcial' then jsonb_build_object('transcriptSummary', jsonb_build_object(
           'disciplines', jsonb_array_length(d.transcript_snapshot -> 'entries'), 'importedAt', d.transcript_snapshot -> 'importedAt',
           'declaredCompletedHours', d.transcript_snapshot -> 'declaredCompletedHours', 'overallAverage', d.transcript_snapshot -> 'overallAverage'))
         else '{}'::jsonb end
     from vertice_secretaria.documents d left join public.vertice_institutions i on i.id = d.institution_id
     where d.code = upper(btrim(coalesce(p_code, '')))),
    jsonb_build_object('found', false))
$$;
grant execute on function public.vertice_certificate_verify(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
