-- Bancada do contrato do roster de aprendizagem (import_roster).
-- Apenas andaimes que a produção já possui por outras migrações/base:
-- papéis, schema auth e as funções de leitura institucional usadas nas
-- políticas RLS da migração fundacional. Os corpos sob teste
-- (learning_students, vertice_bridge_accept_roster, vertice_bridge_candidates
-- e vertice_sapiens_signal_roster) são aplicados verbatim das migrações.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA vertice_private;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
CREATE FUNCTION vertice_private.can_read_institution(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE FUNCTION vertice_private.has_role(uuid, text[]) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
CREATE TABLE public.vertice_institutions (id uuid PRIMARY KEY, name text);
CREATE TABLE public.vertice_courses (id uuid, institution_id uuid, name text, PRIMARY KEY (id, institution_id));
GRANT USAGE ON SCHEMA public, auth TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid(), auth.jwt() TO authenticated, service_role;
