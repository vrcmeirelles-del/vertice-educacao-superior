-- Área do Estudante (porta única): código de acesso emitido pela coordenação e leitura do próprio histórico.
--
-- 1. Código de acesso: alternativa ao link por e-mail. Quem emite: gestão (master, gestor, reitor,
--    diretor_geral, diretor_pedagogico) ou a coordenação do curso do aluno (função de curso
--    'coordenador', ou perfil 'coordenador' com escopo ativo no curso). Vale só para aluno ativo.
--    O código tem 8 caracteres (alfabeto de 32 símbolos sem I, O, 0 e 1), é de uso único, expira em
--    48 horas e só funciona junto com a matrícula do aluno. O banco guarda apenas o hash, ligado à
--    instituição e à matrícula. Emitir um novo código revoga o anterior ainda aberto. A própria linha
--    do código é a auditoria: quem emitiu, quando, observação, quando e de qual IP foi usado.
--    Limite: 10 códigos por aluno em 24 horas.
-- 2. Resgate (somente a Edge Function, service_role): consome o código e abre a sessão acadêmica do
--    aluno na mesma transação, como o link por e-mail.
-- 3. Histórico e trajetória (somente service_role): o último histórico importado do e-ORBIT para a
--    matrícula do aluno, com as disciplinas e a matriz vinculada. Não devolve a linha bruta do PDF,
--    a evidência do casamento nem quem decidiu; devolve a situação de conferência de cada disciplina.
-- Nenhuma tabela nova: reaproveita vertice_student_access_tokens e vertice_student_sessions.
begin;

alter table public.vertice_student_access_tokens drop constraint if exists vertice_student_access_tokens_purpose_check;
alter table public.vertice_student_access_tokens add constraint vertice_student_access_tokens_purpose_check
  check (purpose in ('session','email_change','recovery','staff_code'));
alter table public.vertice_student_access_tokens
  add column if not exists issued_by uuid,
  add column if not exists issue_note text check (issue_note is null or length(issue_note) <= 200);
create index if not exists vertice_student_access_tokens_staff_code
  on public.vertice_student_access_tokens(student_id, created_at) where purpose = 'staff_code';

create or replace function vertice_private.student_access_code_hash(p_institution uuid, p_enrollment text, p_code text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to('staff-code:' || p_institution::text || ':' || upper(btrim(p_enrollment)) || ':'
    || upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8'), 'sha256'), 'hex')
$$;
revoke all on function vertice_private.student_access_code_hash(uuid, text, text) from public, anon, authenticated;

create or replace function public.vertice_student_access_code_issue(p_institution uuid, p_student uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid(); v_role text; st public.vertice_student_registry;
  a constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; v_code text := ''; i int;
  v_expires timestamptz := now() + interval '48 hours'; v_revoked int;
begin
  if uid is null then raise exception 'Autenticação obrigatória.' using errcode = '42501'; end if;
  v_role := vertice_private.member_role(p_institution);
  if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode = '42501'; end if;
  select * into st from public.vertice_student_registry where id = p_student and institution_id = p_institution;
  if not found then raise exception 'Aluno não encontrado nesta instituição.' using errcode = '42501'; end if;
  if not (v_role in ('master','gestor','reitor','diretor_geral','diretor_pedagogico')
      or coalesce(vertice_private.course_function(p_institution, st.course_id) = 'coordenador', false)
      or (v_role = 'coordenador' and exists(select 1 from public.vertice_learning_staff_scope s
            where s.user_id = uid and s.institution_id = p_institution and s.course_id = st.course_id and s.active))) then
    raise exception 'Código de acesso é emitido pela gestão ou pela coordenação do curso do aluno.' using errcode = '42501';
  end if;
  if st.academic_status is distinct from 'active' then
    raise exception 'O aluno não está ativo no cadastro.' using errcode = '22023'; end if;
  if coalesce(btrim(st.enrollment_code), '') = '' then
    raise exception 'O aluno não tem matrícula no cadastro.' using errcode = '22023'; end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Observação com mais de 200 caracteres.' using errcode = '22023'; end if;
  if (select count(*) from public.vertice_student_access_tokens t where t.student_id = st.id and t.purpose = 'staff_code'
      and t.created_at > now() - interval '24 hours') >= 10 then
    raise exception 'Limite de 10 códigos por aluno em 24 horas.' using errcode = '22023'; end if;
  update public.vertice_student_access_tokens set revoked_at = now()
   where student_id = st.id and purpose = 'staff_code' and consumed_at is null and revoked_at is null and expires_at > now();
  get diagnostics v_revoked = row_count;
  loop
    b := extensions.gen_random_bytes(8); v_code := '';
    for i in 0..7 loop v_code := v_code || substr(a, (get_byte(b, i) % 32) + 1, 1); end loop;
    exit when not exists(select 1 from public.vertice_student_access_tokens t
      where t.token_hash = vertice_private.student_access_code_hash(p_institution, st.enrollment_code, v_code));
  end loop;
  insert into public.vertice_student_access_tokens(institution_id, student_id, token_hash, purpose, expires_at, access_scope, issued_by, issue_note)
  values (p_institution, st.id, vertice_private.student_access_code_hash(p_institution, st.enrollment_code, v_code), 'staff_code',
          v_expires, 'academic', uid, nullif(btrim(coalesce(p_note, '')), ''));
  return jsonb_build_object('code', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4), 'expiresAt', v_expires,
    'studentName', st.full_name, 'enrollment', st.enrollment_code, 'revokedPrevious', v_revoked);
end $$;
revoke all on function public.vertice_student_access_code_issue(uuid, uuid, text) from public, anon;
grant execute on function public.vertice_student_access_code_issue(uuid, uuid, text) to authenticated;

create or replace function public.vertice_student_access_code_redeem(p_institution uuid, p_enrollment text, p_code text,
  p_session_hash text, p_ip text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.vertice_student_access_tokens; st public.vertice_student_registry; v_expires timestamptz := now() + interval '8 hours';
begin
  if p_session_hash is null or p_session_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok', false, 'error', 'invalid_request'); end if;
  if upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) !~ '^[A-HJ-NP-Z2-9]{8}$'
     or length(btrim(coalesce(p_enrollment, ''))) not between 1 and 40 then
    return jsonb_build_object('ok', false, 'error', 'code_invalid'); end if;
  update public.vertice_student_access_tokens set consumed_at = now(), consumed_ip = left(p_ip, 80)
   where token_hash = vertice_private.student_access_code_hash(p_institution, p_enrollment, p_code)
     and institution_id = p_institution and purpose = 'staff_code' and access_scope = 'academic'
     and consumed_at is null and revoked_at is null and expires_at > now()
  returning * into t;
  if not found then return jsonb_build_object('ok', false, 'error', 'code_invalid'); end if;
  select * into st from public.vertice_student_registry where id = t.student_id and institution_id = p_institution;
  if not found or st.academic_status is distinct from 'active' or upper(btrim(st.enrollment_code)) <> upper(btrim(p_enrollment)) then
    return jsonb_build_object('ok', false, 'error', 'code_invalid'); end if;
  insert into public.vertice_student_sessions(institution_id, student_id, token_id, session_key_hash, expires_at, access_scope)
  values (p_institution, st.id, t.id, p_session_hash, v_expires, 'academic');
  return jsonb_build_object('ok', true, 'studentId', st.id, 'expiresAt', v_expires);
end $$;
revoke all on function public.vertice_student_access_code_redeem(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.vertice_student_access_code_redeem(uuid, text, text, text, text) to service_role;

create or replace function public.vertice_student_portal_history(p_institution uuid, p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare st public.vertice_student_registry; t vertice_private.vertice_student_transcripts;
begin
  select * into st from public.vertice_student_registry where id = p_student and institution_id = p_institution;
  if not found then return jsonb_build_object('transcript', null); end if;
  select x.* into t from vertice_private.vertice_student_transcripts x
   where x.institution_id = p_institution and upper(btrim(x.enrollment)) = upper(btrim(st.enrollment_code))
   order by x.created_at desc limit 1;
  if not found then return jsonb_build_object('transcript', null); end if;
  return jsonb_build_object(
    'transcript', jsonb_build_object('courseName', (select c.name from public.vertice_courses c where c.id = t.course_id),
      'matrixLabel', (select m.label from vertice_private.vertice_curricular_matrices m where m.id = t.matrix_id),
      'entrySemester', t.entry_semester, 'entryMode', t.entry_mode, 'declaredCompletedHours', t.declared_completed_hours,
      'enrollmentSemesters', t.enrollment_semesters, 'overallAverage', t.overall_average, 'failureCount', t.failure_count,
      'importedAt', coalesce(t.updated_at, t.created_at)),
    'entries', coalesce((select jsonb_agg(jsonb_build_object('period', en.period, 'semester', en.semester, 'code', en.code,
        'name', en.name, 'hours', en.hours, 'grade', en.grade, 'absences', en.absences, 'situation', en.situation,
        'matchStatus', en.match_status,
        'componentCode', (select k.code from vertice_private.vertice_curricular_components k where k.id = en.component_id))
        order by en.semester nulls last, en.period, en.code)
      from vertice_private.vertice_student_transcript_entries en where en.transcript_id = t.id), '[]'::jsonb),
    'components', coalesce((select jsonb_agg(jsonb_build_object('code', k.code, 'name', k.name, 'period', k.period, 'kind', k.kind,
        'hoursTotal', k.hours_total, 'repeatable', k.repeatable,
        'prerequisites', coalesce((select jsonb_agg(jsonb_build_object('rawText', pr.raw_text,
          'prerequisiteCode', (select k2.code from vertice_private.vertice_curricular_components k2 where k2.id = pr.prerequisite_component_id)))
          from vertice_private.vertice_curricular_prerequisites pr where pr.component_id = k.id), '[]'::jsonb))
        order by k.period, k.sort_order)
      from vertice_private.vertice_curricular_components k where k.matrix_id = t.matrix_id), '[]'::jsonb));
end $$;
revoke all on function public.vertice_student_portal_history(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vertice_student_portal_history(uuid, uuid) to service_role;

commit;
notify pgrst, 'reload schema';
