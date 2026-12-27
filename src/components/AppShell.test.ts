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
  /** Классы разбираем как множество токенов: перестановка классов в разметке тесты не ломает. */
  const tokens = (value: string): string[] => value.split(/\s+/).filter(Boolean)
  const tokenSet = (value: string): Set<string> => new Set(tokens(value))
  const hasAll = (value: string, ...need: string[]): boolean => {
    const set = tokenSet(value)
    return need.every((token) => set.has(token))
  }
  /** Классы элемента по устойчивому признаку разметки (без опоры на порядок классов). */
  function tagClasses(re: RegExp): Set<string> {
    const match = shellSrc.match(re)
    expect(match, `не найден элемент по ${re}`).not.toBeNull()
    return tokenSet(match?.[1] ?? '')
  }

  it('переключатели языка RU/EN — высота ≥ 44 px, ширина компактная (не больше 32 px)', () => {
    // Литерал классов кнопки языка ищем по смыслу: подпись-капс, центрирование, зона нажатия.
    const buttonClass = [...shellSrc.matchAll(/'([^'\n]*)'/g)]
      .map((match) => match[1])
      .find((value) => hasAll(value, 'text-caption', 'uppercase', 'place-items-center'))
    expect(buttonClass, 'не найден класс кнопки языка').toBeDefined()
    const set = tokenSet(buttonClass ?? '')
    expect(set.has('min-h-11')).toBe(true)
    // Высота зоны нажатия — 44 px; ширина меньше 44 px допустима, иначе шапка не влезает на 360 px.
    expect(set.has('min-w-8')).toBe(true)
    expect(set.has('min-w-11')).toBe(false)
  })

  it('логотип — ссылка не меньше 44×44 px и не сжимается', () => {
    const set = tagClasses(/<Link\s+to="\/"\s+aria-label=\{t\('app\.name'\)\}\s+className="([^"]+)"/)
    expect(set.has('min-h-11')).toBe(true)
    expect(set.has('min-w-11')).toBe(true)
    expect(set.has('shrink-0')).toBe(true)
  })

  it('кнопка темы — зона нажатия не меньше 44×44 px', () => {
    const set = tagClasses(
      /<button\s+type="button"\s+className="([^"]+)"\s+aria-label=\{t\('theme\.toggle'\)\}/,
    )
    expect(set.has('size-11') || (set.has('min-h-11') && set.has('min-w-11'))).toBe(true)
    expect(set.has('place-items-center')).toBe(true)
  })

  it('на узких экранах плашка серии скрыта, чтобы шапка не переполнялась на 360 px', () => {
    // Плашка серии: hidden до sm и flex с 640 px. Показ с 360 px (min-[360px]:flex) ломал раскладку.
    const set = tagClasses(/<Link\s+to="\/progress"\s+className="([^"]+)"\s+title=\{`\$\{streakText\}/)
    expect(set.has('hidden')).toBe(true)
    expect(set.has('sm:flex')).toBe(true)
    expect(set.has('flex')).toBe(false)
    expect(tokens([...set].join(' ')).some((token) => /^min-\[.*\]:flex$/.test(token))).toBe(false)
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

describe('тач-цели: исключение data-touch="exempt"', () => {
  // Внутренность @media (pointer: coarse): блок заканчивается на '}' в начале строки.
  const coarse = css.match(/@media \(pointer: coarse\) \{([\s\S]*?)\n\}\n/)?.[1] ?? ''
  const rules = coarse
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('}')
    .map((chunk) => chunk.split('{'))
    .filter((parts) => parts.length === 2)
    .map(([selectors, body]) => ({
      selectors: selectors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      body: body.trim(),
    }))
  const heightRule = rules.find((r) => r.body.includes('min-height: var(--size-touch)'))
  const widthRule = rules.find((r) => r.body.includes('min-width: var(--size-touch)'))

  it('правило 44 px на сенсорных на месте и опирается на --size-touch', () => {
    expect(coarse.length).toBeGreaterThan(0)
    expect(heightRule?.body).toBe('min-height: var(--size-touch);')
    expect(widthRule?.body).toBe('min-width: var(--size-touch);')
    expect(heightRule?.selectors).toHaveLength(9)
    expect(widthRule?.selectors.length).toBeGreaterThanOrEqual(4)
  })

  it('каждый селектор min-height отключается атрибутом data-touch="exempt"', () => {
    for (const selector of heightRule?.selectors ?? []) {
      expect(selector, selector).toMatch(/:not\(\[data-touch='exempt'\]\)$/)
    }
    const joined = (heightRule?.selectors ?? []).join(' ')
    expect(joined).toContain("input:not([type='checkbox']):not([type='radio']):not([data-touch='exempt'])")
    expect(joined).toContain("[data-slot='select-trigger']:not([data-touch='exempt'])")
  })

  it('иконочные кнопки тоже исключаются атрибутом data-touch="exempt"', () => {
    for (const selector of widthRule?.selectors ?? []) {
      expect(selector, selector).toContain(":not([data-touch='exempt'])")
      expect(selector, selector).toContain(':has(')
    }
  })

  it('переключатели языка RU/EN (32×44) помечены data-touch="exempt"', () => {
    const langSwitch = shellSrc.match(/function LangSwitch\(\)[\s\S]*?\n\}/)?.[0] ?? ''
    expect(langSwitch.length).toBeGreaterThan(0)
    expect(langSwitch).toContain('data-touch="exempt"')
    expect(langSwitch).toMatch(/min-h-11\b/)
    expect(langSwitch).toMatch(/min-w-8\b/)
  })

  it('visual-check пропускает элементы с data-touch="exempt"', () => {
    const script = read('../../scripts/visual-check.mjs')
    expect(script).toContain('el.closest(\'[data-touch="exempt"]\')')
    expect(script).toContain('data-touch="exempt"')
  })
})
