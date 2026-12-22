-- Recuperação de leitura de histórico já importado — migração 20261221230000
-- (ações refresh_preview/refresh_apply da RPC vertice_student_transcripts).
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
--
-- Cenário (modelado no caso real da Farmácia, matrícula 01200002, em que a
-- leitura antiga gravou 32 disciplinas e a corrigida lê 40): um histórico
-- com 5 disciplinas gravadas — uma com código de dígito migrado (E1, que a
-- leitura nova traz como E11), uma VALIDADA e uma REJEITADA por decisão
-- humana, uma pendência sem candidato e uma que a leitura nova não traz
-- (missing). A leitura nova tem 6: as 4 pareadas + 2 recuperadas do código
-- fatiado (FARM07, FAR010).
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; v_matrix uuid := gen_random_uuid();
 v_tx uuid := gen_random_uuid();
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 PERFORM set_config('refresh_test.course_id', c.id::text, true);
 PERFORM set_config('refresh_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('refresh_test.matrix_id', v_matrix::text, true);
 PERFORM set_config('refresh_test.transcript_id', v_tx::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_matrix,c.institution_id,c.id,'Grade Recuperação Teste','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());

 -- name_norm dos componentes como o cliente grava (normalizeName: sem acento, minúsculo)
 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000101',v_matrix,'E11','Biossegurança Aplicada a Saúde','biosseguranca aplicada a saude',1,34,1),
  ('a0000000-0000-0000-0000-000000000107',v_matrix,'FARM07','Química Analítica e Físico Química','quimica analitica e fisico quimica',3,68,2),
  ('a0000000-0000-0000-0000-000000000110',v_matrix,'FAR010','Comunicação e Expressão EAD','comunicacao e expressao ead',1,34,3),
  ('a0000000-0000-0000-0000-000000000131',v_matrix,'UNI1','Metodologia Científica','metodologia cientifica',1,34,4);

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester,source_filename,source_sha256)
  VALUES (v_tx,c.institution_id,c.id,v_matrix,1,'Aluno Teste Recuperação','90000077','2023/2',
          'hist-90000077.pdf', repeat('a',64));

 -- name_norm gravado como o import_confirm grava (SEM translate de acentos)
 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,grade,absences,situation,raw_line,match_status,component_id,match_rule,evidence,decided_by,decided_at,justification) VALUES
  ('b0000000-0000-0000-0000-000000000001',v_tx,1,'2023/2','E1','BIOSSEGURANÇAAPLICADAASAÚDE (EAD)','biosseguran aaplicadaasa de ead',34,8.0,2,'AD','1º E1 BIOSSEGURANÇA linha','automatico','a0000000-0000-0000-0000-000000000101','nome_ch','Nome exato e mesma CH, candidato único.',NULL,NULL,NULL),
  ('b0000000-0000-0000-0000-000000000002',v_tx,1,'2023/2','UNI1','METODOLOGIA CIENTÍFICA','metodologia cient fica',34,9.0,0,'AD','linha uni1','validado','a0000000-0000-0000-0000-000000000131','divergente','Validação humana.',(SELECT user_id FROM public.vertice_admins LIMIT 1),now(),'conferido no documento oficial do aluno'),
  ('b0000000-0000-0000-0000-000000000003',v_tx,2,'2024/1','XX99','DISCIPLINA EXTERNA','disciplina externa',60,NULL,NULL,'EQ','linha xx99','rejeitado',NULL,'divergente','Rejeição humana.',(SELECT user_id FROM public.vertice_admins LIMIT 1),now(),'sem equivalência na matriz vigente do curso'),
  ('b0000000-0000-0000-0000-000000000004',v_tx,4,'2025/1','F141','FARMACOLOGIA I','farmacologia i',68,7.0,1,'AD','linha f141','pendencia',NULL,'divergente','Sem candidato único por código nem por nome+CH: validação humana necessária.',NULL,NULL,NULL),
  ('b0000000-0000-0000-0000-000000000005',v_tx,5,'2025/2','OLD1','DISCIPLINA EXTINTA','disciplina extinta',30,6.0,0,'AD','linha old1','pendencia',NULL,'divergente','Sem candidato único por código nem por nome+CH: validação humana necessária.',NULL,NULL,NULL);
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('refresh_test.institution_id')::uuid;
 v_tx uuid := current_setting('refresh_test.transcript_id')::uuid;
 v_payload jsonb; r jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Leitura nova do mesmo PDF (parser corrigido): 6 disciplinas.
 v_payload := jsonb_build_object(
  'transcriptId', v_tx, 'enrollment', '90000077',
  'sourceFilename', 'hist-90000077.pdf', 'sourceSha256', repeat('b',64),
  'entries', jsonb_build_array(
   jsonb_build_object('period',1,'semester','2023/2','code','E11','name','BIOSSEGURANÇAAPLICADAASAÚDE (EAD)','hours',34,'grade',8.0,'absences',2,'situation','AD','rawLine','1º E1 BIOSSEGURANÇA linha'),
   jsonb_build_object('period',1,'semester','2023/2','code','UNI1','name','METODOLOGIA CIENTÍFICA','hours',34,'grade',9.0,'absences',0,'situation','AD','rawLine','linha uni1'),
   jsonb_build_object('period',2,'semester','2024/1','code','XX99','name','DISCIPLINA EXTERNA','hours',60,'grade',NULL,'absences',NULL,'situation','EQ','rawLine','linha xx99'),
   jsonb_build_object('period',4,'semester','2025/1','code','F141','name','FARMACOLOGIA I','hours',68,'grade',7.0,'absences',1,'situation','AD','rawLine','linha f141'),
   jsonb_build_object('period',3,'semester','2024/2','code','FARM07','name','QUÍMICAANALÍTICAE FÍSICO QUÍMICA','hours',68,'grade',7.0,'absences',0,'situation','AD','rawLine','3º F ARM07 QUÍMICA linha'),
   jsonb_build_object('period',1,'semester','2023/2','code','FAR010','name','COMUNICAÇÃO E EXPRESSÃO EAD','hours',34,'grade',7.2,'absences',0,'situation','AD','rawLine','1º F AR010 COMUNICAÇÃO linha')
  ));

 -- Guarda: matrícula divergente é recusada
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'refresh_preview',
   jsonb_build_object('transcriptId',v_tx,'enrollment','99999999','entries',v_payload->'entries'));
  RAISE EXCEPTION 'Recuperação aceitou matrícula divergente';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;

 -- Prévia: contadores exatos; repetir a prévia prova o dry-run
 r := public.vertice_student_transcripts(v_inst,'refresh_preview',v_payload);
 IF (r->>'existing')::int <> 5 OR (r->>'read')::int <> 6 OR (r->>'kept')::int <> 2
    OR (r->>'preservedHuman')::int <> 2 OR (r->>'added')::int <> 2
    OR (r->>'addedAutomatic')::int <> 2 OR (r->>'addedPending')::int <> 0
    OR (r->>'codeCorrections')::int <> 1 OR (r->>'missing')::int <> 1 THEN
  RAISE EXCEPTION 'Prévia da recuperação divergiu: %', r; END IF;
 IF jsonb_array_length(r->'samples'->'added') <> 2
    OR (r->'samples'->'corrected'->0->>'fromCode') <> 'E1'
    OR (r->'samples'->'corrected'->0->>'toCode') <> 'E11'
    OR (r->'samples'->'missing'->0->>'code') <> 'OLD1' THEN
  RAISE EXCEPTION 'Amostras da prévia divergiram: %', r->'samples'; END IF;
 r := public.vertice_student_transcripts(v_inst,'refresh_preview',v_payload);
 IF (r->>'existing')::int <> 5 OR (r->>'added')::int <> 2 THEN
  RAISE EXCEPTION 'A prévia escreveu algo (dry-run violado): %', r; END IF;

 -- Aplicação
 r := public.vertice_student_transcripts(v_inst,'refresh_apply',v_payload);
 IF (r->>'existing')::int <> 5 OR (r->>'read')::int <> 6 OR (r->>'kept')::int <> 2
    OR (r->>'updated')::int <> 1 OR (r->>'codeCorrections')::int <> 1
    OR (r->>'preservedHuman')::int <> 2 OR (r->>'added')::int <> 2
    OR (r->>'addedAutomatic')::int <> 2 OR (r->>'addedPending')::int <> 0
    OR (r->>'missing')::int <> 1 THEN
  RAISE EXCEPTION 'Aplicação da recuperação divergiu: %', r; END IF;

 -- Segunda aplicação é idempotente nos contadores de recuperação:
 -- nada novo entra, nada é corrigido de novo (missing segue 1: a OLD1
 -- continua gravada, por desenho — nunca é apagada).
 r := public.vertice_student_transcripts(v_inst,'refresh_apply',v_payload);
 IF (r->>'added')::int <> 0 OR (r->>'codeCorrections')::int <> 0 OR (r->>'updated')::int <> 0
    OR (r->>'preservedHuman')::int <> 2 OR (r->>'missing')::int <> 1 THEN
  RAISE EXCEPTION 'Segunda aplicação não foi idempotente: %', r; END IF;
END $$;

-- --------------------------------- asserts diretos nas tabelas (administrador)
RESET ROLE;
DO $$
DECLARE v_tx uuid := current_setting('refresh_test.transcript_id')::uuid;
 n int; e record;
BEGIN
 SELECT count(*) INTO n FROM vertice_private.vertice_student_transcript_entries WHERE transcript_id=v_tx;
 IF n <> 7 THEN RAISE EXCEPTION 'Total de disciplinas após a recuperação: % (esperado 7)', n; END IF;

 -- E1 → E11 na MESMA linha (id preservado), casamento refeito por código exato
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000001';
 IF e.code <> 'E11' OR e.match_status <> 'automatico' OR e.match_rule <> 'codigo_exato'
    OR e.component_id <> 'a0000000-0000-0000-0000-000000000101' THEN
  RAISE EXCEPTION 'Linha do E1 não foi atualizada no lugar: % % %', e.code, e.match_status, e.match_rule; END IF;

 -- Decisões humanas intactas (status, autor e justificativa)
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000002';
 IF e.match_status <> 'validado' OR e.decided_by IS NULL
    OR e.justification <> 'conferido no documento oficial do aluno' THEN
  RAISE EXCEPTION 'Validação humana foi tocada: %', e.match_status; END IF;
 SELECT * INTO e FROM vertice_private.vertice_student_transcript_entries
  WHERE id='b0000000-0000-0000-0000-000000000003';
 IF e.match_status <> 'rejeitado' OR e.justification <> 'sem equivalência na matriz vigente do curso' THEN
  RAISE EXCEPTION 'Rejeição humana foi tocada: %', e.match_status; END IF;

 -- Missing NÃO é apagada
 IF NOT EXISTS(SELECT 1 FROM vertice_private.vertice_student_transcript_entries
   WHERE id='b0000000-0000-0000-0000-000000000005' AND code='OLD1') THEN
  RAISE EXCEPTION 'Disciplina não reencontrada (OLD1) foi apagada'; END IF;

 -- Recuperadas entraram casadas neste histórico
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_entries
      WHERE transcript_id=v_tx AND code IN ('FARM07','FAR010')
        AND match_status='automatico' AND component_id IS NOT NULL) <> 2 THEN
  RAISE EXCEPTION 'Disciplinas recuperadas não entraram casadas'; END IF;

 -- Auditoria: resumos 'refresh' das duas aplicações + 'refresh' da linha corrigida
 IF (SELECT count(*) FROM vertice_private.vertice_student_transcript_audit
      WHERE transcript_id=v_tx AND action='refresh'
        AND (details->>'summary')::boolean IS TRUE) <> 2 THEN
  RAISE EXCEPTION 'Auditoria-resumo da recuperação ausente'; END IF;
 IF NOT EXISTS(SELECT 1 FROM vertice_private.vertice_student_transcript_audit
   WHERE transcript_id=v_tx AND action='refresh'
     AND entry_id='b0000000-0000-0000-0000-000000000001'
     AND details->>'fromCode'='E1' AND details->>'toCode'='E11') THEN
  RAISE EXCEPTION 'Auditoria da correção E1 → E11 ausente'; END IF;

 -- Metadado do histórico aponta para a nova leitura
 IF (SELECT source_sha256 FROM vertice_private.vertice_student_transcripts WHERE id=v_tx) <> repeat('b',64) THEN
  RAISE EXCEPTION 'SHA-256 do histórico não foi atualizado para a nova leitura'; END IF;
END $$;

ROLLBACK;
