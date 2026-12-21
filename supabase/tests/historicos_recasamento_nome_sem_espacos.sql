-- Recasamento de pendências, comparação de nome tolerante a espaços
-- (PR C) — migração 20261220236000.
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
 PERFORM set_config('rematch_tol_test.course_id', c.id::text, true);
 PERFORM set_config('rematch_tol_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('rematch_tol_test.matrix_id', v_matrix::text, true);
 PERFORM set_config('rematch_tol_test.draft_id', v_draft::text, true);
 PERFORM set_config('rematch_tol_test.transcript_id', v_tx::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_matrix,c.institution_id,c.id,'Grade Recasamento Tolerante Teste','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());
 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version)
  VALUES (v_draft,c.institution_id,c.id,'Grade Recasamento Tolerante Rascunho','Teste','Presencial','2026/1','draft',1);

 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000041',v_matrix,'F07','Anatomia Humana','anatomia humana',1,102,1),
  ('a0000000-0000-0000-0000-000000000042',v_matrix,'A102','Metodologia Científica','metodologia cientifica',1,34,2),
 -- Nome repetido em períodos diferentes (mesma CH)
  ('a0000000-0000-0000-0000-000000000043',v_matrix,'EAD01','Comunicação e Expressão','comunicacao e expressao',2,34,3),
  ('a0000000-0000-0000-0000-000000000044',v_matrix,'EAD02','Comunicação e Expressão','comunicacao e expressao',4,34,4),
 -- Código duplicado no mesmo período, nomes diferentes (padrão Farmácia)
  ('a0000000-0000-0000-0000-000000000045',v_matrix,'E12','Bioquímica','bioquimica',2,34,5),
  ('a0000000-0000-0000-0000-000000000046',v_matrix,'E12','Bioquímica Aplicada','bioquimica aplicada',2,68,6),
 -- Colisão na forma sem espaços: "Bio Física" × "Biofísica"
  ('a0000000-0000-0000-0000-000000000047',v_matrix,'BF1','Bio Física','bio fisica',2,60,7),
  ('a0000000-0000-0000-0000-000000000048',v_matrix,'BF2','Biofísica','biofisica',2,60,8),
  ('a0000000-0000-0000-0000-000000000049',v_matrix,'DUP1','Bio Física','bio fisica',1,60,9),
  ('a0000000-0000-0000-0000-000000000050',v_matrix,'DUP1','Biofísica','biofisica',3,60,10),
 -- Regressão do PR A: código duplicado desambiguado pelo período
  ('a0000000-0000-0000-0000-000000000051',v_matrix,'FONO17','Fonoaudiologia no 1º Ciclo de Vida','fonoaudiologia no 1 ciclo de vida',3,68,11),
  ('a0000000-0000-0000-0000-000000000052',v_matrix,'FONO17','Práticas de Extensão na Saúde','praticas de extensao na saude',5,68,12);

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester)
  VALUES (v_tx,c.institution_id,c.id,v_matrix,1,'Aluno Teste Recasamento Tolerante','90000003','2024/1');

 -- name_norm gravado como o import_confirm grava (SEM translate de acentos);
 -- o nome (entries.name) traz as palavras FUNDIDAS, como o parser do hisd
 -- extrai do PDF — é essa a corrupção que o PR C contorna na comparação.
 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,situation,raw_line,match_status,component_id,match_rule) VALUES
  ('b0000000-0000-0000-0000-000000000101',v_tx,1,'2025/1','FONO01','ANATOMIAHUMANA','anatomiahumana',102,'AD','linha','pendencia',NULL,'divergente'),                 -- name_cross_code → F07
  ('b0000000-0000-0000-0000-000000000102',v_tx,1,'2025/1','FONO06','METODOLOGIACIENTÍFICA','metodologiacient fica',34,'AD','linha','pendencia',NULL,'divergente'),  -- name_cross_code → A102
  ('b0000000-0000-0000-0000-000000000103',v_tx,2,'2025/1','E12','BIOQUIMICAAPLICADA','bioquimicaaplicada',68,'AD','linha','pendencia',NULL,'divergente'),          -- code_name → E12 Aplicada
  ('b0000000-0000-0000-0000-000000000104',v_tx,2,'2025/1','E12','Bioquímica','bioqu mica',34,'AD','linha','pendencia',NULL,'divergente'),                          -- code_name → E12 Bioquímica
  ('b0000000-0000-0000-0000-000000000105',v_tx,2,'2025/1','XX9','BIOFISICA','biofisica',60,'AD','linha','pendencia',NULL,'divergente'),                              -- colisão sem espaços (BF1×BF2): fica
  ('b0000000-0000-0000-0000-000000000106',v_tx,9,'2025/1','DUP1','Biofísica','biof sica',60,'AD','linha','pendencia',NULL,'divergente'),                            -- colisão no code_name: fica
  ('b0000000-0000-0000-0000-000000000107',v_tx,4,'2025/1','ZZ01','COMUNICAÇÃOEEXPRESSÃO','comunica oeexpress o',34,'AD','linha','pendencia',NULL,'divergente'),     -- name_cross_code → EAD02 (período)
  ('b0000000-0000-0000-0000-000000000108',v_tx,1,'2025/1','FONO01','ANATOMIAHUMANA','anatomiahumana',68,'AD','linha','pendencia',NULL,'divergente'),                -- CH divergente: fica
  ('b0000000-0000-0000-0000-000000000109',v_tx,3,'2025/1','FONO01','ANATOMIAHUMANA','anatomiahumana',102,'AD','linha','pendencia',NULL,'divergente'),               -- período divergente: fica
  ('b0000000-0000-0000-0000-000000000110',v_tx,5,'2025/1','FONO17','Práticas de Extensão na Saúde','pr ticas de extens o na sa de',68,'AD','linha','pendencia',NULL,'divergente'); -- code_period (regressão PR A)
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('rematch_tol_test.institution_id')::uuid;
 v_matrix uuid := current_setting('rematch_tol_test.matrix_id')::uuid;
 v_draft uuid := current_setting('rematch_tol_test.draft_id')::uuid;
 r jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Prévia: 6 resolvíveis (3 cross + 2 code_name + 1 code_period); repetir
 -- prova o dry-run
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 10 OR (r->>'resolvable')::int <> 6 OR (r->>'stillPending')::int <> 4
    OR (r->'byRule'->>'codigo_exato')::int <> 0 OR (r->'byRule'->>'code_period')::int <> 1
    OR (r->'byRule'->>'code_name')::int <> 2 OR (r->'byRule'->>'name_cross_code')::int <> 3 THEN
  RAISE EXCEPTION 'Prévia do recasamento (PR C) divergiu: %', r; END IF;
 -- Amostra da regra cross mostra o nome fundido × nome limpo
 IF (r->'samples'->'name_cross_code')::text NOT LIKE '%ANATOMIAHUMANA%'
    OR (r->'samples'->'name_cross_code')::text NOT LIKE '%F07%' THEN
  RAISE EXCEPTION 'Amostra de name_cross_code sem o par fundido/limpo: %', r->'samples'; END IF;
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 10 OR (r->>'resolvable')::int <> 6 THEN
  RAISE EXCEPTION 'A prévia escreveu algo (dry-run violado): %', r; END IF;

 -- Aplicação: 6 casamentos e 3 propostas de enriquecimento de CÓDIGO
 -- (uma por casamento name_cross_code)
 r := public.vertice_student_transcripts(v_inst,'rematch_apply',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'matched')::int <> 6 OR (r->>'proposals')::int <> 3 OR (r->>'stillPending')::int <> 4
    OR (r->'byRule'->>'name_cross_code')::int <> 3 OR (r->'byRule'->>'code_name')::int <> 2
    OR (r->'byRule'->>'code_period')::int <> 1 THEN
  RAISE EXCEPTION 'Aplicação do recasamento (PR C) divergiu: %', r; END IF;

 -- Reversão de um casamento por nome fundido pelo revert_match existente
 PERFORM public.vertice_student_transcripts(v_inst,'revert_match',
  jsonb_build_object('entryId','b0000000-0000-0000-0000-000000000101','justification','reversão de teste do recasamento tolerante'));
 r := public.vertice_student_transcripts(v_inst,'rematch_preview',jsonb_build_object('matrixId',v_matrix));
 IF (r->>'totalPending')::int <> 5 OR (r->>'resolvable')::int <> 1
    OR (r->'byRule'->>'name_cross_code')::int <> 1 THEN
  RAISE EXCEPTION 'Prévia pós-reversão (PR C) divergiu: %', r; END IF;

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
DECLARE v_matrix uuid := current_setting('rematch_tol_test.matrix_id')::uuid;
 v_tx uuid := current_setting('rematch_tol_test.transcript_id')::uuid;
 s record;
BEGIN
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000101';
 IF s.match_status<>'pendencia' OR s.component_id IS NOT NULL THEN RAISE EXCEPTION 'Reversão do nome fundido falhou: %', s; END IF;
 SELECT match_status, component_id, match_rule, evidence INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000102';
 IF s.match_status<>'automatico' OR s.match_rule<>'name_cross_code'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000042'
    OR s.evidence NOT LIKE '%sem espaços%' THEN RAISE EXCEPTION 'name_cross_code fundido (FONO06→A102) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000103';
 IF s.match_status<>'automatico' OR s.match_rule<>'code_name'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000046' THEN RAISE EXCEPTION 'code_name fundido (E12→Aplicada) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000104';
 IF s.match_status<>'automatico' OR s.match_rule<>'code_name'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000045' THEN RAISE EXCEPTION 'code_name (E12→Bioquímica) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000107';
 IF s.match_status<>'automatico' OR s.match_rule<>'name_cross_code'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000044' THEN RAISE EXCEPTION 'name_cross_code fundido por período (ZZ01→EAD02) errado: %', s; END IF;
 SELECT match_status, component_id, match_rule INTO s FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000110';
 IF s.match_status<>'automatico' OR s.match_rule<>'code_period'
    OR s.component_id<>'a0000000-0000-0000-0000-000000000052' THEN RAISE EXCEPTION 'Regressão code_period (PR A) falhou: %', s; END IF;
 FOR s IN SELECT id FROM vertice_private.vertice_student_transcript_entries
   WHERE id IN ('b0000000-0000-0000-0000-000000000105','b0000000-0000-0000-0000-000000000106',
                'b0000000-0000-0000-0000-000000000108','b0000000-0000-0000-0000-000000000109') LOOP
  IF (SELECT match_status FROM vertice_private.vertice_student_transcript_entries WHERE id=s.id) <> 'pendencia'
     OR (SELECT component_id FROM vertice_private.vertice_student_transcript_entries WHERE id=s.id) IS NOT NULL THEN
   RAISE EXCEPTION 'Disciplina % deveria seguir pendência', s.id; END IF;
 END LOOP;

 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL) <> 6 THEN
  RAISE EXCEPTION 'Auditoria por disciplina do recasamento incompleta'; END IF;
 -- As 5 disciplinas casadas por regra de nome registram nameComparison;
 -- a de code_period, não.
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL
        AND details->>'nameComparison'='sem_espacos') <> 5 THEN
  RAISE EXCEPTION 'Auditoria sem nameComparison=sem_espacos nas regras de nome'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='rematch' AND entry_id IS NOT NULL
        AND details->>'rule'='code_period' AND details ? 'nameComparison') <> 0 THEN
  RAISE EXCEPTION 'Auditoria de code_period não deveria ter nameComparison'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_matrix_enrichment_proposals
      WHERE matrix_id=v_matrix AND field='code') <> 3 THEN
  RAISE EXCEPTION 'Propostas de enriquecimento de código do recasamento (PR C) divergiram'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_matrix_enrichment_proposals
      WHERE matrix_id=v_matrix AND field='code' AND component_id='a0000000-0000-0000-0000-000000000041'
        AND proposed_value='FONO01') <> 1 THEN
  RAISE EXCEPTION 'Proposta de código FONO01 para o componente F07 ausente'; END IF;
END $$;

ROLLBACK;
