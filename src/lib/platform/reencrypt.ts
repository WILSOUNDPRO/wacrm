import type { SupabaseClient } from '@supabase/supabase-js'

import { decryptWithKeyInfo, encrypt } from '@/lib/whatsapp/encryption'

/** Every encrypted column, by table. Keep in sync with encrypt() callers. */
export const ENCRYPTED_COLUMNS: Record<string, string[]> = {
  whatsapp_config: ['access_token', 'verify_token'],
  ai_configs: ['api_key', 'embeddings_api_key'],
  webhook_endpoints: ['secret'],
  meta_apps: ['app_secret', 'verify_token'],
}

export interface ReencryptReport {
  /** Values rewritten under the current key. */
  rewritten: number
  /** Values already under the current key. */
  current: number
  /** Values no configured key opens; left untouched. */
  unreadable: { table: string; id: string; column: string }[]
}

const PAGE = 200

/**
 * Rewrite every stored secret that a previous key (or the legacy CBC
 * format) still protects, under the current ENCRYPTION_KEY. Safe to run
 * repeatedly; never changes a value it cannot decrypt.
 */
export async function reencryptAll(db: SupabaseClient): Promise<ReencryptReport> {
  const report: ReencryptReport = { rewritten: 0, current: 0, unreadable: [] }

  for (const [table, columns] of Object.entries(ENCRYPTED_COLUMNS)) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db
        .from(table)
        .select(['id', ...columns].join(', '))
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw new Error(`${table}: ${error.message}`)
      const rows = (data ?? []) as unknown as Record<string, string | null>[]

      for (const row of rows) {
        const patch: Record<string, string> = {}
        for (const column of columns) {
          const value = row[column]
          if (!value) continue
          try {
            const { plaintext, stale } = decryptWithKeyInfo(value)
            if (stale) patch[column] = encrypt(plaintext)
            else report.current++
          } catch {
            report.unreadable.push({ table, id: String(row.id), column })
          }
        }
        const changed = Object.keys(patch)
        if (changed.length === 0) continue
        // Only overwrite the value we read, so a concurrent save wins.
        let update = db.from(table).update(patch).eq('id', row.id as string)
        for (const column of changed) update = update.eq(column, row[column] as string)
        const { error: updateError } = await update
        if (updateError) throw new Error(`${table} ${row.id}: ${updateError.message}`)
        report.rewritten += changed.length
      }
      if (rows.length < PAGE) break
    }
  }
  return report
}
