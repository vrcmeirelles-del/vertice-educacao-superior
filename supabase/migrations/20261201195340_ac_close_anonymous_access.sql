-- AC/Estágio passaram ao portal do estudante (função vertice-student-portal, sessão por link).
-- O acesso anônimo direto deixa de ser necessário e é fechado.
revoke execute on function public.vertice_ac_student_login(text, text, uuid) from public, anon, authenticated;
revoke execute on function public.vertice_ac_student_submit(uuid, uuid, uuid, text, text, integer, text) from public, anon, authenticated;
revoke execute on function public.vertice_ac_student_submissions(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vertice_ac_student_login(text, text, uuid) to service_role;
grant execute on function public.vertice_ac_student_submit(uuid, uuid, uuid, text, text, integer, text) to service_role;
grant execute on function public.vertice_ac_student_submissions(uuid, uuid) to service_role;
-- Upload de comprovante agora usa URL assinada emitida pela função; a política anônima fica restrita ao service_role.
alter policy ac_submission_upload_anon on storage.objects to service_role;
