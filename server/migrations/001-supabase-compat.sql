-- Integrate the EventFlow API's password/JWT auth with the existing
-- Supabase PostgreSQL event schema. Existing profile/event/ticket IDs and
-- rows are preserved. App-owned passwords live only in public.users.
CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text,
  role text NOT NULL CHECK (role IN ('attendee', 'organizer')),
  avatar text,
  organization text,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.users(id, name, email, password_hash, role, avatar, organization, created_at)
SELECT id, name, lower(email), NULL, role::text, avatar_url, organization, created_at
FROM public.profiles
ON CONFLICT (id) DO NOTHING;

-- Profiles can now represent accounts created by the EventFlow API. Existing
-- Supabase Auth users remain untouched and are password-verified by the API
-- the first time they sign in, then copied into public.users.password_hash.
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_id_fkey;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id)
  REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE public.events
  ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  entity_type text,
  entity_id uuid,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_inbox_idx
  ON public.notifications(user_id, created_at DESC);
