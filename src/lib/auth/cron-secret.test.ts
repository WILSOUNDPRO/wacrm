import { describe, it, expect } from 'vitest'
import { suppliedCronSecret } from './cron-secret'

const req = (headers: Record<string, string>) =>
  new Request('https://example.test/api/automations/cron', { headers })

describe('suppliedCronSecret', () => {
  it('reads x-cron-secret', () => {
    expect(suppliedCronSecret(req({ 'x-cron-secret': 'abc' }))).toBe('abc')
  })
  it('reads a Bearer token (Vercel Cron)', () => {
    expect(suppliedCronSecret(req({ authorization: 'Bearer abc' }))).toBe('abc')
  })
  it('prefers x-cron-secret when both are present', () => {
    expect(
      suppliedCronSecret(req({ 'x-cron-secret': 'a', authorization: 'Bearer b' })),
    ).toBe('a')
  })
  it('returns an empty string when nothing usable is sent', () => {
    expect(suppliedCronSecret(req({}))).toBe('')
    expect(suppliedCronSecret(req({ authorization: 'Basic abc' }))).toBe('')
  })
})
