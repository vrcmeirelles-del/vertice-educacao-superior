-- Vértice Gestão · Secretaria acadêmica, bloco 2: emissão da declaração de matrícula a partir do protocolo.
-- A secretaria emite a partir de um protocolo "Declaração de matrícula" (aberto ou em análise). O texto só usa o
-- cadastro da instituição (nome, matrícula, curso e semestre em vertice_student_registry) e o período letivo e a
-- finalidade informados por quem emite. Nada é redigido por IA.
-- Regras (sec-declaracao-v1):
--   * só para estudante com situação "active" no cadastro; outra situação é recusada (a equipe indefere com justificativa);
--   * em instituição no modo "apoio" (sistema oficial é outro), quem emite confirma que conferiu a matrícula no sistema
--     oficial; a confirmação fica registrada no documento;
--   * conteúdo imutável com sha256; só a revogação (gestão, com justificativa) altera o registro, e uma vez;
--   * um documento vigente por protocolo; ao emitir, o protocolo fica "atendido" e o aluno recebe o código;
--   * código no mesmo formato e alfabeto dos certificados (vertice_private.certificate_code), único nas duas tabelas,
--     e verificação pública na mesma página (public.vertice_certificate_verify), sem CPF, e-mail ou matrícula.
-- A assinatura é a identificação do signatário informada por quem emite; não é assinatura digital ICP-Brasil.
-- Reversão: drop das funções public.vertice_gestao_sec_declaration_*; recriar vertice_certificate_verify e
--   vertice_student_portal_requests das migrações 20261125230000 e 20270101220000; drop table vertice_secretaria.documents.
begin;

create table if not exists vertice_secretaria.documents (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete restrict,
  request_id uuid not null references vertice_secretaria.requests(id) on delete restrict,
  student_id uuid not null references public.vertice_student_registry(id) on delete restrict,
  kind text not null check (kind = 'declaracao_matricula'),
  holder_name text not null check (length(btrim(holder_name)) between 2 and 200),
  enrollment_code text,
  course_name text,
  current_semester int,
  academic_period text not null check (academic_period ~ '^[0-9]{4}[./][12]$'),
  purpose text check (purpose is null or length(btrim(purpose)) between 3 and 200),
  operating_mode text not null check (operating_mode in ('apoio', 'oficial')),
  official_checked boolean not null,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'),
  content_sha256 text not null check (content_sha256 ~ '^[a-f0-9]{64}$'),
  signer_name text not null check (length(btrim(signer_name)) between 3 and 200),
  signer_role text not null check (length(btrim(signer_role)) between 3 and 200),
  issued_by uuid not null,
  issued_at timestamptz not null default now(),
  status text not null default 'emitido' check (status in ('emitido', 'revogado')),
  revoked_at timestamptz,
  revoked_by uuid,
  revoked_reason text check (revoked_reason is null or length(revoked_reason) between 10 and 1000),
  check ((status = 'revogado') = (revoked_at is not null and revoked_by is not null and revoked_reason is not null)),
  check (operating_mode = 'oficial' or official_checked)
);
create unique index if not exists documents_request_active on vertice_secretaria.documents(request_id) where status = 'emitido';
create index if not exists documents_inst on vertice_secretaria.documents(institution_id, issued_at desc);
alter table vertice_secretaria.documents enable row level security;
revoke all on vertice_secretaria.documents from public, anon, authenticated;

create or replace function vertice_private.sec_document_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'documento não pode ser apagado; revogue com justificativa' using errcode = '42501'; end if;
  if old.status = 'revogado' then raise exception 'documento revogado é imutável' using errcode = '42501'; end if;
  if (new.id, new.institution_id, new.request_id, new.student_id, new.kind, new.holder_name, new.enrollment_code, new.course_name,
      new.current_semester, new.academic_period, new.purpose, new.operating_mode, new.official_checked, new.code, new.content_sha256,
      new.signer_name, new.signer_role, new.issued_by, new.issued_at)
     is distinct from
     (old.id, old.institution_id, old.request_id, old.student_id, old.kind, old.holder_name, old.enrollment_code, old.course_name,
      old.current_semester, old.academic_period, old.purpose, old.operating_mode, old.official_checked, old.code, old.content_sha256,
      old.signer_name, old.signer_role, old.issued_by, old.issued_at) then
    raise exception 'conteúdo do documento é imutável' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists documents_guard on vertice_secretaria.documents;
create trigger documents_guard before update or delete on vertice_secretaria.documents for each row execute function vertice_private.sec_document_guard();
revoke all on function vertice_private.sec_document_guard() from public, anon, authenticated;

-- Dados do documento para impressão e verificação (mesmo formato para equipe e aluno).
create or replace function vertice_private.sec_document_json(d vertice_secretaria.documents)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'kind', d.kind, 'code', d.code, 'status', d.status, 'holderName', d.holder_name,
    'enrollmentCode', d.enrollment_code, 'courseName', d.course_name, 'semester', d.current_semester, 'academicPeriod', d.academic_period,
    'purpose', d.purpose, 'signerName', d.signer_name, 'signerRole', d.signer_role, 'issuedAt', d.issued_at, 'contentSha256', d.content_sha256,
    'institution', (select i.name from public.vertice_institutions i where i.id = d.institution_id), 'revokedAt', d.revoked_at)
$$;
revoke all on function vertice_private.sec_document_json(vertice_secretaria.documents) from public, anon, authenticated;

create or replace function public.vertice_gestao_sec_declaration_issue(p_institution uuid, p_request uuid, p_academic_period text,
  p_purpose text, p_signer_name text, p_signer_role text, p_official_checked boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r vertice_secretaria.requests; st public.vertice_student_registry; v_mode text; v_course text; v_code text; v_hash text;
  v_period text := btrim(coalesce(p_academic_period, '')); v_purpose text := nullif(btrim(coalesce(p_purpose, '')), ''); d vertice_secretaria.documents;
begin
  perform vertice_private.sec_require(p_institution, 'operador');
  select * into r from vertice_secretaria.requests where id = p_request and institution_id = p_institution for update;
  if not found then raise exception 'Protocolo não encontrado.' using errcode = '42501'; end if;
  if r.type_code <> 'declaracao_matricula' then raise exception 'Este protocolo não é de declaração de matrícula.' using errcode = '22023'; end if;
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
  select c.name into v_course from public.vertice_courses c where c.id = st.course_id;
  loop
    v_code := vertice_private.certificate_code();
    exit when not exists (select 1 from public.vertice_certificates where code = v_code)
      and not exists (select 1 from vertice_secretaria.documents where code = v_code);
  end loop;
  v_hash := encode(extensions.digest(convert_to(jsonb_build_array('declaracao_matricula', p_institution, r.id, st.id, st.full_name, st.enrollment_code,
    v_course, st.current_semester, v_period, v_purpose, v_code, btrim(p_signer_name), btrim(p_signer_role))::text, 'UTF8'), 'sha256'), 'hex');
  insert into vertice_secretaria.documents(institution_id, request_id, student_id, kind, holder_name, enrollment_code, course_name, current_semester,
    academic_period, purpose, operating_mode, official_checked, code, content_sha256, signer_name, signer_role, issued_by)
  values (p_institution, r.id, st.id, 'declaracao_matricula', btrim(st.full_name), st.enrollment_code, v_course, st.current_semester,
    v_period, v_purpose, v_mode, coalesce(p_official_checked, false), v_code, v_hash, btrim(p_signer_name), btrim(p_signer_role), auth.uid())
  returning * into d;
  update vertice_secretaria.requests set status = 'atendido', closed_at = now(), closed_by = auth.uid(), assigned_to = coalesce(assigned_to, auth.uid())
  where id = r.id;
  insert into vertice_secretaria.request_events(request_id, institution_id, kind, from_status, to_status, note_internal, note_student, actor_kind, actor_id)
  values (r.id, p_institution, 'status', r.status, 'atendido',
    case when v_mode = 'apoio' then 'Matrícula conferida no sistema oficial por quem emitiu.' end,
    'Declaração emitida. Código de verificação ' || v_code || '. Baixe o PDF nesta página.', 'equipe', auth.uid());
  perform vertice_private.sec_audit(p_institution, 'document', d.id, 'emitido', jsonb_build_object('request', r.id, 'code', v_code, 'mode', v_mode));
  return vertice_private.sec_document_json(d);
end $$;

create or replace function public.vertice_gestao_sec_declaration_revoke(p_institution uuid, p_document uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'gestao');
  if length(btrim(coalesce(p_reason, ''))) not between 10 and 1000 then raise exception 'Justificativa entre 10 e 1.000 caracteres.' using errcode = '22023'; end if;
  update vertice_secretaria.documents set status = 'revogado', revoked_at = now(), revoked_by = auth.uid(), revoked_reason = btrim(p_reason)
  where id = p_document and institution_id = p_institution and status = 'emitido';
  if not found then raise exception 'Documento não encontrado ou já revogado.' using errcode = '22023'; end if;
  perform vertice_private.sec_audit(p_institution, 'document', p_document, 'revogado', '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- Documentos de um protocolo (ou os 200 mais recentes da instituição), para reimpressão e revogação.
create or replace function public.vertice_gestao_sec_declarations(p_institution uuid, p_request uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform vertice_private.sec_require(p_institution, 'consulta');
  return coalesce((select jsonb_agg(vertice_private.sec_document_json(d) || jsonb_build_object('requestId', d.request_id,
      'revokedReason', d.revoked_reason, 'officialChecked', d.official_checked) order by d.issued_at desc)
    from (select * from vertice_secretaria.documents where institution_id = p_institution and (p_request is null or request_id = p_request)
          order by issued_at desc limit 200) d), '[]'::jsonb);
end $$;

revoke all on function public.vertice_gestao_sec_declaration_issue(uuid, uuid, text, text, text, text, boolean),
  public.vertice_gestao_sec_declaration_revoke(uuid, uuid, text), public.vertice_gestao_sec_declarations(uuid, uuid) from public, anon;
grant execute on function public.vertice_gestao_sec_declaration_issue(uuid, uuid, text, text, text, text, boolean),
  public.vertice_gestao_sec_declaration_revoke(uuid, uuid, text), public.vertice_gestao_sec_declarations(uuid, uuid) to authenticated;

-- Área do Estudante: mesma resposta da migração 20270101220000, com o documento emitido em cada protocolo.
create or replace function public.vertice_student_portal_requests(p_institution uuid, p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.vertice_student_registry s where s.id = p_student and s.institution_id = p_institution) then
    return jsonb_build_object('types', '[]'::jsonb, 'requests', '[]'::jsonb);
  end if;
  return jsonb_build_object('rulesVersion', 'sec-protocolo-v1',
    'types', coalesce((select jsonb_agg(jsonb_build_object('code', t.code, 'label', t.label, 'slaDays', t.sla_days) order by t.sort)
      from vertice_private.sec_types(p_institution) t where t.active and t.student_can_open), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'typeLabel', t.label, 'description', r.description,
        'status', r.status, 'openedAt', r.opened_at, 'dueDate', r.due_date, 'closedAt', r.closed_at,
        'events', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'toStatus', e.to_status, 'noteStudent', e.note_student,
            'createdAt', e.created_at) order by e.created_at, e.id)
          from vertice_secretaria.request_events e where e.request_id = r.id and e.kind in ('aberto', 'status', 'resposta_aluno')), '[]'::jsonb),
        'document', (select vertice_private.sec_document_json(d) from vertice_secretaria.documents d
          where d.request_id = r.id order by (d.status = 'emitido') desc, d.issued_at desc limit 1))
        order by r.opened_at desc)
      from vertice_secretaria.requests r left join vertice_private.sec_type_catalog() t on t.code = r.type_code
      where r.student_id = p_student and r.institution_id = p_institution), '[]'::jsonb));
end $$;

-- Verificação pública única: certificados (igual à migração 20261125230000) e, se não houver, documentos da secretaria.
-- Para a declaração devolve só o que identifica o documento: nome, curso, período, emissão e situação (sem matrícula).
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
     from vertice_secretaria.documents d left join public.vertice_institutions i on i.id = d.institution_id
     where d.code = upper(btrim(coalesce(p_code, '')))),
    jsonb_build_object('found', false))
$$;
grant execute on function public.vertice_certificate_verify(text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
