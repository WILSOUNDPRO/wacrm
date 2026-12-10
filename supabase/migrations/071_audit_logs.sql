-- ============================================================
-- 071_audit_logs.sql
--
-- Append-only audit trail of sensitive actions: role changes, member
-- removal, invitations, API keys, ownership transfer, WhatsApp and AI
-- settings, outbound webhooks.
--
-- Written only by server code through the service-role client
-- (`src/lib/audit/log.ts`). The browser can read its own account's
-- entries when admin+, and can never insert, change or delete one.
-- `metadata` must never hold a secret (token, key, password).
--
-- Additive and idempotent.
-- ============================================================

CREATE TABLE IF NOT EXISTS audit_logs (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- SET NULL, not CASCADE: the trail outlives a deleted account (it is
  -- then readable by the service role only).
  account_id    UUID REFERENCES accounts(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_type    TEXT NOT NULL
                CHECK (actor_type IN ('user', 'api_key', 'system', 'platform_admin')),
  action        TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 100),
  target_type   TEXT,
  target_id     TEXT,
  metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip            TEXT,
  user_agent    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_logs_account_created_idx
  ON audit_logs (account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx
  ON audit_logs (actor_user_id, created_at DESC);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_logs_select ON audit_logs;
CREATE POLICY audit_logs_select ON audit_logs FOR SELECT
  USING (account_id IS NOT NULL AND is_account_member(account_id, 'admin'));

-- No INSERT / UPDATE / DELETE policy: with RLS on, those are refused for
-- every role but service_role. Privileges are narrowed too, so a future
-- permissive policy cannot reopen writes by accident.
REVOKE ALL ON audit_logs FROM anon, authenticated;
GRANT SELECT ON audit_logs TO authenticated;
GRANT ALL ON audit_logs TO service_role;
