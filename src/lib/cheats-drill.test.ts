// Дополнительные ответы (alt) тренажёра шпаргалок на реальных данных из data/cheatsheets.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { checkAnswerAny } from './answer-check'
import type { Cheatsheet } from './types'

const DATA_ROOT = fileURLToPath(new URL('../../data/cheatsheets/', import.meta.url))
const LATIN = /[A-Za-z]/

async function sheets(): Promise<Cheatsheet[]> {
  const files = (await readdir(DATA_ROOT)).filter((f) => f.endsWith('.json') && f !== 'index.json')
  const list: Cheatsheet[] = []
  for (const file of files) {
    list.push(JSON.parse(await readFile(path.join(DATA_ROOT, file), 'utf8')) as Cheatsheet)
  }
  return list
}

describe('шпаргалки: дополнительные ответы тренажёра', () => {
  it('alt — непустые строки без латиницы, не повторяют основной ответ', async () => {
    const list = await sheets()
    let withAlt = 0
    for (const sheet of list) {
      for (const [i, item] of sheet.drill.entries()) {
        if (!item.alt) continue
        withAlt += 1
        const where = sheet.id + ' drill[' + i + ']'
        expect(Array.isArray(item.alt), where).toBe(true)
        expect(item.alt.length, where).toBeGreaterThan(0)
        expect(item.q.includes('___'), where).toBe(true)
        for (const alt of item.alt) {
          expect(typeof alt, where).toBe('string')
          expect(alt.trim(), where).not.toBe('')
          expect(LATIN.test(alt), where).toBe(false)
          expect(LATIN.test(item.q.replace('___', alt)), where).toBe(false)
          expect(checkAnswerAny([item.a], alt).ok, where + ': «' + alt + '» повторяет основной ответ').toBe(false)
        }
      }
    }
    expect(withAlt).toBeGreaterThanOrEqual(8)
  })
})