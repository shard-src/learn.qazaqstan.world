import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const shellSrc = read('./AppShell.tsx')
const headerMenuSrc = read('./shell/HeaderMenu.tsx')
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

  it('на узких экранах и на планшете плашка серии скрыта, чтобы шапка не переполнялась', () => {
    // Плашка серии: hidden до sm, снова скрыта на планшете (md–lg) и видна с lg. Показ с 360 px
    // (min-[360px]:flex) ломал раскладку, а на 768–1023 место нужно навигации с подписями.
    const set = tagClasses(/<Link\s+to="\/progress"\s+className="([^"]+)"\s+title=\{`\$\{streakText\}/)
    expect(set.has('hidden')).toBe(true)
    expect(set.has('sm:flex')).toBe(true)
    expect(set.has('md:hidden')).toBe(true)
    expect(set.has('lg:flex')).toBe(true)
    expect(set.has('flex')).toBe(false)
    expect(tokens([...set].join(' ')).some((token) => /^min-\[.*\]:flex$/.test(token))).toBe(false)
  })

  it('настройки доступны из шапки в один клик: ссылка с доступным именем', () => {
    const header = shellSrc.slice(shellSrc.indexOf('<header'), shellSrc.indexOf('</header>'))
    expect(header).toContain('to="/settings"')
    expect(header).toContain("aria-label={t('nav.settings')}")
    expect(header).toContain('<Settings')
    const set = tagClasses(
      /<Link\s+to="\/settings"\s+aria-label=\{t\('nav\.settings'\)\}\s+title=\{t\('nav\.settings'\)\}\s+className="([^"]+)"/,
    )
    expect(set.has('hidden')).toBe(true)
    expect(set.has('size-11')).toBe(true)
    expect(set.has('place-items-center')).toBe(true)
    expect(set.has('md:grid')).toBe(true)
  })

  it('навигация в шапке — текстовые подписи, без иконок; «Уровни» скрыты только до lg', () => {
    expect(shellSrc).toMatch(
      /const HEADER_NAV[^\n]*= \[[\s\S]*?\{ to: '\/', key: 'nav\.course' \}[\s\S]*?\{ to: '\/levels', key: 'nav\.levels', fromLg: true \}[\s\S]*?\{ to: '\/practice', key: 'nav\.practice' \}[\s\S]*?\{ to: '\/dict', key: 'nav\.dict' \}[\s\S]*?\{ to: '\/progress', key: 'nav\.progress' \}[\s\S]*?\]/,
    )
    const nav = shellSrc.slice(shellSrc.indexOf("<nav aria-label={t('nav.label')}"), shellSrc.indexOf('</nav>'))
    expect(nav).toContain('{label}')
    expect(nav).not.toContain('<Icon')
    expect(nav).toContain('md:flex')
    expect(shellSrc).toContain("item.fromLg && 'hidden lg:flex'")
  })

  it('настройки доступны из шторки «Ещё»', () => {
    expect(shellSrc).toContain("to: '/settings'")
    expect(shellSrc).toContain("key: 'nav.settings'")
    expect(shellSrc).toMatch(/const MORE_NAV = \[[\s\S]*?SETTINGS_ITEM/)
  })
})

describe('шапка: нулевые плашки серии и XP скрыты', () => {
  const stats = shellSrc.slice(
    shellSrc.indexOf('function Stats()'),
    shellSrc.indexOf('/** Шапка, навигация и нижняя панель вкладок'),
  )
  const returnAt = stats.indexOf('return (')
  const goalAt = stats.indexOf("title={t('stats.goal')}")
  const streakAt = stats.indexOf('title={`${streakText}')
  const xpAt = stats.indexOf("title={`${t('stats.xp')}")

  it('плашки серии и XP рендерятся только при ненулевых значениях', () => {
    expect(stats).toContain('const hasStreak = streak > 0')
    expect(stats).toContain('const hasXp = state.xp > 0')
    expect(stats).toMatch(/\{hasStreak \? \(\s*<Link\s+to="\/progress"/)
    expect(stats).toMatch(/\{hasXp \? \(\s*<Link\s+to="\/progress"/)
    // Условные плашки закрываются веткой null: при нуле в DOM их нет.
    expect(stats).toMatch(/<\/Link>\s*\) : null\}/)
  })

  it('кольцо цели показывается всегда и идёт до условных плашек', () => {
    expect(returnAt).toBeGreaterThanOrEqual(0)
    expect(goalAt).toBeGreaterThan(returnAt)
    expect(streakAt).toBeGreaterThan(goalAt)
    expect(xpAt).toBeGreaterThan(goalAt)
    // До кольца цели нет условий показа: оно рендерится в любом состоянии, в том числе на чистом профиле.
    const beforeGoal = stats.slice(returnAt, goalAt)
    expect(beforeGoal).not.toContain('hasStreak')
    expect(beforeGoal).not.toContain('hasXp')
  })
})

describe('индикатор заморозки в шапке', () => {
  it('состояния различаются формой значка, а не только цветом', () => {
    expect(shellSrc).toContain("data-freeze-state={freezeOk ? 'available' : 'used'}")
    expect(shellSrc).toMatch(/\{freezeOk \? null : \(/)
    // Перечёркнутая снежинка показывает статус без текста до lg; с lg статус пишется словами.
    const slash = shellSrc.match(/data-freeze-slash="true"[\s\S]*?className="([^"]*)"/)
    expect(slash).not.toBeNull()
    expect(slash?.[1]).toMatch(/\blg:hidden\b/)
    expect(slash?.[1]).not.toMatch(/\bsm:hidden\b/)
  })
})

describe('меню «Ещё» в шапке', () => {
  const menuContentSrc = read('./shell/HeaderMenuContent.tsx')

  it('триггер остаётся в главном чанке, содержимое грузится ленивым чанком', () => {
    // Radix DropdownMenu + floating-ui (~128 kB) не должны попадать в главный чанк.
    expect(headerMenuSrc).not.toContain("from 'radix-ui'")
    expect(headerMenuSrc).toContain("import('./HeaderMenuContent')")
    expect(headerMenuSrc).toContain('lazy(')
    expect(headerMenuSrc).toContain('<Suspense')
    expect(menuContentSrc).toContain('role="menu"')
    expect(menuContentSrc).toContain('role="menuitem"')
  })

  it('кнопка-триггер несёт aria-haspopup и aria-expanded', () => {
    expect(headerMenuSrc).toContain('<button')
    expect(headerMenuSrc).toContain('type="button"')
    expect(headerMenuSrc).toContain('aria-haspopup="menu"')
    expect(headerMenuSrc).toContain('aria-expanded={open && contentReady}')
    expect(headerMenuSrc).toContain("t('nav.more')")
  })

  it('пока меню не смонтировано, триггер не сообщает aria-expanded и не ставит aria-controls', () => {
    expect(headerMenuSrc).toContain('aria-expanded={open && contentReady}')
    expect(headerMenuSrc).toContain('aria-controls={shown ? menuId : undefined}')
    // Уход фокуса с кнопки во время загрузки чанка отменяет отложенное открытие.
    expect(headerMenuSrc).toContain('if (open && !readyRef.current) close(false)')
    expect(menuContentSrc).toContain('onReady?.()')
  })

  it('сбой чанка меню не роняет приложение: локальная граница и .catch', () => {
    expect(headerMenuSrc).toContain("from '@/components/LazyBoundary'")
    expect(headerMenuSrc).toContain('<LazyBoundary')
    expect(headerMenuSrc).toContain('void loadMenuContent().catch(() => null)')
    expect(headerMenuSrc).toContain('onError={handleError}')
  })

  it('Tab и Shift+Tab закрывают меню и переводят фокус к соседнему элементу после кнопки', () => {
    expect(menuContentSrc).toContain("event.key === 'Tab'")
    expect(menuContentSrc).toContain('focusAdjacentToTrigger(event.shiftKey)')
    expect(menuContentSrc).toContain('onClose(false)')
    expect(menuContentSrc).toContain('FOCUSABLE')
  })

  it('пункты — ссылки высотой 48 px с подсветкой, фокус на первом пункте после открытия', () => {
    expect(menuContentSrc).toContain('<Link')
    expect(menuContentSrc).toContain('to={item.to}')
    // --size-row (48 px) и локальный подъём --size-touch: глобальное правило 44 px на сенсорных
    // не должно понижать строку меню.
    expect(menuContentSrc).toContain('min-h-row')
    expect(menuContentSrc).toContain('[--size-touch:var(--size-row)]')
    expect(menuContentSrc).toContain('data-[highlighted]:bg-accent')
    // Фокус — только на видимых пунктах (на lg+ «Уровни» скрыты) и после позиционирования меню,
    // иначе контейнер ещё скрыт через visibility: hidden и focus() не срабатывает.
    expect(menuContentSrc).toContain('getClientRects().length > 0')
    expect(menuContentSrc).toContain("(initialFocus === 'last' ? list[list.length - 1] : list[0])?.focus()")
    expect(menuContentSrc).toContain('if (!pos || focusedOnce.current) return')
  })

  it('наведение фокусирует и подсвечивает именно наведённый пункт', () => {
    // Индекс в items не совпадает с индексом в visibleItems, когда часть пунктов скрыта
    // (на lg+ «Уровни» скрыты), поэтому фокус ставится на сам элемент, а не по индексу.
    expect(menuContentSrc).toContain('onPointerEnter={(event) =>')
    expect(menuContentSrc).toContain('event.currentTarget.focus()')
    expect(menuContentSrc).not.toContain('focusItem(index)')
  })

  it('ArrowUp на кнопке открывает меню с фокусом на последнем пункте', () => {
    expect(headerMenuSrc).toContain("openWith(e.key === 'ArrowUp')")
    expect(headerMenuSrc).toContain("setFocusLast(last)")
    expect(headerMenuSrc).toContain("initialFocus={focusLast ? 'last' : 'first'}")
    expect(menuContentSrc).toContain("initialFocus?: 'first' | 'last'")
  })

  it('typeahead: печатный символ переводит фокус к пункту, название которого начинается с него', () => {
    expect(menuContentSrc).toContain("from './menu-typeahead'")
    expect(menuContentSrc).toContain('isTypeaheadChar(event.key)')
    expect(menuContentSrc).toContain('typeaheadIndex(')
    // Сочетания с модификаторами не перехватываются; пробел оставлен для активации пункта.
    expect(menuContentSrc).toContain('event.ctrlKey || event.altKey || event.metaKey')
    expect(menuContentSrc).toContain('lastCharRef.current === char')
  })

  it('Escape закрывает меню и возвращает фокус на кнопку, стрелки двигают фокус', () => {
    expect(menuContentSrc).toContain("event.key !== 'Escape'")
    expect(menuContentSrc).toContain('onClose(true)')
    expect(menuContentSrc).toContain("'ArrowDown'")
    expect(menuContentSrc).toContain("'ArrowUp'")
    expect(headerMenuSrc).toContain('triggerRef.current?.focus()')
  })

  it('в шапке меню содержит разделы вне основной строки и настройки', () => {
    expect(shellSrc).toMatch(/const HEADER_MENU[^\n]*= \[[\s\S]*?to: '\/levels'[\s\S]*?to: '\/settings'[\s\S]*?\]/)
    expect(shellSrc).toContain('<HeaderMenu items={menuItems} />')
  })
})

describe('шторка «Ещё» в нижней навигации', () => {
  const moreSheetSrc = read('./shell/MoreSheet.tsx')

  it('кнопка «Ещё» остаётся в главном чанке, шторка грузится ленивым чанком', () => {
    expect(shellSrc).not.toContain("from '@/components/ui/sheet'")
    expect(shellSrc).toContain("import('@/components/shell/MoreSheet')")
    expect(shellSrc).toContain('aria-haspopup="dialog"')
    expect(shellSrc).toContain('aria-expanded={moreOpen && sheetReady}')
    expect(shellSrc).toContain("t('nav.more')")
  })

  it('сбой чанка шторки не роняет приложение: локальная граница, .catch и возврат фокуса', () => {
    expect(shellSrc).toContain("from '@/components/LazyBoundary'")
    expect(shellSrc).toContain('<LazyBoundary key={moreAttempt} onError={handleSheetError} fallback={null}>')
    expect(shellSrc).toContain('void loadMoreSheet().catch(() => null)')
    expect(shellSrc).toContain('moreOpen && sheetReady')
    expect(shellSrc).toContain('onShown={() => setSheetReady(true)}')
    expect(moreSheetSrc).toContain('onShown?: () => void')
  })

  it('шторка сохраняет Radix Sheet, заголовок и строки-ссылки 48 px', () => {
    expect(moreSheetSrc).toContain("from '@/components/ui/sheet'")
    expect(moreSheetSrc).toContain('<Sheet open={open} onOpenChange={onOpenChange}>')
    expect(moreSheetSrc).toContain('<SheetTitle>{t(\'nav.moreTitle\')}</SheetTitle>')
    // --size-row (48 px) и локальный подъём --size-touch: глобальное правило 44 px на сенсорных
    // не должно понижать строку шторки.
    expect(moreSheetSrc).toContain('min-h-row')
    expect(moreSheetSrc).toContain('[--size-touch:var(--size-row)]')
    expect(moreSheetSrc).toContain("t('nav.moreLead')")
  })

  it('шапка шторки не ужимает правый отступ под кнопку закрытия', () => {
    // pr-10 (40 px) заводил заголовок под кнопку закрытия (12 + 44 = 56 px на сенсорных).
    expect(moreSheetSrc).not.toContain('pr-10')
    const sheetSrc = read('./ui/sheet.tsx')
    expect(sheetSrc).toContain('p-4 pr-16')
  })

  it('шторка возвращает фокус на кнопку «Ещё» после закрытия', () => {
    // Radix Dialog без SheetTrigger сам фокус не возвращает: возвращаем его на кнопку вручную.
    expect(moreSheetSrc).toContain('onCloseAutoFocus')
    expect(moreSheetSrc).toContain('returnFocusRef?.current?.focus()')
    expect(shellSrc).toContain('ref={moreBtnRef}')
    expect(shellSrc).toContain('returnFocusRef={moreBtnRef}')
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
