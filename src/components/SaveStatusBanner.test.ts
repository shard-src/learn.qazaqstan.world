import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./SaveStatusBanner.tsx', import.meta.url)), 'utf8')

describe('баннер ошибки сохранения', () => {
  it('помечен print-hide, чтобы не печататься', () => {
    expect(src).toMatch(/<div\s+className="[^"]*\bprint-hide\b[^"]*"\s+role="alert">/)
  })
})
