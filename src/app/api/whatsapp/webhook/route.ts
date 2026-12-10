import {
  PLATFORM_SCOPE,
  handleWebhookGet,
  handleWebhookPost,
} from '@/lib/whatsapp/webhook-route'

// The `after()` callback in POST runs within this route's max duration.
// Inbound processing can fan out to per-media Meta verification calls, so
// give it headroom beyond the platform default (Vercel clamps this to the
// plan's ceiling). Tune as needed.
export const maxDuration = 60

/**
 * Webhook for the platform's own Meta App(s) (secrets in META_APP_SECRET).
 * Reaches only numbers with no dedicated app; see
 * `src/lib/whatsapp/webhook-route.ts` and docs/multi-waba.md.
 */
export async function GET(request: Request) {
  return handleWebhookGet(request, PLATFORM_SCOPE)
}

export async function POST(request: Request) {
  return handleWebhookPost(request, PLATFORM_SCOPE)
}
