-- ============================================================
-- 073_meta_apps.sql
--
-- Dedicated Meta Apps, each with its own webhook URL.
--
-- Until now every Meta App secret lived in META_APP_SECRET and the
-- webhook accepted a delivery signed by ANY of them, then routed it by
-- the phone_number_id in the body. Whoever controls one of those apps
-- could therefore sign events for another account's number
-- (docs/phase-01/SECURITY_AUDIT.md, S1).
--
-- Now:
--   - /api/whatsapp/webhook (META_APP_SECRET) reaches only numbers with
--     meta_app_id IS NULL: the platform's own app, as before.
--   - A client's own Meta App is registered here and gets the URL
--     /api/whatsapp/webhook/<webhook_key>. It is verified with that
--     app's secret only and reaches only numbers whose meta_app_id
--     points to it.
--
-- Rows are managed by the platform operator (service role) for now; a
-- Super Admin screen comes later. Secrets are AES-256-GCM encrypted by
-- the app (same encrypt() as whatsapp_config.access_token).
--
-- Additive and idempotent. Existing numbers keep meta_app_id NULL, so
-- nothing changes for them.
-- ============================================================

CREATE TABLE IF NOT EXISTS meta_apps (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label         TEXT NOT NULL,
  app_id        TEXT NOT NULL UNIQUE,
  app_secret    TEXT NOT NULL,          -- encrypted
  verify_token  TEXT,                   -- encrypted
  -- Random, URL-safe, 32+ chars: part of the webhook URL given to Meta.
  webhook_key   TEXT NOT NULL UNIQUE
                CHECK (webhook_key ~ '^[A-Za-z0-9_-]{32,128}$'),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE meta_apps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON meta_apps FROM anon, authenticated;
GRANT ALL ON meta_apps TO service_role;

DROP TRIGGER IF EXISTS set_updated_at ON meta_apps;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON meta_apps
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS meta_app_id UUID REFERENCES meta_apps(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_whatsapp_config_meta_app
  ON whatsapp_config (meta_app_id);

-- 070 made whatsapp_config SELECT a column allow-list; the new column is
-- not secret, so the settings screen may read it.
GRANT SELECT (meta_app_id) ON whatsapp_config TO authenticated;
