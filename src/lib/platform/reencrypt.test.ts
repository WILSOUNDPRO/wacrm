import crypto from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

import { decryptWithKeyInfo, encrypt } from '@/lib/whatsapp/encryption'
import { reencryptAll } from './reencrypt'

const OLD_KEY = crypto.randomBytes(32).toString('hex')

function gcmWith(keyHex: string, plaintext: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv)
  const ct = cipher.update(plaintext, 'utf8', 'hex') + cipher.final('hex')
  return `${iv.toString('hex')}:${ct}:${cipher.getAuthTag().toString('hex')}`
}

/** In-memory tables with the query surface reencryptAll uses. */
function fakeDb(tables: Record<string, Record<string, string | null>[]>) {
  return {
    from(table: string) {
      const rows = tables[table] ?? []
      return {
        select: () => ({
          order: () => ({
            range: async (from: number, to: number) => ({
              data: rows.slice(from, to + 1).map((r) => ({ ...r })),
              error: null,
            }),
          }),
        }),
        update(patch: Record<string, string>) {
          const filters: [string, string][] = []
          const chain = {
            eq(column: string, value: string) {
              filters.push([column, value])
              return chain
            },
            then(resolve: (r: { error: null }) => unknown) {
              for (const row of rows) {
                if (filters.every(([c, v]) => row[c] === v)) Object.assign(row, patch)
              }
              return Promise.resolve({ error: null }).then(resolve)
            },
          }
          return chain
        },
      }
    },
  } as unknown as SupabaseClient
}

describe('reencryptAll', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('moves every old-key value to the current key and leaves the rest', async () => {
    vi.stubEnv('ENCRYPTION_KEY_PREVIOUS', OLD_KEY)
    const unknownKey = crypto.randomBytes(32).toString('hex')
    const current = encrypt('already-new')
    const unreadable = gcmWith(unknownKey, 'lost')
    const tables = {
      whatsapp_config: [
        { id: 'w1', access_token: gcmWith(OLD_KEY, 'wa-token'), verify_token: current },
      ],
      ai_configs: [{ id: 'a1', api_key: unreadable, embeddings_api_key: null }],
    }

    const report = await reencryptAll(fakeDb(tables))

    expect(report.rewritten).toBe(1)
    expect(report.current).toBe(1)
    expect(report.unreadable).toEqual([{ table: 'ai_configs', id: 'a1', column: 'api_key' }])
    expect(decryptWithKeyInfo(tables.whatsapp_config[0].access_token!)).toEqual({
      plaintext: 'wa-token',
      stale: false,
    })
    expect(tables.whatsapp_config[0].verify_token).toBe(current)
    expect(tables.ai_configs[0].api_key).toBe(unreadable)
  })
})
