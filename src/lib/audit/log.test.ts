import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  inserted: [] as Record<string, unknown>[],
  mode: 'ok' as 'ok' | 'error' | 'throw',
}))

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => {
    if (h.mode === 'throw') throw new Error('no service role key')
    return {
      from: () => ({
        insert: async (row: Record<string, unknown>) => {
          h.inserted.push(row)
          return { error: h.mode === 'error' ? { message: 'boom' } : null }
        },
      }),
    }
  },
}))

import { logAudit } from './log'

describe('logAudit', () => {
  beforeEach(() => {
    h.inserted = []
    h.mode = 'ok'
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('records the caller and request origin', async () => {
    const request = new Request('http://localhost/x', {
      headers: { 'x-real-ip': '203.0.113.7', 'user-agent': 'test-agent' },
    })
    await logAudit({
      accountId: 'acc-1',
      actorUserId: 'user-1',
      action: 'member.removed',
      targetId: 'user-2',
      request,
    })
    expect(h.inserted[0]).toMatchObject({
      account_id: 'acc-1',
      actor_user_id: 'user-1',
      actor_type: 'user',
      action: 'member.removed',
      ip: '203.0.113.7',
      user_agent: 'test-agent',
    })
  })

  it.each(['error', 'throw'] as const)(
    'never fails the action when the write %s',
    async (mode) => {
      h.mode = mode
      await expect(
        logAudit({ accountId: 'acc-1', action: 'api_key.revoked' }),
      ).resolves.toBeUndefined()
      expect(console.error).toHaveBeenCalled()
    },
  )
})
