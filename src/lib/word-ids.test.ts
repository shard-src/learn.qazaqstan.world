import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDataClient } from './data'
import type { Word } from './types'

const DATA_ROOT = fileURLToPath(new URL('../../data/', import.meta.url))
const BASE = 'https://trainer.test/data/'

/** Подставной fetch, читающий реальные файлы из data/ через node:fs. */
function createStub(): typeof fetch {
  return async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith(BASE)) return new Response('bad base', { status: 400, headers: { 'content-type': 'text/plain' } })
    const rel = decodeURIComponent(url.slice(BASE.length))
    try {
      const body = await readFile(path.join(DATA_ROOT, rel), 'utf8')
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
    } catch {
      return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    }
  }
}

describe('id слов не зависит от регистра kk', () => {
  it('все 2700 слов дают уникальные id в нижнем регистре по формуле catId:kk.toLowerCase()', async () => {
    const client = createDataClient({ base: BASE, fetch: createStub() })
    const cats = await client.allCategories()
    const words: Word[] = cats.flatMap((cat) => cat.words)
    expect(words).toHaveLength(2700)

    const ids = words.map((w) => w.id)
    expect(new Set(ids).size).toBe(2700)
    for (const w of words) {
      expect(w.id).toBe(w.catId + ':' + w.kk.toLowerCase())
      expect(w.id).toBe(w.id.toLowerCase())
    }
  })
})
