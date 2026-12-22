-- Re-vinculação direta de históricos a outra matriz do mesmo curso —
-- migração 20261222200000 (ações relink_preview/relink_apply da RPC
-- vertice_student_transcripts).
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
--
-- Cenário (modelado no caso real do Direito, 2026-12-22): históricos
-- vinculados à GRADE 01 cujos alunos são da GRADE 02 publicada do mesmo
-- curso. T1 (matrícula 90000088) tem 6 disciplinas: uma pendência que
-- casa por código exato no destino, uma automática remapeável, uma
-- validada remapeável, uma validada SEM correspondente (vira pendência
-- sinalizada), uma rejeitada (não é tocada, mesmo com candidato) e uma
-- pendência sem candidato. T2 (90000089) está na origem, mas a matrícula
-- já tem histórico no destino (T3): conflito — fica fora do lote e
-- recusa o modo individual.
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; c2 record;
 v_origin uuid := gen_random_uuid(); v_dest uuid := gen_random_uuid();
 v_draft uuid := gen_random_uuid(); v_other uuid := gen_random_uuid();
 v_t1 uuid := gen_random_uuid(); v_t2 uuid := gen_random_uuid(); v_t3 uuid := gen_random_uuid();
 v_admin uuid := (SELECT user_id FROM public.vertice_admins LIMIT 1);
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 PERFORM set_config('relink_test.course_id', c.id::text, true);
 PERFORM set_config('relink_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('relink_test.origin_id', v_origin::text, true);
 PERFORM set_config('relink_test.dest_id', v_dest::text, true);
 PERFORM set_config('relink_test.draft_id', v_draft::text, true);
 PERFORM set_config('relink_test.t1', v_t1::text, true);
 PERFORM set_config('relink_test.t2', v_t2::text, true);
 SELECT * INTO c2 FROM public.vertice_courses WHERE id <> c.id LIMIT 1;
 IF FOUND THEN
  PERFORM set_config('relink_test.other_matrix_id', v_other::text, true);
  INSERT INTO vertice_private.vertice_curricular_matrices
   (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
   VALUES (v_other,c2.institution_id,c2.id,'GRADE 01','Teste','Presencial','2026/1','published',1,v_admin,now());
 ELSE
  PERFORM set_config('relink_test.other_matrix_id', '', true);
 END IF;

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at) VALUES
  (v_origin,c.institution_id,c.id,'GRADE 01','Teste','Presencial','2026/1','archived',1,v_admin,now()),
  (v_dest,c.institution_id,c.id,'GRADE 02','Teste','Presencial','2026/1','published',1,v_admin,now()),
  (v_draft,c.institution_id,c.id,'GRADE 03','Teste','Presencial','2026/1','draft',1,v_admin,now());

 -- Componentes da GRADE 02 (destino) — name_norm como o cliente grava
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000201',v_dest,'D01','Direito Constitucional I','direito constitucional i',1,68,1),
  ('a0000000-0000-0000-0000-000000000202',v_dest,'D02','Direito Civil I','direito civil i',1,68,2),
  ('a0000000-0000-0000-0000-000000000203',v_dest,'D03','Filosofia do Direito','filosofia do direito',2,34,3);

 -- Componentes da GRADE 01 (origem) — os casamentos atuais apontam para cá
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000101',v_origin,'DIR01','Direito Constitucional','direito constitucional',1,68,1),
  ('a0000000-0000-0000-0000-000000000102',v_origin,'DIR02','Direito Civil','direito civil',1,68,2),
  ('a0000000-0000-0000-0000-000000000103',v_origin,'DIR03','Filosofia','filosofia',2,34,3);

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester,source_filename,source_sha256) VALUES
  (v_t1,c.institution_id,c.id,v_origin,1,'Aluno Teste Revínculo','90000088','2024/1','hist-90000088.pdf',repeat('a',64)),
  (v_t2,c.institution_id,c.id,v_origin,1,'Aluno Teste Conflito','90000089','2024/1','hist-90000089.pdf',repeat('c',64)),
  (v_t3,c.institution_id,c.id,v_dest,1,'Aluno Teste Conflito','90000089','2024/1','hist-90000089.pdf',repeat('d',64));

 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,grade,absences,situation,raw_line,match_status,component_id,match_rule,evidence,decided_by,decided_at,justification) VALUES
  ('b0000000-0000-0000-0000-000000000001',v_t1,1,'2024/1','D01','DIREITOCONSTITUCIONAL I','direitoconstitucional i',68,8.0,0,'AD','linha d01','pendencia',NULL,'divergente','Sem candidato único por código nem por nome+CH: validação humana necessária.',NULL,NULL,NULL),
  ('b0000000-0000-0000-0000-000000000002',v_t1,1,'2024/1','D02','DIREITOCIVIL I','direitocivil i',68,7.0,1,'AD','linha d02','automatico','a0000000-0000-0000-0000-000000000102','codigo_exato','Código exato na matriz publicada.',NULL,NULL,NULL),
  ('b0000000-0000-0000-0000-000000000003',v_t1,2,'2024/2','D03','FILOSOFIA DO DIREITO','filosofia do direito',34,9.0,0,'AD','linha d03','validado','a0000000-0000-0000-0000-000000000103','divergente','Validação humana.',v_admin,now(),'conferido no documento oficial do aluno'),
  ('b0000000-0000-0000-0000-000000000004',v_t1,7,'2026/1','EXT01','DISCIPLINA EXTINTA','disciplina extinta',30,6.0,0,'AD','linha ext01','validado','a0000000-0000-0000-0000-000000000101','divergente','Validação humana.',v_admin,now(),'equivalência reconhecida pela coordenação'),
  ('b0000000-0000-0000-0000-000000000005',v_t1,1,'2024/1','D01','DIREITOCONSTITUCIONAL I','direitoconstitucional i',68,8.0,0,'AD','linha d01 bis','rejeitado',NULL,'divergente','Rejeição humana.',v_admin,now(),'duplicada no documento do aluno'),
  ('b0000000-0000-0000-0000-000000000006',v_t1,9,'2026/2','ZZ99','DISCIPLINA FANTASMA','disciplina fantasma',99,NULL,NULL,'OU','linha zz99','pendencia',NULL,'divergente','Sem candidato único por código nem por nome+CH: validação humana necessária.',NULL,NULL,NULL),
  ('b0000000-0000-0000-0000-000000000007',v_t2,1,'2024/1','D01','DIREITOCONSTITUCIONAL I','direitoconstitucional i',68,8.0,0,'AD','linha t2','pendencia',NULL,'divergente','Sem candidato único por código nem por nome+CH: validação humana necessária.',NULL,NULL,NULL);
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('relink_test.institution_id')::uuid;
 v_origin uuid := current_setting('relink_test.origin_id')::uuid;
 v_dest uuid := current_setting('relink_test.dest_id')::uuid;
 v_draft uuid := current_setting('relink_test.draft_id')::uuid;
 v_other text := current_setting('relink_test.other_matrix_id');
 v_t1 uuid := current_setting('relink_test.t1')::uuid;
 v_t2 uuid := current_setting('relink_test.t2')::uuid;
 v_batch jsonb := jsonb_build_object('fromMatrixId', v_origin, 'toMatrixId', v_dest);
 r jsonb; d jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Guardas: mesma matriz, destino não publicado e outro curso recusam
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'relink_preview',
   jsonb_build_object('fromMatrixId',v_origin,'toMatrixId',v_origin));
  RAISE EXCEPTION 'Re-vinculação aceitou origem igual ao destino';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'relink_preview',
   jsonb_build_object('fromMatrixId',v_origin,'toMatrixId',v_draft));
  RAISE EXCEPTION 'Re-vinculação aceitou destino em rascunho';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;
 IF v_other <> '' THEN
  BEGIN
   PERFORM public.vertice_student_transcripts(v_inst,'relink_preview',
    jsonb_build_object('fromMatrixId',v_origin,'toMatrixId',v_other::uuid));
   RAISE EXCEPTION 'Re-vinculação aceitou matriz de outro curso';
  EXCEPTION WHEN sqlstate '22023' THEN NULL;
  END;
 END IF;

 -- Prévia do lote: contadores exatos; repetir prova o dry-run
 r := public.vertice_student_transcripts(v_inst,'relink_preview',v_batch);
 IF (r->>'transcripts')::int <> 2 OR (r->>'conflicts')::int <> 1 OR (r->>'relinkable')::int <> 1
    OR (r->>'automaticKept')::int <> 1 OR (r->>'automaticUnmatched')::int <> 0
    OR (r->>'validatedKept')::int <> 1 OR (r->>'validatedUnmatched')::int <> 1
    OR (r->>'rejectedPreserved')::int <> 1
    OR (r->>'pendingBefore')::int <> 2 OR (r->>'pendingResolved')::int <> 1
    OR (r->>'pendingAfter')::int <> 2
    OR (r->'byRule'->>'codigo_exato')::int <> 3
    OR (r->>'coursePendingBefore')::int <> 3 OR (r->>'coursePendingAfter')::int <> 3 THEN
  RAISE EXCEPTION 'Prévia da re-vinculação divergiu: %', r; END IF;
 -- Detalhe por histórico: T1 re-vinculável com a validação sinalizada; T2 em conflito
 SELECT x INTO d FROM jsonb_array_elements(r->'transcriptsDetail') x
  WHERE x->>'enrollment' = '90000088';
 IF (d->>'conflict')::boolean IS TRUE OR (d->>'entries')::int <> 6 OR (d->>'matched')::int <> 3
    OR (d->>'stillPending')::int <> 2 OR (d->>'validatedKept')::int <> 1
    OR (d->>'validatedUnmatched')::int <> 1 OR (d->>'rejectedPreserved')::int <> 1 THEN
  RAISE EXCEPTION 'Detalhe do T1 divergiu: %', d; END IF;
 SELECT x INTO d FROM jsonb_array_elements(r->'transcriptsDetail') x
  WHERE x->>'enrollment' = '90000089';
 IF (d->>'conflict')::boolean IS NOT TRUE OR (d->>'matched')::int <> 0 THEN
  RAISE EXCEPTION 'Detalhe do T2 (conflito) divergiu: %', d; END IF;
 r := public.vertice_student_transcripts(v_inst,'relink_preview',v_batch);
 IF (r->>'transcripts')::int <> 2 OR (r->>'pendingResolved')::int <> 1 THEN
  RAISE EXCEPTION 'A prévia escreveu algo (dry-run violado): %', r; END IF;

 -- Modo individual: prévia do T2 mostra o conflito; aplicar recusa
 r := public.vertice_student_transcripts(v_inst,'relink_preview',
  v_batch || jsonb_build_object('transcriptId', v_t2));
 IF (r->>'transcripts')::int <> 1 OR (r->>'conflicts')::int <> 1 OR (r->>'relinkable')::int <> 0 THEN
  RAISE EXCEPTION 'Prévia individual do T2 divergiu: %', r; END IF;
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'relink_apply',
   v_batch || jsonb_build_object('transcriptId', v_t2));
  RAISE EXCEPTION 'Re-vinculação individual aceitou histórico em conflito';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;

 -- Aplicação do lote
 r := public.vertice_student_transcripts(v_inst,'relink_apply',v_batch);
 IF (r->>'transcriptsRelinked')::int <> 1 OR (r->>'conflictsSkipped')::int <> 1
    OR (r->>'matched')::int <> 1 OR (r->>'automaticKept')::int <> 1
    OR (r->>'validatedKept')::int <> 1 OR (r->>'validatedUnmatched')::int <> 1
    OR (r->>'stillPending')::int <> 2 OR (r->>'coursePendingAfter')::int <> 3 THEN
  RAISE EXCEPTION 'Aplicação da re-vinculação divergiu: %', r; END IF;

 -- Segunda aplicação do lote: nada mais se move (idempotente);
 -- o conflito do T2 continua contado, sem duplicar registro.
 r := public.vertice_student_transcripts(v_inst,'relink_apply',v_batch);
 IF (r->>'transcriptsRelinked')::int <> 0 OR (r->>'conflictsSkipped')::int <> 1 THEN
  RAISE EXCEPTION 'Segunda aplicação do lote não foi idempotente: %', r; END IF;

 -- Modo individual sobre histórico já no destino recusa
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'relink_apply',
   v_batch || jsonb_build_object('transcriptId', v_t1));
  RAISE EXCEPTION 'Re-vinculação individual aceitou histórico já no destino';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;
END $$;

-- --------------------------------- asserts diretos nas tabelas (administrador)
RESET ROLE;
DO $$
DECLARE v_dest uuid := current_setting('relink_test.dest_id')::uuid;
 v_t1 uuid := current_setting('relink_test.t1')::uuid;
 v_t2 uuid := current_setting('relink_test.t2')::uuid;
 e record;
BEGIN
 -- T1 mudou de matriz; T2 ficou na origem (conflito); nenhum registro novo
 IF (SELECT matrix_id FROM vertice_private.vertice_student_transcripts WHERE id=v_t1) <> v_dest THEN
  RAISE EXCEPTION 'T1 não foi re-vinculado ao destino'; END IF;
 IF (SELECT matrix_id FROM vertice_private.vertice_student_transcripts WHERE id=v_t2) = v_dest THEN
  RAISE EXCEPTION 'T2 (conflito) foi movido indevidamente'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_entries WHERE transcript_id=v_t1) <> 6 THEN
  RAISE EXCEPTION 'Disciplinas do T1 foram criadas ou apagadas na re-vinculação'; END IF;

 -- Pendência resolvida virou automática no componente do destino
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000001';
 IF e.match_status <> 'automatico' OR e.component_id <> 'a0000000-0000-0000-0000-000000000201' THEN
  RAISE EXCEPTION 'Pendência D01 não foi resolvida no destino: %', e.match_status; END IF;
 -- Automática remapeada para o componente do destino
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000002';
 IF e.match_status <> 'automatico' OR e.component_id <> 'a0000000-0000-0000-0000-000000000202' THEN
  RAISE EXCEPTION 'Automática D02 não foi remapeada: %', e.match_status; END IF;
 -- Validada remapeada: decisão humana INTACTA (status, autor, justificativa)
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000003';
 IF e.match_status <> 'validado' OR e.component_id <> 'a0000000-0000-0000-0000-000000000203'
    OR e.decided_by IS NULL OR e.justification <> 'conferido no documento oficial do aluno' THEN
  RAISE EXCEPTION 'Validação humana remapeada foi alterada: %', e.match_status; END IF;
 -- Validada sem correspondente: pendência SINALIZADA, decisão anterior na auditoria
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000004';
 IF e.match_status <> 'pendencia' OR e.component_id IS NOT NULL
    OR e.evidence NOT LIKE 'Re-vinculação de matriz:%' THEN
  RAISE EXCEPTION 'Validada sem correspondente não virou pendência sinalizada: %', e.match_status; END IF;
 IF NOT EXISTS(SELECT 1 FROM vertice_private.vertice_student_transcript_audit
   WHERE transcript_id=v_t1 AND action='matrix_relink' AND entry_id=e.id
     AND details->>'kind'='validated_unmatched'
     AND details->>'previousJustification'='equivalência reconhecida pela coordenação') THEN
  RAISE EXCEPTION 'Decisão anterior da validada não foi preservada na auditoria'; END IF;
 -- Rejeitada NÃO foi tocada (mesmo havendo candidato no destino)
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000005';
 IF e.match_status <> 'rejeitado' OR e.component_id IS NOT NULL
    OR e.justification <> 'duplicada no documento do aluno' THEN
  RAISE EXCEPTION 'Rejeição humana foi tocada: %', e.match_status; END IF;
 -- Pendência sem candidato segue pendência (nunca apagada)
 IF NOT EXISTS(SELECT 1 FROM vertice_private.vertice_student_transcript_entries
   WHERE id='b0000000-0000-0000-0000-000000000006' AND match_status='pendencia') THEN
  RAISE EXCEPTION 'Pendência sem candidato sumiu'; END IF;
 -- Auditoria: um resumo 'matrix_relink' do T1 (só a primeira aplicação moveu)
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_t1 AND action='matrix_relink'
        AND (details->>'summary')::boolean IS TRUE) <> 1 THEN
  RAISE EXCEPTION 'Auditoria-resumo da re-vinculação ausente ou duplicada'; END IF;
END $$;

ROLLBACK;
