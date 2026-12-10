import crypto from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { decrypt, decryptWithKeyInfo, encrypt } from './encryption'

const OLD_KEY = crypto.randomBytes(32).toString('hex')
const OTHER_KEY = crypto.randomBytes(32).toString('hex')

function gcmWith(keyHex: string, plaintext: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv)
  const ct = cipher.update(plaintext, 'utf8', 'hex') + cipher.final('hex')
  return `${iv.toString('hex')}:${ct}:${cipher.getAuthTag().toString('hex')}`
}

describe('encryption key rotation', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('opens values under a previous key and marks them stale', () => {
    vi.stubEnv('ENCRYPTION_KEY_PREVIOUS', `${OTHER_KEY}, ${OLD_KEY}`)
    expect(decryptWithKeyInfo(gcmWith(OLD_KEY, 'tok'))).toEqual({ plaintext: 'tok', stale: true })
  })

  it('marks values under the current key as current', () => {
    vi.stubEnv('ENCRYPTION_KEY_PREVIOUS', OLD_KEY)
    expect(decryptWithKeyInfo(encrypt('tok'))).toEqual({ plaintext: 'tok', stale: false })
  })

  it('still refuses a value no configured key opens', () => {
    vi.stubEnv('ENCRYPTION_KEY_PREVIOUS', OTHER_KEY)
    expect(() => decrypt(gcmWith(OLD_KEY, 'tok'))).toThrow()
  })
})
