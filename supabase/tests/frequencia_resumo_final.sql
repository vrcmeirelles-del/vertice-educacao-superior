-- Receptor do Resumo final de frequência (Fase 0.1) —
-- migração 20261223120000_frequencia_resumo_final.
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
--
-- Cenário: curso real do cadastro com uma matriz publicada sintética
-- (componente FRQ15, 60h). A página do Resumo final da disciplina casa
-- por código exato; a prévia não grava; a confirmação grava alunos,
-- faltas e situações; a reimportação da mesma chave SUBSTITUI as
-- linhas (replaced=true, contagem estável); matrícula duplicada no
-- arquivo é recusada; list_course e student_view devolvem o que a
-- trajetória e a fatia seguinte (Fantasmas) consomem.
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; v_admin uuid;
 v_m uuid := 'f1000000-0000-0000-0000-000000000001';
 v_k uuid := 'f2000000-0000-0000-0000-000000000001';
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 SELECT user_id INTO v_admin FROM public.vertice_admins LIMIT 1;
 PERFORM set_config('freq_test.course_id', c.id::text, true);
 PERFORM set_config('freq_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('freq_test.matrix_id', v_m::text, true);
 PERFORM set_config('freq_test.component_id', v_k::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,
   total_hours_declared,source_kind,source_filename,published_by,published_at,updated_at)
  VALUES (v_m,c.institution_id,c.id,'GRADE FREQUENCIA TESTE','Noturno','Presencial','2026/1','published',1,
   60,'eorbit','matriz-sintetica.pdf',v_admin,now(),now());

 INSERT INTO vertice_private.vertice_curricular_components
  (id,matrix_id,code,name,name_norm,period,hours_total,sort_order)
  VALUES (v_k,v_m,'FRQ15','TEORIA DO CRIME SINTETICA','teoria do crime sintetica',3,60,1);
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('freq_test.institution_id')::uuid;
 v_course uuid := current_setting('freq_test.course_id')::uuid;
 v_k uuid := current_setting('freq_test.component_id')::uuid;
 r jsonb; v_err boolean;
 v_payload jsonb := jsonb_build_object(
   'semester','2026/2','disciplineCode','FRQ15','disciplineName','TEORIA DO CRIME SINTETICA',
   'teacherName','PROFESSOR SINTETICO UM','classCode','DIR-3A','lessonsTotal',40,
   'sourceFilename','resumo-frq15.pdf','sourceSha256', repeat('b',64),
   'entries', jsonb_build_array(
     jsonb_build_object('enrollment','02700001','studentName','ALUNO SINTETICO ALFA',
       'absences',4,'av1',7,'av2',8,'ef',null,'mf',7.5,'rfGrade',null,'situation','AP','rawLine','l1'),
     jsonb_build_object('enrollment','02700002','studentName','ALUNA SINTETICA BETA',
       'absences',22,'av1',5,'av2',4,'ef',6,'mf',5,'rfGrade',null,'situation','RF','rawLine','l2')));
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Prévia: casamento por código exato, totais certos, NADA gravado.
 r := public.vertice_student_attendance(v_inst, v_course, 'import_preview', v_payload);
 IF (r->'plan'->>'students')::int <> 2 OR (r->'plan'->>'totalAbsences')::int <> 26
    OR r->'plan'->'match'->>'status' <> 'automatico'
    OR r->'plan'->'match'->>'rule' <> 'codigo_exato'
    OR (r->'plan'->'match'->>'componentId')::uuid <> v_k
    OR (r->'plan'->'existing') <> 'null'::jsonb THEN
  RAISE EXCEPTION 'Prévia divergiu: %', r->'plan'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_attendance_imports) <> 0 THEN
  RAISE EXCEPTION 'A prévia gravou importação'; END IF;

 -- Prévia de disciplina desconhecida: pendência sem_componente.
 r := public.vertice_student_attendance(v_inst, v_course, 'import_preview',
   jsonb_build_object('semester','2026/2','disciplineCode','XXX99',
     'disciplineName','DISCIPLINA INEXISTENTE SINTETICA',
     'entries', jsonb_build_array(jsonb_build_object(
       'enrollment','02700009','studentName','ALUNO ORFAO','absences',0,
       'av1',null,'av2',null,'ef',null,'mf',null,'rfGrade',null,'situation','CU','rawLine','l9'))));
 IF r->'plan'->'match'->>'status' <> 'pendencia'
    OR r->'plan'->'match'->>'reason' <> 'sem_componente' THEN
  RAISE EXCEPTION 'Disciplina desconhecida deveria ser pendência sem_componente: %', r->'plan'->'match'; END IF;

 -- Confirmação: grava 2 alunos, casamento automático, auditoria import+match.
 r := public.vertice_student_attendance(v_inst, v_course, 'import_confirm', v_payload);
 IF (r->>'students')::int <> 2 OR r->>'matchStatus' <> 'automatico'
    OR (r->>'replaced')::boolean <> false THEN
  RAISE EXCEPTION 'Confirmação divergiu: %', r; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_attendance_entries) <> 2 THEN
  RAISE EXCEPTION 'Linhas gravadas diferentes de 2'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_attendance_audit
      WHERE action = 'import') <> 1
    OR (SELECT count(*) FROM vertice_private.vertice_student_attendance_audit
      WHERE action = 'match') <> 1 THEN
  RAISE EXCEPTION 'Auditoria da importação incompleta'; END IF;

 -- Reimportação da mesma chave com uma falta corrigida: substitui,
 -- contagem estável, replaced=true, segunda auditoria de importação.
 r := public.vertice_student_attendance(v_inst, v_course, 'import_confirm',
   jsonb_set(v_payload, '{entries,0,absences}', '5'));
 IF (r->>'replaced')::boolean <> true OR (r->>'totalAbsences')::int <> 27 THEN
  RAISE EXCEPTION 'Reimportação divergiu: %', r; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_attendance_entries) <> 2
    OR (SELECT count(*) FROM vertice_private.vertice_student_attendance_imports) <> 1 THEN
  RAISE EXCEPTION 'A substituição duplicou registros'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_attendance_audit
      WHERE action = 'import') <> 2 THEN
  RAISE EXCEPTION 'Auditoria não guardou as duas importações'; END IF;

 -- Matrícula duplicada no arquivo: confirmação recusada, nada muda.
 v_err := false;
 BEGIN
  PERFORM public.vertice_student_attendance(v_inst, v_course, 'import_confirm',
    jsonb_set(v_payload, '{entries}', (v_payload->'entries') || (v_payload->'entries'->0)));
 EXCEPTION WHEN others THEN v_err := true;
 END;
 IF NOT v_err THEN RAISE EXCEPTION 'Matrícula duplicada deveria ser recusada'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_student_attendance_entries) <> 2 THEN
  RAISE EXCEPTION 'A recusa alterou as linhas gravadas'; END IF;

 -- list_course: 1 importação, 2 alunos distintos, 27 faltas.
 r := public.vertice_student_attendance(v_inst, v_course, 'list_course', '{}'::jsonb);
 IF jsonb_array_length(r->'imports') <> 1
    OR (r->'summary'->>'students')::int <> 2
    OR (r->'summary'->>'totalAbsences')::int <> 27
    OR (r->'imports'->0->>'componentCode') <> 'FRQ15' THEN
  RAISE EXCEPTION 'list_course divergiu: %', r; END IF;

 -- student_view: a linha da matrícula com faltas, MF, situação e a CH
 -- do componente (denominadores do percentual, calculado na tela).
 r := public.vertice_student_attendance(v_inst, NULL, 'student_view',
   jsonb_build_object('enrollment','02700002'));
 IF jsonb_array_length(r->'rows') <> 1
    OR (r->'rows'->0->>'absences')::int <> 22
    OR (r->'rows'->0->>'mf')::numeric <> 5
    OR r->'rows'->0->>'situation' <> 'RF'
    OR (r->'rows'->0->>'lessonsTotal')::int <> 40
    OR (r->'rows'->0->>'componentHours')::int <> 60 THEN
  RAISE EXCEPTION 'student_view divergiu: %', r; END IF;

 -- student_view de matrícula sem importação: lista vazia, sem erro.
 r := public.vertice_student_attendance(v_inst, NULL, 'student_view',
   jsonb_build_object('enrollment','99999999'));
 IF jsonb_array_length(r->'rows') <> 0 THEN
  RAISE EXCEPTION 'student_view deveria vir vazia: %', r; END IF;

 -- Ação desconhecida é recusada.
 v_err := false;
 BEGIN
  PERFORM public.vertice_student_attendance(v_inst, v_course, 'apagar_tudo', '{}'::jsonb);
 EXCEPTION WHEN others THEN v_err := true;
 END;
 IF NOT v_err THEN RAISE EXCEPTION 'Ação desconhecida deveria ser recusada'; END IF;
END $$;

ROLLBACK;
