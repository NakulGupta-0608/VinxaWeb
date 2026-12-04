-- ==============================================================================
-- MeetScribe AI — Schema & Table Grants for Supabase Roles
-- Note: RLS remains enabled on every table, so `authenticated` users can only
-- access rows where auth.uid() = user_id. `anon` has no table grants.
-- ==============================================================================

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.match_meeting_chunks(vector(768), UUID, INTEGER, REAL) TO authenticated, service_role;
