-- Recasamento consumindo conjuntos de equivalências PUBLICADOS
-- (regra 'equivalencia_publicada') — migração 20261222210000.
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
--
-- Cenário (o caso real do Direito, 2026-12-22): histórico vinculado à
-- GRADE 01 (componentes DIR) traz disciplinas na codificação D da
-- GRADE 02, com nomes diferentes dos componentes DIR — nenhuma regra
-- por nome casa. O conjunto G02→G01 'aproveitamento' PUBLICADO v1
-- homologou os pares; um segundo conjunto publicado (outra origem,
-- 'alinhamento') mapeia D09 para OUTRO componente (conflito); um
-- conjunto em RASCUNHO e um ARQUIVADO tentam mapear códigos que
-- precisam seguir em pendência.
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; v_admin uuid;
 v_g01 uuid := 'c1000000-0000-0000-0000-000000000001';
 v_g02 uuid := 'c1000000-0000-0000-0000-000000000002';
 v_g03 uuid := 'c1000000-0000-0000-0000-000000000003';
 v_tx uuid := 'c7000000-0000-0000-0000-000000000001';
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 SELECT user_id INTO v_admin FROM public.vertice_admins LIMIT 1;
 PERFORM set_config('remeq_test.course_id', c.id::text, true);
 PERFORM set_config('remeq_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('remeq_test.matrix_id', v_g01::text, true);
 PERFORM set_config('remeq_test.transcript_id', v_tx::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_g01,c.institution_id,c.id,'GRADE 01','Teste','Presencial','2026/1','published',1,v_admin,now()),
         (v_g02,c.institution_id,c.id,'GRADE 02','Teste','Presencial','2026/1','published',1,v_admin,now()),
         (v_g03,c.institution_id,c.id,'GRADE 03','Teste','Presencial','2026/1','published',1,v_admin,now());

 -- GRADE 01 (destino): codificação DIR + UNI1 para a regressão do código exato
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('c2000000-0000-0000-0000-000000000004',v_g01,'DIR04','INTRODUÇÃO AO ESTUDO DO DIREITO','introducao ao estudo do direito',1,60,1),
  ('c2000000-0000-0000-0000-000000000015',v_g01,'DIR15','TEORIA DO CRIME','teoria do crime',2,60,2),
  ('c2000000-0000-0000-0000-000000000024',v_g01,'DIR24','TEORIA DA PENA','teoria da pena',3,60,3),
  ('c2000000-0000-0000-0000-000000000030',v_g01,'DIR30','RESPONSABILIDADE CIVIL','responsabilidade civil',4,60,4),
  ('c2000000-0000-0000-0000-000000000014',v_g01,'DIR14','TEORIA GERAL DO PROCESSO','teoria geral do processo',2,60,5),
  ('c2000000-0000-0000-0000-000000000022',v_g01,'DIR22','PROCESSO DE CONHECIMENTO','processo de conhecimento',3,60,6),
  ('c2000000-0000-0000-0000-000000000031',v_g01,'UNI1','Metodologia Científica','metodologia cientifica',1,34,7);
 -- GRADE 02 (origem dos conjuntos): codificação D
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('c3000000-0000-0000-0000-000000000003',v_g02,'D03','INTRODUÇÃO AO ESTUDO DO DIREITO','introducao ao estudo do direito',1,60,1),
  ('c3000000-0000-0000-0000-000000000009',v_g02,'D09','DIREITO PENAL I (TEORIA DO CRIME)','direito penal i (teoria do crime)',2,60,2),
  ('c3000000-0000-0000-0000-000000000011',v_g02,'D11','DIREITO CIVIL II (OBRIGAÇÕES E RESPONSABILIDADE CIVIL)','direito civil ii (obrigacoes e responsabilidade civil)',4,60,3),
  ('c3000000-0000-0000-0000-000000000013',v_g02,'D13','DIREITO PENAL II (TEORIA DA PENA)','direito penal ii (teoria da pena)',3,60,4),
  ('c3000000-0000-0000-0000-000000000020',v_g02,'D20','DIREITO PROCESSUAL CIVIL I (TEORIA GERAL DO PROCESSO E PARTE GERAL)','direito processual civil i (teoria geral do processo e parte geral)',2,60,5),
  ('c3000000-0000-0000-0000-000000000029',v_g02,'D29','DIREITO PROCESSUAL CIVIL II (PROCESSO DE CONHECIMENTO)','direito processual civil ii (processo de conhecimento)',3,60,6),
  ('c3000000-0000-0000-0000-000000000099',v_g02,'D99','DISCIPLINA EXTERNA','disciplina externa',1,60,7),
  ('c3000000-0000-0000-0000-000000000088',v_g02,'D88','OUTRA EXTERNA','outra externa',1,60,8);
 -- GRADE 03: outra origem com o mesmo código D09 (para o conflito)
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('c4000000-0000-0000-0000-000000000009',v_g03,'D09','DIREITO PENAL I','direito penal i',2,60,1);

 -- Conjuntos: publicado (aproveitamento), publicado conflitante
 -- (alinhamento, outra origem), rascunho e arquivado.
 INSERT INTO vertice_private.vertice_equivalence_sets
  (id,institution_id,purpose,source_matrix_id,target_matrix_id,status,version,policy,created_by,published_by,published_at)
  VALUES ('c5000000-0000-0000-0000-000000000001',c.institution_id,'aproveitamento',v_g02,v_g01,'published',1,'{}'::jsonb,v_admin,v_admin,now()),
         ('c5000000-0000-0000-0000-000000000002',c.institution_id,'alinhamento',v_g03,v_g01,'published',1,'{}'::jsonb,v_admin,v_admin,now()),
         ('c5000000-0000-0000-0000-000000000003',c.institution_id,'alinhamento',v_g02,v_g01,'draft',1,'{}'::jsonb,v_admin,NULL,NULL),
         ('c5000000-0000-0000-0000-000000000004',c.institution_id,'aproveitamento',v_g02,v_g01,'archived',2,'{}'::jsonb,v_admin,v_admin,now());

 INSERT INTO vertice_private.vertice_equivalence_items
  (id,set_id,target_component_id,outcome,state,fundamento,decided_by,decided_at)
  VALUES ('c6000000-0000-0000-0000-000000000103','c5000000-0000-0000-0000-000000000001','c2000000-0000-0000-0000-000000000004','integral','homologada','Mesma disciplina nas duas codificações do curso; mapa de pares auditado.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000109','c5000000-0000-0000-0000-000000000001','c2000000-0000-0000-0000-000000000015','integral','homologada','Mesma disciplina nas duas codificações do curso; mapa de pares auditado.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000111','c5000000-0000-0000-0000-000000000001','c2000000-0000-0000-0000-000000000030','integral','homologada','Mesma disciplina nas duas codificações do curso; mapa de pares auditado.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000113','c5000000-0000-0000-0000-000000000001','c2000000-0000-0000-0000-000000000024','integral','homologada','Mesma disciplina nas duas codificações do curso; mapa de pares auditado.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000120','c5000000-0000-0000-0000-000000000001','c2000000-0000-0000-0000-000000000014','integral','homologada','Mesma disciplina nas duas codificações do curso; mapa de pares auditado.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000129','c5000000-0000-0000-0000-000000000001','c2000000-0000-0000-0000-000000000022','integral','homologada','Mesma disciplina nas duas codificações do curso; mapa de pares auditado.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000209','c5000000-0000-0000-0000-000000000002','c2000000-0000-0000-0000-000000000024','integral','homologada','Mapeamento divergente de propósito: conflito deliberado do teste.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000399','c5000000-0000-0000-0000-000000000003','c2000000-0000-0000-0000-000000000015','integral','homologada','Item homologado em conjunto RASCUNHO: precisa ser ignorado.',v_admin,now()),
         ('c6000000-0000-0000-0000-000000000488','c5000000-0000-0000-0000-000000000004','c2000000-0000-0000-0000-000000000015','integral','homologada','Item homologado em conjunto ARQUIVADO: precisa ser ignorado.',v_admin,now());

 INSERT INTO vertice_private.vertice_equivalence_item_sources
  (item_id,source_component_id,source_code_snapshot,source_name_snapshot,source_name_norm_snapshot,source_hours_snapshot,source_period_snapshot,role)
  SELECT i.id, k.id, k.code, k.name, k.name_norm, k.hours_total, k.period, 'principal'
    FROM (VALUES
      ('c6000000-0000-0000-0000-000000000103','c3000000-0000-0000-0000-000000000003'),
      ('c6000000-0000-0000-0000-000000000109','c3000000-0000-0000-0000-000000000009'),
      ('c6000000-0000-0000-0000-000000000111','c3000000-0000-0000-0000-000000000011'),
      ('c6000000-0000-0000-0000-000000000113','c3000000-0000-0000-0000-000000000013'),
      ('c6000000-0000-0000-0000-000000000120','c3000000-0000-0000-0000-000000000020'),
      ('c6000000-0000-0000-0000-000000000129','c3000000-0000-0000-0000-000000000029'),
      ('c6000000-0000-0000-0000-000000000209','c4000000-0000-0000-0000-000000000009'),
      ('c6000000-0000-0000-0000-000000000399','c3000000-0000-0000-0000-000000000099'),
      ('c6000000-0000-0000-0000-000000000488','c3000000-0000-0000-0000-000000000088')
    ) AS v(item_id, comp_id)
    JOIN vertice_private.vertice_equivalence_items i ON i.id = v.item_id::uuid
    JOIN vertice_private.vertice_curricular_components k ON k.id = v.comp_id::uuid;

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester)
  VALUES (v_tx,c.institution_id,c.id,v_g01,1,'Aluno Teste Equivalências','02700005','2024/1');

 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,situation,raw_line,match_status,component_id,match_rule,decided_by,decided_at,justification) VALUES
  ('c8000000-0000-0000-0000-000000000001',v_tx,3,'2025/1','D13','DIREITO PENAL II (TEORIA DA PENA)','direito penal ii (teoria da pena)',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- eq → DIR24
  ('c8000000-0000-0000-0000-000000000002',v_tx,4,'2025/1','D11','DIREITO CIVIL II (OBRIGAÇÕES E RESPONSABILIDADE CIVIL)','direito civil ii',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- eq → DIR30
  ('c8000000-0000-0000-0000-000000000003',v_tx,2,'2025/1','D20','DIREITO PROCESSUAL CIVIL I (TEORIA GERAL DO PROCESSO E PARTE GERAL)','direito processual civil i',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- eq → DIR14
  ('c8000000-0000-0000-0000-000000000004',v_tx,3,'2025/1','D29','DIREITO PROCESSUAL CIVIL II (PROCESSO DE CONHECIMENTO)','direito processual civil ii',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- eq → DIR22
  ('c8000000-0000-0000-0000-000000000005',v_tx,1,'2025/1','D03','INTRODUÇÃO AO ESTUDO DO DIREITO','introducao ao estudo do direito',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- eq → DIR04
  ('c8000000-0000-0000-0000-000000000006',v_tx,2,'2025/1','D09','DIREITO PENAL I','direito penal i',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- conflito entre conjuntos: fica
  ('c8000000-0000-0000-0000-000000000007',v_tx,2,'2025/2','D09','DIREITO PENAL I','direito penal i',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- conflito: fica
  ('c8000000-0000-0000-0000-000000000008',v_tx,1,'2025/1','D99','DISCIPLINA EXTERNA','disciplina externa',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- só em rascunho: fica
  ('c8000000-0000-0000-0000-000000000009',v_tx,1,'2025/1','D88','OUTRA EXTERNA','outra externa',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- só em arquivado: fica
  ('c8000000-0000-0000-0000-000000000010',v_tx,1,'2025/1','UNI1','Metodologia Científica','metodologia cientifica',34,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL), -- codigo_exato
  ('c8000000-0000-0000-0000-000000000011',v_tx,3,'2025/1','D13','DIREITO PENAL II (TEORIA DA PENA)','direito penal ii (teoria da pena)',60,'AD','linha','validado','c2000000-0000-0000-0000-000000000024','nome_ch',v_admin,now(),'Validação humana de teste: intocada pelo recasamento.'),
  ('c8000000-0000-0000-0000-000000000012',v_tx,4,'2025/1','D11','DIREITO CIVIL II (OBRIGAÇÕES E RESPONSABILIDADE CIVIL)','direito civil ii',60,'AD','linha','rejeitado',NULL,'divergente',v_admin,now(),'Rejeição humana de teste: intocada pelo recasamento.'),
  ('c8000000-0000-0000-0000-000000000013',v_tx,4,'2025/1','SEM1','Disciplina Sem Candidato','disciplina sem candidato',60,'AD','linha','pendencia',NULL,'divergente',NULL,NULL,NULL); -- sem candidato: fica
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('remeq_test.institution_id')::uuid;
 v_matrix uuid := current_setting('remeq_test.matrix_id')::uuid;
 r jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Prévia: 11 pendências; 5 por equivalência publicada + 1 por código
 -- exato; conflito contado à parte (2 disciplinas D09); repetir a
 -- prévia prova o dry-run.
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 11 OR (r->>'resolvable')::int <> 6 OR (r->>'stillPending')::int <> 5
    OR (r->'byRule'->>'equivalencia_publicada')::int <> 5
    OR (r->'byRule'->>'codigo_exato')::int <> 1
    OR (r->'byRule'->>'code_period')::int <> 0
    OR (r->'byRule'->>'code_name')::int <> 0
    OR (r->'byRule'->>'name_cross_code')::int <> 0
    OR (r->>'equivalenceConflicts')::int <> 2 THEN
  RAISE EXCEPTION 'Prévia com equivalências divergiu: %', r; END IF;
 IF jsonb_array_length(r->'samples'->'equivalencia_publicada') < 1
    OR (r->'samples'->'equivalencia_publicada'->0->>'equivalenceSetId')
       <> 'c5000000-0000-0000-0000-000000000001'
    OR (r->'samples'->'equivalencia_publicada'->0->>'equivalenceSetVersion')::int <> 1 THEN
  RAISE EXCEPTION 'Amostras da equivalência publicada divergiram: %', r->'samples'; END IF;
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 11 OR (r->>'resolvable')::int <> 6 THEN
  RAISE EXCEPTION 'A prévia escreveu algo (dry-run violado): %', r; END IF;

 -- Aplicação: 6 casadas (5 equivalência + 1 exata); 5 seguem pendentes.
 r := public.vertice_student_transcripts(v_inst,'rematch_apply',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'matched')::int <> 6 OR (r->>'stillPending')::int <> 5
    OR (r->'byRule'->>'equivalencia_publicada')::int <> 5
    OR (r->'byRule'->>'codigo_exato')::int <> 1 THEN
  RAISE EXCEPTION 'Aplicação com equivalências divergiu: %', r; END IF;

 -- Idempotência: segunda aplicação não casa mais nada.
 r := public.vertice_student_transcripts(v_inst,'rematch_apply',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'matched')::int <> 0 OR (r->>'stillPending')::int <> 5 THEN
  RAISE EXCEPTION 'Segunda aplicação deveria ser vazia: %', r; END IF;
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 5 OR (r->>'resolvable')::int <> 0
    OR (r->>'equivalenceConflicts')::int <> 2 THEN
  RAISE EXCEPTION 'Prévia pós-aplicação divergiu: %', r; END IF;
END $$;

-- --------------------------------- asserts diretos nas tabelas (administrador)
RESET ROLE;
DO $$
DECLARE v_tx uuid := current_setting('remeq_test.transcript_id')::uuid;
 s record;
BEGIN
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='c8000000-0000-0000-0000-000000000001';
 IF s.match_status<>'automatico' OR s.match_rule<>'equivalencia_publicada'
    OR s.component_id<>'c2000000-0000-0000-0000-000000000024' THEN RAISE EXCEPTION 'D13→DIR24 errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='c8000000-0000-0000-0000-000000000005';
 IF s.match_status<>'automatico' OR s.match_rule<>'equivalencia_publicada'
    OR s.component_id<>'c2000000-0000-0000-0000-000000000004' THEN RAISE EXCEPTION 'D03→DIR04 errado: %', s; END IF;
 SELECT match_status, component_id INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='c8000000-0000-0000-0000-000000000006';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'D09 em conflito deveria seguir pendência: %', s; END IF;
 SELECT match_status, component_id INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='c8000000-0000-0000-0000-000000000008';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'D99 (só rascunho) deveria seguir pendência: %', s; END IF;
 SELECT match_status, component_id INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='c8000000-0000-0000-0000-000000000009';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'D88 (só arquivado) deveria seguir pendência: %', s; END IF;
 SELECT match_status, component_id, match_rule, justification INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='c8000000-0000-0000-0000-000000000011';
 IF s.match_status<>'validado' OR s.component_id<>'c2000000-0000-0000-0000-000000000024'
    OR s.match_rule<>'nome_ch' OR s.justification NOT LIKE 'Validação humana de teste%'
 THEN RAISE EXCEPTION 'Validado foi tocado pelo recasamento: %', s; END IF;
 SELECT match_status, component_id INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='c8000000-0000-0000-0000-000000000012';
 IF s.match_status<>'rejeitado' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'Rejeitado foi tocado pelo recasamento: %', s; END IF;

 -- Auditoria: 6 eventos por disciplina (5 equivalência + 1 exata),
 -- com conjunto/versão/item nos 5 de equivalência; 1 resumo.
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL) <> 6 THEN
  RAISE EXCEPTION 'Auditoria por disciplina incompleta'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL
        AND details->>'rule'='equivalencia_publicada'
        AND details->'equivalence'->>'setId'='c5000000-0000-0000-0000-000000000001'
        AND (details->'equivalence'->>'setVersion')::int=1
        AND details->'equivalence'->>'itemId' IS NOT NULL) <> 5 THEN
  RAISE EXCEPTION 'Auditoria da equivalência publicada incompleta'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NULL
        AND (details->'byRule'->>'equivalencia_publicada')::int=5) <> 1 THEN
  RAISE EXCEPTION 'Auditoria-resumo sem a regra nova'; END IF;
END $$;

ROLLBACK;
