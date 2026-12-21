-- Recasamento de pendências (PR A) — migração 20261220230000.
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; v_matrix uuid := gen_random_uuid(); v_draft uuid := gen_random_uuid();
 v_tx uuid := gen_random_uuid();
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 PERFORM set_config('rematch_test.course_id', c.id::text, true);
 PERFORM set_config('rematch_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('rematch_test.matrix_id', v_matrix::text, true);
 PERFORM set_config('rematch_test.draft_id', v_draft::text, true);
 PERFORM set_config('rematch_test.transcript_id', v_tx::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_matrix,c.institution_id,c.id,'Grade Recasamento Teste','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());
 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version)
  VALUES (v_draft,c.institution_id,c.id,'Grade Recasamento Rascunho','Teste','Presencial','2026/1','draft',1);

 -- Fono: código duplicado em períodos diferentes (FONO17 3º e 5º períodos)
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000017',v_matrix,'FONO17','Fonoaudiologia no 1º Ciclo de Vida','fonoaudiologia no 1 ciclo de vida',3,68,1),
  ('a0000000-0000-0000-0000-000000000018',v_matrix,'FONO17','Práticas de Extensão na Saúde','praticas de extensao na saude',5,68,2),
 -- Farmácia: código duplicado no MESMO período, nomes e CH diferentes
  ('a0000000-0000-0000-0000-000000000012',v_matrix,'E12','Bioquímica','bioquimica',2,34,3),
  ('a0000000-0000-0000-0000-000000000013',v_matrix,'E12','Bioquímica Aplicada','bioquimica aplicada',2,68,4),
 -- Ambíguo de verdade: mesmo código, período, nome e CH
  ('a0000000-0000-0000-0000-000000000021',v_matrix,'AMB1','Estágio Supervisionado','estagio supervisionado',9,100,5),
  ('a0000000-0000-0000-0000-000000000022',v_matrix,'AMB1','Estágio Supervisionado','estagio supervisionado',9,100,6),
  ('a0000000-0000-0000-0000-000000000031',v_matrix,'UNI1','Metodologia Científica','metodologia cientifica',1,34,7);

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester)
  VALUES (v_tx,c.institution_id,c.id,v_matrix,1,'Aluno Teste Recasamento','90000001','2024/1');

 -- name_norm gravado como o import_confirm grava (SEM translate de acentos)
 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,situation,raw_line,match_status,component_id,match_rule) VALUES
  ('b0000000-0000-0000-0000-000000000001',v_tx,5,'2025/1','FONO17','Práticas de Extensão na Saúde','pr ticas de extens o na sa de',68,'AD','linha','pendencia',NULL,'divergente'), -- code_period
  ('b0000000-0000-0000-0000-000000000002',v_tx,9,'2025/1','FONO17','Práticas de Extensão na Saúde','pr ticas de extens o na sa de',68,'AD','linha','pendencia',NULL,'divergente'), -- code_name
  ('b0000000-0000-0000-0000-000000000003',v_tx,2,'2025/1','E12','Bioquímica Aplicada','bioqu mica aplicada',68,'AD','linha','pendencia',NULL,'divergente'),                    -- code_name
  ('b0000000-0000-0000-0000-000000000004',v_tx,9,'2025/1','AMB1','Estágio Supervisionado','est gio supervisionado',100,'AD','linha','pendencia',NULL,'divergente'),               -- ambíguo: fica
  ('b0000000-0000-0000-0000-000000000005',v_tx,1,'2025/1','UNI1','Metodologia Científica','metodologia cient fica',34,'AD','linha','pendencia',NULL,'divergente'),                -- codigo_exato
  ('b0000000-0000-0000-0000-000000000006',v_tx,4,'2025/1','SEM1','Disciplina Externa','disciplina externa',60,'AD','linha','pendencia',NULL,'divergente'),                       -- sem candidato: fica
  ('b0000000-0000-0000-0000-000000000007',v_tx,1,'2025/1','UNI1','Metodologia Científica','metodologia cient fica',34,'AD','linha','automatico','a0000000-0000-0000-0000-000000000031','codigo_exato'), -- já casada: intocada
  ('b0000000-0000-0000-0000-000000000008',v_tx,1,'2025/1','UNI1','Metodologia Científica','metodologia cient fica',40,'AD','linha','pendencia',NULL,'divergente');                -- codigo_exato + proposta CH
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('rematch_test.institution_id')::uuid;
 v_matrix uuid := current_setting('rematch_test.matrix_id')::uuid;
 v_draft uuid := current_setting('rematch_test.draft_id')::uuid;
 r jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Prévia: contagens por regra; repetir a prévia prova o dry-run
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 7 OR (r->>'resolvable')::int <> 5 OR (r->>'stillPending')::int <> 2
    OR (r->'byRule'->>'codigo_exato')::int <> 2 OR (r->'byRule'->>'code_period')::int <> 1
    OR (r->'byRule'->>'code_name')::int <> 2 THEN
  RAISE EXCEPTION 'Prévia do recasamento divergiu: %', r; END IF;
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 7 OR (r->>'resolvable')::int <> 5 THEN
  RAISE EXCEPTION 'A prévia escreveu algo (dry-run violado): %', r; END IF;

 -- Aplicação
 r := public.vertice_student_transcripts(v_inst,'rematch_apply',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'matched')::int <> 5 OR (r->>'proposals')::int <> 1 OR (r->>'stillPending')::int <> 2 THEN
  RAISE EXCEPTION 'Aplicação do recasamento divergiu: %', r; END IF;

 -- Reversão pelo revert_match existente devolve à pendência
 PERFORM public.vertice_student_transcripts(v_inst,'revert_match',
  jsonb_build_object('entryId','b0000000-0000-0000-0000-000000000001','justification','reversão de teste do recasamento'));
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 3 OR (r->>'resolvable')::int <> 1 THEN
  RAISE EXCEPTION 'Prévia pós-reversão divergiu: %', r; END IF;

 -- Matriz em rascunho e matriz inexistente são recusadas
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_draft));
  RAISE EXCEPTION 'Recasamento aceitou matriz em rascunho';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',gen_random_uuid()));
  RAISE EXCEPTION 'Recasamento aceitou matriz inexistente';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;

-- --------------------------------- asserts diretos nas tabelas (administrador)
RESET ROLE;
DO $$
DECLARE v_matrix uuid := current_setting('rematch_test.matrix_id')::uuid;
 v_tx uuid := current_setting('rematch_test.transcript_id')::uuid;
 s record;
BEGIN
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000001';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'Reversão do recasamento falhou: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000002';
 IF s.match_status<>'automatico' OR s.match_rule<>'code_name'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000018' THEN RAISE EXCEPTION 'code_name (período não casa) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000003';
 IF s.match_status<>'automatico' OR s.match_rule<>'code_name'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000013' THEN RAISE EXCEPTION 'code_name (Farmácia E12) errado: %', s; END IF;
 SELECT match_status, component_id INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000004';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'Ambíguo deveria seguir pendência: %', s; END IF;
 SELECT match_status, component_id INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000006';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'Sem candidato deveria seguir pendência: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000007';
 IF s.match_status<>'automatico' OR s.match_rule<>'codigo_exato'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000031' THEN RAISE EXCEPTION 'Disciplina já casada foi tocada: %', s; END IF;

 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL) <> 5 THEN
  RAISE EXCEPTION 'Auditoria por disciplina do recasamento incompleta'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NULL) <> 1 THEN
  RAISE EXCEPTION 'Auditoria-resumo do recasamento ausente'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_matrix_enrichment_proposals
      WHERE matrix_id=v_matrix AND field='hours' AND proposed_value='40') <> 1 THEN
  RAISE EXCEPTION 'Proposta de enriquecimento de CH do recasamento ausente'; END IF;
END $$;

ROLLBACK;
