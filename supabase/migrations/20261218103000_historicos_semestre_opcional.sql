-- Matrizes e Integralização 360° — históricos: semestre da disciplina opcional.
-- Causa raiz: a coluna semester de vertice_student_transcript_entries nasceu
-- (20261217220000) como "text not null check (semester ~ '^\d{4}/[12]$')".
-- O layout SIMPLES do e-ORBIT (hist) preenche o semestre da coluna
-- ANO/SEMESTRE do próprio documento, mas o Histórico Escolar DETALHADO
-- (hisd) não tem coluna de ano/semestre por disciplina — a tabela dele é
-- PERÍODO | CÓDIGO | DISCIPLINA | TIPO | CRÉDITOS | C.H. | notas | FALTAS |
-- SITUAÇÃO. A gravação de qualquer histórico hisd violava a check
-- vertice_student_transcript_entries_semester_check e a confirmação falhava
-- para todos os alunos (verificado em produção em 2026-12-18).
-- Correção: semester passa a aceitar NULL (a fonte não declara o semestre da
-- disciplina), mantida a validação do formato AAAA/1 ou AAAA/2 para os
-- valores preenchidos — o mesmo desenho que esta etapa já usa no cabeçalho
-- (entry_semester: check (entry_semester is null or entry_semester ~
-- '^\d{4}/[12]$')). Nenhum semestre é inventado a partir do período do
-- curso nem do semestre de ingresso: isso corromperia o dado.
-- O cliente (parser hisd) passa a gravar null em vez de ''.
-- APLICAÇÃO MANUAL na Supabase após o merge, registrando a versão
-- (supabase/MIGRACOES.md). Idempotente.
begin;
do $$ begin
 if to_regclass('vertice_private.vertice_student_transcript_entries') is null then
  raise exception 'Pré-requisito ausente: históricos (20261217220000).'; end if;
end $$;

alter table vertice_private.vertice_student_transcript_entries
 alter column semester drop not null;

do $$
declare c record;
begin
 -- Remove qualquer check de semester que não admita NULL (a original,
 -- auto-nomeada vertice_student_transcript_entries_semester_check, inclusive).
 for c in
  select conname from pg_constraint
  where conrelid = 'vertice_private.vertice_student_transcript_entries'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%semester%'
    and pg_get_constraintdef(oid) not ilike '%is null%'
 loop
  execute format('alter table vertice_private.vertice_student_transcript_entries drop constraint %I', c.conname);
 end loop;
 if not exists (select 1 from pg_constraint
   where conrelid = 'vertice_private.vertice_student_transcript_entries'::regclass
     and conname = 'vertice_student_transcript_entries_semester_formato_check') then
  alter table vertice_private.vertice_student_transcript_entries
   add constraint vertice_student_transcript_entries_semester_formato_check
   check (semester is null or semester ~ '^\d{4}/[12]$');
 end if;
end $$;
commit;
