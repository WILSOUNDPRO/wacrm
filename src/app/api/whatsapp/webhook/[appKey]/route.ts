import { NextResponse } from 'next/server'

import {
  handleWebhookGet,
  handleWebhookPost,
  resolveAppScope,
} from '@/lib/whatsapp/webhook-route'

// Same budget as the platform webhook route.
export const maxDuration = 60

/**
 * Webhook for one dedicated Meta App registered in `meta_apps`
 * (migration 073). Only that app's secret is accepted, and only numbers
 * linked to that app (`whatsapp_config.meta_app_id`) are reached.
 */
type Params = { params: Promise<{ appKey: string }> }

export async function GET(request: Request, { params }: Params) {
  const scope = await resolveAppScope((await params).appKey)
  if (!scope) return NextResponse.json({ error: 'Unknown webhook' }, { status: 404 })
  return handleWebhookGet(request, scope)
}

export async function POST(request: Request, { params }: Params) {
  const scope = await resolveAppScope((await params).appKey)
  if (!scope) return NextResponse.json({ error: 'Unknown webhook' }, { status: 404 })
  return handleWebhookPost(request, scope)
}
