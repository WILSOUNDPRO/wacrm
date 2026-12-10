import { NextResponse } from 'next/server'

import { logAudit } from '@/lib/audit/log'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { isPlatformOperator } from '@/lib/platform/operator-auth'
import { reencryptAll } from '@/lib/platform/reencrypt'

// A large install can have many rows; give the walk room.
export const maxDuration = 300

/**
 * POST /api/platform/reencrypt — platform operator only
 * (PLATFORM_OPERATOR_TOKEN). Rewrites stored secrets under the current
 * ENCRYPTION_KEY after a rotation. See docs/encryption-key-rotation.md.
 * The report holds counts and row ids only, never a value.
 */
export async function POST(request: Request) {
  if (!isPlatformOperator(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const report = await reencryptAll(supabaseAdmin())
    await logAudit({
      accountId: null,
      actorType: 'platform_admin',
      action: 'secrets.reencrypted',
      metadata: {
        rewritten: report.rewritten,
        current: report.current,
        unreadable: report.unreadable.length,
      },
      request,
    })
    return NextResponse.json(report)
  } catch (err) {
    console.error('[platform/reencrypt] failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Re-encryption stopped; see server logs' }, { status: 500 })
  }
}
