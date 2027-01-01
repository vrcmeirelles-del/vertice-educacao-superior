-- Vértice Gestão · Secretaria acadêmica, bloco 3: declaração de frequência (modelo híbrido, decisão do responsável).
-- Emitida a partir de um protocolo "Declaração de frequência ou vínculo", na mesma tabela e com as mesmas garantias da
-- declaração de matrícula (vertice_secretaria.documents: imutável, sha256, código verificável, revogação pela gestão).
-- Regra sec-frequencia-v1:
--   * base "importada": existe resumo de frequência importado (vertice_private.vertice_student_attendance_imports/entries)
--     para o período, casado pela matrícula, e TODAS as disciplinas do aluno no período trazem faltas e aulas dadas.
--     Frequência = 100 − (Σ faltas ÷ Σ aulas dadas × 100), uma casa decimal, nunca abaixo de 0. Só aulas dadas da fonte
--     entram no denominador (a carga horária do componente pode estar em outra unidade e não é usada).
--   * base "atestada": sem resumo completo, quem emite atesta a frequência regular sob responsabilidade da secretaria;
--     o documento não traz percentual e registra a atestação. Dado parcial nunca vira percentual.
--   * demais regras da declaração de matrícula: só matrícula ativa; conferência no sistema oficial no modo apoio;
--     um documento vigente por protocolo; protocolo atendido ao emitir.
-- Reversão: drop das funções public.vertice_gestao_sec_attendance_*; recriar vertice_private.sec_document_json,
--   vertice_private.sec_document_guard e public.vertice_certificate_verify da migração 20270101230000; apagar documentos
--   'declaracao_frequencia' (só se nenhum tiver sido entregue) e restaurar as colunas e o check de kind.
begin;

alter table vertice_secretaria.documents drop constraint if exists documents_kind_check;
alter table vertice_secretaria.documents add constraint documents_kind_check check (kind in ('declaracao_matricula', 'declaracao_frequencia'));
alter table vertice_secretaria.documents
  add column if not exists attendance_basis text check (attendance_basis in ('importada', 'atestada')),
  add column if not exists attendance_pct numeric(4,1) check (attendance_pct between 0 and 100),
  add column if not exists attendance_detail jsonb;
alter table vertice_secretaria.documents drop constraint if exists documents_attendance_shape;
alter table vertice_secretaria.documents add constraint documents_attendance_shape check (
  (kind = 'declaracao_matricula' and attendance_basis is null and attendance_pct is null and attendance_detail is null)
  or (kind = 'declaracao_frequencia' and attendance_basis = 'importada' and attendance_pct is not null and attendance_detail is not null)
  or (kind = 'declaracao_frequencia' and attendance_basis = 'atestada' and attendance_pct is null));

create or replace function vertice_private.sec_document_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'documento não pode ser apagado; revogue com justificativa' using errcode = '42501'; end if;
  if old.status = 'revogado' then raise exception 'documento revogado é imutável' using errcode = '42501'; end if;
  if (new.id, new.institution_id, new.request_id, new.student_id, new.kind, new.holder_name, new.enrollment_code, new.course_name,
      new.current_semester, new.academic_period, new.purpose, new.operating_mode, new.official_checked, new.code, new.content_sha256,
      new.signer_name, new.signer_role, new.issued_by, new.issued_at, new.attendance_basis, new.attendance_pct, new.attendance_detail)
     is distinct from
     (old.id, old.institution_id, old.request_id, old.student_id, old.kind, old.holder_name, old.enrollment_code, old.course_name,
      old.current_semester, old.academic_period, old.purpose, old.operating_mode, old.official_checked, old.code, old.content_sha256,
      old.signer_name, old.signer_role, old.issued_by, old.issued_at, old.attendance_basis, old.attendance_pct, old.attendance_detail) then
    raise exception 'conteúdo do documento é imutável' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function vertice_private.sec_document_json(d vertice_secretaria.documents)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'code', d.code, 'status', d.status, 'holderName', d.holder_name,
    'enrollmentCode', d.enrollment_code, 'courseName', d.course_name, 'semester', d.current_semester, 'academicPeriod', d.academic_period,
    'purpose', d.purpose, 'signerName', d.signer_name, 'signerRole', d.signer_role, 'issuedAt', d.issued_at, 'contentSha256', d.content_sha256,
    'institution', (select i.name from public.vertice_institutions i where i.id = d.institution_id), 'revokedAt', d.revoked_at,
    'attendanceBasis', d.attendance_basis, 'attendancePct', d.attendance_pct,
    'attendanceDisciplines', case when d.attendance_detail is null then null else jsonb_array_length(d.attendance_detail) end)
$$;

-- Frequência do aluno no período a partir do resumo importado. state: sem_dados | incompleto | ok.
create or replace function vertice_private.sec_attendance(p_institution uuid, p_student uuid, p_period text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare st public.vertice_student_registry; v_sem text := replace(btrim(coalesce(p_period, '')), '.', '/'); rows jsonb; n int; missing int; a bigint; l bigint;
begin
  select * into st from public.vertice_student_registry where id = p_student and institution_id = p_institution;
  if not found or st.enrollment_code is null or v_sem !~ '^[0-9]{4}/[12]$' then return jsonb_build_object('state', 'sem_dados', 'semester', v_sem); end if;
  select coalesce(jsonb_agg(jsonb_build_object('discipline', coalesce(i.discipline_name_raw, i.discipline_code), 'absences', e.absences, 'lessons', i.lessons_total)
           order by coalesce(i.discipline_name_raw, i.discipline_code)), '[]'::jsonb),
         count(*), count(*) filter (where e.absences is null or coalesce(i.lessons_total, 0) <= 0),
         sum(e.absences) filter (where e.absences is not null and i.lessons_total > 0), sum(i.lessons_total) filter (where e.absences is not null and i.lessons_total > 0)
    into rows, n, missing, a, l
  from vertice_private.vertice_student_attendance_entries e
  join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
  where i.institution_id = p_institution and i.semester = v_sem and upper(btrim(e.enrollment)) = upper(btrim(st.enrollment_code));
  if n = 0 then return jsonb_build_object('state', 'sem_dados', 'semester', v_sem); end if;
  if missing > 0 then return jsonb_build_object('state', 'incompleto', 'semester', v_sem, 'disciplines', n, 'missing', missing); end if;
  return jsonb_build_object('state', 'ok', 'semester', v_sem, 'disciplines', n, 'absences', a, 'lessons', l,
    'pct', greatest(0, round(100 - (a * 100.0 / l), 1)), 'detail', rows);
end $$;
revoke all on function vertice_private.sec_attendance(uuid, uuid, text) from public, anon, authenticated;

-- Prévia para a equipe: diz antes de emitir se haverá percentual (base importada) ou atestação.
create or replace function public.vertice_gestao_sec_attendance_preview(p_institution uuid, p_request uuid, p_academic_period text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r vertice_secretaria.requests; x jsonb;
begin
  perform vertice_private.sec_require(p_institution, 'consulta');
  select * into r from vertice_secretaria.requests where id = p_request and institution_id = p_institution;
  if not found then raise exception 'Protocolo não encontrado.' using errcode = '42501'; end if;
  x := vertice_private.sec_attendance(p_institution, r.student_id, p_academic_period);
  return x - 'detail' || jsonb_build_object('rulesVersion', 'sec-frequencia-v1');
end $$;

create or replace function public.vertice_gestao_sec_attendance_declaration_issue(p_institution uuid, p_request uuid, p_academic_period text,
  p_purpose text, p_signer_name text, p_signer_role text, p_official_checked boolean default false, p_attest boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r vertice_secretaria.requests; st public.vertice_student_registry; v_mode text; v_course text; v_code text; v_hash text; att jsonb;
  v_period text := btrim(coalesce(p_academic_period, '')); v_purpose text := nullif(btrim(coalesce(p_purpose, '')), ''); d vertice_secretaria.documents;
  v_basis text; v_pct numeric; v_detail jsonb;
begin
  perform vertice_private.sec_require(p_institution, 'operador');
  select * into r from vertice_secretaria.requests where id = p_request and institution_id = p_institution for update;
  if not found then raise exception 'Protocolo não encontrado.' using errcode = '42501'; end if;
  if r.type_code <> 'declaracao_frequencia' then raise exception 'Este protocolo não é de declaração de frequência.' using errcode = '22023'; end if;
  if r.status not in ('aberto', 'em_analise') then raise exception 'Protocolo na situação "%" não permite emissão.', r.status using errcode = '22023'; end if;
  select * into st from public.vertice_student_registry where id = r.student_id and institution_id = p_institution;
  if coalesce(st.academic_status, '') <> 'active' then
    raise exception 'Situação no cadastro: "%". A declaração só é emitida para matrícula ativa; confira o cadastro ou indefira com justificativa.',
      coalesce(st.academic_status, 'sem situação') using errcode = '22023';
  end if;
  if v_period !~ '^[0-9]{4}[./][12]$' then raise exception 'Período letivo no formato 2027.1 ou 2027/1.' using errcode = '22023'; end if;
  if v_purpose is not null and length(v_purpose) not between 3 and 200 then raise exception 'Finalidade entre 3 e 200 caracteres.' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_signer_name, ''))) < 3 or length(btrim(coalesce(p_signer_role, ''))) < 3 then
    raise exception 'Signatário e cargo são obrigatórios.' using errcode = '22023'; end if;
  select coalesce(i.operating_mode, 'apoio') into v_mode from public.vertice_institutions i where i.id = p_institution;
  if v_mode = 'apoio' and not coalesce(p_official_checked, false) then
    raise exception 'A Vértice é sistema de apoio nesta instituição: confirme que conferiu a matrícula no sistema oficial.' using errcode = '22023'; end if;
  att := vertice_private.sec_attendance(p_institution, st.id, v_period);
  if att->>'state' = 'ok' then
    v_basis := 'importada'; v_pct := (att->>'pct')::numeric; v_detail := att->'detail';
  elsif coalesce(p_attest, false) then
    v_basis := 'atestada';
  else
    raise exception 'Sem resumo de frequência completo importado para %. Para emitir, a secretaria precisa atestar a frequência regular.',
      att->>'semester' using errcode = '22023';
  end if;
  select c.name into v_course from public.vertice_courses c where c.id = st.course_id;
  loop
    v_code := vertice_private.certificate_code();
    exit when not exists (select 1 from public.vertice_certificates where code = v_code)
      and not exists (select 1 from vertice_secretaria.documents where code = v_code);
  end loop;
  v_hash := encode(extensions.digest(convert_to(jsonb_build_array('declaracao_frequencia', p_institution, r.id, st.id, st.full_name, st.enrollment_code,
    v_course, st.current_semester, v_period, v_purpose, v_basis, v_pct, v_detail, v_code, btrim(p_signer_name), btrim(p_signer_role))::text, 'UTF8'), 'sha256'), 'hex');
  insert into vertice_secretaria.documents(institution_id, request_id, student_id, kind, holder_name, enrollment_code, course_name, current_semester,
    academic_period, purpose, operating_mode, official_checked, code, content_sha256, signer_name, signer_role, issued_by,
    attendance_basis, attendance_pct, attendance_detail)
  values (p_institution, r.id, st.id, 'declaracao_frequencia', btrim(st.full_name), st.enrollment_code, v_course, st.current_semester,
    v_period, v_purpose, v_mode, coalesce(p_official_checked, false), v_code, v_hash, btrim(p_signer_name), btrim(p_signer_role), auth.uid(),
    v_basis, v_pct, v_detail)
  returning * into d;
  update vertice_secretaria.requests set status = 'atendido', closed_at = now(), closed_by = auth.uid(), assigned_to = coalesce(assigned_to, auth.uid())
  where id = r.id;
  insert into vertice_secretaria.request_events(request_id, institution_id, kind, from_status, to_status, note_internal, note_student, actor_kind, actor_id)
  values (r.id, p_institution, 'status', r.status, 'atendido',
    concat_ws(' ', case when v_basis = 'atestada' then 'Frequência regular atestada pela secretaria, sem resumo importado completo.'
                        else 'Frequência calculada do resumo importado.' end,
              case when v_mode = 'apoio' then 'Matrícula conferida no sistema oficial por quem emitiu.' end),
    'Declaração emitida. Código de verificação ' || v_code || '. Baixe o PDF nesta página.', 'equipe', auth.uid());
  perform vertice_private.sec_audit(p_institution, 'document', d.id, 'emitido',
    jsonb_build_object('request', r.id, 'code', v_code, 'mode', v_mode, 'kind', 'declaracao_frequencia', 'basis', v_basis));
  return vertice_private.sec_document_json(d);
end $$;

revoke all on function public.vertice_gestao_sec_attendance_preview(uuid, uuid, text),
  public.vertice_gestao_sec_attendance_declaration_issue(uuid, uuid, text, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.vertice_gestao_sec_attendance_preview(uuid, uuid, text),
  public.vertice_gestao_sec_attendance_declaration_issue(uuid, uuid, text, text, text, text, boolean, boolean) to authenticated;

-- Verificação pública: igual à migração 20270101230000, com a base da frequência na declaração de frequência.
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
     from vertice_secretaria.documents d left join public.vertice_institutions i on i.id = d.institution_id
     where d.code = upper(btrim(coalesce(p_code, '')))),
    jsonb_build_object('found', false))
$$;
grant execute on function public.vertice_certificate_verify(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
