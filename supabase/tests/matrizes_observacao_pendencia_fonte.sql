-- Observação de pendência da fonte na matriz (registro manual) —
-- migração 20261223020000.
-- Run as an administrative test transaction; all synthetic content rolls back.
-- Fixtures sintéticas entram como administrador ANTES de assumir o papel
-- authenticated (as tabelas vertice_private são revogadas dele); as chamadas
-- à RPC rodam como Master (vertice_admins, aal2), como nos demais testes.
--
-- Cenário (o caso real, 2026-12-23): a GRADE 01 do Direito está
-- PUBLICADA com 41 componentes só dos períodos 1–5 (aqui, 2
-- componentes sintéticos somando 1.880h × 4.200h declaradas) e não
-- havia onde registrar a parcialidade da fonte. A observação é
-- camada de anotação: grava numa matriz publicada sem tocar em
-- componentes, metadados, estado nem updated_at; a edição substitui
-- o texto e o histórico fica na auditoria ('source_note', from/to).
BEGIN;

-- ------------------------------------------------------------ fixtures
DO $$
DECLARE c record; v_admin uuid;
 v_m uuid := 'd1000000-0000-0000-0000-000000000001';
BEGIN
 SELECT * INTO c FROM public.vertice_courses LIMIT 1;
 IF c.id IS NULL THEN RAISE EXCEPTION 'Test requires one course'; END IF;
 SELECT user_id INTO v_admin FROM public.vertice_admins LIMIT 1;
 PERFORM set_config('note_test.course_id', c.id::text, true);
 PERFORM set_config('note_test.institution_id', c.institution_id::text, true);
 PERFORM set_config('note_test.matrix_id', v_m::text, true);

 INSERT INTO vertice_private.vertice_curricular_matrices
  (id,institution_id,course_id,label,shift,modality,valid_from_semester,status,version,
   total_hours_declared,source_kind,source_filename,published_by,published_at,updated_at)
  VALUES (v_m,c.institution_id,c.id,'GRADE 01','Noturno','Presencial','2026/1','published',1,
   4200,'eorbit','direito-grade-01-matriz-eorbit.pdf',v_admin,now(),'2026-12-21T12:00:00Z');

 INSERT INTO vertice_private.vertice_curricular_components
  (id,matrix_id,code,name,name_norm,period,hours_total,sort_order) VALUES
  ('d2000000-0000-0000-0000-000000000001',v_m,'DIR01','CIÊNCIAS POLÍTICA','ciencias politica',1,940,1),
  ('d2000000-0000-0000-0000-000000000002',v_m,'DIR15','TEORIA DO CRIME','teoria do crime',2,940,2);
END $$;

SELECT set_config('request.jwt.claims',(
 SELECT jsonb_build_object('sub',user_id,'aal','aal2','role','authenticated')::text FROM public.vertice_admins LIMIT 1
),true);
SET LOCAL ROLE authenticated;

-- ------------------------------------------- asserts via RPC (autenticado)
DO $$
DECLARE v_inst uuid := current_setting('note_test.institution_id')::uuid;
 v_course uuid := current_setting('note_test.course_id')::uuid;
 v_m uuid := current_setting('note_test.matrix_id')::uuid;
 r jsonb; v_before record; v_after record; v_err boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Test requires one existing Master'; END IF;

 -- Antes: nenhuma observação.
 r := public.vertice_curricular_matrices(v_inst, v_course, 'get', jsonb_build_object('matrixId', v_m));
 IF r->'matrix'->>'sourceNote' IS NOT NULL THEN
  RAISE EXCEPTION 'Matriz nova deveria nascer sem observação: %', r->'matrix'; END IF;

 SELECT * INTO v_before FROM vertice_private.vertice_curricular_matrices WHERE id = v_m;

 -- Grava a observação numa matriz PUBLICADA (o caso que faltava).
 r := public.vertice_curricular_matrices(v_inst, v_course, 'update_source_note',
   jsonb_build_object('matrixId', v_m,
     'note', 'Pendência da fonte (e-ORBIT): a impressão desta matriz contém componentes apenas dos períodos 1 a 5, somando 1.880h contra 4.200h declaradas. A secretaria deve completar/reimprimir a matriz da grade 01 no e-ORBIT.'));
 IF r->>'sourceNote' NOT LIKE 'Pendência da fonte%' OR r->>'sourceNoteAt' IS NULL
    OR (r->>'sourceNoteBy')::uuid <> auth.uid() OR r->>'status' <> 'published' THEN
  RAISE EXCEPTION 'Retorno da gravação divergiu: %', r; END IF;

 -- 'get' devolve a observação com autor e data.
 r := public.vertice_curricular_matrices(v_inst, v_course, 'get', jsonb_build_object('matrixId', v_m));
 IF r->'matrix'->>'sourceNote' NOT LIKE 'Pendência da fonte%'
    OR (r->'matrix'->>'sourceNoteBy')::uuid <> auth.uid()
    OR r->'matrix'->>'sourceNoteAt' IS NULL THEN
  RAISE EXCEPTION 'Get sem a observação gravada: %', r->'matrix'; END IF;

 -- Nada mais da matriz mudou: estado, rótulo, CH declarada, fonte e
 -- updated_at idênticos; componentes intactos.
 SELECT * INTO v_after FROM vertice_private.vertice_curricular_matrices WHERE id = v_m;
 IF v_after.status <> v_before.status OR v_after.label <> v_before.label
    OR v_after.total_hours_declared <> v_before.total_hours_declared
    OR v_after.source_filename <> v_before.source_filename
    OR v_after.updated_at <> v_before.updated_at THEN
  RAISE EXCEPTION 'A anotação alterou dados da matriz'; END IF;
 IF (SELECT count(*) FROM vertice_private.vertice_curricular_components WHERE matrix_id = v_m) <> 2 THEN
  RAISE EXCEPTION 'Componentes foram tocados pela anotação'; END IF;

 -- Edição substitui o texto vigente (uma observação por matriz).
 r := public.vertice_curricular_matrices(v_inst, v_course, 'update_source_note',
   jsonb_build_object('matrixId', v_m, 'note', 'Observação atualizada pela curadoria.'));
 IF r->>'sourceNote' <> 'Observação atualizada pela curadoria.' THEN
  RAISE EXCEPTION 'Edição não substituiu o texto: %', r; END IF;

 -- Auditoria: 2 eventos 'source_note', o segundo com from = texto 1
 -- e to = texto 2, autor = quem gravou.
 IF (SELECT count(*) FROM vertice_private.vertice_curricular_matrix_audit
      WHERE matrix_id = v_m AND action = 'source_note') <> 2 THEN
  RAISE EXCEPTION 'Auditoria da observação incompleta'; END IF;
 IF NOT EXISTS (SELECT 1 FROM vertice_private.vertice_curricular_matrix_audit
      WHERE matrix_id = v_m AND action = 'source_note'
        AND details->>'from' LIKE 'Pendência da fonte%'
        AND details->>'to' = 'Observação atualizada pela curadoria.'
        AND actor_id = auth.uid()) THEN
  RAISE EXCEPTION 'Evento de edição sem antes/depois'; END IF;

 -- Texto vazio é recusado e nada muda.
 v_err := false;
 BEGIN
  PERFORM public.vertice_curricular_matrices(v_inst, v_course, 'update_source_note',
    jsonb_build_object('matrixId', v_m, 'note', '   '));
 EXCEPTION WHEN others THEN v_err := true;
 END;
 IF NOT v_err THEN RAISE EXCEPTION 'Observação vazia deveria ser recusada'; END IF;
 SELECT source_note INTO v_after FROM vertice_private.vertice_curricular_matrices WHERE id = v_m;
 IF v_after.source_note <> 'Observação atualizada pela curadoria.' THEN
  RAISE EXCEPTION 'Recusa alterou a observação vigente'; END IF;
END $$;

ROLLBACK;
