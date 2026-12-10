import { supabaseAdmin } from '@/lib/flows/admin-client'
import { getClientIp } from '@/lib/rate-limit'

/**
 * Append-only audit trail (migration 071).
 *
 * Call after a sensitive action has succeeded. Never pass a secret
 * (token, key, password, invite token) in `metadata`. Recording is
 * best effort: a failure is logged and swallowed, so an audit outage
 * never breaks the action itself.
 */

export type AuditActorType = 'user' | 'api_key' | 'system' | 'platform_admin'

export type AuditAction =
  | 'account.renamed'
  | 'account.ownership_transferred'
  | 'account.left'
  | 'member.role_changed'
  | 'member.removed'
  | 'invitation.created'
  | 'invitation.revoked'
  | 'invitation.redeemed'
  | 'api_key.created'
  | 'api_key.revoked'
  | 'whatsapp.config_saved'
  | 'whatsapp.config_deleted'
  | 'ai.config_saved'
  | 'ai.config_deleted'
  | 'webhook_endpoint.created'
  | 'webhook_endpoint.updated'
  | 'webhook_endpoint.deleted'
  | 'meta_app.registered'
  | 'meta_app.number_linked'
  | 'secrets.reencrypted'

export interface AuditEntry {
  accountId: string | null
  actorUserId?: string | null
  actorType?: AuditActorType
  action: AuditAction
  targetType?: string
  targetId?: string | null
  metadata?: Record<string, unknown>
  /** The incoming request, to record the caller's IP and user agent. */
  request?: Request
}

const MAX_UA = 300

export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    const { error } = await supabaseAdmin()
      .from('audit_logs')
      .insert({
        account_id: entry.accountId,
        actor_user_id: entry.actorUserId ?? null,
        actor_type: entry.actorType ?? 'user',
        action: entry.action,
        target_type: entry.targetType ?? null,
        target_id: entry.targetId ?? null,
        metadata: entry.metadata ?? {},
        ip: entry.request ? getClientIp(entry.request) : null,
        user_agent: entry.request?.headers.get('user-agent')?.slice(0, MAX_UA) ?? null,
      })
    if (error) console.error('[audit] insert failed:', entry.action, error.message)
  } catch (err) {
    console.error('[audit] insert failed:', entry.action, err instanceof Error ? err.message : err)
  }
}
