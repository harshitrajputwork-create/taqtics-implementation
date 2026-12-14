-- Personal access tokens for the tracker's MCP server (/api/mcp), so Claude can read the tracker and
-- add notes as the person who made the token. Only a SHA-256 hash is stored; the token is shown once.
-- Members and admins make, see and revoke their own tokens. The MCP endpoint checks tokens with the
-- service key, so nobody else ever reads another person's token rows.
BEGIN;

CREATE TABLE public.mcp_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  token_hint text NOT NULL CHECK (token_hint ~ '^[A-Za-z0-9_-]{4}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX mcp_tokens_user ON public.mcp_tokens (user_id, created_at DESC);

ALTER TABLE public.mcp_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, name, token_hint, created_at, last_used_at, revoked_at) ON public.mcp_tokens TO authenticated;
GRANT INSERT (name, token_hash, token_hint) ON public.mcp_tokens TO authenticated;
GRANT UPDATE (revoked_at) ON public.mcp_tokens TO authenticated;
CREATE POLICY mcp_tokens_read ON public.mcp_tokens FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY mcp_tokens_insert ON public.mcp_tokens FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT private.workspace_role()) IN ('admin', 'member'));
CREATE POLICY mcp_tokens_revoke ON public.mcp_tokens FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

COMMIT;
