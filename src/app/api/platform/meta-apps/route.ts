import { randomBytes } from 'node:crypto'
import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { isPlatformOperator } from '@/lib/platform/operator-auth'
import { encrypt } from '@/lib/whatsapp/encryption'

/**
 * Platform-operator endpoint for dedicated Meta Apps (migration 073).
 * Not reachable by account members: it needs PLATFORM_OPERATOR_TOKEN.
 *
 * POST  { label, app_id, app_secret, verify_token? }
 *       Registers a client's own Meta App and returns its webhook URL.
 * PUT   { phone_number_id, meta_app_id | null }
 *       Links a connected number to that app (null: back to the
 *       platform app). The number's events are then only accepted on
 *       the app's own webhook URL.
 *
 * Secrets are encrypted before storage and never returned.
 */

function unauthorized() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max
    ? v.trim()
    : null
}

function siteUrl(request: Request): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).replace(/\/$/, '')
}

export async function POST(request: Request) {
  if (!isPlatformOperator(request)) return unauthorized()
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const label = str(body?.label, 200)
  const appId = str(body?.app_id, 64)
  const appSecret = str(body?.app_secret, 256)
  const verifyToken = body?.verify_token == null ? null : str(body.verify_token, 256)
  if (!label || !appId || !/^\d+$/.test(appId) || !appSecret) {
    return NextResponse.json(
      { error: 'label, app_id (digits) and app_secret are required' },
      { status: 400 },
    )
  }
  if (body?.verify_token != null && !verifyToken) {
    return NextResponse.json({ error: 'verify_token is invalid' }, { status: 400 })
  }

  const webhookKey = randomBytes(32).toString('base64url')
  const { data, error } = await supabaseAdmin()
    .from('meta_apps')
    .insert({
      label,
      app_id: appId,
      app_secret: encrypt(appSecret),
      verify_token: verifyToken ? encrypt(verifyToken) : null,
      webhook_key: webhookKey,
    })
    .select('id, label, app_id, created_at')
    .single()

  if (error || !data) {
    if (error?.code === '23505') {
      return NextResponse.json({ error: 'This Meta App is already registered' }, { status: 409 })
    }
    console.error('[platform/meta-apps] insert failed:', error?.message)
    return NextResponse.json({ error: 'Could not register the app' }, { status: 500 })
  }

  await logAudit({
    accountId: null,
    actorType: 'platform_admin',
    action: 'meta_app.registered',
    targetType: 'meta_app',
    targetId: data.id,
    metadata: { label, app_id: appId },
    request,
  })

  return NextResponse.json(
    { ...data, webhook_url: `${siteUrl(request)}/api/whatsapp/webhook/${webhookKey}` },
    { status: 201 },
  )
}

export async function PUT(request: Request) {
  if (!isPlatformOperator(request)) return unauthorized()
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const phoneNumberId = str(body?.phone_number_id, 64)
  const metaAppId = body?.meta_app_id === null ? null : str(body?.meta_app_id, 64)
  if (!phoneNumberId || (body?.meta_app_id !== null && !metaAppId)) {
    return NextResponse.json(
      { error: 'phone_number_id and meta_app_id (uuid or null) are required' },
      { status: 400 },
    )
  }

  const { data, error } = await supabaseAdmin()
    .from('whatsapp_config')
    .update({ meta_app_id: metaAppId })
    .eq('phone_number_id', phoneNumberId)
    .select('account_id')
    .maybeSingle()

  if (error) {
    console.error('[platform/meta-apps] link failed:', error.message)
    return NextResponse.json({ error: 'Could not link the number' }, { status: 400 })
  }
  if (!data) return NextResponse.json({ error: 'Number not found' }, { status: 404 })

  await logAudit({
    accountId: data.account_id,
    actorType: 'platform_admin',
    action: 'meta_app.number_linked',
    targetType: 'whatsapp_config',
    targetId: phoneNumberId,
    metadata: { meta_app_id: metaAppId },
    request,
  })

  return NextResponse.json({ ok: true, phone_number_id: phoneNumberId, meta_app_id: metaAppId })
}
