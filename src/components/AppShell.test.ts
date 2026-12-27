import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const shellSrc = read('./AppShell.tsx')
const toastSrc = read('./AchievementsToast.tsx')
const css = read('../index.css')

/** Содержимое последнего блока @media print: он завершает index.css. */
function printBlock(): string {
  const match = css.match(/@media print \{([\s\S]*)\}\s*$/)
  return match ? match[1] : ''
}

describe('оболочка: печать', () => {
  it('шапка, нижняя навигация и skip-link помечены print-hide', () => {
    expect(shellSrc).toMatch(/<header className="[^"]*\bprint-hide\b[^"]*">/)
    expect(shellSrc).toMatch(/<nav\s+aria-label=\{t\('nav\.label'\)\}\s+className="[^"]*\bprint-hide\b[^"]*"/)
    expect(shellSrc).toMatch(/href="#main"[\s\S]*?className="[^"]*\bprint-hide\b[^"]*"/)
  })

  it('в @media print скрывает только .print-hide и нет структурных селекторов', () => {
    const block = printBlock()
    expect(block.length).toBeGreaterThan(0)
    expect(block).not.toContain('#root')
    expect(block).not.toMatch(/\[role=/)
    expect(block).toMatch(/\.print-hide \{\s*display: none !important;\s*\}/)
    expect(block.match(/display:\s*none\s*!important/g)).toHaveLength(1)
  })

  it('тост достижений помечен print-hide, чтобы не печататься', () => {
    expect(toastSrc).toMatch(/<div\s+role="status"\s+aria-live="polite"[\s\S]*?className="[^"]*\bprint-hide\b[^"]*"/)
  })

  it('служебные классы печати скрыты только на экране', () => {
    expect(css).toMatch(/@media screen \{\s*\.print-only,\s*\.print-reveal \{\s*display: none;\s*\}\s*\}/)
    expect(css).toMatch(/\.print-only \{\s*display: block !important;\s*\}/)
    expect(css).toMatch(/\.print-reveal \{\s*display: block !important;\s*\}/)
  })
})

describe('тач-цели шапки и вход в настройки', () => {
  it('переключатели языка RU/EN — не меньше 44×44 px', () => {
    expect(shellSrc).toContain('min-h-11 min-w-11 place-items-center')
    expect(shellSrc).toMatch(/min-h-11 min-w-11 place-items-center[^']*text-caption font-medium uppercase/)
  })

  it('логотип — ссылка не меньше 44×44 px', () => {
    expect(shellSrc).toMatch(
      /<Link\s+to="\/"\s+aria-label=\{t\('app\.name'\)\}\s+className="[^"]*\bmin-h-11\b[^"]*\bmin-w-11\b[^"]*"/,
    )
  })

  it('кнопка темы — 44×44 px', () => {
    expect(shellSrc).toMatch(/className="grid size-11 place-items-center[^"]*"\s+aria-label=\{t\('theme\.toggle'\)\}/)
  })

  it('настройки доступны из шторки «Ещё»', () => {
    expect(shellSrc).toContain("to: '/settings'")
    expect(shellSrc).toContain("key: 'nav.settings'")
    expect(shellSrc).toMatch(/const MORE_NAV = \[[\s\S]*?SETTINGS_ITEM/)
  })
})

describe('индикатор заморозки в шапке', () => {
  it('состояния различаются формой значка, а не только цветом', () => {
    expect(shellSrc).toContain("data-freeze-state={freezeOk ? 'available' : 'used'}")
    expect(shellSrc).toMatch(/\{freezeOk \? null : \(/)
    const slash = shellSrc.match(/data-freeze-slash="true"[\s\S]*?className="([^"]*)"/)
    expect(slash).not.toBeNull()
    expect(slash?.[1]).toMatch(/\bsm:hidden\b/)
  })
})
