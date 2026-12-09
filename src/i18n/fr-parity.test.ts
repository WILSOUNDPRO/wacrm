import { describe, expect, it } from 'vitest'
import en from '../../messages/en.json'
import fr from '../../messages/fr.json'

type Tree = { [k: string]: string | Tree }

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') out[prefix + key] = value
    else Object.assign(out, flatten(value, `${prefix}${key}.`))
  }
  return out
}

// Collect ICU arguments and rich-text tags, ignoring plural/select branch bodies.
function tokens(message: string): string[] {
  const withoutBranches = message.replace(/(?:=\d+|other|zero|one|two|few|many)\s*{[^{}]*\}/g, '')
  const found = withoutBranches.match(/\{\{\d+\}\}|\{\w+(?:\s*,[^{}]*)?\}|<\/?\w+>/g) ?? []
  return found.map((t) => t.replace(/\s*,.*\}/, '}')).sort()
}

describe('French catalogue parity with English', () => {
  const e = flatten(en as Tree)
  const f = flatten(fr as Tree)

  it('has exactly the same keys', () => {
    expect(Object.keys(f).sort()).toEqual(Object.keys(e).sort())
  })

  it('keeps the same placeholders and tags in every message', () => {
    const mismatched = Object.keys(e).filter(
      (k) => JSON.stringify(tokens(e[k])) !== JSON.stringify(tokens(f[k] ?? '')),
    )
    expect(mismatched).toEqual([])
  })

  it('has no empty translations', () => {
    expect(Object.keys(f).filter((k) => f[k].trim() === '')).toEqual([])
  })
})
