import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const endings = readFileSync(fileURLToPath(new URL('./EndingsGame.tsx', import.meta.url)), 'utf8')
const gameplay = readFileSync(fileURLToPath(new URL('../../pages/GamePlay.tsx', import.meta.url)), 'utf8')

describe('игра «Окончания»: один h1 на экране в любом состоянии', () => {
  it('ошибка загрузки игры — h2, а не второй h1', () => {
    expect(endings).not.toMatch(/<h1\b/)
    expect(endings).toMatch(/<h2 className="text-title">\{t\('games\.loadError'\)\}<\/h2>/)
  })

  it('шапка GamePlay рисует h1 только во время игры, в ошибке и итоге — span', () => {
    const a = gameplay.indexOf('{!result && !error ? (')
    const b = gameplay.indexOf('</header>', a)
    expect(a).toBeGreaterThanOrEqual(0)
    expect(b).toBeGreaterThan(a)
    const header = gameplay.slice(a, b)
    expect(header.match(/<h1\b/g) ?? []).toHaveLength(1)
    expect(header).toMatch(
      /\{!result && !error \? \(\s*<h1[^>]*>\{t\('games\.name\.' \+ meta\.id\)\}<\/h1>\s*\) : \(\s*<span[^>]*>\{t\('games\.name\.' \+ meta\.id\)\}<\/span>/,
    )
  })
})
