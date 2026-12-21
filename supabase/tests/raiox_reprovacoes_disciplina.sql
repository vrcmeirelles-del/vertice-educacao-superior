-- Raio-X do Curso — reprovações por disciplina (students, approved e
-- failureRate na lista 'disciplines' do course_summary, sem o corte de
-- 80) — migração 20261221090000.
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); a chamada
-- à RPC roda como Master (vertice_admins, aal2), como nos demais testes.
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; v_matrix uuid := gen_random_uuid(); v_tx1 uuid := gen_random_uuid();
 v_tx2 uuid := gen_random_uuid(); v_tx3 uuid := gen_random_uuid(); i int;
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 PERFORM set_config('raiox_disc_test.course_id', c.id::text, true);
 PERFORM set_config('raiox_disc_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('raiox_disc_test.matrix_id', v_matrix::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_matrix,c.institution_id,c.id,'Grade Raio-X Disciplinas Teste','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());

 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000201',v_matrix,'RX01','Cálculo I','calculo i',1,68,1),
  ('a0000000-0000-0000-0000-000000000202',v_matrix,'RX02','Física I','fisica i',1,68,2),
  ('a0000000-0000-0000-0000-000000000203',v_matrix,'RX03','Química Geral','quimica geral',2,34,3);

 -- 85 componentes de enchimento, cada um com 1 registro aprovado: a lista
 -- completa passa de 80 e prova que o corte antigo não existe mais.
 FOR i IN 1..85 LOOP
  INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order)
   VALUES (('a0000000-0000-0000-0000-' || lpad(i::text,12,'0'))::uuid, v_matrix,
           'RXF' || i, 'Enchimento ' || i, 'enchimento ' || i, 3, 34, 100 + i);
 END LOOP;

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester) VALUES
  (v_tx1,c.institution_id,c.id,v_matrix,1,'Aluno Teste Raio-X Um','90000101','2024/1'),
  (v_tx2,c.institution_id,c.id,v_matrix,1,'Aluno Teste Raio-X Dois','90000102','2024/1'),
  (v_tx3,c.institution_id,c.id,v_matrix,1,'Aluno Teste Raio-X Três','90000103','2024/1');
 PERFORM set_config('raiox_disc_test.tx1', v_tx1::text, true);

 -- RX01 (Cálculo I): 5 registros, 3 alunos distintos — tx1 aprovado (AD)
 -- e reprovado por falta (RF) numa segunda cursada; tx2 RN e AC; tx3 CU
 -- (em curso: nem aprovado nem reprovação). approved=2, rf=1, rn=1,
 -- failureRate=40.0, média=(8+3)/2=5.5.
 -- RX02 (Física I): 3 registros, 3 alunos — 2 RF e 1 AD. approved=1,
 -- rf=2, rn=0, failureRate=66.7.
 -- RX03: 1 registro AD — sem reprovação, precisa aparecer na lista.
 -- 1 registro RF em PENDÊNCIA (component_id nulo): fora da lista de
 -- disciplinas, mas dentro do failuresRf do curso.
 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,grade,situation,raw_line,match_status,component_id,match_rule) VALUES
  ('b0000000-0000-0000-0000-000000000201',v_tx1,1,'2024/1','RX01','Cálculo I','calculo i',68,8.0,'AD','linha','automatico','a0000000-0000-0000-0000-000000000201','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000202',v_tx1,1,'2024/2','RX01','Cálculo I','calculo i',68,NULL,'RF','linha','automatico','a0000000-0000-0000-0000-000000000201','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000203',v_tx2,1,'2024/1','RX01','Cálculo I','calculo i',68,3.0,'RN','linha','automatico','a0000000-0000-0000-0000-000000000201','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000204',v_tx2,1,'2024/1','RX01','Cálculo I','calculo i',68,NULL,'AC','linha','validado','a0000000-0000-0000-0000-000000000201','nome_ch'),
  ('b0000000-0000-0000-0000-000000000205',v_tx3,1,'2026/2','RX01','Cálculo I','calculo i',68,NULL,'CU','linha','automatico','a0000000-0000-0000-0000-000000000201','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000206',v_tx1,1,'2024/1','RX02','Física I','fisica i',68,NULL,'RF','linha','automatico','a0000000-0000-0000-0000-000000000202','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000207',v_tx2,1,'2024/1','RX02','Física I','fisica i',68,NULL,'RF','linha','automatico','a0000000-0000-0000-0000-000000000202','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000208',v_tx3,1,'2024/1','RX02','Física I','fisica i',68,9.0,'AD','linha','automatico','a0000000-0000-0000-0000-000000000202','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000209',v_tx1,2,'2024/2','RX03','Química Geral','quimica geral',34,7.0,'AD','linha','automatico','a0000000-0000-0000-0000-000000000203','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000210',v_tx1,1,'2024/1','XX99','Disciplina Sem Casamento','disciplina sem casamento',68,NULL,'RF','linha','pendencia',NULL,'divergente');

 FOR i IN 1..85 LOOP
  INSERT INTO vertice_private.vertice_student_transcript_entries
   (id,transcript_id,period,semester,code,name,name_norm,hours,grade,situation,raw_line,match_status,component_id,match_rule)
   VALUES (('b0000000-0000-0000-0000-' || lpad(i::text,12,'0'))::uuid, v_tx1, 3, '2025/1',
           'RXF' || i, 'Enchimento ' || i, 'enchimento ' || i, 34, 7.0, 'AD', 'linha', 'automatico',
           ('a0000000-0000-0000-0000-' || lpad(i::text,12,'0'))::uuid, 'codigo_exato');
 END LOOP;
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('raiox_disc_test.institution_id')::uuid;
 v_course uuid := current_setting('raiox_disc_test.course_id')::uuid;
 r jsonb; d jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 r := public.vertice_student_transcripts(v_inst,'course_summary',jsonb_build_object('courseId',v_course));

 -- A lista volta COMPLETA: 3 componentes nomeados + 85 de enchimento.
 IF jsonb_array_length(r->'disciplines') <> 88 THEN
  RAISE EXCEPTION 'Lista de disciplinas deveria ter 88 itens (sem corte de 80): %', jsonb_array_length(r->'disciplines'); END IF;

 -- Ordem: reprovações desc, registros desc — RX01 (2 reprovações, 5
 -- registros) antes de RX02 (2 reprovações, 3 registros).
 IF (r->'disciplines'->0->>'code') <> 'RX01' OR (r->'disciplines'->1->>'code') <> 'RX02' THEN
  RAISE EXCEPTION 'Ordem das disciplinas divergiu: % / %', r->'disciplines'->0->>'code', r->'disciplines'->1->>'code'; END IF;

 SELECT x INTO d FROM jsonb_array_elements(r->'disciplines') x WHERE x->>'code'='RX01';
 IF (d->>'students')::int <> 3 OR (d->>'entries')::int <> 5 OR (d->>'approved')::int <> 2
    OR (d->>'rf')::int <> 1 OR (d->>'rn')::int <> 1
    OR (d->>'failureRate')::numeric <> 40.0 OR (d->>'avgGrade')::numeric <> 5.5 THEN
  RAISE EXCEPTION 'RX01 divergiu: %', d; END IF;

 SELECT x INTO d FROM jsonb_array_elements(r->'disciplines') x WHERE x->>'code'='RX02';
 IF (d->>'students')::int <> 3 OR (d->>'entries')::int <> 3 OR (d->>'approved')::int <> 1
    OR (d->>'rf')::int <> 2 OR (d->>'rn')::int <> 0
    OR (d->>'failureRate')::numeric <> 66.7 OR (d->>'avgGrade')::numeric <> 9.0 THEN
  RAISE EXCEPTION 'RX02 divergiu: %', d; END IF;

 -- Sem reprovação também aparece, com taxa 0.
 SELECT x INTO d FROM jsonb_array_elements(r->'disciplines') x WHERE x->>'code'='RX03';
 IF d IS NULL OR (d->>'approved')::int <> 1 OR (d->>'failureRate')::numeric <> 0 THEN
  RAISE EXCEPTION 'RX03 (sem reprovação) divergiu: %', d; END IF;

 -- O registro em pendência (component_id nulo) NÃO entra em nenhuma
 -- disciplina: a soma de RF da lista é 3, mas o curso tem 4 RF no total.
 IF (SELECT sum((x->>'rf')::int) FROM jsonb_array_elements(r->'disciplines') x) <> 3
    OR (r->>'failuresRf')::int <> 4 THEN
  RAISE EXCEPTION 'Pendência vazou para a lista de disciplinas: lista=% curso=%',
   (SELECT sum((x->>'rf')::int) FROM jsonb_array_elements(r->'disciplines') x), r->>'failuresRf'; END IF;
END $$;

ROLLBACK;
