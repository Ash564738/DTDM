-- User credential hashes and per-user notifications are served only through
-- the trusted EventFlow API, never via Supabase's public Data API.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.users, public.notifications FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.eventflow_api_migrations FROM PUBLIC, anon, authenticated;
