ALTER TABLE public.users ADD COLUMN IF NOT EXISTS avatar_key text;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_lookup_idx
  ON public.password_reset_tokens(token_hash, expires_at)
  WHERE used_at IS NULL;

ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'not_required'
  CHECK (payment_status IN ('not_required', 'pending', 'paid', 'failed', 'refunded'));
