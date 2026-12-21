-- Ensalamento — demanda e dimensionamento (Etapa 1): ação de leitura
-- 'course_demand' da RPC vertice_student_transcripts — migração
-- 20261221100000.
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; v_m1 uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid();
 v_m3 uuid := gen_random_uuid(); v_draft uuid := gen_random_uuid();
 v_ta uuid := gen_random_uuid(); v_tb uuid := gen_random_uuid();
 v_tc uuid := gen_random_uuid(); v_td uuid := gen_random_uuid(); v_te uuid := gen_random_uuid();
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 PERFORM set_config('ensal_test.course_id', c.id::text, true);
 PERFORM set_config('ensal_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('ensal_test.m1', v_m1::text, true);
 PERFORM set_config('ensal_test.m2', v_m2::text, true);

 -- Matriz publicada 1 (com históricos), matriz publicada 2 (com 1
 -- histórico), matriz publicada 3 (SEM histórico: fora do cálculo) e
 -- rascunho com histórico (fora: só publicada entra).
 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_m1,c.institution_id,c.id,'Grade Ensalamento 02','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now()),
         (v_m2,c.institution_id,c.id,'Grade Ensalamento 01','Teste','Presencial','2024/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now()),
         (v_m3,c.institution_id,c.id,'Grade Ensalamento Sem Histórico','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());
 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version)
  VALUES (v_draft,c.institution_id,c.id,'Grade Ensalamento Rascunho','Teste','Presencial','2026/1','draft',1);

 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,kind,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000061',v_m1,'D01','Direito Civil I','direito civil i',1,'obrigatoria',60,1),
  ('a0000000-0000-0000-0000-000000000062',v_m1,'D02','Direito Penal I','direito penal i',1,'obrigatoria',60,2),
  ('a0000000-0000-0000-0000-000000000063',v_m1,'D03','Direito Constitucional I','direito constitucional i',2,'obrigatoria',60,3),
  ('a0000000-0000-0000-0000-000000000064',v_m1,'AC1','Atividades Complementares','atividades complementares',10,'atividades_complementares',200,4),
  ('a0000000-0000-0000-0000-000000000065',v_m2,'D01','Direito Civil I','direito civil i',1,'obrigatoria',60,1);

 INSERT INTO vertice_private.vertice_student_transcripts
  (id,institution_id,course_id,matrix_id,matrix_version,student_name,enrollment,entry_semester) VALUES
  (v_ta,c.institution_id,c.id,v_m1,1,'Aluno A Ensalamento','91000001','2024/1'),
  (v_tb,c.institution_id,c.id,v_m1,1,'Aluno B Ensalamento','91000002','2024/1'),
  (v_tc,c.institution_id,c.id,v_m1,1,'Aluno C Ensalamento','91000003','2025/1'),
  (v_td,c.institution_id,c.id,v_m1,1,'Aluno D Ensalamento','91000004','2026/1'),
  (v_te,c.institution_id,c.id,v_m2,1,'Aluno E Ensalamento','91000005','2023/1');

 -- A: aprovou D01; reprovou D02 e depois aprovou (conta só aprovado);
 --    cumpriu AC. B: reprovou D01 sem aprovar; aprovou D02.
 -- C: aprovou D01; reprovou D02 (RN). D: nenhum lançamento.
 -- E (matriz 2): nenhum lançamento.
 INSERT INTO vertice_private.vertice_student_transcript_entries
  (id,transcript_id,period,semester,code,name,name_norm,hours,situation,raw_line,match_status,component_id,match_rule) VALUES
  ('b0000000-0000-0000-0000-000000000201',v_ta,1,'2024/1','D01','Direito Civil I','direito civil i',60,'AD','linha','automatico','a0000000-0000-0000-0000-000000000061','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000202',v_ta,1,'2024/1','D02','Direito Penal I','direito penal i',60,'RF','linha','automatico','a0000000-0000-0000-0000-000000000062','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000203',v_ta,1,'2024/2','D02','Direito Penal I','direito penal i',60,'AF','linha','automatico','a0000000-0000-0000-0000-000000000062','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000204',v_ta,10,'2026/1','AC1','Atividades Complementares','atividades complementares',200,'AC','linha','automatico','a0000000-0000-0000-0000-000000000064','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000205',v_tb,1,'2024/1','D01','Direito Civil I','direito civil i',60,'RF','linha','automatico','a0000000-0000-0000-0000-000000000061','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000206',v_tb,1,'2024/1','D02','Direito Penal I','direito penal i',60,'AD','linha','automatico','a0000000-0000-0000-0000-000000000062','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000207',v_tc,1,'2025/1','D01','Direito Civil I','direito civil i',60,'AD','linha','automatico','a0000000-0000-0000-0000-000000000061','codigo_exato'),
  ('b0000000-0000-0000-0000-000000000208',v_tc,1,'2025/1','D02','Direito Penal I','direito penal i',60,'RN','linha','automatico','a0000000-0000-0000-0000-000000000062','codigo_exato');
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('ensal_test.institution_id')::uuid;
 v_course uuid := current_setting('ensal_test.course_id')::uuid;
 v_m1 uuid := current_setting('ensal_test.m1')::uuid;
 v_m2 uuid := current_setting('ensal_test.m2')::uuid;
 r jsonb; mm jsonb; cc jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Sem parâmetro: o servidor aplica o padrão documentado (35).
 r := public.vertice_student_transcripts(v_inst,'course_demand',jsonb_build_object('courseId',v_course));
 IF (r->>'idealClassSize')::int <> 35 THEN
  RAISE EXCEPTION 'Padrão do ideal deveria ser 35: %', r->>'idealClassSize'; END IF;
 -- Só as 2 matrizes publicadas COM históricos (rascunho e a publicada
 -- sem histórico ficam fora).
 IF jsonb_array_length(r->'matrices') <> 2 THEN
  RAISE EXCEPTION 'Matrizes no cálculo divergiram: %', r->'matrices'; END IF;
 -- Totais do curso: 5 alunos (4 + 1), demanda 8 + 1 = 9, turmas 3 + 1 = 4.
 IF (r->'totals'->>'students')::int <> 5 OR (r->'totals'->>'demand')::int <> 9
    OR (r->'totals'->>'classesNeeded')::int <> 4 THEN
  RAISE EXCEPTION 'Totais do curso divergiram: %', r->'totals'; END IF;

 -- Matriz 1: 4 alunos.
 SELECT x INTO mm FROM jsonb_array_elements(r->'matrices') x WHERE (x->>'matrixId')::uuid = v_m1;
 IF mm IS NULL OR (mm->>'students')::int <> 4 THEN
  RAISE EXCEPTION 'Matriz 1 ausente ou com alunos errados: %', mm; END IF;
 IF (mm->'totals'->>'approved')::int <> 4 OR (mm->'totals'->>'failed')::int <> 2
    OR (mm->'totals'->>'notTaken')::int <> 6 OR (mm->'totals'->>'demand')::int <> 8
    OR (mm->'totals'->>'classesNeeded')::int <> 3 THEN
  RAISE EXCEPTION 'Totais da matriz 1 divergiram: %', mm->'totals'; END IF;
 -- D01: aprovaram 2 (A, C), reprovou sem aprovar 1 (B), não cursou 1 (D),
 -- demanda 2, 1 turma.
 SELECT x INTO cc FROM jsonb_array_elements(mm->'components') x WHERE x->>'code' = 'D01';
 IF (cc->>'approved')::int <> 2 OR (cc->>'failed')::int <> 1 OR (cc->>'notTaken')::int <> 1
    OR (cc->>'demand')::int <> 2 OR (cc->>'classesNeeded')::int <> 1 THEN
  RAISE EXCEPTION 'D01 divergiu: %', cc; END IF;
 -- D02: quem reprovou e depois aprovou (A) conta SÓ como aprovado:
 -- aprovaram 2 (A, B), reprovou sem aprovar 1 (C), demanda 2.
 SELECT x INTO cc FROM jsonb_array_elements(mm->'components') x WHERE x->>'code' = 'D02';
 IF (cc->>'approved')::int <> 2 OR (cc->>'failed')::int <> 1 OR (cc->>'demand')::int <> 2 THEN
  RAISE EXCEPTION 'D02 divergiu (reprovou→aprovou deveria contar só aprovado): %', cc; END IF;
 -- D03: ninguém cursou — demanda é a matriz inteira (4), 1 turma.
 SELECT x INTO cc FROM jsonb_array_elements(mm->'components') x WHERE x->>'code' = 'D03';
 IF (cc->>'approved')::int <> 0 OR (cc->>'notTaken')::int <> 4 OR (cc->>'demand')::int <> 4
    OR (cc->>'classesNeeded')::int <> 1 THEN
  RAISE EXCEPTION 'D03 divergiu: %', cc; END IF;
 -- AC NÃO entra em components nem nos totais de turmas: vai à parte,
 -- com 1 aluno cumprido (A).
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(mm->'components') x
            WHERE x->>'kind' = 'atividades_complementares') THEN
  RAISE EXCEPTION 'AC vazou para a lista de componentes com turma'; END IF;
 IF jsonb_array_length(mm->'complementary') <> 1
    OR (mm->'complementary'->0->>'approved')::int <> 1 THEN
  RAISE EXCEPTION 'AC à parte divergiu: %', mm->'complementary'; END IF;

 -- Matriz 2: 1 aluno, nada cursado — demanda 1, 1 turma.
 SELECT x INTO mm FROM jsonb_array_elements(r->'matrices') x WHERE (x->>'matrixId')::uuid = v_m2;
 IF (mm->>'students')::int <> 1 OR (mm->'totals'->>'demand')::int <> 1
    OR (mm->'totals'->>'classesNeeded')::int <> 1 THEN
  RAISE EXCEPTION 'Matriz 2 divergiu: %', mm; END IF;

 -- Com idealClassSize=2: D03 (demanda 4) pede 2 turmas; matriz 1 pede
 -- 1 + 1 + 2 = 4; curso pede 5. A demanda NÃO muda com o parâmetro.
 r := public.vertice_student_transcripts(v_inst,'course_demand',
   jsonb_build_object('courseId',v_course,'idealClassSize',2));
 IF (r->>'idealClassSize')::int <> 2 OR (r->'totals'->>'demand')::int <> 9
    OR (r->'totals'->>'classesNeeded')::int <> 5 THEN
  RAISE EXCEPTION 'Dimensionamento com ideal=2 divergiu: %', r->'totals'; END IF;

 -- Ideal fora da faixa é recusado.
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'course_demand',
   jsonb_build_object('courseId',v_course,'idealClassSize',0));
  RAISE EXCEPTION 'course_demand aceitou idealClassSize=0';
 EXCEPTION WHEN sqlstate '22023' THEN NULL;
 END;

 -- Curso inexistente nesta instituição é recusado.
 BEGIN
  PERFORM public.vertice_student_transcripts(v_inst,'course_demand',
   jsonb_build_object('courseId',gen_random_uuid()));
  RAISE EXCEPTION 'course_demand aceitou curso inexistente';
 EXCEPTION WHEN sqlstate '42501' THEN NULL;
 END;
END $$;

ROLLBACK;
