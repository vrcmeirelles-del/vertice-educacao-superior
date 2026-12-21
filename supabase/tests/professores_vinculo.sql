-- Vínculo de professores (FRENTE 2) — migração 20261221120000.
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c1 record; c2 record;
 v_m1 uuid := gen_random_uuid(); v_m2 uuid := gen_random_uuid();
 v_payload jsonb;
BEGIN
 SELECT * INTO c1 FROM public.vertice_courses ORDER BY name LIMIT 1;
 IF c1.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 SELECT * INTO c2 FROM public.vertice_courses
  WHERE institution_id = c1.institution_id AND id <> c1.id ORDER BY name LIMIT 1;
 IF c2.id IS NULL THEN RAISE EXCEPTION 'Test requires two courses in one institution'; END IF;
 PERFORM set_config('teachers_test.institution_id', c1.institution_id::text, true);
 PERFORM set_config('teachers_test.course_id', c1.id::text, true);
 PERFORM set_config('teachers_test.course_name', c1.name, true);
 PERFORM set_config('teachers_test.course2_id', c2.id::text, true);

 -- Duas matrizes PUBLICADAS do mesmo curso (padrão Matriz 2 × Matriz 3):
 -- o mesmo nome+período nas duas gera a pendência 'ambiguo'.
 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_m1,c1.institution_id,c1.id,'Grade Professores Teste M1','Teste','Presencial','2026/1','published',1,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());
 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,published_by,published_at)
  VALUES (v_m2,c1.institution_id,c1.id,'Grade Professores Teste M2','Teste','Presencial','2026/1','published',2,
          (SELECT user_id FROM public.vertice_admins LIMIT 1), now());
 PERFORM set_config('teachers_test.matrix1_id', v_m1::text, true);

 INSERT INTO vertice_private.vertice_curricular_components (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('a0000000-0000-0000-0000-000000000101',v_m1,'D01','Anatomia Humana','anatomia humana',1,102,1),
  ('a0000000-0000-0000-0000-000000000102',v_m1,'D02','Bioquímica Aplicada','bioquimica aplicada',2,68,2),
  ('a0000000-0000-0000-0000-000000000103',v_m1,'D03','Estágio Supervisionado','estagio supervisionado',9,100,3),
  ('a0000000-0000-0000-0000-000000000104',v_m2,'D03','Estágio Supervisionado','estagio supervisionado',9,100,1);

 v_payload := jsonb_build_object(
  'semester','2026/2',
  'courseMap', jsonb_build_object(c1.name, c1.id, c2.name, c2.id),
  'teachers', jsonb_build_array(
   jsonb_build_object('name','MARIA SILVA','email','maria@example.com','codes',jsonb_build_array('1001','1002'),'coordination','Teste'),
   jsonb_build_object('name','João Santos','email','joao@example.com','codes',jsonb_build_array('2001'),'coordination','Teste'),
   jsonb_build_object('name','ANA LIMA','email','ana@example.com','codes',jsonb_build_array('3001'),'coordination','Teste'),
   jsonb_build_object('name','Ana  Lima','email','ana2@example.com','codes',jsonb_build_array('3002'),'coordination','Teste')),
  'allocations', jsonb_build_array(
   jsonb_build_object('allocationCode','AL1','courseName',c1.name,'period',1,'classCode','TST-1A','disciplineName','ANATOMIAHUMANA','teacherName','Maria Silva'),
   jsonb_build_object('allocationCode','AL2','courseName',c1.name,'period',9,'classCode','TST-9A','disciplineName','Estágio Supervisionado','teacherName','João Santos'),
   jsonb_build_object('allocationCode','AL3','courseName',c1.name,'period',3,'classCode','TST-3A','disciplineName','Bioquímica Aplicada','teacherName','Maria Silva'),
   jsonb_build_object('allocationCode','AL4','courseName',c1.name,'period',1,'classCode','TST-1A','disciplineName','Disciplina Inexistente','teacherName','Maria Silva'),
   jsonb_build_object('allocationCode','AL5','courseName',c2.name,'period',1,'classCode','TST-1B','disciplineName','Anatomia Humana','teacherName','João Santos'),
   jsonb_build_object('allocationCode','AL6','courseName','Curso Fora Do Mapa','period',1,'classCode','XXX-1A','disciplineName','Anatomia Humana','teacherName','João Santos'),
   jsonb_build_object('allocationCode','AL7','courseName',c1.name,'period',1,'classCode','TST-1C','disciplineName','Anatomia Humana','teacherName','Ana Lima')));
 PERFORM set_config('teachers_test.payload', v_payload::text, true);
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------------- normalização (via RPC não; funções internas)
-- (as funções vertice_private.* são exercidas indiretamente pelo casamento)

-- ------------------------------------------------------------ import_preview
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 v_payload jsonb := current_setting('teachers_test.payload')::jsonb;
 r jsonb; plan jsonb; res jsonb;
BEGIN
 r := public.vertice_teachers(v_inst, NULL, 'import_preview', v_payload);
 plan := r->'plan';
 IF (plan->'summary'->>'automatic')::int <> 1 THEN RAISE EXCEPTION 'Preview: automatic errado: %', plan->'summary'; END IF;
 IF (plan->'summary'->>'pendency')::int <> 5 THEN RAISE EXCEPTION 'Preview: pendency errado: %', plan->'summary'; END IF;
 IF (plan->'summary'->>'excluded')::int <> 1 THEN RAISE EXCEPTION 'Preview: excluded errado: %', plan->'summary'; END IF;

 SELECT e INTO res FROM jsonb_array_elements(plan->'results') e WHERE e->>'allocationCode'='AL1';
 IF res->>'outcome' <> 'automatico' OR res->>'rule' <> 'nome_periodo'
    OR res->>'componentId' <> 'a0000000-0000-0000-0000-000000000101'
 THEN RAISE EXCEPTION 'Preview AL1 (nome sem espaços + período) errada: %', res; END IF;
 SELECT e INTO res FROM jsonb_array_elements(plan->'results') e WHERE e->>'allocationCode'='AL2';
 IF res->>'outcome' <> 'pendencia' OR res->>'reason' <> 'ambiguo'
    OR jsonb_array_length(res->'evidence'->'candidates') <> 2
 THEN RAISE EXCEPTION 'Preview AL2 (ambiguo, 2 matrizes) errada: %', res; END IF;
 SELECT e INTO res FROM jsonb_array_elements(plan->'results') e WHERE e->>'allocationCode'='AL3';
 IF res->>'outcome' <> 'pendencia' OR res->>'reason' <> 'periodo_divergente'
    OR res->'evidence'->>'suggestedComponentId' <> 'a0000000-0000-0000-0000-000000000102'
 THEN RAISE EXCEPTION 'Preview AL3 (periodo_divergente) errada: %', res; END IF;
 SELECT e INTO res FROM jsonb_array_elements(plan->'results') e WHERE e->>'allocationCode'='AL4';
 IF res->>'reason' <> 'sem_componente' THEN RAISE EXCEPTION 'Preview AL4 errada: %', res; END IF;
 SELECT e INTO res FROM jsonb_array_elements(plan->'results') e WHERE e->>'allocationCode'='AL5';
 IF res->>'reason' <> 'sem_matriz' THEN RAISE EXCEPTION 'Preview AL5 errada: %', res; END IF;
 SELECT e INTO res FROM jsonb_array_elements(plan->'results') e WHERE e->>'allocationCode'='AL7';
 IF res->>'reason' <> 'docente_ambiguo' THEN RAISE EXCEPTION 'Preview AL7 errada: %', res; END IF;
 IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(plan->'issues') e
                 WHERE e->>'kind'='docente_duplicado_no_payload')
 THEN RAISE EXCEPTION 'Preview: issues sem docente_duplicado_no_payload'; END IF;
END $$;

RESET ROLE;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
BEGIN
 IF (SELECT count(*) FROM vertice_private.vertice_teachers WHERE institution_id=v_inst) <> 0
    OR (SELECT count(*) FROM vertice_private.vertice_teacher_allocations WHERE institution_id=v_inst) <> 0
 THEN RAISE EXCEPTION 'Preview gravou dados'; END IF;
END $$;

-- ------------------------------------------------------------ import_confirm
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 v_payload jsonb := current_setting('teachers_test.payload')::jsonb;
 r jsonb;
BEGIN
 r := public.vertice_teachers(v_inst, NULL, 'import_confirm', v_payload);
 IF (r->'plan'->'summary'->>'automatic')::int <> 1 THEN RAISE EXCEPTION 'Confirm: plano recalculado diverge: %', r->'plan'->'summary'; END IF;
END $$;

RESET ROLE;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
BEGIN
 -- Docente com 2 cadastros no payload (Maria: 1001 e 1002) vira UM docente;
 -- Ana aparece 2× com o mesmo nome normalizado e também funde num cadastro.
 IF (SELECT count(*) FROM vertice_private.vertice_teachers WHERE institution_id=v_inst) <> 3
 THEN RAISE EXCEPTION 'Confirm: docentes <> 3'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_teacher_registrations g
       JOIN vertice_private.vertice_teachers t ON t.id = g.teacher_id
      WHERE t.institution_id=v_inst AND t.name_norm = 'maria silva') <> 2
 THEN RAISE EXCEPTION 'Confirm: cadastros da Maria <> 2'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_teacher_allocations WHERE institution_id=v_inst) <> 6
 THEN RAISE EXCEPTION 'Confirm: alocações <> 6 (excluída não persiste)'; END IF;
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocations
                 WHERE institution_id=v_inst AND eorbit_allocation_code='AL1'
                   AND match_status='automatico' AND match_rule='nome_periodo'
                   AND component_id='a0000000-0000-0000-0000-000000000101')
 THEN RAISE EXCEPTION 'Confirm: AL1 não vinculada'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_teacher_allocations
      WHERE institution_id=v_inst AND match_status='pendencia') <> 5
 THEN RAISE EXCEPTION 'Confirm: pendências <> 5'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_teacher_allocation_audit
      WHERE institution_id=v_inst AND action='import' AND allocation_id IS NULL) <> 1
    OR (SELECT count(*) FROM vertice_private.vertice_teacher_allocation_audit
      WHERE institution_id=v_inst AND action='match') <> 1
 THEN RAISE EXCEPTION 'Confirm: auditoria import/match incompleta'; END IF;
 PERFORM set_config('teachers_test.al1', (SELECT id::text FROM vertice_private.vertice_teacher_allocations
   WHERE institution_id=v_inst AND eorbit_allocation_code='AL1'), true);
 PERFORM set_config('teachers_test.al3', (SELECT id::text FROM vertice_private.vertice_teacher_allocations
   WHERE institution_id=v_inst AND eorbit_allocation_code='AL3'), true);
END $$;

-- --------------------------------------------------------------- list_course
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 v_course uuid := current_setting('teachers_test.course_id')::uuid;
 r jsonb; comp jsonb;
BEGIN
 r := public.vertice_teachers(v_inst, v_course, 'list_course',
        jsonb_build_object('semester','2026/2'));
 SELECT e INTO comp FROM jsonb_array_elements(r->'components') e
  WHERE e->>'componentId'='a0000000-0000-0000-0000-000000000101';
 IF comp IS NULL OR jsonb_array_length(comp->'teachers') <> 1
    OR comp->'teachers'->0->>'teacherName' <> 'MARIA SILVA'
    OR comp->'teachers'->0->>'classCode' <> 'TST-1A'
 THEN RAISE EXCEPTION 'list_course: componente/professor errado: %', comp; END IF;
 IF jsonb_array_length(r->'unmatchedAllocations') <> 4
 THEN RAISE EXCEPTION 'list_course: pendentes do curso <> 4: %', r->'unmatchedAllocations'; END IF;
 IF (r->'summary'->>'componentsTotal')::int <> 4
    OR (r->'summary'->>'componentsWithTeacher')::int <> 1
    OR (r->'summary'->>'allocationsPending')::int <> 4
 THEN RAISE EXCEPTION 'list_course: summary errado: %', r->'summary'; END IF;
END $$;

-- ------------------------------------------------------------ decide_pendency
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 r jsonb;
BEGIN
 r := public.vertice_teachers(v_inst, NULL, 'decide_pendency',
        jsonb_build_object('allocationId', current_setting('teachers_test.al3'),
          'componentId','a0000000-0000-0000-0000-000000000102'));
 IF r->>'matchStatus' <> 'validado' THEN RAISE EXCEPTION 'decide_pendency: %', r; END IF;
END $$;

RESET ROLE;
DO $$
DECLARE v_alloc uuid := current_setting('teachers_test.al3')::uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocations
                 WHERE id=v_alloc AND match_status='validado' AND match_rule='manual'
                   AND pendency_reason IS NULL)
    OR NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocation_audit
                    WHERE allocation_id=v_alloc AND action='decide')
 THEN RAISE EXCEPTION 'decide_pendency não persistiu/auditou'; END IF;
END $$;

-- ------------------------------------------- reimportação preserva 'validado'
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 v_payload jsonb := current_setting('teachers_test.payload')::jsonb;
BEGIN
 v_payload := jsonb_set(v_payload, '{allocations,2,disciplineName}', '"Nome Trocado Na Fonte"');
 PERFORM public.vertice_teachers(v_inst, NULL, 'import_confirm', v_payload);
END $$;

RESET ROLE;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocations
                 WHERE institution_id=v_inst AND eorbit_allocation_code='AL3'
                   AND match_status='validado'
                   AND component_id='a0000000-0000-0000-0000-000000000102')
 THEN RAISE EXCEPTION 'Reimportação sobrescreveu a decisão humana (validado)'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_teacher_allocations WHERE institution_id=v_inst) <> 6
 THEN RAISE EXCEPTION 'Reimportação duplicou alocações'; END IF;
END $$;

-- --------------------------------------------------------------- revert_match
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 r jsonb;
BEGIN
 r := public.vertice_teachers(v_inst, NULL, 'revert_match',
        jsonb_build_object('allocationId', current_setting('teachers_test.al1')));
 IF r->>'matchStatus' <> 'pendencia' THEN RAISE EXCEPTION 'revert_match: %', r; END IF;
END $$;

RESET ROLE;
DO $$
DECLARE v_alloc uuid := current_setting('teachers_test.al1')::uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocations
                 WHERE id=v_alloc AND component_id IS NULL AND match_rule IS NULL
                   AND match_evidence->>'revertedFrom'='a0000000-0000-0000-0000-000000000101')
    OR NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocation_audit
                    WHERE allocation_id=v_alloc AND action='revert')
 THEN RAISE EXCEPTION 'revert_match não persistiu/auditou'; END IF;
END $$;

-- ------------------------------- reimportação NÃO desfaz a reversão humana
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 v_payload jsonb := current_setting('teachers_test.payload')::jsonb;
BEGIN
 PERFORM public.vertice_teachers(v_inst, NULL, 'import_confirm', v_payload);
END $$;

RESET ROLE;
DO $$
DECLARE v_alloc uuid := current_setting('teachers_test.al1')::uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocations
                 WHERE id=v_alloc AND match_status='pendencia' AND component_id IS NULL)
 THEN RAISE EXCEPTION 'Reimportação desfez a reversão humana'; END IF;
END $$;

-- ------------------------------------------- docente só-alocação (allocation_only)
SET LOCAL ROLE authenticated;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
 v_course uuid := current_setting('teachers_test.course_id')::uuid;
 v_cname text := current_setting('teachers_test.course_name');
BEGIN
 PERFORM public.vertice_teachers(v_inst, NULL, 'import_confirm',
  jsonb_build_object(
   'semester','2026/2',
   'courseMap', jsonb_build_object(v_cname, v_course),
   'teachers', jsonb_build_array(
     jsonb_build_object('name','MARIA SILVA','email','maria@example.com','codes',jsonb_build_array('1001'),'coordination','Teste')),
   'allocations', jsonb_build_array(
     jsonb_build_object('allocationCode','AL8','courseName',v_cname,'period',1,'classCode','TST-1D','disciplineName','Anatomia Humana','teacherName','Professor Sem Cadastro'))));
END $$;

RESET ROLE;
DO $$
DECLARE v_inst uuid := current_setting('teachers_test.institution_id')::uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teachers
                 WHERE institution_id=v_inst AND name_norm='professor sem cadastro'
                   AND source='allocation_only' AND email IS NULL)
 THEN RAISE EXCEPTION 'Docente allocation_only não foi criado'; END IF;
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_teacher_allocations a
                 JOIN vertice_private.vertice_teachers t ON t.id=a.teacher_id
                 WHERE a.institution_id=v_inst AND a.eorbit_allocation_code='AL8'
                   AND a.match_status='automatico' AND t.source='allocation_only')
 THEN RAISE EXCEPTION 'AL8 não vinculada ao docente allocation_only'; END IF;
END $$;

ROLLBACK;
