-- Matrizes e Integralização 360° — HOTFIX: a CHECK constraint da coluna
-- action da auditoria de matrizes não conhece 'update_metadata'
-- (PR #371) nem 'duplicate_codes_pendency' (PR #370).
--
-- Erro em produção (2026-12-18, ao salvar os metadados de um rascunho
-- pela ação 'update_metadata' do PR #371, com a migração
-- 20261218220000 já aplicada):
--   new row for relation "vertice_curricular_matrix_audit" violates
--   check constraint "vertice_curricular_matrix_audit_action_check"
--
-- Causa: a tabela vertice_private.vertice_curricular_matrix_audit foi
-- criada na migração 20261217210000 com
--   action text not null check (action in ('ac_adjustment','publish','archive'))
-- e nenhuma migração posterior recriou essa constraint. Desde então, a
-- RPC public.vertice_curricular_matrices passou a gravar dois eventos
-- novos nessa tabela:
--   * 'duplicate_codes_pendency' — migração 20261218210000 (PR #370):
--     a publicação de matriz oficial do e-ORBIT com código repetido
--     grava a pendência em auditoria. Também quebraria em produção na
--     primeira publicação nessas condições (bug latente, mesmo tipo);
--   * 'update_metadata' — migração 20261218220000 (PR #371): a edição
--     de metadados de rascunho grava o evento com antes/depois. É o
--     erro já observado em produção.
-- Inventário completo dos eventos que qualquer versão da RPC grava
-- (conferido em 20261217210000, 20261218190000, 20261218210000 e
-- 20261218220000): 'ac_adjustment', 'publish', 'archive',
-- 'duplicate_codes_pendency' e 'update_metadata'. As ações 'save_draft'
-- e 'new_version' NÃO gravam linha de auditoria em nenhuma versão, por
-- isso não entram na lista. Nenhuma outra tabela de auditoria/eventos
-- é alimentada por esta RPC — só vertice_curricular_matrix_audit.
--
-- O que esta migração faz: recria SOMENTE a constraint
-- vertice_curricular_matrix_audit_action_check com a lista completa:
--   ('ac_adjustment','publish','archive',
--    'duplicate_codes_pendency','update_metadata')
-- Nenhum valor já permitido é removido e nenhuma linha é alterada: as
-- linhas existentes já satisfazem a lista nova, que é superconjunto da
-- antiga, então a validação da constraint recriada passa. Sem mudança
-- de código nem de RPC — o front-end já sabe exibir os dois eventos
-- (MatrizesIntegralizacao.tsx trata 'update_metadata' e
-- 'duplicate_codes_pendency' na leitura da auditoria).
--
-- Aplicação: manual na Supabase após o merge, registrando a versão do
-- nome do arquivo em supabase_migrations.schema_migrations (ver
-- supabase/MIGRACOES.md). NÃO aplicada por este PR.
-- Idempotente: se a constraint vigente já contém os cinco valores, o
-- bloco não faz nada; reaplicar não muda dados.
--
-- Pré-checagem (esperado ANTES: a definição mostra só os 3 valores
-- originais, sem 'update_metadata' nem 'duplicate_codes_pendency'):
--   select c.conname, pg_get_constraintdef(c.oid)
--     from pg_constraint c
--     join pg_class t on t.oid = c.conrelid
--     join pg_namespace n on n.oid = t.relnamespace
--    where n.nspname = 'vertice_private'
--      and t.relname = 'vertice_curricular_matrix_audit'
--      and c.contype = 'c';
-- Pós-checagem (esperado DEPOIS: true nos dois):
--   select pg_get_constraintdef(c.oid) like '%update_metadata%'
--     from pg_constraint c
--     join pg_class t on t.oid = c.conrelid
--     join pg_namespace n on n.oid = t.relnamespace
--    where n.nspname = 'vertice_private'
--      and t.relname = 'vertice_curricular_matrix_audit'
--      and c.conname = 'vertice_curricular_matrix_audit_action_check';
--   select pg_get_constraintdef(c.oid) like '%duplicate_codes_pendency%'
--     from pg_constraint c
--     join pg_class t on t.oid = c.conrelid
--     join pg_namespace n on n.oid = t.relnamespace
--    where n.nspname = 'vertice_private'
--      and t.relname = 'vertice_curricular_matrix_audit'
--      and c.conname = 'vertice_curricular_matrix_audit_action_check';
--
-- Rollback (manual): recriar a constraint com a lista original de 3
-- valores — só é possível se ainda não houver linhas de auditoria com
-- 'update_metadata' ou 'duplicate_codes_pendency':
--   alter table vertice_private.vertice_curricular_matrix_audit
--     drop constraint vertice_curricular_matrix_audit_action_check;
--   alter table vertice_private.vertice_curricular_matrix_audit
--     add constraint vertice_curricular_matrix_audit_action_check
--     check (action in ('ac_adjustment','publish','archive'));

begin;

do $$
begin
 if to_regclass('vertice_private.vertice_curricular_matrix_audit') is null then
  raise exception 'Pré-requisito ausente: tabela de auditoria de matrizes (migração 20261217210000).';
 end if;
end $$;

-- Recria a CHECK da coluna action com a lista completa de eventos que
-- a RPC grava. Localiza a constraint vigente pelo catálogo (o nome é o
-- gerado na criação da tabela: vertice_curricular_matrix_audit_action_check),
-- sem presumir o nome.
do $$
declare
 v_name text;
 v_def text;
begin
 select c.conname, pg_get_constraintdef(c.oid) into v_name, v_def
   from pg_constraint c
   join pg_class t on t.oid = c.conrelid
   join pg_namespace n on n.oid = t.relnamespace
  where n.nspname = 'vertice_private'
    and t.relname = 'vertice_curricular_matrix_audit'
    and c.contype = 'c'
    and pg_get_constraintdef(c.oid) like '%action%';
 if v_name is null then
  raise exception 'Constraint de action da auditoria de matrizes não encontrada.';
 end if;
 if v_def like '%update_metadata%' and v_def like '%duplicate_codes_pendency%' then
  raise notice 'Constraint % já contém os cinco valores; nada a fazer.', v_name;
 else
  execute format('alter table vertice_private.vertice_curricular_matrix_audit drop constraint %I', v_name);
  execute 'alter table vertice_private.vertice_curricular_matrix_audit'
       || ' add constraint vertice_curricular_matrix_audit_action_check'
       || ' check (action in (''ac_adjustment'',''publish'',''archive'','
       || '''duplicate_codes_pendency'',''update_metadata''))';
 end if;
end $$;

commit;
