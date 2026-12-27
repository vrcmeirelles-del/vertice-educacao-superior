-- =====================================================================
-- APLICAÇÃO MANUAL (SQL Editor do Supabase, projeto Vértice) — o usuário
-- aplica à mão, como nas demais migrações deste módulo. CAMPO DE
-- IMPORTAÇÃO DO MODELO DE PLANILHA IES: tabelas de staging em
-- vertice_private, a RPC public.vertice_planilha_ies e as promoções
-- por conjunto para os destinos que já existem.
--
-- 1. O PROBLEMA: a Vértice só recebia dados pelo e-ORBIT da UNITOP
--    (leitores de PDF/HTML por relatório). Para atender outras IES —
--    e a própria UNITOP quando a plataforma dela exporta planilha —
--    foi criado o MODELO DE PLANILHA IES (arquivo
--    your_files/vertice-modelo-planilha-ies.xlsx), com 7 abas de
--    dados: 1_Cursos, 2_Alunos, 3_Historicos, 4_Matrizes,
--    5_Professores, 6_Alocacoes e 7_Frequencia. Faltava o campo de
--    importação na Vértice: a aba "Importação de planilhas (modelo
--    IES)" em Matrizes e Integralização 360° > Importação de
--    planilhas, prometida no LEIA-ME do modelo.
--
-- 2. CONTRATO DO ARQUIVO (cliente, lib planilha-ies.ts): os
--    cabeçalhos das abas CONTÊM o "*" das obrigatórias e dicas entre
--    parênteses (ex.: "Curso*", "Modalidade (Presencial/EAD/
--    Semipresencial)*", "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)").
--    A leitura normaliza cada cabeçalho (remove "*" e o sufixo entre
--    parênteses, trim, comparação insensível a caso/acentos), tendo o
--    título exato como contrato primário. A leitura é 100% no
--    navegador (xlsx-preview, teto de 16 MB e 10.000 linhas/aba);
--    linha incompleta, fora do domínio ou com chave repetida vira
--    problema de leitura no cliente e NÃO é enviada. O servidor
--    revalida o essencial e nunca corrige em silêncio.
--
-- 3. O DESENHO, no padrão dos módulos irmãos (frequência
--    20261223120000, professores 20261221120000/20261224150000):
--      - ações import_preview (dry-run, nada grava), import_apply
--        (idempotente) e list_imports (lotes aplicados + estado da
--        staging), sempre por conjunto (payload.set);
--      - staging própria do importador: vertice_planilha_ies_batches
--        (um lote por aplicação, com SHA-256 do arquivo e contadores)
--        e vertice_planilha_ies_rows (a leitura ATUAL de cada
--        conjunto: uma linha por chave natural, com desfecho
--        promovido/staging/pendencia, motivo e evidência). Reimportar
--        o mesmo conjunto SUBSTITUI a leitura anterior dele: as
--        linhas do lote novo são gravadas por upsert e as do lote
--        anterior que não vieram são apagadas — os lotes e a
--        auditoria guardam cada importação com os contadores;
--      - curso se resolve por código exato (vertice_courses.code) ou
--        nome normalizado ÚNICO; sem correspondência única, a linha
--        vira pendência 'curso_nao_resolvido' — curso NUNCA é criado
--        em silêncio;
--      - papéis e escopo de curso idênticos aos dos históricos:
--        escrita = gestão/coordenação/NDE etc.; leitura inclui CPA;
--        coordenador/NDE só aplicam conjuntos cujos cursos resolvidos
--        estejam no seu vínculo ativo.
--
-- 4. MAPA ABA → DESTINO (investigado tabela a tabela):
--      - 1_Cursos → o curso é LIGADO ao vertice_courses existente
--        (código exato ou nome normalizado único); modalidade, turno,
--        grau, CH declarada, grade vigente e semestre de referência
--        não têm coluna no portal e ficam na staging como evidência
--        (e alimentam a promoção das matrizes, ver abaixo);
--      - 2_Alunos → não há cadastro geral de alunos fora dos
--        históricos; CPF/e-mail/telefone sem destino → staging, com
--        o curso resolvido como evidência quando possível;
--      - 3_Historicos → vertice_student_transcript_entries não tem
--        coluna de faltas e o fluxo de históricos exige a matriz
--        publicada escolhida (curadoria) → staging, com o casamento
--        da disciplina calculado como EVIDÊNCIA (código exato único
--        ou nome único nas matrizes publicadas do curso do aluno —
--        o curso vem da aba de alunos do mesmo arquivo). A promoção
--        para históricos é fatia futura, com a curadoria existente;
--      - 4_Matrizes → CABE em vertice_curricular_matrices/components
--        como RASCUNHO: label = grade da aba, source_kind='manual',
--        source_filename='planilha_ies:<arquivo>', CH declarada da
--        aba de cursos quando presente, componentes com kind mapeado
--        do Tipo (Obrigatória/Optativa/AC/Estágio/TCC/Extensão).
--        Matriz PUBLICADA com o mesmo rótulo ou rascunho de outra
--        origem com o mesmo rótulo = pendência, nunca tocar; rascunho
--        criado por ESTE importador é substituído (componentes
--        trocados) na reimportação;
--      - 5_Professores → nome/e-mail em vertice_teachers (upsert por
--        name_norm, source='cadastro') e o código em
--        vertice_teacher_registrations.eorbit_code; titulação,
--        regime, telefone e coordenação sem coluna → staging
--        (a coordenação acompanha o código no cadastro, como no
--        importador da Base Limpa);
--      - 6_Alocacoes → vertice_teacher_allocations exige
--        eorbit_allocation_code not null único e a planilha não traz
--        código de vínculo: o código é SINTÉTICO e estável,
--        'PIES-' + 32 hex do SHA-256 da chave natural (instituição,
--        curso, semestre, período, turma, código e nome da
--        disciplina, professor) — reimportar a mesma alocação cai no
--        mesmo código e atualiza, nunca duplica. A promoção REUSA o
--        importador do módulo Professor × Turma
--        (public.vertice_teachers, ação import_confirm, por curso ×
--        semestre, com o courseMap resolvido por este plano), que faz
--        o casamento nome+período e as pendências dele; o desfecho
--        por alocação volta como evidência da linha de staging. O
--        código da disciplina da aba não tem coluna no destino e
--        fica na staging. Esta migração amplia o check de source de
--        vertice_teacher_allocations para admitir 'planilha_ies'
--        (precedente: 20261224150000 ampliou o check de match_status
--        da mesma tabela);
--      - 7_Frequencia → CABE em vertice_student_attendance_imports/
--        entries (migração 20261223120000), agrupando as linhas por
--        (curso, semestre, disciplina, turma, professor) e
--        reaproveitando vertice_private.attendance_match_plan para o
--        casamento; a gravação replica a do import_confirm daquele
--        módulo, com source_kind='planilha_ies'. A aba não traz o
--        nome do aluno e o destino o exige: o nome é resolvido, nesta
--        ordem, da aba de alunos do mesmo arquivo, da staging de
--        alunos deste importador, dos históricos já importados
--        (vertice_student_transcripts) e das frequências já
--        importadas; sem nome, a linha vira pendência
--        'sem_nome_aluno' — a frequência das demais linhas do grupo
--        entra normalmente.
--
-- 5. Sem esta migração, o cliente chama a RPC inexistente e a tela
--    mostra o erro do servidor, sem alterar nada. Pré-requisitos:
--    20261217190000 (matrizes), 20261217220000 (históricos),
--    20261218210000 (source_kind das matrizes), 20261221120000 e
--    20261224150000 (professores) e 20261223120000 (frequência).
--
-- Pós-checagem (rodar logado como Master, no SQL Editor ou via painel):
--   select public.vertice_planilha_ies(
--     '<institution_id>'::uuid, null, 'import_preview',
--     jsonb_build_object('set','professores',
--       'rows', jsonb_build_array(jsonb_build_object(
--         'code','42926','name','DOCENTE TESTE','degree','Mestre',
--         'regime','Horista','coordination','GRADUAÇÃO',
--         'email','docente@exemplo.test','phone',''))));
--   (a prévia não grava nada; o esperado é promovido=1.)
-- =====================================================================

begin;
do $$ begin
 if to_regnamespace('vertice_private') is null then
  raise exception 'Pré-requisito ausente: vertice_private.'; end if;
 if to_regclass('public.vertice_institutions') is null
    or to_regclass('public.vertice_courses') is null
    or to_regclass('public.vertice_learning_staff_scope') is null
    or to_regclass('vertice_private.vertice_curricular_matrices') is null
    or to_regclass('vertice_private.vertice_curricular_components') is null
    or to_regclass('vertice_private.vertice_teachers') is null
    or to_regclass('vertice_private.vertice_teacher_registrations') is null
    or to_regclass('vertice_private.vertice_teacher_allocations') is null
    or to_regclass('vertice_private.vertice_student_transcripts') is null
    or to_regclass('vertice_private.vertice_student_attendance_imports') is null
    or to_regclass('vertice_private.vertice_student_attendance_entries') is null then
  raise exception 'Pré-requisito ausente: tabelas do portal, das matrizes, dos professores ou da frequência.'; end if;
 if to_regprocedure('vertice_private.member_role(uuid)') is null
    or to_regprocedure('vertice_private.attendance_match_plan(uuid,uuid,jsonb)') is null
    or to_regprocedure('public.vertice_teachers(uuid,uuid,text,jsonb)') is null then
  raise exception 'Pré-requisito ausente: member_role, attendance_match_plan (20261223120000) ou vertice_teachers (20261221120000/20261224150000).'; end if;
end $$;

-- Normalização canônica de nomes (idêntica à de 20261221120000:
-- create or replace com a mesma expressão, para esta migração ser
-- autossuficiente mesmo se aplicada antes daquela).
create or replace function vertice_private.vertice_norm_name(p_name text)
returns text language sql immutable as $$
 select btrim(regexp_replace(lower(translate(btrim(coalesce(p_name,'')),
   'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
   'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')),
   '[^a-z0-9]+', ' ', 'g'));
$$;

create or replace function vertice_private.vertice_norm_key(p_name text)
returns text language sql immutable as $$
 select replace(vertice_private.vertice_norm_name(p_name), ' ', '');
$$;

-- Alocações vindas da planilha IES: nova origem admitida na tabela do
-- módulo Professor × Turma (o código do vínculo é o sintético PIES-*).
alter table vertice_private.vertice_teacher_allocations
 drop constraint if exists vertice_teacher_allocations_source_check;
alter table vertice_private.vertice_teacher_allocations
 add constraint vertice_teacher_allocations_source_check
 check (source in ('base_limpa','corpo_docente','planilha_ies'));

-- ---------------------------------------------------------------------------
-- Tabelas de staging do importador
-- ---------------------------------------------------------------------------
create table if not exists vertice_private.vertice_planilha_ies_batches (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 set_key text not null check (set_key in
   ('cursos','alunos','historicos','matrizes','professores','alocacoes','frequencia')),
 source_filename text,
 source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[0-9a-f]{64}$'),
 summary jsonb not null default '{}'::jsonb,
 created_by uuid,
 created_at timestamptz not null default now()
);

create table if not exists vertice_private.vertice_planilha_ies_rows (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 set_key text not null check (set_key in
   ('cursos','alunos','historicos','matrizes','professores','alocacoes','frequencia')),
 row_key text not null,
 course_id uuid references public.vertice_courses(id),
 payload jsonb not null,
 outcome text not null check (outcome in ('promovido','staging','pendencia')),
 reason text,
 evidence jsonb,
 batch_id uuid references vertice_private.vertice_planilha_ies_batches(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (institution_id, set_key, row_key)
);

create table if not exists vertice_private.vertice_planilha_ies_audit (
 id uuid primary key default gen_random_uuid(),
 institution_id uuid not null references public.vertice_institutions(id),
 batch_id uuid references vertice_private.vertice_planilha_ies_batches(id) on delete cascade,
 set_key text not null,
 action text not null check (action in ('import')),
 actor_id uuid,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);

create index if not exists vertice_planilha_ies_rows_set
 on vertice_private.vertice_planilha_ies_rows (institution_id, set_key, outcome);
create index if not exists vertice_planilha_ies_batches_institution
 on vertice_private.vertice_planilha_ies_batches (institution_id, created_at desc);

alter table vertice_private.vertice_planilha_ies_batches enable row level security;
alter table vertice_private.vertice_planilha_ies_rows enable row level security;
alter table vertice_private.vertice_planilha_ies_audit enable row level security;
revoke all on vertice_private.vertice_planilha_ies_batches,
              vertice_private.vertice_planilha_ies_rows,
              vertice_private.vertice_planilha_ies_audit
 from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Resolução de curso: código exato ou nome normalizado único.
-- Mais de um candidato (ou nenhum) devolve null — pendência, nunca
-- chute e nunca criação silenciosa de curso.
-- ---------------------------------------------------------------------------
create or replace function vertice_private.planilha_ies_resolve_course(
 p_institution uuid, p_code text, p_name text)
returns uuid language plpgsql stable set search_path='' as $$
declare v_id uuid; v_count integer;
begin
 if nullif(btrim(coalesce(p_code,'')),'') is not null then
  select count(*), min(c.id) into v_count, v_id
    from public.vertice_courses c
   where c.institution_id = p_institution and c.code = btrim(p_code);
  if v_count = 1 then return v_id; end if;
  if v_count > 1 then return null; end if;
 end if;
 select count(*), min(c.id) into v_count, v_id
   from public.vertice_courses c
  where c.institution_id = p_institution
    and vertice_private.vertice_norm_name(c.name)
        = vertice_private.vertice_norm_name(coalesce(p_name,''));
 if v_count = 1 then return v_id; end if;
 return null;
end $$;

-- ---------------------------------------------------------------------------
-- Plano de importação (compartilhado por import_preview e
-- import_apply). Não grava nada: revalida o essencial de cada linha,
-- resolve cursos, calcula o desfecho de cada linha (promovido /
-- staging / pendencia + motivo + evidência) e os contadores.
-- ---------------------------------------------------------------------------
create or replace function vertice_private.planilha_ies_plan(
 p_institution uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_set text := p_payload->>'set';
 v_rows jsonb := coalesce(p_payload->'rows','[]'::jsonb);
 item jsonb; v_idx integer := 0;
 v_outcomes jsonb := '[]'::jsonb;
 v_seen text[] := '{}';
 v_key text; v_outcome text; v_reason text; v_course uuid; v_evidence jsonb;
 v_decl jsonb; v_student text; v_course_name text;
 v_cand integer; v_comp uuid;
 v_matrix record; v_version integer;
 v_gkey text;
begin
 if v_set is null or v_set not in
    ('cursos','alunos','historicos','matrizes','professores','alocacoes','frequencia') then
  raise exception 'Conjunto inválido (esperado cursos, alunos, historicos, matrizes, professores, alocacoes ou frequencia).'
   using errcode='22023'; end if;
 if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then
  raise exception 'Conjunto sem linhas para importar.' using errcode='22023'; end if;

 for item in select value from jsonb_array_elements(v_rows) loop
  v_idx := v_idx + 1;
  v_key := null; v_outcome := null; v_reason := null; v_course := null; v_evidence := null;

  if v_set = 'cursos' then
   if nullif(btrim(coalesce(item->>'name','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
    v_evidence := jsonb_build_object('field','name');
   else
    v_key := case when nullif(btrim(coalesce(item->>'code','')),'') is not null
                  then btrim(item->>'code')
                  else 'NOME:' || vertice_private.vertice_norm_key(item->>'name') end;
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, item->>'code', item->>'name');
    if v_course is null then v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
    else v_outcome := 'promovido'; end if;
   end if;

  elsif v_set = 'alunos' then
   v_key := nullif(btrim(coalesce(item->>'enrollment','')),'');
   if v_key is null or nullif(btrim(coalesce(item->>'name','')),'') is null then
    v_key := coalesce(v_key, 'LINHA:' || v_idx);
    v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    v_outcome := 'staging';
    v_evidence := jsonb_build_object('courseResolved', v_course is not null);
   end if;

  elsif v_set = 'historicos' then
   if nullif(btrim(coalesce(item->>'enrollment','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineCode','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineName','')),'') is null
      or coalesce(item->>'semester','') !~ '^\d{4}/[12]$' then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_key := btrim(item->>'enrollment') || '|' || upper(btrim(item->>'disciplineCode'))
             || '|' || (item->>'semester');
    v_course_name := p_payload->'enrollmentCourses'->>(item->>'enrollment');
    v_course := case when v_course_name is null then null
                     else vertice_private.planilha_ies_resolve_course(
                            p_institution, '', v_course_name) end;
    v_outcome := 'staging';
    if v_course is null then
     v_evidence := jsonb_build_object('matchReason','curso_nao_resolvido');
    else
     -- Casamento calculado como evidência (a promoção é fatia
     -- futura): código exato único nas matrizes publicadas do curso;
     -- senão, nome sem espaços único; divergente fica registrado.
     select count(*) into v_cand
       from vertice_private.vertice_curricular_components k
       join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
      where m.institution_id = p_institution and m.course_id = v_course
        and m.status = 'published' and upper(btrim(k.code)) = upper(btrim(item->>'disciplineCode'));
     if v_cand = 1 then
      select k.id into v_comp
        from vertice_private.vertice_curricular_components k
        join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
       where m.institution_id = p_institution and m.course_id = v_course
         and m.status = 'published' and upper(btrim(k.code)) = upper(btrim(item->>'disciplineCode'));
      v_evidence := jsonb_build_object('rule','codigo_exato','componentId', v_comp, 'candidates', 1);
     else
      select count(*), min(k.id) into v_cand, v_comp
        from vertice_private.vertice_curricular_components k
        join vertice_private.vertice_curricular_matrices m on m.id = k.matrix_id
       where m.institution_id = p_institution and m.course_id = v_course
         and m.status = 'published'
         and vertice_private.vertice_norm_key(k.name)
             = vertice_private.vertice_norm_key(item->>'disciplineName');
      if v_cand = 1 then
       v_evidence := jsonb_build_object('rule','nome','componentId', v_comp, 'candidates', 1);
      else
       v_evidence := jsonb_build_object('matchReason',
         case when v_cand = 0 then 'sem_componente' else 'ambiguo' end,
         'candidates', v_cand);
      end if;
     end if;
    end if;
   end if;

  elsif v_set = 'matrizes' then
   if nullif(btrim(coalesce(item->>'courseName','')),'') is null
      or nullif(btrim(coalesce(item->>'grade','')),'') is null
      or nullif(btrim(coalesce(item->>'code','')),'') is null
      or nullif(btrim(coalesce(item->>'name','')),'') is null
      or (case when coalesce(item->>'period','') ~ '^\d+$'
                then (item->>'period')::integer end) is null
      or (case when coalesce(item->>'period','') ~ '^\d+$'
                then (item->>'period')::integer end) not between 1 and 12
      or (case when coalesce(item->>'hours','') ~ '^\d+$'
                then (item->>'hours')::integer end) is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_gkey := vertice_private.vertice_norm_key(item->>'courseName')
              || '|' || lower(btrim(item->>'grade'));
    v_key := v_gkey || '|' || upper(btrim(item->>'code'));
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    if v_course is null then
     v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    else
     select value into v_decl
       from jsonb_array_elements(coalesce(p_payload->'courseDeclarations','[]'::jsonb))
      where vertice_private.vertice_norm_name(value->>'courseName')
            = vertice_private.vertice_norm_name(item->>'courseName')
        and (nullif(btrim(coalesce(value->>'grade','')),'') is null
             or vertice_private.vertice_norm_name(value->>'grade')
                = vertice_private.vertice_norm_name(item->>'grade'))
      limit 1;
     select * into v_matrix
       from vertice_private.vertice_curricular_matrices m
      where m.institution_id = p_institution and m.course_id = v_course
        and lower(btrim(m.label)) = lower(btrim(item->>'grade'))
      order by m.version desc limit 1;
     if found and v_matrix.status = 'published' then
      v_outcome := 'pendencia'; v_reason := 'matriz_publicada';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', v_matrix.id);
     elsif found and v_matrix.status = 'draft'
           and not (v_matrix.source_kind = 'manual'
                    and coalesce(v_matrix.source_filename,'') like 'planilha_ies:%') then
      v_outcome := 'pendencia'; v_reason := 'rascunho_outra_origem';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', v_matrix.id);
     elsif found and v_matrix.status = 'draft' then
      -- Rascunho deste importador: a reimportação substitui os
      -- componentes na mesma versão.
      v_outcome := 'promovido';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'matrixId', v_matrix.id,
        'replaced', true, 'version', v_matrix.version,
        'totalHoursDeclared', nullif(v_decl->>'totalHoursDeclared','')::integer);
     else
      select coalesce(max(m.version),0) + 1 into v_version
        from vertice_private.vertice_curricular_matrices m
       where m.institution_id = p_institution and m.course_id = v_course
         and lower(btrim(m.label)) = lower(btrim(item->>'grade'))
         and lower(btrim(m.shift)) = lower(btrim(coalesce(v_decl->>'shift','')))
         and lower(btrim(m.modality)) = lower(btrim(coalesce(v_decl->>'modality','')))
         and coalesce(m.valid_from_semester,'')
             = coalesce(nullif(v_decl->>'referenceSemester',''),'');
      v_outcome := 'promovido';
      v_evidence := jsonb_build_object('groupKey', v_gkey, 'version', v_version,
        'totalHoursDeclared', nullif(v_decl->>'totalHoursDeclared','')::integer,
        'shift', coalesce(v_decl->>'shift',''), 'modality', coalesce(v_decl->>'modality',''),
        'referenceSemester', nullif(v_decl->>'referenceSemester',''));
     end if;
    end if;
   end if;

  elsif v_set = 'professores' then
   if nullif(btrim(coalesce(item->>'name','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
    v_evidence := jsonb_build_object('field','name');
   else
    v_key := 'NOME:' || vertice_private.vertice_norm_key(item->>'name');
    v_outcome := 'promovido';
    v_evidence := jsonb_build_object('code', nullif(btrim(coalesce(item->>'code','')),''));
   end if;

  elsif v_set = 'alocacoes' then
   if nullif(btrim(coalesce(item->>'courseName','')),'') is null
      or coalesce(item->>'semester','') !~ '^\d{4}/[12]$'
      or nullif(btrim(coalesce(item->>'disciplineCode','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineName','')),'') is null
      or nullif(btrim(coalesce(item->>'teacherName','')),'') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    if v_course is null then
     v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
    else
     v_key := 'PIES-' || substr(encode(sha256(convert_to(
       p_institution::text || '|' || v_course::text || '|' || (item->>'semester')
       || '|' || coalesce(item->>'period','') || '|' || upper(coalesce(item->>'classCode',''))
       || '|' || upper(btrim(item->>'disciplineCode'))
       || '|' || vertice_private.vertice_norm_key(item->>'disciplineName')
       || '|' || vertice_private.vertice_norm_key(item->>'teacherName'), 'UTF8')), 'hex'), 1, 32);
     v_outcome := 'promovido';
     v_evidence := jsonb_build_object('allocationCode', v_key,
       'groupKey', v_course::text || '|' || (item->>'semester'));
    end if;
   end if;

  elsif v_set = 'frequencia' then
   if nullif(btrim(coalesce(item->>'enrollment','')),'') is null
      or nullif(btrim(coalesce(item->>'courseName','')),'') is null
      or nullif(btrim(coalesce(item->>'disciplineCode','')),'') is null
      or coalesce(item->>'semester','') !~ '^\d{4}/[12]$'
      or nullif(item->>'absences','') is null then
    v_key := 'LINHA:' || v_idx; v_outcome := 'pendencia'; v_reason := 'campo_obrigatorio';
   else
    v_course := vertice_private.planilha_ies_resolve_course(
      p_institution, '', item->>'courseName');
    v_gkey := coalesce(v_course::text, 'CURSO:' || vertice_private.vertice_norm_key(item->>'courseName'))
              || '|' || (item->>'semester') || '|' || upper(btrim(item->>'disciplineCode'))
              || '|' || upper(coalesce(item->>'classCode',''))
              || '|' || vertice_private.vertice_norm_key(coalesce(item->>'teacherName',''));
    v_key := btrim(item->>'enrollment') || '|' || v_gkey;
    -- Nome do aluno (o destino exige): arquivo → staging de alunos
    -- → históricos → frequências já importadas.
    v_student := nullif(btrim(coalesce(
      p_payload->'studentNames'->>(item->>'enrollment'), '')), '');
    if v_student is null then
     select r.payload->>'name' into v_student
       from vertice_private.vertice_planilha_ies_rows r
      where r.institution_id = p_institution and r.set_key = 'alunos'
        and r.row_key = btrim(item->>'enrollment') limit 1;
    end if;
    if v_student is null then
     select t.student_name into v_student
       from vertice_private.vertice_student_transcripts t
      where t.institution_id = p_institution
        and t.enrollment = btrim(item->>'enrollment')
      order by t.updated_at desc limit 1;
    end if;
    if v_student is null then
     select e.student_name into v_student
       from vertice_private.vertice_student_attendance_entries e
       join vertice_private.vertice_student_attendance_imports i on i.id = e.import_id
      where i.institution_id = p_institution
        and e.enrollment = btrim(item->>'enrollment') limit 1;
    end if;
    if v_course is null then
     v_outcome := 'pendencia'; v_reason := 'curso_nao_resolvido';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    elsif v_student is null then
     v_outcome := 'pendencia'; v_reason := 'sem_nome_aluno';
     v_evidence := jsonb_build_object('groupKey', v_gkey);
    else
     v_outcome := 'promovido';
     v_evidence := jsonb_build_object('groupKey', v_gkey, 'studentName', v_student);
    end if;
   end if;
  end if;

  -- Chave repetida dentro do próprio arquivo: a primeira fica, as
  -- demais viram pendência (o cliente já bloqueia; o servidor não
  -- confia).
  if v_key is not null and v_key = any(v_seen) and v_outcome <> 'pendencia' then
   v_outcome := 'pendencia'; v_reason := 'chave_repetida';
  end if;
  if v_key is not null then v_seen := v_seen || v_key; end if;

  v_outcomes := v_outcomes || jsonb_build_array(jsonb_build_object(
   'key', v_key, 'outcome', v_outcome, 'reason', v_reason,
   'courseId', v_course, 'evidence', v_evidence, 'rowIndex', v_idx - 1));
 end loop;

 return jsonb_build_object(
  'set', v_set,
  'rows', jsonb_array_length(v_rows),
  'promovido', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'promovido'),
  'staging', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'staging'),
  'pendencia', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'pendencia'),
  'outcomes', v_outcomes,
  'issues', '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- RPC do módulo
-- ---------------------------------------------------------------------------
create or replace function public.vertice_planilha_ies(
 p_institution uuid, p_course uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid(); v_role text;
 v_write constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','coordenador','nde'];
 v_read constant text[] := array['master','gestor','reitor','diretor_geral','diretor_pedagogico','procurador','cpa','coordenador','nde'];
 v_course uuid;
 v_set text := p_payload->>'set';
 v_plan jsonb; v_outcomes jsonb; v_rows jsonb;
 o jsonb; item jsonb; r record; g record;
 v_teacher uuid; v_matrix_id uuid; v_first jsonb; v_sort integer;
 v_cmap jsonb; v_allocs jsonb; v_teachers jsonb; v_tresult jsonb;
 v_entries jsonb; v_apayload jsonb; v_aplan jsonb; v_import uuid; v_old uuid;
 v_lessons integer; v_semester text;
 v_summary jsonb; v_batch uuid; v_replaced integer;
begin
 if uid is null then raise exception 'Autenticação obrigatória.' using errcode='42501'; end if;
 v_role := vertice_private.member_role(p_institution);
 if v_role is null then raise exception 'Acesso institucional ou MFA pendente.' using errcode='42501'; end if;
 if p_action not in ('import_preview','import_apply','list_imports') then
  raise exception 'Operação inválida.' using errcode='22023'; end if;
 if jsonb_typeof(coalesce(p_payload,'{}'::jsonb)) <> 'object' then
  raise exception 'Requisição inválida.' using errcode='22023'; end if;
 if p_action = 'list_imports' and not (v_role = any(v_read)) then
  raise exception 'Seu perfil não acessa as importações de planilhas.' using errcode='42501'; end if;
 if p_action in ('import_preview','import_apply') and not (v_role = any(v_write)) then
  raise exception 'Planilhas do modelo IES são importadas pela gestão, coordenação ou NDE.' using errcode='42501'; end if;
 v_course := coalesce(p_course, nullif(p_payload->>'courseId','')::uuid);
 if v_course is not null then
  if not exists(select 1 from public.vertice_courses c
                 where c.id = v_course and c.institution_id = p_institution) then
   raise exception 'Curso não pertence à instituição autorizada.' using errcode='42501'; end if;
  if v_role in ('coordenador','nde') and not exists(
      select 1 from public.vertice_learning_staff_scope s
       where s.user_id = uid and s.institution_id = p_institution
         and s.course_id = v_course and s.active) then
   raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501'; end if;
 end if;

 if p_action = 'list_imports' then
  return jsonb_build_object(
   'canWrite', v_role = any(v_write),
   'batches', coalesce((
     select jsonb_agg(x.obj order by x.created_at desc)
       from (select b.created_at,
              jsonb_build_object('id', b.id, 'set', b.set_key,
                'sourceFilename', b.source_filename, 'sourceSha256', b.source_sha256,
                'summary', b.summary, 'createdAt', b.created_at) as obj
               from vertice_private.vertice_planilha_ies_batches b
              where b.institution_id = p_institution
              order by b.created_at desc limit 50) x), '[]'::jsonb),
   'sets', coalesce((
     select jsonb_agg(jsonb_build_object(
       'set', s.set_key, 'rows', s.rows, 'promovido', s.promovido,
       'staging', s.staging, 'pendencia', s.pendencia))
       from (select r.set_key, count(*) as rows,
              count(*) filter (where r.outcome = 'promovido') as promovido,
              count(*) filter (where r.outcome = 'staging') as staging,
              count(*) filter (where r.outcome = 'pendencia') as pendencia
               from vertice_private.vertice_planilha_ies_rows r
              where r.institution_id = p_institution
              group by r.set_key) s), '[]'::jsonb));
 end if;

 v_plan := vertice_private.planilha_ies_plan(p_institution, p_payload);
 v_outcomes := v_plan->'outcomes';
 v_rows := coalesce(p_payload->'rows','[]'::jsonb);

 -- Escopo: coordenador/NDE só enxergam e aplicam conjuntos cujos
 -- cursos resolvidos estejam no vínculo ativo deles.
 if v_role in ('coordenador','nde') and exists(
   select 1 from jsonb_array_elements(v_outcomes) as t(o)
    where nullif(o->>'courseId','') is not null and not exists(
      select 1 from public.vertice_learning_staff_scope s
       where s.user_id = uid and s.institution_id = p_institution
         and s.course_id = (o->>'courseId')::uuid and s.active)) then
  raise exception 'Seu vínculo com este curso precisa ser validado pela gestão.' using errcode='42501';
 end if;

 if p_action = 'import_preview' then
  return jsonb_build_object('canWrite', v_role = any(v_write), 'plan', v_plan);
 end if;

 -- ============================ import_apply ============================
 -- Promoções por conjunto. Cursos, alunos e históricos não têm
 -- destino final nesta fatia: ficam na staging (gravada abaixo).

 if v_set = 'professores' then
  for o in select value from jsonb_array_elements(v_outcomes) loop
   if o->>'outcome' <> 'promovido' then continue; end if;
   item := v_rows->((o->>'rowIndex')::integer);
   insert into vertice_private.vertice_teachers(institution_id, name, name_norm, email, source)
   values (p_institution, btrim(item->>'name'),
           vertice_private.vertice_norm_name(item->>'name'),
           nullif(btrim(coalesce(item->>'email','')),''), 'cadastro')
   on conflict (institution_id, name_norm) do update
     set email = coalesce(excluded.email, vertice_private.vertice_teachers.email),
         updated_at = now()
   returning id into v_teacher;
   if nullif(btrim(coalesce(item->>'code','')),'') is not null then
    insert into vertice_private.vertice_teacher_registrations(teacher_id, eorbit_code, coordination)
    values (v_teacher, btrim(item->>'code'),
            nullif(btrim(coalesce(item->>'coordination','')),''))
    on conflict (teacher_id, eorbit_code) do update
      set coordination = coalesce(excluded.coordination,
                        vertice_private.vertice_teacher_registrations.coordination);
   end if;
  end loop;
 end if;

 if v_set = 'matrizes' then
  for g in select distinct (o->'evidence'->>'groupKey') as gkey
             from jsonb_array_elements(v_outcomes) as t(o)
            where o->>'outcome' = 'promovido' loop
   select o into v_first
     from jsonb_array_elements(v_outcomes) as t(o)
    where o->>'outcome' = 'promovido' and o->'evidence'->>'groupKey' = g.gkey
    order by (o->>'rowIndex')::integer limit 1;
   item := v_rows->((v_first->>'rowIndex')::integer);
   v_course := (v_first->>'courseId')::uuid;
   v_matrix_id := nullif(v_first->'evidence'->>'matrixId','')::uuid;
   if v_matrix_id is null then
    insert into vertice_private.vertice_curricular_matrices(
      institution_id, course_id, label, shift, modality, valid_from_semester,
      status, version, total_hours_declared, source_kind, source_filename,
      source_sha256, created_by)
    values (p_institution, v_course, btrim(item->>'grade'),
      coalesce(v_first->'evidence'->>'shift',''),
      coalesce(v_first->'evidence'->>'modality',''),
      nullif(v_first->'evidence'->>'referenceSemester',''),
      'draft', (v_first->'evidence'->>'version')::integer,
      nullif(v_first->'evidence'->>'totalHoursDeclared','')::integer,
      'manual', 'planilha_ies:' || coalesce(p_payload->>'sourceFilename',''),
      nullif(p_payload->>'sourceSha256',''), uid)
    returning id into v_matrix_id;
   else
    -- Rascunho deste importador: componentes substituídos, mesma versão.
    delete from vertice_private.vertice_curricular_components
     where matrix_id = v_matrix_id;
    update vertice_private.vertice_curricular_matrices
       set total_hours_declared = nullif(v_first->'evidence'->>'totalHoursDeclared','')::integer,
           source_filename = 'planilha_ies:' || coalesce(p_payload->>'sourceFilename',''),
           source_sha256 = nullif(p_payload->>'sourceSha256',''),
           updated_at = now()
     where id = v_matrix_id;
   end if;
   v_sort := 0;
   for r in select o from jsonb_array_elements(v_outcomes) as t(o)
            where o->>'outcome' = 'promovido' and o->'evidence'->>'groupKey' = g.gkey
            order by (o->>'rowIndex')::integer loop
    item := v_rows->((r.o->>'rowIndex')::integer);
    v_sort := v_sort + 1;
    insert into vertice_private.vertice_curricular_components(
      matrix_id, code, name, name_norm, period, kind, hours_total, sort_order)
    values (v_matrix_id, upper(btrim(item->>'code')), btrim(item->>'name'),
      vertice_private.vertice_norm_name(item->>'name'),
      (item->>'period')::integer, item->>'kind',
      (item->>'hours')::integer, v_sort);
   end loop;
  end loop;
 end if;

 if v_set = 'alocacoes' then
  for g in select distinct (o->'evidence'->>'groupKey') as gkey
             from jsonb_array_elements(v_outcomes) as t(o)
            where o->>'outcome' = 'promovido' loop
   v_course := split_part(g.gkey,'|',1)::uuid;
   v_semester := split_part(g.gkey,'|',2);
   v_cmap := '{}'::jsonb; v_allocs := '[]'::jsonb;
   for r in select o from jsonb_array_elements(v_outcomes) as t(o)
            where o->>'outcome' = 'promovido' and o->'evidence'->>'groupKey' = g.gkey loop
    item := v_rows->((r.o->>'rowIndex')::integer);
    if not (v_cmap ? (item->>'courseName')) then
     v_cmap := v_cmap || jsonb_build_object(item->>'courseName', v_course);
    end if;
    v_allocs := v_allocs || jsonb_build_array(jsonb_build_object(
      'courseName', item->>'courseName',
      'period', nullif(item->>'period',''),
      'classCode', nullif(item->>'classCode',''),
      'disciplineName', item->>'disciplineName',
      'teacherName', item->>'teacherName',
      'allocationCode', r.o->'evidence'->>'allocationCode',
      'source', 'planilha_ies'));
   end loop;
   v_teachers := coalesce(p_payload->'teachers','[]'::jsonb);
   -- Código de cadastro vindo da própria aba de alocações, para o
   -- docente que não está na aba de professores do arquivo.
   for r in select distinct on (vertice_private.vertice_norm_name(x.item->>'teacherName')) x.item
              from (select v_rows->((o->>'rowIndex')::integer) as item
                      from jsonb_array_elements(v_outcomes) as t(o)
                     where o->>'outcome' = 'promovido'
                       and o->'evidence'->>'groupKey' = g.gkey) x
             where nullif(btrim(coalesce(x.item->>'teacherCode','')),'') is not null loop
    if not exists(select 1 from jsonb_array_elements(v_teachers) as tt(tv)
                   where vertice_private.vertice_norm_name(tv->>'name')
                       = vertice_private.vertice_norm_name(r.item->>'teacherName')) then
     v_teachers := v_teachers || jsonb_build_array(jsonb_build_object(
       'name', r.item->>'teacherName', 'email', '', 'coordination', '',
       'codes', jsonb_build_array(btrim(r.item->>'teacherCode'))));
    end if;
   end loop;
   -- A promoção reusa o importador do módulo Professor × Turma:
   -- upsert de docentes/códigos, casamento nome+período, pendências
   -- e auditoria são os dele.
   v_tresult := public.vertice_teachers(p_institution, v_course, 'import_confirm',
     jsonb_build_object('semester', v_semester, 'courseMap', v_cmap,
                        'teachers', v_teachers, 'allocations', v_allocs));
   select coalesce(jsonb_agg(case
     when o->'evidence'->>'groupKey' = g.gkey and o->>'outcome' = 'promovido'
     then o || jsonb_build_object('evidence', (o->'evidence') || jsonb_build_object(
       'teacherOutcome', (select res->>'outcome'
                            from jsonb_array_elements(v_tresult->'plan'->'results') as t(res)
                           where res->>'allocationCode' = o->'evidence'->>'allocationCode' limit 1),
       'teacherReason', (select res->>'reason'
                            from jsonb_array_elements(v_tresult->'plan'->'results') as t(res)
                           where res->>'allocationCode' = o->'evidence'->>'allocationCode' limit 1)))
     else o end order by (o->>'rowIndex')::integer), '[]'::jsonb)
   into v_outcomes from jsonb_array_elements(v_outcomes) as t(o);
  end loop;
 end if;

 if v_set = 'frequencia' then
  for g in select distinct (o->'evidence'->>'groupKey') as gkey
             from jsonb_array_elements(v_outcomes) as t(o)
            where o->>'outcome' = 'promovido' loop
   v_entries := '[]'::jsonb; v_first := null; v_course := null;
   for r in select o from jsonb_array_elements(v_outcomes) as t(o)
            where o->>'outcome' = 'promovido' and o->'evidence'->>'groupKey' = g.gkey loop
    item := v_rows->((r.o->>'rowIndex')::integer);
    if v_first is null then v_first := item; v_course := (r.o->>'courseId')::uuid; end if;
    v_entries := v_entries || jsonb_build_array(jsonb_build_object(
      'enrollment', item->>'enrollment',
      'studentName', r.o->'evidence'->>'studentName',
      'absences', nullif(item->>'absences','')::integer,
      'av1', nullif(item->>'av1','')::numeric,
      'av2', nullif(item->>'av2','')::numeric,
      'ef', nullif(item->>'ef','')::numeric,
      'mf', nullif(item->>'mf','')::numeric,
      'rfGrade', null,
      'situation', coalesce(nullif(item->>'situation',''),'OU'),
      'rawLine', ''));
   end loop;
   select max(nullif((v_rows->((o->>'rowIndex')::integer))->>'lessonsTotal','')::integer)
     into v_lessons
     from jsonb_array_elements(v_outcomes) as t(o)
    where o->>'outcome' = 'promovido' and o->'evidence'->>'groupKey' = g.gkey;
   v_apayload := jsonb_build_object(
     'semester', v_first->>'semester',
     'disciplineCode', coalesce(v_first->>'disciplineCode',''),
     'disciplineName', coalesce(nullif(v_first->>'disciplineName',''), v_first->>'disciplineCode'),
     'teacherName', coalesce(v_first->>'teacherName',''),
     'classCode', coalesce(v_first->>'classCode',''),
     'lessonsTotal', v_lessons,
     'sourceFilename', p_payload->>'sourceFilename',
     'sourceSha256', p_payload->>'sourceSha256',
     'entries', v_entries);
   v_aplan := vertice_private.attendance_match_plan(p_institution, v_course, v_apayload);
   if jsonb_array_length(v_aplan->'issues') > 0 then
    -- Grupo com problema de leitura no servidor: nada dele grava no
    -- destino; as linhas viram pendência com os problemas na
    -- evidência (a staging guarda a leitura).
    select coalesce(jsonb_agg(case
      when o->'evidence'->>'groupKey' = g.gkey and o->>'outcome' = 'promovido'
      then jsonb_build_object('key', o->>'key', 'outcome', 'pendencia',
             'reason', 'linha_invalida', 'courseId', o->'courseId',
             'evidence', (o->'evidence') || jsonb_build_object('issues', v_aplan->'issues'),
             'rowIndex', o->'rowIndex')
      else o end order by (o->>'rowIndex')::integer), '[]'::jsonb)
    into v_outcomes from jsonb_array_elements(v_outcomes) as t(o);
    continue;
   end if;
   -- Gravação idêntica à do import_confirm de 20261223120000, com
   -- source_kind='planilha_ies' (a chave natural é a mesma: a
   -- reimportação pela planilha ou pelo Resumo final substitui a
   -- leitura anterior daquela disciplina, e a origem gravada é a da
   -- última fonte).
   select i.id into v_old
     from vertice_private.vertice_student_attendance_imports i
    where i.institution_id = p_institution and i.course_id = v_course
      and i.semester = v_aplan->>'semester'
      and i.discipline_key = v_aplan->>'disciplineKey'
      and i.class_key = v_aplan->>'classKey'
      and i.teacher_key = v_aplan->>'teacherKey';
   insert into vertice_private.vertice_student_attendance_imports(
     institution_id, course_id, semester, discipline_code, discipline_name_raw,
     discipline_name_norm, discipline_key, teacher_name_raw, teacher_key,
     class_code, class_key, lessons_total, component_id, match_status,
     match_rule, match_evidence, source_kind, source_filename, source_sha256, created_by)
   values (p_institution, v_course, v_aplan->>'semester',
     v_aplan->>'disciplineCode', v_aplan->>'disciplineName',
     vertice_private.vertice_norm_name(v_aplan->>'disciplineName'),
     v_aplan->>'disciplineKey', v_aplan->>'teacherName', v_aplan->>'teacherKey',
     v_aplan->>'classCode', v_aplan->>'classKey',
     nullif(v_aplan->>'lessonsTotal','')::integer,
     nullif(v_aplan->'match'->>'componentId','')::uuid,
     v_aplan->'match'->>'status', v_aplan->'match'->>'rule',
     v_aplan->'match', 'planilha_ies',
     nullif(p_payload->>'sourceFilename',''), nullif(p_payload->>'sourceSha256',''), uid)
   on conflict (institution_id, course_id, semester, discipline_key, class_key, teacher_key)
   do update set discipline_code = excluded.discipline_code,
     discipline_name_raw = excluded.discipline_name_raw,
     discipline_name_norm = excluded.discipline_name_norm,
     teacher_name_raw = excluded.teacher_name_raw,
     class_code = excluded.class_code,
     lessons_total = excluded.lessons_total,
     component_id = excluded.component_id,
     match_status = excluded.match_status,
     match_rule = excluded.match_rule,
     match_evidence = excluded.match_evidence,
     source_kind = excluded.source_kind,
     source_filename = excluded.source_filename,
     source_sha256 = excluded.source_sha256,
     updated_at = now()
   returning id into v_import;
   delete from vertice_private.vertice_student_attendance_entries
    where import_id = v_import;
   for item in select value from jsonb_array_elements(v_entries) loop
    insert into vertice_private.vertice_student_attendance_entries(
      import_id, enrollment, student_name, absences,
      grade_av1, grade_av2, grade_ef, grade_mf, grade_rf, situation, raw_line)
    values (v_import, btrim(item->>'enrollment'), btrim(item->>'studentName'),
      nullif(item->>'absences','')::integer,
      nullif(item->>'av1','')::numeric, nullif(item->>'av2','')::numeric,
      nullif(item->>'ef','')::numeric, nullif(item->>'mf','')::numeric,
      nullif(item->>'rfGrade','')::numeric,
      upper(item->>'situation'), '');
   end loop;
   insert into vertice_private.vertice_student_attendance_audit(
     institution_id, import_id, action, actor_id, details)
   values (p_institution, v_import, 'import', uid,
     jsonb_build_object('semester', v_aplan->>'semester',
       'disciplineKey', v_aplan->>'disciplineKey',
       'students', v_aplan->'students', 'totalAbsences', v_aplan->'totalAbsences',
       'bySituation', v_aplan->'bySituation',
       'sourceSha256', nullif(p_payload->>'sourceSha256',''),
       'origin', 'planilha_ies', 'replaced', v_old is not null));
   if v_aplan->'match'->>'status' = 'automatico' then
    insert into vertice_private.vertice_student_attendance_audit(
      institution_id, import_id, action, actor_id, details)
    values (p_institution, v_import, 'match', uid,
      jsonb_build_object('rule', v_aplan->'match'->>'rule',
        'componentId', v_aplan->'match'->>'componentId',
        'origin','planilha_ies'));
   end if;
   select coalesce(jsonb_agg(case
     when o->'evidence'->>'groupKey' = g.gkey and o->>'outcome' = 'promovido'
     then o || jsonb_build_object('evidence', (o->'evidence') || jsonb_build_object(
       'importId', v_import, 'matchStatus', v_aplan->'match'->>'status'))
     else o end order by (o->>'rowIndex')::integer), '[]'::jsonb)
   into v_outcomes from jsonb_array_elements(v_outcomes) as t(o);
  end loop;
 end if;

 -- ===================== Staging: lote + leitura atual =====================
 v_summary := jsonb_build_object(
  'rows', jsonb_array_length(v_rows),
  'promovido', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'promovido'),
  'staging', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'staging'),
  'pendencia', (select count(*) from jsonb_array_elements(v_outcomes) as t(o) where o->>'outcome' = 'pendencia'));
 insert into vertice_private.vertice_planilha_ies_batches(
   institution_id, set_key, source_filename, source_sha256, summary, created_by)
 values (p_institution, v_set, nullif(p_payload->>'sourceFilename',''),
         nullif(p_payload->>'sourceSha256',''), v_summary, uid)
 returning id into v_batch;
 select count(*) into v_replaced
   from vertice_private.vertice_planilha_ies_rows
  where institution_id = p_institution and set_key = v_set;
 for o in select value from jsonb_array_elements(v_outcomes) loop
  item := v_rows->((o->>'rowIndex')::integer);
  insert into vertice_private.vertice_planilha_ies_rows(
    institution_id, set_key, row_key, course_id, payload, outcome, reason, evidence, batch_id)
  values (p_institution, v_set, o->>'key', nullif(o->>'courseId','')::uuid, item,
          o->>'outcome', o->>'reason', o->'evidence', v_batch)
  on conflict (institution_id, set_key, row_key) do update
    set course_id = excluded.course_id, payload = excluded.payload,
        outcome = excluded.outcome, reason = excluded.reason,
        evidence = excluded.evidence, batch_id = excluded.batch_id,
        updated_at = now();
 end loop;
 -- Substituição da leitura anterior do conjunto: o que não veio
 -- neste lote sai da staging (o lote e a auditoria guardam a conta).
 delete from vertice_private.vertice_planilha_ies_rows
  where institution_id = p_institution and set_key = v_set and batch_id <> v_batch;
 insert into vertice_private.vertice_planilha_ies_audit(
   institution_id, batch_id, set_key, action, actor_id, details)
 values (p_institution, v_batch, v_set, 'import', uid,
   jsonb_build_object('summary', v_summary,
     'sourceSha256', nullif(p_payload->>'sourceSha256',''),
     'replacedRows', v_replaced));
 return jsonb_build_object(
  'set', v_set, 'rows', jsonb_array_length(v_rows),
  'promovido', v_summary->'promovido', 'staging', v_summary->'staging',
  'pendencia', v_summary->'pendencia',
  'outcomes', v_outcomes, 'issues', '[]'::jsonb,
  'batchId', v_batch, 'replacedRows', v_replaced);
end $$;

revoke all on function vertice_private.planilha_ies_plan(uuid, jsonb) from public, anon, authenticated;
revoke all on function vertice_private.planilha_ies_resolve_course(uuid, text, text) from public, anon, authenticated;
revoke all on function public.vertice_planilha_ies(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.vertice_planilha_ies(uuid, uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
