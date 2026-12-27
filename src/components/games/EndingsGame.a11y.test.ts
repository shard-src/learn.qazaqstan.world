import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { games } from '@/i18n/games'

const src = readFileSync(fileURLToPath(new URL('./EndingsGame.tsx', import.meta.url)), 'utf8')

function liveRegion(): string {
  const start = src.indexOf('<div className="sr-only" aria-live="polite" aria-atomic="true">')
  expect(start).toBeGreaterThanOrEqual(0)
  const end = src.indexOf('</div>', start)
  expect(end).toBeGreaterThan(start)
  return src.slice(start, end)
}

describe('игра «Окончания»: live-регион размечен lang="kk", без конкатенации строк', () => {
  it('sr-only live-регион собирается JSX и помечает казахское слово и формы', () => {
    const live = liveRegion()
    expect(live).not.toContain('+ item.word')
    expect(live).not.toContain("'. ' +")
    expect(live).toContain('<span lang="kk">{item.word}</span>')
    expect(live).toContain('<span lang="kk">{shift.from}</span>')
    expect(live).toContain('<span lang="kk">{shift.to}</span>')
    expect(live).toContain("{t('games.endings.stemChange')}")
    // Каждый казахский фрагмент живёт внутри lang="kk": вне обёртки остатков нет.
    const stripped = live
      .replace(/<span lang="kk">\{item\.word\}<\/span>/g, '')
      .replace(/<span lang="kk">\{shift\.(?:from|to)\}<\/span>/g, '')
    expect(stripped).not.toContain('item.word')
    expect(stripped).not.toContain('shift.from')
    expect(stripped).not.toContain('shift.to')
  })

  it('вердикт не дублирует точку после «Верно!»', () => {
    const live = liveRegion()
    expect(live).toContain('{verdict}')
    expect(live).toContain('{verdictEnd}')
    expect(src).toContain("const verdictEnd = /[.!?…]$/.test(verdict) ? ' ' : '. '")
    expect(live).not.toContain("'. ' + item.word")
    expect(live).not.toContain("'. ' + t('games.endings.stemChange'")
  })

  it('видимая строка «Основа меняется» тоже помечает формы lang="kk"', () => {
    const visible = src.indexOf('<span lang="kk">{shift.from}</span> → <span lang="kk">{shift.to}</span>')
    expect(visible).toBeGreaterThanOrEqual(0)
    expect(visible).toBeLessThan(src.indexOf('<div className="sr-only" aria-live="polite" aria-atomic="true">'))
    expect(src.match(/<span lang="kk">\{shift\.from\}<\/span> → <span lang="kk">\{shift\.to\}<\/span>/g)).toHaveLength(2)
  })
})

describe('строка games.endings.stemChange — префикс без подстановок', () => {
  it('ru и en без {from}/{to}', () => {
    expect(games['games.endings.stemChange']).toEqual({ ru: 'Основа меняется:', en: 'The stem changes:' })
    expect(games['games.endings.stemChange'].ru).not.toMatch(/\{(from|to)\}/)
    expect(games['games.endings.stemChange'].en).not.toMatch(/\{(from|to)\}/)
  })
})
