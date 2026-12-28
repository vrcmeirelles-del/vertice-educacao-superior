-- Testes do Avalia 360° Escolar — Etapa 2 (validação e aplicação).
-- Requer fixtures/avalia_escola_stubs.sql + migrações 20261228200000 (fundação),
-- 20261228210000 (estúdio) e 20261228220000 (aplicação) aplicadas.
-- Disciplina/ano próprios (Geografia/2029) para não depender de outros testes.
-- Usuários: 1111 = diretor_pedagogico (autor), 2222 = master (validador),
-- 3333 = leitor, 4444 = sem vínculo, 5555 = diretor_geral (IES superior).
-- Cálculo independente das notas: q1 objetiva vale 2 (gabarito A), q2 objetiva
-- vale 2 (gabarito B), q3 discursiva vale 6. Versão A: ordem q1,q2,q3 sem
-- embaralhar alternativas. Versão B: ordem q2,q1,q3; q2 com alternativas
-- [C,A,B,D] (gabarito B na letra C) e q1 com [D,C,B,A] (gabarito A na letra D).
\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text, aal text default 'aal2') returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub',u,'aal',aal)::text, false) $$;
create or replace function pg_temp.expect_error(sql text, code text) returns void language plpgsql as $$
begin execute sql; raise exception 'esperava erro % em: %', code, sql;
exception when others then if sqlstate<>code then raise exception 'erro % (esperado %): %', sqlstate, code, sqlerrm; end if; end $$;
\set E '''eeeeeeee-0000-0000-0000-000000000001'''
\set S '''55555555-0000-0000-0000-000000000001'''
\set I '''aaaaaaaa-0000-0000-0000-000000000001'''
\set T1 '''66666666-0000-0000-0000-000000000001'''
\set T2 '''66666666-0000-0000-0000-000000000002'''
\set T3 '''66666666-0000-0000-0000-000000000003'''
\set QG '''{"meta":{"title":"Prova de Geografia","schoolYear":2029,"termPeriod":"bimestre_1","purpose":"formativa"},"questions":[{"id":"q1","disciplineId":"Geografia","kind":"objetiva","statement":"Em que continente fica o Brasil?","points":2,"options":[{"id":"A","text":"América do Sul"},{"id":"B","text":"África"},{"id":"C","text":"Europa"},{"id":"D","text":"Ásia"}],"correctOptionId":"A","answerJustification":"O Brasil está na América do Sul.","images":[]},{"id":"q2","disciplineId":"Geografia","kind":"objetiva","statement":"Qual é a capital do Brasil?","points":2,"options":[{"id":"A","text":"São Paulo"},{"id":"B","text":"Brasília"},{"id":"C","text":"Salvador"},{"id":"D","text":"Recife"}],"correctOptionId":"B","answerJustification":"Brasília é a capital federal.","images":[]},{"id":"q3","disciplineId":"Geografia","kind":"discursiva","statement":"Explique, com suas palavras, o que é uma bacia hidrográfica.","points":6,"rubric":"Conceito (3) e exemplo (3).","expectedAnswer":"Conjunto de terras drenadas por um rio principal e seus afluentes.","images":[]}]}'''
\set QB '''{"meta":{"title":"Prova com bloqueio","schoolYear":2029,"termPeriod":"bimestre_1","purpose":"formativa"},"questions":[{"id":"q1","disciplineId":"Geografia","kind":"objetiva","statement":"Questão sem gabarito definido aqui","points":2,"options":[{"id":"A","text":"Um"},{"id":"B","text":"Dois"}],"correctOptionId":"Z","answerJustification":"Justificativa qualquer.","images":[]}]}'''
\set QS '''{"meta":{"title":"Prova somativa sem habilidade","schoolYear":2029,"termPeriod":"bimestre_2","purpose":"somativa"},"questions":[{"id":"q1","disciplineId":"Geografia","kind":"objetiva","statement":"Em que continente fica o Brasil?","points":2,"options":[{"id":"A","text":"América do Sul"},{"id":"B","text":"África"}],"correctOptionId":"A","answerJustification":"O Brasil está na América do Sul.","images":[]}]}'''
\set MAP '''{"A":[{"q":"q1","o":["A","B","C","D"]},{"q":"q2","o":["A","B","C","D"]},{"q":"q3","o":[]}],"B":[{"q":"q2","o":["C","A","B","D"]},{"q":"q1","o":["D","C","B","A"]},{"q":"q3","o":[]}]}'''

-- 1. Acesso: leitor, sem MFA e tier superior não entram em validação nem aplicação
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E, '{"action":"queue"}'), '42501');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :E, 'list', '{}'), '42501');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111','aal1');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E, '{"action":"queue"}'), '42501');
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :I, '{"action":"queue"}'), '42501');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :I, 'list', '{}'), '42501');

-- 2. Autor cria a avaliação; envio é só do autor; fila mostra; autor não valida a própria
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
create temp table av as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'Geografia','create',:QG::jsonb) j;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E,
  jsonb_build_object('action','submit','id',(select j->>'id' from av),'expectedRevision',1)::text), '42501');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.vertice_avalia_escola_review(:E::uuid,
  jsonb_build_object('action','submit','id',(select j->>'id' from av),'expectedRevision',1))->>'status')='submitted' as enviada \gset
\if :enviada \else \echo FALHA enviada \quit \endif
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select exists(select 1 from jsonb_array_elements(public.vertice_avalia_escola_review(:E::uuid,'{"action":"queue"}'::jsonb)) e
  where e->>'id'=(select j->>'id' from av) and (e->>'mine')='false') as fila_tem \gset
\if :fila_tem \else \echo FALHA fila_tem \quit \endif
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E,
  jsonb_build_object('action','validate','id',(select j->>'id' from av),'expectedRevision',1,
    'justification','Parecer completo do próprio autor.')::text), '42501');

-- 3. Devolução exige motivos e justificativa; devolvida volta a rascunho; histórico registra
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E,
  jsonb_build_object('action','return','id',(select j->>'id' from av),'expectedRevision',1,
    'justification','Falta clareza no enunciado da primeira questão.')::text), '22023');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E,
  jsonb_build_object('action','return','id',(select j->>'id' from av),'expectedRevision',1,
    'justification','Curta.','reasons',jsonb_build_array('enunciado'))::text), '22023');
select (public.vertice_avalia_escola_review(:E::uuid,
  jsonb_build_object('action','return','id',(select j->>'id' from av),'expectedRevision',1,
    'justification','Falta clareza no enunciado da primeira questão.','reasons',jsonb_build_array('enunciado')))->>'status')='draft' as devolvida \gset
\if :devolvida \else \echo FALHA devolvida \quit \endif
select jsonb_array_length(public.vertice_avalia_escola_review(:E::uuid,
  jsonb_build_object('action','history','id',(select j->>'id' from av))))=2 as historico_dois \gset
\if :historico_dois \else \echo FALHA historico_dois \quit \endif

-- 4. Reenvio e validação por outra gestão; indicadores refletem
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.vertice_avalia_escola_review(:E::uuid,
  jsonb_build_object('action','submit','id',(select j->>'id' from av),'expectedRevision',1))->>'status')='submitted' as reenviada \gset
\if :reenviada \else \echo FALHA reenviada \quit \endif
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select (public.vertice_avalia_escola_review(:E::uuid,
  jsonb_build_object('action','validate','id',(select j->>'id' from av),'expectedRevision',1,
    'justification','Caderno conferido e aprovado para aplicação.'))->>'status')='validated' as validada \gset
\if :validada \else \echo FALHA validada \quit \endif
select (public.vertice_avalia_escola_review(:E::uuid,'{"action":"indicators"}'::jsonb)->>'validated')::int>=1
   and (public.vertice_avalia_escola_review(:E::uuid,'{"action":"indicators"}'::jsonb)->>'awaiting')::int=0
   and (public.vertice_avalia_escola_review(:E::uuid,'{"action":"indicators"}'::jsonb)->'returnReasons'->>'enunciado')='1' as indicadores \gset
\if :indicadores \else \echo FALHA indicadores \quit \endif

-- 5. Bloqueios do checklist no servidor: sem gabarito (23514) e somativa sem habilidade (23514)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
create temp table bloq as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'Geografia','create',:QB::jsonb) j;
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E,
  jsonb_build_object('action','submit','id',(select j->>'id' from bloq),'expectedRevision',1)::text), '23514');
create temp table som as select public.vertice_avalia_escola_draft(:E::uuid,:S::uuid,'Geografia','create',:QS::jsonb) j;
select pg_temp.expect_error(format('select public.vertice_avalia_escola_review(%L,%L)', :E,
  jsonb_build_object('action','submit','id',(select j->>'id' from som),'expectedRevision',1)::text), '23514');

-- 6. Aplicação: rascunho não validado não aplica; turma e mapa são conferidos
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :E, 'create',
  jsonb_build_object('draftId',(select j->>'id' from bloq),'expectedRevision',1,'classId',:T1,
    'appliedOn',current_date,'variantCount',1,'variantMap',jsonb_build_object('A',jsonb_build_array(
      jsonb_build_object('q','q1','o',jsonb_build_array('A','B')))))::text), '23514');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :E, 'create',
  jsonb_build_object('draftId',(select j->>'id' from av),'expectedRevision',1,'classId',:T2,
    'appliedOn',current_date,'variantCount',2,'variantMap',:MAP::jsonb)::text), '22023');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :E, 'create',
  jsonb_build_object('draftId',(select j->>'id' from av),'expectedRevision',1,'classId',:T3,
    'appliedOn',current_date,'variantCount',2,'variantMap',:MAP::jsonb)::text), '22023');
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :E, 'create',
  jsonb_build_object('draftId',(select j->>'id' from av),'expectedRevision',1,'classId',:T1,
    'appliedOn',current_date,'variantCount',1,'variantMap',jsonb_build_object('A',jsonb_build_array(
      jsonb_build_object('q','q1','o',jsonb_build_array('A','B','C','D')))))::text), '22023');
create temp table ap as select public.vertice_avalia_escola_application(:E::uuid,'create',
  jsonb_build_object('draftId',(select j->>'id' from av),'expectedRevision',1,'classId',:T1::uuid,
    'appliedOn',current_date,'variantCount',2,'variantMap',:MAP::jsonb)) j;
select (j->>'status')='open' as aplicacao_aberta from ap \gset
\if :aplicacao_aberta \else \echo FALHA aplicacao_aberta \quit \endif
select (public.vertice_avalia_escola_application(:E::uuid,'list',
  jsonb_build_object('draftId',(select j->>'id' from av)))->0->>'classLabel') like 'Turma 601%' as rotulo_turma \gset
\if :rotulo_turma \else \echo FALHA rotulo_turma \quit \endif

-- 7. Folhas lançadas: notas do servidor conferem com o cálculo independente
-- Ana (versão A): n1=A (certa, +2), n2=C (errada, 0), discursiva 4,5 -> 6,5 de 10.
-- Bruno (versão B): n1=C (certa, +2), n2=- (branco, 0), sem discursiva -> 2,0 de 10.
select (public.vertice_avalia_escola_application(:E::uuid,'save_sheets',
  jsonb_build_object('id',(select j->>'id' from ap),'sheets',jsonb_build_array(
    jsonb_build_object('label','Ana Souza','registration','2029001','variant','A',
      'objective',jsonb_build_object('1','A','2','C'),'discursive',jsonb_build_object('q3',4.5)),
    jsonb_build_object('label','Bruno Lima','variant','B',
      'objective',jsonb_build_object('1','C','2','-'),'discursive','{}'::jsonb))))->>'saved')='2' as salvou_duas \gset
\if :salvou_duas \else \echo FALHA salvou_duas \quit \endif
create temp table det as select public.vertice_avalia_escola_application(:E::uuid,'get',
  jsonb_build_object('id',(select j->>'id' from ap))) j;
select ((j->'sheets'->0->>'total')::numeric=6.5 and (j->'sheets'->0->>'max')::numeric=10
    and (j->'sheets'->1->>'total')::numeric=2.0) as totais from det \gset
\if :totais \else \echo FALHA totais \quit \endif
select ((select i from jsonb_array_elements((j->'sheets'->0)->'items') i where i->>'q'='q1')->>'outcome')='correct'
   and ((select i from jsonb_array_elements((j->'sheets'->0)->'items') i where i->>'q'='q2')->>'outcome')='wrong'
   and ((select i from jsonb_array_elements((j->'sheets'->0)->'items') i where i->>'q'='q3')->>'outcome')='scored'
   and ((select i from jsonb_array_elements((j->'sheets'->1)->'items') i where i->>'q'='q2')->>'outcome')='correct'
   and ((select i from jsonb_array_elements((j->'sheets'->1)->'items') i where i->>'q'='q1')->>'outcome')='blank'
   and ((select i from jsonb_array_elements((j->'sheets'->1)->'items') i where i->>'q'='q3')->>'outcome')='pending' as desfechos from det \gset
\if :desfechos \else \echo FALHA desfechos \quit \endif

-- 8. Relançar a mesma matrícula atualiza a folha (roster por planilha), sem duplicar
select (public.vertice_avalia_escola_application(:E::uuid,'save_sheets',
  jsonb_build_object('id',(select j->>'id' from ap),'sheets',jsonb_build_array(
    jsonb_build_object('label','Ana Souza','registration','2029001','variant','A',
      'objective',jsonb_build_object('1','A','2','B'),'discursive',jsonb_build_object('q3',4.5)))))->>'saved')='1' as relancou \gset
\if :relancou \else \echo FALHA relancou \quit \endif
select count(*)=2 as duas_folhas from public.vertice_avalia_escola_sheets where application_id::text=(select j->>'id' from ap) \gset
\if :duas_folhas \else \echo FALHA duas_folhas \quit \endif
select total_score=8.5 as ana_oito_meio from public.vertice_avalia_escola_sheets
 where application_id::text=(select j->>'id' from ap) and student_key='matricula:2029001' \gset
\if :ana_oito_meio \else \echo FALHA ana_oito_meio \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :E, 'save_sheets',
  jsonb_build_object('id',(select j->>'id' from ap),'sheets',jsonb_build_array(
    jsonb_build_object('label','Carla Dias','registration','@@','variant','A','objective','{}'::jsonb)))::text), '22023');

-- 9. Cadernos com QR: emitir, ler pelo QR e pelo código curto, lançar pelo caderno
create temp table pp as select public.vertice_avalia_escola_papers(:E::uuid,'issue',
  jsonb_build_object('applicationId',(select j->>'id' from ap),'papers',jsonb_build_array(
    jsonb_build_object('label','Ana Souza','registration','2029001','variant','A'),
    jsonb_build_object('label','Bruno Lima','variant','B')))) j;
select jsonb_array_length(j)=2 and (j->0->>'token') ~ '^[0-9a-f]{64}$' and (j->0->>'qr') like 'VA360:2:%' as emitiu from pp \gset
\if :emitiu \else \echo FALHA emitiu \quit \endif
select (public.vertice_avalia_escola_papers(:E::uuid,'scan',
  jsonb_build_object('code',(select j->0->>'qr' from pp)))->>'label')='Ana Souza' as scan_qr \gset
\if :scan_qr \else \echo FALHA scan_qr \quit \endif
select (public.vertice_avalia_escola_papers(:E::uuid,'scan',
  jsonb_build_object('code',(select j->1->>'shortCode' from pp),'applicationId',(select j->>'id' from ap)))->>'label')='Bruno Lima' as scan_curto \gset
\if :scan_curto \else \echo FALHA scan_curto \quit \endif
create temp table sv as select public.vertice_avalia_escola_papers(:E::uuid,'save',
  jsonb_build_object('paperId',(select j->0->>'paperId' from pp),
    'objective',jsonb_build_object('1','A','2','B'),'discursive',jsonb_build_object('q3',5))) j;
select ((j->'sheet'->>'total')::numeric=9.0 and (j->>'sheetId') is not null) as lancou_caderno from sv \gset
\if :lancou_caderno \else \echo FALHA lancou_caderno \quit \endif

-- 10. Reimpressão anula o caderno anterior; anulação manual também bloqueia a leitura
create temp table pp2 as select public.vertice_avalia_escola_papers(:E::uuid,'issue',
  jsonb_build_object('applicationId',(select j->>'id' from ap),'papers',jsonb_build_array(
    jsonb_build_object('label','Ana Souza','registration','2029001','variant','A')))) j;
select pg_temp.expect_error(format('select public.vertice_avalia_escola_papers(%L,%L,%L)', :E, 'scan',
  jsonb_build_object('code',(select j->0->>'qr' from pp))::text), '23514');
select (public.vertice_avalia_escola_papers(:E::uuid,'void',
  jsonb_build_object('paperId',(select j->1->>'paperId' from pp)))->>'status')='voided' as anulou \gset
\if :anulou \else \echo FALHA anulou \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_papers(%L,%L,%L)', :E, 'scan',
  jsonb_build_object('code',(select j->1->>'shortCode' from pp),'applicationId',(select j->>'id' from ap))::text), '23514');

-- 11. Excluir folha e encerrar: lançamentos bloqueados depois do encerramento
select (public.vertice_avalia_escola_application(:E::uuid,'delete_sheet',
  jsonb_build_object('id',(select j->>'id' from ap),'sheetId',
    (select id::text from public.vertice_avalia_escola_sheets where application_id::text=(select j->>'id' from ap) and student_key='label:bruno lima')))->>'deleted')='1' as excluiu_folha \gset
\if :excluiu_folha \else \echo FALHA excluiu_folha \quit \endif
select (public.vertice_avalia_escola_application(:E::uuid,'close',
  jsonb_build_object('id',(select j->>'id' from ap)))->>'status')='closed' as encerrou \gset
\if :encerrou \else \echo FALHA encerrou \quit \endif
select pg_temp.expect_error(format('select public.vertice_avalia_escola_application(%L,%L,%L)', :E, 'save_sheets',
  jsonb_build_object('id',(select j->>'id' from ap),'sheets',jsonb_build_array(
    jsonb_build_object('label','Ana Souza','registration','2029001','variant','A','objective','{}'::jsonb)))::text), '23514');

-- 12. Nenhuma leitura direta das tabelas novas
set role authenticated;
select pg_temp.expect_error('select * from public.vertice_avalia_escola_applications', '42501');
select pg_temp.expect_error('select * from public.vertice_avalia_escola_issued_papers', '42501');
select pg_temp.expect_error('select * from public.vertice_avalia_escola_reviews', '42501');
reset role;
\echo AVALIA_ESCOLA_APLICACAO_SQL_TESTS_OK
