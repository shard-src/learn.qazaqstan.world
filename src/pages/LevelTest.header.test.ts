import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('./LevelTest.tsx', import.meta.url)), 'utf8')

describe('шапка теста уровня: заголовок не сжимается по буквам', () => {
  it('заголовок (h1 и span) получает минимальную ширину внутри flex-wrap', () => {
    expect(src).toMatch(/<h1 className="min-w-\[8rem\] flex-1 [^"]*">\{title\}<\/h1>/)
    expect(src).toMatch(/<span className="min-w-\[8rem\] flex-1 [^"]*">\{title\}<\/span>/)
  })
})
