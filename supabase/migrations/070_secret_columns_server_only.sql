-- ============================================================
-- 070_secret_columns_server_only.sql
--
-- Secret columns become unreadable from the browser.
--
-- Until now any member of an account (viewer included) could SELECT
-- the encrypted WhatsApp access token, the webhook verify token and
-- the AI provider keys of their account, straight from the Supabase
-- client: the SELECT policies are row-level (`is_account_member`),
-- and the settings screen even did `select('*')`. The values are
-- AES-256-GCM ciphertext, but a leak of ENCRYPTION_KEY would then
-- expose every token a member ever downloaded.
--
-- After this migration the `authenticated` and `anon` roles can only
-- read the non-secret columns. Server code reads the secrets through
-- the service-role client (`src/lib/supabase/secret-reader.ts`), always
-- filtered by an account id it resolved itself.
--
-- Secret columns (no SELECT for authenticated/anon):
--   whatsapp_config.access_token, whatsapp_config.verify_token
--   ai_configs.api_key, ai_configs.embeddings_api_key
--
-- IMPORTANT for later migrations: column grants are an allow-list.
-- A new column added to either table is NOT readable by the browser
-- until it is added to the GRANT SELECT list in a new migration.
-- `src/lib/auth/secret-columns-migration.test.ts` fails when a column
-- is in neither list.
--
-- Additive and idempotent. No data is changed or removed. INSERT,
-- UPDATE and DELETE privileges are untouched (067 already limits
-- whatsapp_config writes), and RLS policies stay as they are.
-- ============================================================

-- The settings screen only needs to know whether a verify token is
-- saved, to show "saved" instead of an empty box. Expose that as a
-- boolean instead of the ciphertext.
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS has_verify_token BOOLEAN
  GENERATED ALWAYS AS (verify_token IS NOT NULL) STORED;

REVOKE SELECT ON whatsapp_config FROM anon, authenticated;
GRANT SELECT (
  id,
  user_id,
  account_id,
  phone_number_id,
  waba_id,
  status,
  connected_at,
  created_at,
  updated_at,
  registered_at,
  subscribed_apps_at,
  last_registration_error,
  mirror_inbound_media,
  has_verify_token
) ON whatsapp_config TO authenticated;

REVOKE SELECT ON ai_configs FROM anon, authenticated;
GRANT SELECT (
  id,
  account_id,
  created_by,
  provider,
  model,
  base_url,
  system_prompt,
  is_active,
  auto_reply_enabled,
  auto_reply_max_per_conversation,
  handoff_agent_id,
  created_at,
  updated_at
) ON ai_configs TO authenticated;
