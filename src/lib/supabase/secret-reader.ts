import type { SupabaseClient } from '@supabase/supabase-js'

import { supabaseAdmin } from '@/lib/flows/admin-client'

/**
 * Client for reading the secret columns that the `authenticated` role
 * cannot SELECT (migration 070):
 *
 *   - whatsapp_config.access_token, whatsapp_config.verify_token
 *   - ai_configs.api_key, ai_configs.embeddings_api_key
 *
 * Any account member's session could otherwise read the ciphertext of
 * these columns straight from the browser, viewers included. Now only
 * server code holding the service-role key can, through this client.
 *
 * This client bypasses RLS. Callers MUST filter by an `account_id`
 * that the server itself resolved for the caller (requireRole,
 * getCurrentAccount, resolveProfileAccountId, the API-key context or
 * the webhook routing), never one taken from the request.
 */
export function secretReader(): SupabaseClient {
  return supabaseAdmin()
}
