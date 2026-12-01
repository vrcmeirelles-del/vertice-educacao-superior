-- O e-mail informado pelo aluno é só destino do link (não autentica). Guardamos o digest do destino e o IP
-- da solicitação para auditoria; nunca o endereço em claro.
alter table public.vertice_student_access_tokens add column if not exists delivery_email_digest text;
alter table public.vertice_student_access_tokens add column if not exists requested_ip text;
alter table public.vertice_student_access_tokens add column if not exists delivery_differs boolean;
