-- Modo de operação e sistema de origem por instituição.
-- A IES decide se a Vértice é o sistema oficial (lançamentos nativos) ou de apoio (dados vindos do sistema acadêmico dela).
-- Sapiens é o módulo interno de inteligência da Vértice e cruza os dados em qualquer modo; não é sistema de origem.
-- Sem inferência: instituição sem decisão registrada fica em 'apoio' (comportamento atual) e sistema de origem 'não informado'.
-- Só o Master com MFA altera; cada mudança exige justificativa e fica no histórico, que não é apagado.
begin;

alter table public.vertice_institutions
  add column if not exists operating_mode text not null default 'apoio',
  add column if not exists source_system text,
  add column if not exists source_system_label text,
  add column if not exists operating_mode_updated_at timestamptz,
  add column if not exists operating_mode_updated_by uuid;

alter table public.vertice_institutions drop constraint if exists vertice_institutions_operating_mode_check;
alter table public.vertice_institutions add constraint vertice_institutions_operating_mode_check
  check (operating_mode in ('apoio', 'oficial'));
alter table public.vertice_institutions drop constraint if exists vertice_institutions_source_system_check;
alter table public.vertice_institutions add constraint vertice_institutions_source_system_check
  check (source_system is null or source_system in ('eorbit', 'outro'));
alter table public.vertice_institutions drop constraint if exists vertice_institutions_source_system_label_check;
alter table public.vertice_institutions add constraint vertice_institutions_source_system_label_check
  check ((source_system = 'outro' and length(btrim(coalesce(source_system_label, ''))) between 2 and 80)
      or (source_system is distinct from 'outro' and source_system_label is null));

create table if not exists vertice_private.institution_operating_mode_history (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.vertice_institutions(id) on delete cascade,
  operating_mode text not null check (operating_mode in ('apoio', 'oficial')),
  source_system text check (source_system is null or source_system in ('eorbit', 'outro')),
  source_system_label text,
  previous_mode text,
  previous_source_system text,
  note text not null check (length(btrim(note)) between 10 and 500),
  changed_by uuid not null,
  changed_at timestamptz not null default now()
);
create index if not exists institution_operating_mode_history_inst
  on vertice_private.institution_operating_mode_history(institution_id, changed_at desc);
alter table vertice_private.institution_operating_mode_history enable row level security;
revoke all on vertice_private.institution_operating_mode_history from public, anon, authenticated;

create or replace function vertice_private.institution_is_official(p_institution uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select i.operating_mode = 'oficial' from public.vertice_institutions i where i.id = p_institution), false)
$$;
revoke all on function vertice_private.institution_is_official(uuid) from public, anon, authenticated;

create or replace function public.vertice_institution_operating_mode_get(p_institution uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare i public.vertice_institutions; v_master boolean := vertice_private.is_master();
begin
  if auth.uid() is null or not vertice_private.can_read_institution(p_institution) then
    raise exception 'Sem acesso a esta instituição.' using errcode = '42501';
  end if;
  select * into i from public.vertice_institutions where id = p_institution;
  if not found then raise exception 'Instituição não encontrada.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'institutionId', i.id,
    'operatingMode', i.operating_mode,
    'sourceSystem', i.source_system,
    'sourceSystemLabel', i.source_system_label,
    'decided', i.operating_mode_updated_at is not null,
    'updatedAt', i.operating_mode_updated_at,
    'canEdit', v_master,
    'evidence', jsonb_build_object(
      'eorbitMapped', exists(select 1 from public.vertice_eorbit_institution_map m where m.institution_id = i.id),
      'eorbitTranscripts', (select count(*) from vertice_private.vertice_student_transcripts t where t.institution_id = i.id)),
    'history', case when v_master then coalesce((select jsonb_agg(jsonb_build_object(
        'operatingMode', h.operating_mode, 'sourceSystem', h.source_system, 'sourceSystemLabel', h.source_system_label,
        'previousMode', h.previous_mode, 'previousSourceSystem', h.previous_source_system,
        'note', h.note, 'changedAt', h.changed_at) order by h.changed_at desc)
      from (select * from vertice_private.institution_operating_mode_history x
             where x.institution_id = i.id order by x.changed_at desc limit 20) h), '[]'::jsonb)
      else '[]'::jsonb end);
end $$;
revoke all on function public.vertice_institution_operating_mode_get(uuid) from public, anon;
grant execute on function public.vertice_institution_operating_mode_get(uuid) to authenticated;

create or replace function public.vertice_institution_operating_mode_set(p_institution uuid, p_mode text,
  p_source_system text, p_source_system_label text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.vertice_institutions; v_label text := nullif(btrim(coalesce(p_source_system_label, '')), '');
  v_source text := nullif(btrim(coalesce(p_source_system, '')), '');
begin
  if auth.uid() is null or not vertice_private.is_master() then
    raise exception 'Somente o Master, com MFA, define o modo de operação.' using errcode = '42501';
  end if;
  select * into i from public.vertice_institutions where id = p_institution for update;
  if not found then raise exception 'Instituição não encontrada.' using errcode = '22023'; end if;
  if p_mode is null or p_mode not in ('apoio', 'oficial') then
    raise exception 'Modo deve ser apoio ou oficial.' using errcode = '22023'; end if;
  if v_source is not null and v_source not in ('eorbit', 'outro') then
    raise exception 'Sistema de origem deve ser e-ORBIT ou outro.' using errcode = '22023'; end if;
  if v_source = 'outro' and (v_label is null or length(v_label) not between 2 and 80) then
    raise exception 'Informe o nome do sistema de origem (2 a 80 caracteres).' using errcode = '22023'; end if;
  if v_source is distinct from 'outro' then v_label := null; end if;
  if p_mode = 'apoio' and v_source is null then
    raise exception 'No modo apoio, informe o sistema acadêmico de origem.' using errcode = '22023'; end if;
  if length(btrim(coalesce(p_note, ''))) not between 10 and 500 then
    raise exception 'Registre a justificativa da decisão (10 a 500 caracteres).' using errcode = '22023'; end if;
  if i.operating_mode = p_mode and i.source_system is not distinct from v_source
     and i.source_system_label is not distinct from v_label and i.operating_mode_updated_at is not null then
    raise exception 'Nada mudou em relação à decisão vigente.' using errcode = '22023'; end if;

  insert into vertice_private.institution_operating_mode_history(institution_id, operating_mode, source_system, source_system_label,
    previous_mode, previous_source_system, note, changed_by)
  values (i.id, p_mode, v_source, v_label,
    case when i.operating_mode_updated_at is null then null else i.operating_mode end,
    i.source_system, btrim(p_note), auth.uid());
  update public.vertice_institutions set operating_mode = p_mode, source_system = v_source, source_system_label = v_label,
    operating_mode_updated_at = now(), operating_mode_updated_by = auth.uid()
   where id = i.id;
  return public.vertice_institution_operating_mode_get(i.id);
end $$;
revoke all on function public.vertice_institution_operating_mode_set(uuid, text, text, text, text) from public, anon;
grant execute on function public.vertice_institution_operating_mode_set(uuid, text, text, text, text) to authenticated;

commit;
notify pgrst, 'reload schema';
