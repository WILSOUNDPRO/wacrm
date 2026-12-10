import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
}))

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({ rpc: h.rpc }),
}))

import { __resetRateLimitForTests, checkRateLimit } from './rate-limit'

const OPTS = { limit: 1, windowMs: 60_000 }

describe('checkRateLimit backends', () => {
  beforeEach(() => {
    __resetRateLimitForTests()
    h.rpc.mockReset()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('stays in memory unless the shared backend is chosen', async () => {
    await checkRateLimit('k', OPTS)
    expect(h.rpc).not.toHaveBeenCalled()
  })

  it('obeys the shared counter when RATE_LIMIT_BACKEND=postgres', async () => {
    vi.stubEnv('RATE_LIMIT_BACKEND', 'postgres')
    const resetAt = new Date(Date.now() + 30_000).toISOString()
    h.rpc.mockResolvedValue({
      data: [{ allowed: false, remaining: 0, reset_at: resetAt }],
      error: null,
    })
    // The in-memory counter would allow this first call; the shared one,
    // already spent by another instance, refuses it.
    const result = await checkRateLimit('k', OPTS)
    expect(result.success).toBe(false)
    expect(h.rpc).toHaveBeenCalledWith('rate_limit_hit', {
      p_key: 'k',
      p_limit: 1,
      p_window_ms: 60_000,
    })
  })

  it('falls back to memory when the database call fails', async () => {
    vi.stubEnv('RATE_LIMIT_BACKEND', 'postgres')
    h.rpc.mockResolvedValue({ data: null, error: { message: 'down' } })
    expect((await checkRateLimit('k', OPTS)).success).toBe(true)
    expect((await checkRateLimit('k', OPTS)).success).toBe(false)
  })
})
