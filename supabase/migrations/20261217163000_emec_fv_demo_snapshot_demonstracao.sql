-- Reparo do snapshot e-MEC da FV-DEMO (ambiente de demonstração).
--
-- Causa: a FV-DEMO tem uma linha em vertice_emec_snapshots cujo body não
-- possui "records" (seed de demonstração gravado fora do RPC
-- vertice_emec_import, que exige de 1 a 5.000 registros). A leitura
-- (parseEmec) rejeita o corpo e o painel exibe "Consulta e-MEC armazenada
-- em formato incompatível", sem inventar indicadores zerados.
--
-- Esta migração NÃO apaga nem reescreve o histórico: insere uma nova
-- revisão com payload de demonstração válido (fictício e identificado
-- como tal), apenas se a instituição demo existir e a revisão mais
-- recente estiver sem registros estruturados. Rodar de novo é no-op.
--
-- Aplicação: manual no Supabase, após o merge do PR e decisão do
-- responsável (migrações deste repositório são registradas após a
-- aplicação). Rollback: apagar a revisão inserida (identificável pelo
-- fingerprint do payload abaixo) e, se desejado, remover a constraint
-- vertice_emec_snapshots_body_records_check.
begin;

do $$
declare
  demo_id constant uuid := 'a0d3b0de-0000-4000-8000-000000000001';
  demo_code text;
  latest_body jsonb;
  next_revision integer;
  payload jsonb;
begin
  select coalesce(nullif(emec_code, ''), 'FV-DEMO')
    into demo_code
    from public.vertice_institutions
   where id = demo_id;
  if demo_code is null then
    raise notice 'FV-DEMO não encontrada; nada a reparar.';
    return;
  end if;

  select body, revision
    into latest_body, next_revision
    from public.vertice_emec_snapshots
   where institution_id = demo_id
   order by revision desc
   limit 1;

  if latest_body is null then
    raise notice 'FV-DEMO sem snapshot e-MEC; estado vazio já é tratado.';
    return;
  end if;

  if jsonb_typeof(latest_body -> 'records') = 'array'
     and jsonb_array_length(latest_body -> 'records') between 1 and 5000 then
    raise notice 'Snapshot mais recente da FV-DEMO já possui registros; nada a reparar.';
    return;
  end if;

  payload := jsonb_build_object(
    'version', 1,
    'emec_code', demo_code,
    'source_url', 'https://emec.mec.gov.br/',
    'consulted_on', '2026-12-17',
    'coverage', 'partial',
    'gaps', jsonb_build_array(
      'Ambiente de demonstração: dados fictícios, sem consulta real ao e-MEC.'
    ),
    'records', jsonb_build_array(
      jsonb_build_object(
        'kind', 'institution',
        'key', demo_code,
        'title', 'FV-DEMO — instituição fictícia de demonstração',
        'data', jsonb_build_object(
          'natureza', 'demonstração',
          'observação', 'Registro fictício para exercitar a base regulatória; nenhum dado real de instituição.'
        )
      )
    )
  );

  insert into public.vertice_emec_snapshots (institution_id, revision, body, fingerprint)
  values (
    demo_id,
    next_revision + 1,
    payload,
    encode(sha256(convert_to(payload::text, 'UTF8')), 'hex')
  )
  on conflict (institution_id, fingerprint) do nothing;
end $$;

-- Impede recorrência por gravação direta fora do RPC: novas linhas
-- precisam de registros estruturados. NOT VALID preserva linhas legadas
-- (inclusive o histórico incompatível da FV-DEMO) sem validar o passado.
do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conname = 'vertice_emec_snapshots_body_records_check'
       and conrelid = 'public.vertice_emec_snapshots'::regclass
  ) then
    alter table public.vertice_emec_snapshots
      add constraint vertice_emec_snapshots_body_records_check
      check (
        jsonb_typeof(body -> 'records') = 'array'
        and jsonb_array_length(body -> 'records') between 1 and 5000
      ) not valid;
  end if;
end $$;

commit;
