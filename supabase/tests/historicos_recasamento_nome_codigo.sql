-- Recasamento de pendências, regra name_cross_code (PR B) — migração 20261220233000.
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
 PERFORM set_config('rematch_nome_test.course_id', c.id::text, true);
 PERFORM set_config('rematch_nome_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('rematch_nome_test.matrix_id', v_matrix::text, true);
 PERFORM set_config('rematch_nome_test.draft_id', v_draft::text, true);
 PERFORM set_config('rematch_nome_test.transcript_id', v_tx::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_matrix,c.institution_id,c.id,'Grade Recasamento Nome Teste','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());
 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version)
  VALUES (v_draft,c.institution_id,c.id,'Grade Recasamento Nome Rascunho','Teste','Presencial','2026/1','draft',1);

 -- Matriz na codificação NOVA (padrão Fonoaudiologia): os históricos
 -- antigos usam FONO01/N07/FONO06 para as mesmas disciplinas.
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000031',v_matrix,'F07','Anatomia Humana','anatomia humana',1,102,1),
  ('a0000000-0000-0000-0000-000000000032',v_matrix,'A102','Metodologia Científica','metodologia cientifica',1,34,2),
 -- Nome repetido em períodos diferentes (mesma CH)
  ('a0000000-0000-0000-0000-000000000033',v_matrix,'EAD01','Comunicação e Expressão','comunicacao e expressao',2,34,3),
  ('a0000000-0000-0000-0000-000000000034',v_matrix,'EAD02','Comunicação e Expressão','comunicacao e expressao',4,34,4),
 -- Nome repetido no MESMO período (mesma CH): ambíguo para a regra nova
  ('a0000000-0000-0000-0000-000000000035',v_matrix,'AMB01','Estágio Supervisionado','estagio supervisionado',9,100,5),
  ('a0000000-0000-0000-0000-000000000036',v_matrix,'AMB02','Estágio Supervisionado','estagio supervisionado',9,100,6),
 -- Regressão do PR A: código duplicado desambiguado pelo período
  ('a0000000-0000-0000-0000-000000000037',v_matrix,'FONO17','Fonoaudiologia no 1º Ciclo de Vida','fonoaudiologia no 1 ciclo de vida',3,68,7),
  ('a0000000-0000-0000-0000-000000000038',v_matrix,'FONO17','Práticas de Extensão na Saúde','praticas de extensao na saude',5,68,8);

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester)
  VALUES (v_tx,c.institution_id,c.id,v_matrix,1,'Aluno Teste Recasamento Nome','90000002','2024/1');

 -- name_norm gravado como o import_confirm grava (SEM translate de acentos)
 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,situation,raw_line,match_status,component_id,match_rule) VALUES
  ('b0000000-0000-0000-0000-000000000001',v_tx,1,'2025/1','FONO01','Anatomia Humana','anatomia humana',102,'AD','linha','pendencia',NULL,'divergente'),              -- name_cross_code → F07
  ('b0000000-0000-0000-0000-000000000002',v_tx,1,'2025/1','FONO06','Metodologia Científica','metodologia cient fica',34,'AD','linha','pendencia',NULL,'divergente'),  -- name_cross_code → A102 (acento)
  ('b0000000-0000-0000-0000-000000000003',v_tx,1,'2025/1','XX01','Anatomia Humana','anatomia humana',68,'AD','linha','pendencia',NULL,'divergente'),                  -- CH divergente: fica
  ('b0000000-0000-0000-0000-000000000004',v_tx,4,'2025/1','ZZ01','Comunicação e Expressão','comunica o e express o',34,'AD','linha','pendencia',NULL,'divergente'),   -- name_cross_code → EAD02 (período)
  ('b0000000-0000-0000-0000-000000000005',v_tx,9,'2025/1','ZZ02','Estágio Supervisionado','est gio supervisionado',100,'AD','linha','pendencia',NULL,'divergente'),   -- nome repetido no mesmo período: fica
  ('b0000000-0000-0000-0000-000000000006',v_tx,1,'2025/1','FONO17','Anatomia Humana','anatomia humana',102,'AD','linha','pendencia',NULL,'divergente'),               -- código EXISTE na matriz: regra nova não toca; fica
  ('b0000000-0000-0000-0000-000000000007',v_tx,5,'2025/1','FONO17','Práticas de Extensão na Saúde','pr ticas de extens o na sa de',68,'AD','linha','pendencia',NULL,'divergente'), -- code_period (regressão PR A)
  ('b0000000-0000-0000-0000-000000000008',v_tx,7,'2025/1','ZZ03','Comunicação e Expressão','comunica o e express o',34,'AD','linha','pendencia',NULL,'divergente'),   -- período divergente: fica
  ('b0000000-0000-0000-0000-000000000009',v_tx,1,'2025/1','ZZ04','Anatomia Humana','anatomia humana',102,'AD','linha','pendencia',NULL,'divergente');                 -- name_cross_code → F07 (2ª disciplina no mesmo componente)
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('rematch_nome_test.institution_id')::uuid;
 v_matrix uuid := current_setting('rematch_nome_test.matrix_id')::uuid;
 v_draft uuid := current_setting('rematch_nome_test.draft_id')::uuid;
 r jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Prévia: contagens por regra, com a nova separada; repetir prova o dry-run
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 9 OR (r->>'resolvable')::int <> 5 OR (r->>'stillPending')::int <> 4
    OR (r->'byRule'->>'codigo_exato')::int <> 0 OR (r->'byRule'->>'code_period')::int <> 1
    OR (r->'byRule'->>'code_name')::int <> 0 OR (r->'byRule'->>'name_cross_code')::int <> 4 THEN
  RAISE EXCEPTION 'Prévia do recasamento (PR B) divergiu: %', r; END IF;
 -- Amostra da regra nova mostra os códigos divergentes lado a lado
 IF (r->'samples'->'name_cross_code')::text NOT LIKE '%FONO01%'
    OR (r->'samples'->'name_cross_code')::text NOT LIKE '%F07%' THEN
  RAISE EXCEPTION 'Amostra de name_cross_code sem os dois códigos: %', r->'samples'; END IF;
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 9 OR (r->>'resolvable')::int <> 5 THEN
  RAISE EXCEPTION 'A prévia escreveu algo (dry-run violado): %', r; END IF;

 -- Aplicação: 5 casamentos (4 pela regra nova + 1 code_period) e 4
 -- propostas de enriquecimento de CÓDIGO (uma por casamento da regra nova)
 r := public.vertice_student_transcripts(v_inst,'rematch_apply',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'matched')::int <> 5 OR (r->>'proposals')::int <> 4 OR (r->>'stillPending')::int <> 4
    OR (r->'byRule'->>'name_cross_code')::int <> 4 OR (r->'byRule'->>'code_period')::int <> 1 THEN
  RAISE EXCEPTION 'Aplicação do recasamento (PR B) divergiu: %', r; END IF;

 -- Reversão de um casamento da regra nova pelo revert_match existente
 PERFORM public.vertice_student_transcripts(v_inst,'revert_match',
  jsonb_build_object('entryId','b0000000-0000-0000-0000-000000000001','justification','reversão de teste do recasamento nome'));
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 5 OR (r->>'resolvable')::int <> 1
    OR (r->'byRule'->>'name_cross_code')::int <> 1 THEN
  RAISE EXCEPTION 'Prévia pós-reversão (PR B) divergiu: %', r; END IF;

 -- Matriz em rascunho é recusada
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_draft));
  RAISE EXCEPTION 'Recasamento aceitou matriz em rascunho';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;
END $$;

-- --------------------------------- asserts diretos nas tabelas (administrador)
RESET ROLE;
DO $$
DECLARE v_matrix uuid := current_setting('rematch_nome_test.matrix_id')::uuid;
 v_tx uuid := current_setting('rematch_nome_test.transcript_id')::uuid;
 s record;
BEGIN
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000001';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'Reversão do name_cross_code falhou: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000002';
 IF s.match_status<>'automatico' OR s.match_rule<>'name_cross_code'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000032' THEN RAISE EXCEPTION 'name_cross_code com acento (FONO06→A102) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000004';
 IF s.match_status<>'automatico' OR s.match_rule<>'name_cross_code'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000034' THEN RAISE EXCEPTION 'name_cross_code por período (ZZ01→EAD02) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000009';
 IF s.match_status<>'automatico' OR s.match_rule<>'name_cross_code'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000031' THEN RAISE EXCEPTION 'name_cross_code (ZZ04→F07) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000007';
 IF s.match_status<>'automatico' OR s.match_rule<>'code_period'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000038' THEN RAISE EXCEPTION 'Regressão code_period (PR A) falhou: %', s; END IF;
 FOR s IN SELECT id FROM vertice_private.vertice_student_transcript_entries
   WHERE id IN ('b0000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-000000000005',
                'b0000000-0000-0000-0000-000000000006','b0000000-0000-0000-0000-000000000008') LOOP
  IF (SELECT match_status FROM vertice_private.vertice_student_transcript_entries WHERE id=s.id) <> 'pendencia'
     OR (SELECT component_id FROM vertice_private.vertice_student_transcript_entries WHERE id=s.id) IS NOT NULL THEN
   RAISE EXCEPTION 'Disciplina % deveria seguir pendência', s.id; END IF;
 END LOOP;

 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL) <> 5 THEN
  RAISE EXCEPTION 'Auditoria por disciplina do recasamento incompleta'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL
        AND details->>'rule'='name_cross_code') <> 4 THEN
  RAISE EXCEPTION 'Auditoria da regra name_cross_code incompleta'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NULL
        AND (details->'byRule'->>'name_cross_code')::int = 4) <> 1 THEN
  RAISE EXCEPTION 'Auditoria-resumo sem o total da regra name_cross_code'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_matrix_enrichment_proposals
      WHERE matrix_id=v_matrix AND field='code') <> 4 THEN
  RAISE EXCEPTION 'Propostas de enriquecimento de código do recasamento (PR B) divergiram'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_matrix_enrichment_proposals
      WHERE matrix_id=v_matrix AND field='code' AND component_id='a0000000-0000-0000-0000-000000000031'
        AND proposed_value='FONO01') <> 1 THEN
  RAISE EXCEPTION 'Proposta de código FONO01 para o componente F07 ausente'; END IF;
END $$;

ROLLBACK;
