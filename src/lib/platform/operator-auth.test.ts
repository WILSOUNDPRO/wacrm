import { afterEach, describe, expect, it, vi } from 'vitest'

import { isPlatformOperator } from './operator-auth'

const TOKEN = 't'.repeat(40)
const req = (auth?: string) =>
  new Request('http://localhost/api/platform/meta-apps', {
    headers: auth ? { authorization: auth } : {},
  })

describe('isPlatformOperator', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('accepts only the exact bearer token', () => {
    vi.stubEnv('PLATFORM_OPERATOR_TOKEN', TOKEN)
    expect(isPlatformOperator(req(`Bearer ${TOKEN}`))).toBe(true)
    expect(isPlatformOperator(req(`Bearer ${TOKEN}x`))).toBe(false)
    expect(isPlatformOperator(req(TOKEN))).toBe(false)
    expect(isPlatformOperator(req())).toBe(false)
  })

  it('fails closed when the token is unset or too short', () => {
    vi.stubEnv('PLATFORM_OPERATOR_TOKEN', '')
    expect(isPlatformOperator(req('Bearer '))).toBe(false)
    vi.stubEnv('PLATFORM_OPERATOR_TOKEN', 'short')
    expect(isPlatformOperator(req('Bearer short'))).toBe(false)
  })
})
