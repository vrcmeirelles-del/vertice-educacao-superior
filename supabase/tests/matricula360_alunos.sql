-- Testes da acolhida de alunos vindos do Matrícula 360° (migração 20261207120000). Dados fictícios; tudo é revertido (rollback).
begin;
insert into auth.users(id,email,email_confirmed_at) values
('19000000-0000-4000-8000-0000000000a1','t-m360a-master@example.invalid',now()),
('19000000-0000-4000-8000-0000000000a2','t-m360a-gestor@example.invalid',now()),
('19000000-0000-4000-8000-0000000000a3','t-m360a-equipe@example.invalid',now());
insert into public.vertice_admins(user_id) values ('19000000-0000-4000-8000-0000000000a1');
insert into public.vertice_institutions(id,name) values
('29000000-0000-4000-8000-0000000000aa','IES Alunos A (teste)'),('29000000-0000-4000-8000-0000000000ab','IES Alunos B (teste)');
insert into public.vertice_memberships(user_id,institution_id,role) values
('19000000-0000-4000-8000-0000000000a2','29000000-0000-4000-8000-0000000000aa','gestor'),
('19000000-0000-4000-8000-0000000000a3','29000000-0000-4000-8000-0000000000aa','equipe');
insert into public.vertice_courses(id,institution_id,name,code) values
('39000000-0000-4000-8000-0000000000d1','29000000-0000-4000-8000-0000000000aa','Direito (teste)','DIR'),
('39000000-0000-4000-8000-0000000000e1','29000000-0000-4000-8000-0000000000aa','Pedagogia (teste)','PED'),
('39000000-0000-4000-8000-0000000000e2','29000000-0000-4000-8000-0000000000aa','Pedagogia EAD (teste)','ped'),
('39000000-0000-4000-8000-0000000000f1','29000000-0000-4000-8000-0000000000ab','Direito B (teste)','DIR');

create function pg_temp.as_user(u text, aal text default 'aal2') returns void language sql as $$
 select set_config('request.jwt.claims', json_build_object('sub',u,'aal',aal,'role','authenticated')::text, true) $$;
create function pg_temp.ok(p boolean, label text) returns void language plpgsql as $$
begin if p is distinct from true then raise exception 'FAIL %', label; end if; end $$;
create function pg_temp.fails(sql text, code text, label text) returns void language plpgsql as $$
begin
 begin execute sql; exception when others then if sqlstate = code then return; end if;
  raise exception 'FAIL %: esperado %, obtido % (%)', label, code, sqlstate, sqlerrm; end;
 raise exception 'FAIL %: operação permitida', label;
end $$;
-- Evento de efetivação/atualização (hash fictício de CPF: 64 hex).
create function pg_temp.ev(id bigint, aluno bigint, tipo text default 'efetivada', codigo text default 'DIR', mat text default null,
  email text default null, nome text default null, hash text default null, aceita boolean default true, situacao text default 'efetivada') returns jsonb
language sql as $$ select jsonb_build_object('evento_id', id, 'tipo', tipo, 'm360_id', aluno, 'situacao', situacao,
  'nome', coalesce(nome, 'Aluno ' || aluno), 'email', coalesce(email, 'aluno' || aluno || '@exemplo.invalid'), 'cpf_hash', coalesce(hash, repeat(to_hex(aluno % 16), 64)),
  'numero_matricula', coalesce(mat, 'M' || aluno), 'codigo_vertice', codigo, 'aceita_email', aceita) $$;
create function pg_temp.apply1(e jsonb) returns jsonb language sql as $$
  select public.vertice_m360_alunos_apply('29000000-0000-4000-8000-0000000000aa', jsonb_build_array(e))->0 $$;
-- Resultado de cada aplicação fica guardado e é conferido no comando seguinte (o mesmo comando não enxerga a própria gravação).
create table pg_temp.res(k serial primary key, r jsonb);
grant all on pg_temp.res, pg_temp.res_k_seq to service_role;
grant execute on function pg_temp.as_user(text,text), pg_temp.ok(boolean,text), pg_temp.fails(text,text,text) to authenticated, service_role;
grant execute on function pg_temp.ev(bigint,bigint,text,text,text,text,text,text,boolean,text), pg_temp.apply1(jsonb) to service_role;

-- ------------------------------------------------ vínculo e permissões
set local role authenticated;
select pg_temp.as_user('19000000-0000-4000-8000-0000000000a2');
select pg_temp.fails($q$select public.vertice_m360_alunos_configure('29000000-0000-4000-8000-0000000000aa','https://abcdefghijklmnopqrst.supabase.co','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('ab',32))$q$,'42501','gestor não vincula');
select pg_temp.ok((public.vertice_m360_alunos_status('29000000-0000-4000-8000-0000000000aa')->>'configured')::boolean = false,'gestor vê o status sem vínculo');
select pg_temp.fails($q$select public.vertice_m360_alunos_status('29000000-0000-4000-8000-0000000000ab')$q$,'42501','gestor não vê outra instituição');
select pg_temp.fails($q$select public.vertice_m360_alunos_options('29000000-0000-4000-8000-0000000000aa',true,true,true)$q$,'22023','opções sem vínculo');
select pg_temp.fails($q$select public.vertice_m360_alunos_claim('29000000-0000-4000-8000-0000000000aa')$q$,'42501','sessão comum não lê a credencial');
select pg_temp.fails($q$select public.vertice_m360_alunos_apply('29000000-0000-4000-8000-0000000000aa','[]')$q$,'42501','sessão comum não grava alunos');
select pg_temp.fails($q$select public.vertice_m360_alunos_commit('29000000-0000-4000-8000-0000000000aa',0)$q$,'42501','sessão comum não mexe no cursor');
select pg_temp.fails($q$select public.vertice_m360_alunos_due()$q$,'42501','sessão comum não lista instituições');
select pg_temp.fails($q$select * from vertice_private.m360_students$q$,'42501','correspondência não é legível');
select pg_temp.as_user('19000000-0000-4000-8000-0000000000a3');
select pg_temp.fails($q$select public.vertice_m360_alunos_status('29000000-0000-4000-8000-0000000000aa')$q$,'42501','equipe não vê');
select pg_temp.as_user('19000000-0000-4000-8000-0000000000a1','aal1');
select pg_temp.fails($q$select public.vertice_m360_alunos_configure('29000000-0000-4000-8000-0000000000aa','https://abcdefghijklmnopqrst.supabase.co','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('ab',32))$q$,'42501','Master sem segundo fator não vincula');
select pg_temp.as_user('19000000-0000-4000-8000-0000000000a1');
select pg_temp.fails($q$select public.vertice_m360_alunos_configure('29000000-0000-4000-8000-0000000000aa','https://abcdefghijklmnopqrst.supabase.co','sb_secret_ficticia_0123456789abcdef','m360_'||repeat('ab',32))$q$,'22023','chave secreta no lugar da publicável');
select pg_temp.fails($q$select public.vertice_m360_alunos_configure('29000000-0000-4000-8000-0000000000aa','https://abcdefghijklmnopqrst.supabase.co','sb_publishable_ficticia_0123456789abcdef','m360_123')$q$,'22023','chave de integração inválida');
select pg_temp.ok((r->>'configured')::boolean and r->>'key_prefix' = 'm360_abababa' and not (r->>'welcome_email')::boolean and not (r->>'fato_ordem_invite')::boolean
  and r::text not like '%'||repeat('ab',20)||'%','Master vincula; boas-vindas e Fato & Ordem desligados por padrão; status sem a chave')
  from (select public.vertice_m360_alunos_configure('29000000-0000-4000-8000-0000000000aa','https://abcdefghijklmnopqrst.supabase.co/','sb_publishable_ficticia_0123456789abcdef','m360_'||repeat('ab',32)) r) x;
select pg_temp.as_user('19000000-0000-4000-8000-0000000000a2');
select pg_temp.ok((r->>'welcome_email')::boolean and (r->>'fato_ordem_invite')::boolean and (r->>'enabled')::boolean,'gestor liga boas-vindas e convite')
  from (select public.vertice_m360_alunos_options('29000000-0000-4000-8000-0000000000aa',null,true,true) r) x;
reset role;
select pg_temp.ok((select count(*) = 1 from vault.secrets where name = 'm360_alunos_29000000-0000-4000-8000-0000000000aa'),'chave no cofre, separada da de indicadores');

-- ------------------------------------------------ execução (função de borda)
set local role service_role;
select pg_temp.ok((c->>'claimed')::boolean and c->>'key' = 'm360_'||repeat('ab',32) and (c->>'cursor')::bigint = 0,'reserva entrega credencial e cursor')
  from (select public.vertice_m360_alunos_claim('29000000-0000-4000-8000-0000000000aa') c) x;
select pg_temp.ok(c->>'reason' = 'running' and not (c->>'claimed')::boolean,'segunda execução simultânea é recusada')
  from (select public.vertice_m360_alunos_claim('29000000-0000-4000-8000-0000000000aa') c) x;
select pg_temp.ok(public.vertice_m360_alunos_claim('29000000-0000-4000-8000-0000000000ab')->>'reason' = 'not_configured','instituição sem vínculo');
select pg_temp.ok(public.vertice_m360_alunos_due() = array['29000000-0000-4000-8000-0000000000aa'::uuid],'rotina vê só instituições com leitura ligada');

-- Efetivada: cria o aluno no curso cujo código bate (sem diferenciar maiúsculas), pede boas-vindas e convite.
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(1, 101, codigo => 'dir'));
select pg_temp.ok(r->>'resultado' = 'acolhido' and r->>'course_id' = '39000000-0000-4000-8000-0000000000d1' and r->>'welcome' = 'enviar' and r->>'fato_ordem' = 'convidar'
  and (select count(*) = 1 from public.vertice_student_registry s where s.id = (r->>'vertice_ref')::uuid and s.enrollment_code = 'M101' and s.cpf_hash = repeat('5',64)
       and s.course_id = '39000000-0000-4000-8000-0000000000d1' and s.academic_status = 'active' and not s.verified),'efetivada acolhida no curso certo')
  from (select r from pg_temp.res order by k desc limit 1) x;
select pg_temp.ok(public.vertice_m360_alunos_mark('29000000-0000-4000-8000-0000000000aa','[{"m360_id":101,"welcome":"enviado"},{"m360_id":101,"fato_ordem":"enviado"}]') = 2
  and public.vertice_m360_alunos_mark('29000000-0000-4000-8000-0000000000aa','[{"m360_id":999,"welcome":"enviado"}]') = 0,'envios registrados; aluno desconhecido ignorado');
select pg_temp.fails($q$select public.vertice_m360_alunos_mark('29000000-0000-4000-8000-0000000000aa','[{"m360_id":101,"welcome":"talvez"}]')$q$,'22023','situação de envio inválida');
-- Releitura do mesmo evento: idempotente, sem novo e-mail nem novo convite, sem duplicar o cadastro.
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(1, 101));
select pg_temp.ok(r->>'resultado' = 'acolhido' and not r ? 'welcome' and not r ? 'fato_ordem'
  and (select count(*) = 1 from public.vertice_student_registry where enrollment_code = 'M101'),'releitura idempotente')
  from (select r from pg_temp.res order by k desc limit 1) x;
-- Atualizada: o Matrícula 360° é dono do cadastro que criou e atualiza e-mail.
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(2, 101, tipo => 'atualizada', email => 'NOVO101@exemplo.invalid'));
select pg_temp.ok(r->>'resultado' = 'acolhido' and (select email = 'novo101@exemplo.invalid' from public.vertice_student_registry where enrollment_code = 'M101'),'atualização de e-mail aplicada')
  from (select r from pg_temp.res order by k desc limit 1) x;
-- A instituição editou o nome na Vértice: o Matrícula 360° deixa de sobrescrever nome, e-mail e matrícula.
reset role;
update public.vertice_student_registry set full_name = 'Nome corrigido pela secretaria' where enrollment_code = 'M101';
set local role service_role;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(3, 101, tipo => 'atualizada', email => 'outro@exemplo.invalid', nome => 'Outro nome'));
select pg_temp.ok(r->>'resultado' = 'acolhido' and r->>'detalhe' like '%mantidos%'
  and (select full_name = 'Nome corrigido pela secretaria' and email = 'novo101@exemplo.invalid' from public.vertice_student_registry where enrollment_code = 'M101'),'edição da instituição preservada')
  from (select r from pg_temp.res order by k desc limit 1) x;

-- Pendências de curso e dados incompletos.
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(4, 102, codigo => null));
select pg_temp.ok(r->>'resultado' = 'pendente_curso' and r->>'detalhe' like '%não tem código%' and not r ? 'vertice_ref','curso sem código no Matrícula 360°')
  from (select r from pg_temp.res order by k desc limit 1) x;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(5, 103, codigo => 'MED'));
select pg_temp.ok(r->>'resultado' = 'pendente_curso' and r->>'detalhe' like '%MED%não encontrado%','código inexistente na Vértice')
  from (select r from pg_temp.res order by k desc limit 1) x;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(6, 104, codigo => 'PED'));
select pg_temp.ok(r->>'resultado' = 'pendente_curso' and r->>'detalhe' like '%repetido%','código repetido na Vértice')
  from (select r from pg_temp.res order by k desc limit 1) x;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(7, 105, hash => 'x'));
select pg_temp.ok(r->>'resultado' = 'erro' and r->>'detalhe' like '%CPF%' and r->>'detalhe' not like '%@%','sem CPF válido: erro sem dado pessoal')
  from (select r from pg_temp.res order by k desc limit 1) x;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(8, 106, situacao => 'nao_efetivada'));
select pg_temp.ok(r->>'resultado' = 'ignorado','matrícula não efetivada no momento da leitura')
  from (select r from pg_temp.res order by k desc limit 1) x;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(9, 107, aceita => false));
select pg_temp.ok(r->>'welcome' = 'sem_consentimento','sem consentimento de e-mail: não envia boas-vindas')
  from (select r from pg_temp.res order by k desc limit 1) x;
select pg_temp.ok((select count(*) = 0 from public.vertice_student_registry where enrollment_code in ('M102','M103','M104','M105','M106')),'pendências não criam aluno');

-- Aluno já cadastrado pela instituição (mesma matrícula e mesmo CPF): adota, sem duplicar nem sobrescrever.
reset role;
insert into public.vertice_student_registry(id,institution_id,course_id,enrollment_code,cpf_hash,full_name,email)
values ('49000000-0000-4000-8000-0000000000c1','29000000-0000-4000-8000-0000000000aa','39000000-0000-4000-8000-0000000000e1','2027-0108',repeat('c',64),'Cadastro da IES','ies108@exemplo.invalid'),
       ('49000000-0000-4000-8000-0000000000c2','29000000-0000-4000-8000-0000000000aa','39000000-0000-4000-8000-0000000000d1','2027-0109',repeat('d',64),'Outro aluno','ies109@exemplo.invalid');
set local role service_role;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(10, 108, mat => '2027-0108', hash => repeat('c',64)));
select pg_temp.ok(r->>'resultado' = 'acolhido' and r->>'vertice_ref' = '49000000-0000-4000-8000-0000000000c1'
  and (select full_name = 'Cadastro da IES' and course_id = '39000000-0000-4000-8000-0000000000d1' from public.vertice_student_registry where id = '49000000-0000-4000-8000-0000000000c1'),'cadastro existente adotado')
  from (select r from pg_temp.res order by k desc limit 1) x;
insert into pg_temp.res(r) select pg_temp.apply1(pg_temp.ev(11, 110, mat => '2027-0109', hash => repeat('e',64)));
select pg_temp.ok(r->>'resultado' = 'erro' and r->>'detalhe' like '%outro aluno%','matrícula de outro aluno não é sobrescrita')
  from (select r from pg_temp.res order by k desc limit 1) x;
select pg_temp.ok((select full_name = 'Outro aluno' from public.vertice_student_registry where id = '49000000-0000-4000-8000-0000000000c2'),'cadastro alheio intacto');

-- Cancelada: desativa o acesso. Removida: apaga, ou desativa quando há registro acadêmico dependente.
insert into pg_temp.res(r) select pg_temp.apply1(jsonb_build_object('evento_id', 12, 'tipo', 'cancelada', 'm360_id', 101));
select pg_temp.ok(r->>'resultado' = 'ignorado' and (select academic_status = 'cancelled' from public.vertice_student_registry where enrollment_code = 'M101'),'cancelada desativa')
  from (select r from pg_temp.res order by k desc limit 1) x;
select pg_temp.ok(pg_temp.apply1(jsonb_build_object('evento_id', 13, 'tipo', 'cancelada', 'm360_id', 555))->>'detalhe' like '%não estava%','cancelada de aluno desconhecido');
reset role;
insert into public.vertice_ac_dep(student_id) select id from public.vertice_student_registry where enrollment_code = 'M101';
set local role service_role;
insert into pg_temp.res(r) select pg_temp.apply1(jsonb_build_object('evento_id', 14, 'tipo', 'removida', 'm360_id', 101));
select pg_temp.ok(r->>'resultado' = 'erro' and (select count(*) = 1 from public.vertice_student_registry where enrollment_code = 'M101'),'removida com registro acadêmico: bloqueia e pede análise')
  from (select r from pg_temp.res order by k desc limit 1) x;
insert into pg_temp.res(r) select pg_temp.apply1(jsonb_build_object('evento_id', 15, 'tipo', 'removida', 'm360_id', 107));
select pg_temp.ok(r->>'resultado' = 'ignorado' and (select count(*) = 0 from public.vertice_student_registry where enrollment_code = 'M107'),'removida sem dependência: dados apagados')
  from (select r from pg_temp.res order by k desc limit 1) x;
select pg_temp.fails($q$select pg_temp.apply1(jsonb_build_object('evento_id', 16, 'tipo', 'outro', 'm360_id', 1))$q$,'22023','tipo de evento inválido');

-- Cursor, reprocessamento e liberação.
select public.vertice_m360_alunos_commit('29000000-0000-4000-8000-0000000000aa', 15);
select public.vertice_m360_alunos_finish('29000000-0000-4000-8000-0000000000aa', 'parcial', 'teste', '{"lidos":15}');
select pg_temp.ok((public.vertice_m360_alunos_claim('29000000-0000-4000-8000-0000000000aa')->>'claimed')::boolean,'execução liberada ao concluir');
select public.vertice_m360_alunos_finish('29000000-0000-4000-8000-0000000000aa', 'ok', 'teste', '{}');
-- Agora o curso MED existe na Vértice: reprocessar volta o cursor para antes da pendência mais antiga.
reset role;
insert into public.vertice_courses(institution_id,name,code) values ('29000000-0000-4000-8000-0000000000aa','Medicina (teste)','MED');
set local role authenticated;
select pg_temp.as_user('19000000-0000-4000-8000-0000000000a2');
select pg_temp.ok((s->>'read_cursor')::bigint = 3 and (s->'totals'->>'pendentes')::int >= 4 and s::text not like '%@%' and s::text not like '%Aluno 1%','reprocessar volta o cursor; status sem dado pessoal')
  from (select public.vertice_m360_alunos_reprocess('29000000-0000-4000-8000-0000000000aa') s) x;
reset role;
select pg_temp.ok((select count(*) = 5 from public.vertice_audit where table_name = 'vertice_m360_alunos_links' and record_id = '29000000-0000-4000-8000-0000000000aa'),'vínculo, opções, execuções e reprocessamento auditados');
set local role authenticated;
select pg_temp.as_user('19000000-0000-4000-8000-0000000000a1');
select public.vertice_m360_alunos_disconnect('29000000-0000-4000-8000-0000000000aa');
reset role;
select pg_temp.ok((select count(*) = 0 from vault.secrets where name = 'm360_alunos_29000000-0000-4000-8000-0000000000aa'),'desvincular apaga a chave do cofre');
select pg_temp.ok((select count(*) >= 2 from public.vertice_student_registry where institution_id = '29000000-0000-4000-8000-0000000000aa'),'alunos acolhidos permanecem');
select 'matricula360_alunos: todos os testes passaram' as resultado;
rollback;
