-- Catálogo BNCC das Escolas: catálogo de habilidades por escola, governado e
-- versionado, sobre a referência nacional public.bncc_items.
-- Decisões aprovadas (roteiro de cópias Superior → Escolas, 2026-12-28):
-- (2) habilidade = código BNCC estruturado, chave hab:<código>|<título>;
-- (7) carga nacional de códigos pelo produto + complemento local da escola;
-- (8) esta etapa entra antes da Etapa 3 do Avalia Escolar.
-- Padrão da casa: tabelas/RPCs próprias do tier escolas com checagem de tier,
-- versionamento draft/published/archived no padrão de vertice_curriculum_build
-- (sem a tricotomia de categorias do superior); superior intocado.
-- A referência nacional é a tabela public.bncc_items (Planejamento do
-- Professor, 20261120230000): ela nasce vazia e só recebe carga a partir do
-- texto oficial do MEC — nunca digitada de memória. A rotina de carga
-- idempotente é vertice_private.bncc_reference_upsert, chamada pelo arquivo
-- supabase/bootstrap/bncc_carga_nacional.sql (operação do produto, sem
-- concessão a papéis de usuário).
-- Acesso às tabelas do catálogo exclusivamente por RPC.
begin;

-- Guarda: tier escolas + MFA (member_role exige aal2) + papel de gestão,
-- mesmo corpo de vertice_private.avalia_escola_access.
create function vertice_private.escola_bncc_access(inst uuid, mode text)
returns boolean language sql stable security definer set search_path='' as $$
 select mode in ('record','validate')
    and exists(select 1 from public.vertice_institutions i where i.id=inst and i.tier='escolas')
    and coalesce(vertice_private.member_role(inst) in ('master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador'), false)
$$;
revoke all on function vertice_private.escola_bncc_access(uuid,text) from public,anon;
grant execute on function vertice_private.escola_bncc_access(uuid,text) to authenticated;

-- Carga nacional idempotente -------------------------------------------------
-- Upsert em public.bncc_items pela chave (stage, kind, code): rodar a mesma
-- carga duas vezes não duplica nem apaga; atualiza os textos da fonte.
-- Sem concessão a anon/authenticated: é operação do produto (SQL do projeto /
-- service role), alimentada somente com o texto oficial do MEC.
create function vertice_private.bncc_reference_upsert(p_items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare item jsonb; n integer := 0;
begin
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 5000 then
  raise exception 'Carga BNCC inválida: envie um array com até 5.000 itens.' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(p_items) e where jsonb_typeof(e.value)<>'object'
   or coalesce(e.value->>'stage','') not in ('EI','EF','EM')
   or coalesce(e.value->>'kind','') not in ('competencia_geral','competencia_especifica','habilidade','objetivo_ei')
   or length(btrim(coalesce(e.value->>'code',''))) not between 1 and 40
   or length(btrim(coalesce(e.value->>'description',''))) not between 1 and 8000
   or length(btrim(coalesce(e.value->>'source',''))) not between 1 and 500
   or length(coalesce(e.value->>'component','')) > 200
   or length(coalesce(e.value->>'year_label','')) > 60) then
  raise exception 'Carga BNCC inválida: cada item exige etapa (EI/EF/EM), tipo, código (até 40), descrição oficial e fonte (até 500).' using errcode='22023';
 end if;
 for item in select value from jsonb_array_elements(p_items) loop
  insert into public.bncc_items(stage,kind,code,component,year_label,description,source)
  values(item->>'stage', item->>'kind', btrim(item->>'code'),
         nullif(btrim(coalesce(item->>'component','')),''),
         nullif(btrim(coalesce(item->>'year_label','')),''),
         btrim(item->>'description'), btrim(item->>'source'))
  on conflict (stage,kind,code) do update
   set component=excluded.component, year_label=excluded.year_label,
       description=excluded.description, source=excluded.source;
  n := n + 1;
 end loop;
 return n;
end $$;
revoke all on function vertice_private.bncc_reference_upsert(jsonb) from public,anon,authenticated;

-- Catálogo por escola (versões) ----------------------------------------------
create table public.vertice_escola_bncc_catalogs (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id) on delete restrict,
 version integer not null check (version >= 1),
 status text not null default 'draft' check (status in ('draft','published','archived')),
 reference_note text check (reference_note is null or length(reference_note) <= 2000),
 created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now(),
 unique (institution_id, version)
);
create unique index vertice_escola_bncc_catalogs_one_draft
 on public.vertice_escola_bncc_catalogs(institution_id) where status='draft';
create unique index vertice_escola_bncc_catalogs_one_published
 on public.vertice_escola_bncc_catalogs(institution_id) where status='published';
comment on table public.vertice_escola_bncc_catalogs is 'Catálogo BNCC por escola (Vértice Escolas): versões draft/published/archived no padrão da Construção Curricular, sem a tricotomia de categorias do superior. Leitura só por RPC.';

create table public.vertice_escola_bncc_skills (
 id uuid primary key default gen_random_uuid(),
 catalog_id uuid not null references public.vertice_escola_bncc_catalogs(id) on delete cascade,
 code text not null check (length(code) between 1 and 40),
 title text not null check (length(title) between 1 and 200),
 description text check (description is null or length(description) <= 8000),
 stage text not null check (stage in ('EI','EF','EM')),
 component text not null check (length(component) between 1 and 200),
 year_label text check (year_label is null or length(year_label) <= 60),
 origin text not null check (origin in ('nacional','local')),
 bncc_item_id uuid references public.bncc_items(id) on delete restrict,
 sort_order integer not null default 0,
 created_at timestamptz not null default now(),
 constraint escola_bncc_skills_origin_ref check ((origin='nacional') = (bncc_item_id is not null))
);
create unique index vertice_escola_bncc_skills_code on public.vertice_escola_bncc_skills(catalog_id, lower(code));
create index vertice_escola_bncc_skills_scope on public.vertice_escola_bncc_skills(catalog_id, stage, lower(component), sort_order);
comment on table public.vertice_escola_bncc_skills is 'Habilidades do catálogo escolar. Origem nacional: conteúdo derivado no servidor a partir de public.bncc_items (a escola não reescreve a carga nacional). Origem local: complemento da escola, com código fora da referência nacional.';

do $$ declare t text; begin
 foreach t in array array['vertice_escola_bncc_catalogs','vertice_escola_bncc_skills'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('revoke all on public.%I from public, anon, authenticated', t);
 end loop;
end $$;

create trigger escola_bncc_catalogs_audit after insert or update on public.vertice_escola_bncc_catalogs for each row execute function vertice_private.audit_change();
create trigger escola_bncc_skills_audit after insert on public.vertice_escola_bncc_skills for each row execute function vertice_private.audit_change();

-- RPC do catálogo: get | save | publish | reference | import_reference | search
create function public.vertice_escola_bncc_catalog(p_institution uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 latest public.vertice_escola_bncc_catalogs;
 published public.vertice_escola_bncc_catalogs;
 draft public.vertice_escola_bncc_catalogs;
 item jsonb; ref public.bncc_items; n integer; result jsonb;
 v_stage text; v_component text; v_query text; v_limit integer;
 v_imported integer := 0; v_skipped integer := 0; v_item_id uuid;
begin
 if uid is null or not vertice_private.escola_bncc_access(p_institution,'record') then
  raise exception 'Catálogo BNCC restrito à direção e à coordenação pedagógica desta escola, com MFA.' using errcode='42501';
 end if;
 if p_action not in ('get','save','publish','reference','import_reference','search') then
  raise exception 'Operação inválida.' using errcode='22023';
 end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb))<>'object' then raise exception 'Requisição inválida.' using errcode='22023'; end if;

 select * into latest from public.vertice_escola_bncc_catalogs c
  where c.institution_id=p_institution order by c.version desc limit 1;
 select * into published from public.vertice_escola_bncc_catalogs c
  where c.institution_id=p_institution and c.status='published' order by c.version desc limit 1;

 if p_action='search' then
  -- Leitura do Avalia Escolar: somente o catálogo PUBLICADO desta escola.
  if published.id is null then return '[]'::jsonb; end if;
  v_stage := nullif(btrim(coalesce(p_payload->>'stage','')),'');
  if v_stage is not null and v_stage not in ('EI','EF','EM') then raise exception 'Etapa BNCC inválida.' using errcode='22023'; end if;
  v_component := vertice_private.avalia_discipline(p_payload->>'component');
  v_query := lower(vertice_private.avalia_discipline(coalesce(p_payload->>'query','')));
  v_limit := least(greatest(coalesce(nullif(p_payload->>'limit','')::integer,50),1),200);
  return coalesce((select jsonb_agg(jsonb_build_object('code',s.code,'title',s.title,'description',coalesce(s.description,''),
     'stage',s.stage,'component',s.component,'yearLabel',coalesce(s.year_label,''),'origin',s.origin,
     'skillKey','hab:'||s.code||'|'||s.title) order by s.sort_order, s.code)
   from (select * from public.vertice_escola_bncc_skills s where s.catalog_id=published.id
          and (v_stage is null or s.stage=v_stage)
          and (v_component is null or lower(s.component)=lower(v_component))
          and (v_query is null or position(v_query in lower(s.code))>0 or position(v_query in lower(s.title))>0
               or position(v_query in lower(coalesce(s.description,'')))>0)
         order by s.sort_order, s.code limit v_limit) s),'[]'::jsonb);
 end if;

 if p_action='reference' then
  v_stage := nullif(btrim(coalesce(p_payload->>'stage','')),'');
  if v_stage is not null and v_stage not in ('EI','EF','EM') then raise exception 'Etapa BNCC inválida.' using errcode='22023'; end if;
  v_component := vertice_private.avalia_discipline(p_payload->>'component');
  v_query := lower(vertice_private.avalia_discipline(coalesce(p_payload->>'query','')));
  v_limit := least(greatest(coalesce(nullif(p_payload->>'limit','')::integer,100),1),200);
  return jsonb_build_object(
   'total',(select count(*) from public.bncc_items b where b.kind='habilidade'),
   'items',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'code',b.code,'stage',b.stage,
      'component',coalesce(b.component,''),'yearLabel',coalesce(b.year_label,''),'description',b.description) order by b.code)
    from (select * from public.bncc_items b where b.kind='habilidade'
           and (v_stage is null or b.stage=v_stage)
           and (v_component is null or lower(coalesce(b.component,''))=lower(v_component))
           and (v_query is null or position(v_query in lower(b.code))>0 or position(v_query in lower(b.description))>0)
          order by b.code limit v_limit) b),'[]'::jsonb));
 end if;

 if p_action in ('save','import_reference') then
  -- Rascunho de trabalho: o vigente, se for draft; senão uma nova versão que
  -- nasce cópia do catálogo publicado (o publicado nunca é editado no lugar).
  if latest.id is not null and latest.status='draft' then
   draft := latest;
   if p_action='save' and nullif(p_payload->>'catalogId','') is not null and p_payload->>'catalogId'<>draft.id::text then
    raise exception 'O catálogo foi alterado em outra sessão. Recarregue antes de salvar.' using errcode='40001';
   end if;
  else
   insert into public.vertice_escola_bncc_catalogs(institution_id,version,status,reference_note,created_by,updated_by)
   values(p_institution,coalesce(latest.version,0)+1,'draft',published.reference_note,uid,uid)
   returning * into draft;
   if published.id is not null then
    insert into public.vertice_escola_bncc_skills(catalog_id,code,title,description,stage,component,year_label,origin,bncc_item_id,sort_order)
    select draft.id,s.code,s.title,s.description,s.stage,s.component,s.year_label,s.origin,s.bncc_item_id,s.sort_order
    from public.vertice_escola_bncc_skills s where s.catalog_id=published.id;
   end if;
  end if;
 end if;

 if p_action='import_reference' then
  if jsonb_typeof(p_payload->'itemIds') is distinct from 'array'
     or jsonb_array_length(p_payload->'itemIds') not between 1 and 200 then
   raise exception 'Selecione de 1 a 200 itens da referência nacional.' using errcode='22023';
  end if;
  for item in select value from jsonb_array_elements(p_payload->'itemIds') loop
   begin v_item_id := (item#>>'{}')::uuid;
   exception when others then raise exception 'Identificador da referência inválido.' using errcode='22023'; end;
   select * into ref from public.bncc_items b where b.id=v_item_id and b.kind='habilidade';
   if not found then raise exception 'Item da referência nacional não localizado.' using errcode='22023'; end if;
   if exists(select 1 from public.vertice_escola_bncc_skills s where s.catalog_id=draft.id and lower(s.code)=lower(ref.code)) then
    v_skipped := v_skipped + 1;  -- código já está no catálogo (nacional ou complemento local): nada é sobrescrito
   else
    insert into public.vertice_escola_bncc_skills(catalog_id,code,title,description,stage,component,year_label,origin,bncc_item_id,sort_order)
    values(draft.id, ref.code, left(ref.description,200), ref.description, ref.stage,
           coalesce(ref.component,''), ref.year_label, 'nacional', ref.id,
           (select coalesce(max(s.sort_order),-1)+1 from public.vertice_escola_bncc_skills s where s.catalog_id=draft.id));
    v_imported := v_imported + 1;
   end if;
  end loop;
  update public.vertice_escola_bncc_catalogs set updated_by=uid, updated_at=now() where id=draft.id;
  latest := draft;
 end if;

 if p_action='save' then
  if jsonb_typeof(p_payload->'skills') is distinct from 'array' or jsonb_array_length(p_payload->'skills') > 2000 then
   raise exception 'Envie a lista de habilidades do catálogo (até 2.000).' using errcode='22023';
  end if;
  if length(coalesce(p_payload->>'referenceNote','')) > 2000 then
   raise exception 'Referência do catálogo até 2.000 caracteres.' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_payload->'skills') s where jsonb_typeof(s)<>'object'
     or length(btrim(coalesce(s->>'code',''))) not between 1 and 40
     or length(btrim(coalesce(s->>'title',''))) not between 1 and 200
     or length(coalesce(s->>'description','')) > 8000
     or coalesce(s->>'stage','') not in ('EI','EF','EM')
     or length(btrim(coalesce(s->>'component',''))) not between 1 and 200
     or length(coalesce(s->>'yearLabel','')) > 60
     or coalesce(s->>'origin','') not in ('nacional','local')) then
   raise exception 'Habilidades incompletas: código (até 40), título (até 200), etapa BNCC, componente e origem (nacional/local).' using errcode='22023';
  end if;
  if (select count(distinct lower(btrim(s->>'code'))) from jsonb_array_elements(p_payload->'skills') s)
     <> jsonb_array_length(p_payload->'skills') then
   raise exception 'Códigos de habilidade repetidos no catálogo.' using errcode='22023';
  end if;
  -- Origem nacional: o conteúdo vem da referência (bncc_items), nunca do payload.
  -- Origem local: o código não pode existir na referência nacional (lá, importa-se).
  for item in select value from jsonb_array_elements(p_payload->'skills') loop
   if item->>'origin'='nacional' then
    begin v_item_id := (item->>'bnccItemId')::uuid;
    exception when others then raise exception 'Habilidade nacional sem item da referência.' using errcode='22023'; end;
    select * into ref from public.bncc_items b where b.id=v_item_id and b.kind='habilidade';
    if not found or lower(ref.code)<>lower(btrim(item->>'code')) then
     raise exception 'Habilidade nacional não confere com a referência BNCC.' using errcode='22023';
    end if;
   else
    if exists(select 1 from public.bncc_items b where b.kind='habilidade' and lower(b.code)=lower(btrim(item->>'code'))) then
     raise exception 'O código % existe na referência nacional: importe-o em vez de cadastrá-lo como complemento local.', btrim(item->>'code') using errcode='22023';
    end if;
   end if;
  end loop;
  delete from public.vertice_escola_bncc_skills where catalog_id=draft.id;
  n := 0;
  for item in select value from jsonb_array_elements(p_payload->'skills') loop
   if item->>'origin'='nacional' then
    select * into ref from public.bncc_items b where b.id=(item->>'bnccItemId')::uuid;
    insert into public.vertice_escola_bncc_skills(catalog_id,code,title,description,stage,component,year_label,origin,bncc_item_id,sort_order)
    values(draft.id, ref.code, left(ref.description,200), ref.description, ref.stage,
           coalesce(ref.component,''), ref.year_label, 'nacional', ref.id, n);
   else
    insert into public.vertice_escola_bncc_skills(catalog_id,code,title,description,stage,component,year_label,origin,bncc_item_id,sort_order)
    values(draft.id, btrim(item->>'code'), btrim(item->>'title'), nullif(btrim(coalesce(item->>'description','')),''),
           item->>'stage', vertice_private.avalia_discipline(item->>'component'),
           nullif(btrim(coalesce(item->>'yearLabel','')),''), 'local', null, n);
   end if;
   n := n + 1;
  end loop;
  update public.vertice_escola_bncc_catalogs
   set reference_note=nullif(btrim(coalesce(p_payload->>'referenceNote','')),''), updated_by=uid, updated_at=now()
   where id=draft.id returning * into draft;
  latest := draft;
 end if;

 if p_action='publish' then
  if latest.id is null or latest.status<>'draft'
     or (nullif(p_payload->>'catalogId','') is not null and p_payload->>'catalogId'<>latest.id::text) then
   raise exception 'Somente a versão mais recente em rascunho pode ser publicada.' using errcode='23514';
  end if;
  if not exists(select 1 from public.vertice_escola_bncc_skills s where s.catalog_id=latest.id) then
   raise exception 'Inclua ao menos uma habilidade antes de publicar o catálogo.' using errcode='23514';
  end if;
  update public.vertice_escola_bncc_catalogs set status='archived', updated_at=now()
   where institution_id=p_institution and status='published';
  update public.vertice_escola_bncc_catalogs set status='published', updated_by=uid, updated_at=now()
   where id=latest.id returning * into latest;
 end if;

 select * into latest from public.vertice_escola_bncc_catalogs c
  where c.institution_id=p_institution order by c.version desc limit 1;
 result := jsonb_build_object(
  'catalog', case when latest.id is null then null else jsonb_build_object('id',latest.id,'version',latest.version,
     'status',latest.status,'referenceNote',coalesce(latest.reference_note,''),'updatedAt',latest.updated_at) end,
  'skills', coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'code',s.code,'title',s.title,
     'description',coalesce(s.description,''),'stage',s.stage,'component',s.component,
     'yearLabel',coalesce(s.year_label,''),'origin',s.origin,'bnccItemId',s.bncc_item_id,
     'skillKey','hab:'||s.code||'|'||s.title) order by s.sort_order, s.code)
   from public.vertice_escola_bncc_skills s where s.catalog_id=latest.id),'[]'::jsonb),
  'publishedVersion',(select max(c.version) from public.vertice_escola_bncc_catalogs c
     where c.institution_id=p_institution and c.status='published'),
  'referenceCount',(select count(*) from public.bncc_items b where b.kind='habilidade'),
  'canWrite',true);
 if p_action='import_reference' then
  result := result || jsonb_build_object('imported',v_imported,'skipped',v_skipped);
 end if;
 return result;
end $$;
revoke all on function public.vertice_escola_bncc_catalog(uuid,text,jsonb) from public,anon;
grant execute on function public.vertice_escola_bncc_catalog(uuid,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
