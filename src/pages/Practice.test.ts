import { createElement as h, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { cleanupTestClients, mountClient } from '@/components/ui/test-dom'
import type { Lang } from '@/lib/types'
import type { PracticeMode } from '@/lib/tasks'
import { MODES, PracticeModes } from './Practice'

const QUICK_MINUTES = 3

interface FakeEl {
  nodeName: string
  childNodes: FakeEl[]
  textContent: string
  parentNode?: FakeEl | null
  getAttribute?(name: string): string | null
}

const body = () => (globalThis as unknown as { document: { body: FakeEl } }).document.body
const attr = (el: FakeEl, name: string) => (el.getAttribute ? el.getAttribute(name) : null)

function all(root: FakeEl, predicate: (el: FakeEl) => boolean): FakeEl[] {
  const found: FakeEl[] = []
  const visit = (node: FakeEl) => {
    if (predicate(node)) found.push(node)
    for (const child of node.childNodes) visit(child)
  }
  visit(root)
  return found
}

/** Делит class на токены по пробелам вне квадратных и круглых скобок: [display: none] остаётся одним токеном. */
function splitClassTokens(raw: string): string[] {
  const tokens: string[] = []
  let current = ''
  let depth = 0
  for (const ch of raw) {
    if (ch === '[' || ch === '(') depth += 1
    else if ((ch === ']' || ch === ')') && depth > 0) depth -= 1
    if (/\s/.test(ch) && depth === 0) {
      if (current) tokens.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (current) tokens.push(current)
  return tokens
}

const classesOf = (el: FakeEl) => splitClassTokens(attr(el, 'class') ?? '')
const checkIcons = (root: FakeEl) => all(root, (el) => (attr(el, 'class') ?? '').includes('lucide-check'))

/** Утилиты, которые скрывают элемент на какой-либо ширине или визуально. */
const HIDING_UTILITIES = ['hidden', 'sr-only', 'invisible', 'opacity-0']

/** Отделяет утилиту от вариантных префиксов: последний «:» вне квадратных и круглых скобок. */
function utilityPart(token: string): string {
  let depth = 0
  let cut = 0
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i]
    if (ch === '[' || ch === '(') depth += 1
    else if ((ch === ']' || ch === ')') && depth > 0) depth -= 1
    else if (ch === ':' && depth === 0) cut = i + 1
  }
  return token.slice(cut).replace(/^!+/, '').replace(/!+$/, '')
}

/** CSS-число равно нулю: 0, 00, .0, 0.0, 0.00%, +0, -0; также экспонента (0e0, 0e+0) и calc(0). */
function isZeroCssNumber(raw: string): boolean {
  const value = raw.trim()
  const fn = /^calc\(([\s\S]+)\)$/i.exec(value)
  if (fn) return isZeroCssNumber(fn[1])
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(value)) return false
  return Number(value.replace(/%$/, '')) === 0
}

/** Произвольное значение opacity-[…] с нулём: opacity-[0], opacity-[0%], opacity-[.0], opacity-[0.0]. Подчёркивания — как пробелы. */
function isZeroArbitraryOpacity(utility: string): boolean {
  const match = /^opacity-\[([\s\S]+)\]$/.exec(utility)
  // В произвольных значениях Tailwind 4 подчёркивание означает пробел.
  return match !== null && isZeroCssNumber(match[1].replace(/_/g, ' '))
}

/** Произвольное свойство, скрывающее элемент: [display:none], [visibility:hidden], [opacity:0.0] — с !important, пробелами и любым регистром. */
function isHidingArbitraryProperty(utility: string): boolean {
  const match = /^\[([\s\S]+)\]$/.exec(utility)
  if (!match) return false
  // В произвольных значениях Tailwind 4 подчёркивание означает пробел.
  const inner = match[1].replace(/_/g, ' ')
  const colon = inner.indexOf(':')
  if (colon < 0) return false
  const property = inner.slice(0, colon).trim().toLowerCase()
  const value = inner.slice(colon + 1).replace(/\s*!\s*important\s*$/i, '').trim().toLowerCase()
  if (property === 'display') return value === 'none'
  if (property === 'visibility') return value === 'hidden' || value === 'collapse'
  if (property === 'opacity') return isZeroCssNumber(value)
  return false
}

/** Проверяет токен класса без привязки к брейкпоинту: hidden, sm:hidden, max-md:hidden, opacity-[0], [visibility:hidden] и т. п. */
function isHidingToken(token: string): boolean {
  const utility = utilityPart(token)
  if (HIDING_UTILITIES.includes(utility)) return true
  if (isZeroArbitraryOpacity(utility)) return true
  return isHidingArbitraryProperty(utility)
}

/** Базовый display-токен: описание не должно быть inline (тогда не работают отступы и переносы). */
const hasBaseDisplay = (tokens: string[]) => tokens.includes('block') || tokens.includes('flex')

interface HidingHit {
  tag: string
  classes: string[]
  hiding: string[]
}

/** Скрывающие классы у предков описания (вплоть до контейнера документа); элемент описания проверяется отдельно. */
function hidingAncestorHits(el: FakeEl): HidingHit[] {
  const hits: HidingHit[] = []
  let current: FakeEl | null | undefined = el.parentNode
  while (current) {
    const classes = classesOf(current)
    const hiding = classes.filter(isHidingToken)
    if (hiding.length > 0) hits.push({ tag: current.nodeName.toLowerCase(), classes, hiding })
    current = current.parentNode
  }
  return hits
}

function Harness({ initial }: { initial: PracticeMode }) {
  const [mode, setMode] = useState<PracticeMode>(initial)
  return h(PracticeModes, { mode, onSelect: setMode, quickMinutes: QUICK_MINUTES })
}

afterEach(async () => {
  await cleanupTestClients()
})

async function mount(lang: Lang = 'ru') {
  const client = await mountClient()
  await client.render(h(I18nProvider, { lang, children: h(Harness, { initial: 'mix' }) }))
  const buttons = () => all(body(), (el) => el.nodeName === 'BUTTON')
  const buttonFor = (id: PracticeMode, language: Lang = lang) => {
    const name = translate(language, `practice.mode.${id}`)
    return buttons().find((button) => button.textContent.startsWith(name))
  }
  return { client, buttons, buttonFor }
}

describe('тренажёр: список режимов на мобильном', () => {
  it('у всех 10 режимов описание есть в разметке и не скрыто классом hidden', async () => {
    const { buttons } = await mount('ru')
    expect(buttons()).toHaveLength(MODES.length)
    expect(MODES).toHaveLength(10)
    for (const { id } of MODES) {
      const name = translate('ru', `practice.mode.${id}`)
      const desc = translate('ru', `practice.mode.${id}.desc`, id === 'quick' ? { n: QUICK_MINUTES } : undefined)
      const button = buttons().find((el) => el.textContent.startsWith(name))
      expect(button, 'кнопка режима ' + id).toBeDefined()
      expect(button?.textContent, 'описание режима ' + id).toContain(desc)
      const descEl = all(button as FakeEl, (el) => el.textContent === desc)[0]
      expect(descEl, 'элемент описания режима ' + id).toBeDefined()
      const cls = classesOf(descEl as FakeEl)
      expect(cls, 'классы описания ' + id).toEqual(expect.arrayContaining(['mt-1', 'block', 'text-caption', 'text-muted-foreground']))
      expect(cls, 'описание не скрыто на мобильном: ' + id).not.toContain('hidden')
      expect(cls, 'описание не показывается только с sm: ' + id).not.toContain('sm:block')
    }
  })

  it('описание каждого из 10 режимов видимо на всех ширинах: без скрывающих классов и с block/flex', async () => {
    const { buttons } = await mount('ru')
    expect(buttons()).toHaveLength(MODES.length)
    expect(MODES).toHaveLength(10)
    for (const { id } of MODES) {
      const name = translate('ru', `practice.mode.${id}`)
      const desc = translate('ru', `practice.mode.${id}.desc`, id === 'quick' ? { n: QUICK_MINUTES } : undefined)
      const button = buttons().find((el) => el.textContent.startsWith(name)) as FakeEl
      expect(button, 'кнопка режима ' + id).toBeDefined()
      const descEl = all(button, (el) => el.textContent === desc)[0]
      expect(descEl, 'элемент описания режима ' + id).toBeDefined()
      const tokens = classesOf(descEl as FakeEl)
      expect(
        tokens.filter(isHidingToken),
        `описание режима ${id} не должно скрываться ни на одной ширине: ${tokens.join(' ')}`,
      ).toEqual([])
      expect(
        hasBaseDisplay(tokens),
        `описание режима ${id} должно иметь block или flex: ${tokens.join(' ')}`,
      ).toBe(true)
      const ancestorHits = hidingAncestorHits(descEl as FakeEl)
      const ancestorReport = ancestorHits.map(
        (hit) => `<${hit.tag} class="${hit.classes.join(' ')}"> скрывает [${hit.hiding.join(' ')}]`,
      )
      expect(
        ancestorReport,
        `предок описания режима ${id} (${name}) не должен содержать скрывающих классов: ${ancestorReport.join('; ') || 'нет'}`,
      ).toEqual([])
    }
  })

  it('у «Тренировки дня» видна оценка времени «~ N мин»', async () => {
    const { buttonFor } = await mount('ru')
    const quick = buttonFor('quick') as FakeEl
    expect(quick.textContent).toContain('~ 3 мин')
    expect(translate('ru', 'practice.mode.quick.desc', { n: QUICK_MINUTES })).toContain('~ 3 мин')
  })

  it('на английском интерфейсе описания режимов тоже видны', async () => {
    const { buttons, buttonFor } = await mount('en')
    expect(buttons()).toHaveLength(10)
    for (const { id } of MODES) {
      const desc = translate('en', `practice.mode.${id}.desc`, id === 'quick' ? { n: QUICK_MINUTES } : undefined)
      const button = buttonFor(id, 'en') as FakeEl
      expect(button, 'кнопка режима ' + id).toBeDefined()
      expect(button.textContent).toContain(desc)
    }
  })

  it('список режимов на мобильном — одна колонка, на sm+ прежние 2 и 3 колонки', async () => {
    await mount('ru')
    const group = all(body(), (el) => attr(el, 'role') === 'group')[0]
    expect(group, 'группа режимов').toBeDefined()
    const cls = classesOf(group as FakeEl)
    expect(cls).toContain('grid')
    expect(cls.filter((token) => /^grid-cols-\d+$/.test(token)), 'колонки по умолчанию (мобильный)').toEqual(['grid-cols-1'])
    expect(cls).toContain('sm:grid-cols-2')
    expect(cls).toContain('lg:grid-cols-3')
    expect(cls).toContain('gap-2')
    expect(cls).toContain('sm:gap-3')
  })

  it('кнопка режима — тач-цель ≥ 44 px, без truncate и без скрытия', async () => {
    const { buttons } = await mount('ru')
    for (const button of buttons()) {
      const cls = classesOf(button)
      expect(cls).toContain('min-h-touch')
      expect(cls).not.toContain('min-h-0')
      expect(cls).not.toContain('hidden')
      expect(cls).not.toContain('truncate')
    }
  })

  it('выбранный режим отмечен aria-pressed и галочкой, клик переносит выбор', async () => {
    const { client, buttonFor } = await mount('ru')
    const mix = buttonFor('mix') as FakeEl
    expect(attr(mix, 'aria-pressed')).toBe('true')
    expect(checkIcons(mix)).toHaveLength(1)
    for (const { id } of MODES.filter((item) => item.id !== 'mix')) {
      const button = buttonFor(id) as FakeEl
      expect(attr(button, 'aria-pressed'), 'aria-pressed режима ' + id).toBe('false')
      expect(checkIcons(button), 'галочка режима ' + id).toHaveLength(0)
    }

    await client.clickButton(translate('ru', 'practice.mode.cards'))
    const cards = buttonFor('cards') as FakeEl
    const mixAfter = buttonFor('mix') as FakeEl
    expect(attr(cards, 'aria-pressed')).toBe('true')
    expect(checkIcons(cards)).toHaveLength(1)
    expect(attr(mixAfter, 'aria-pressed')).toBe('false')
    expect(checkIcons(mixAfter)).toHaveLength(0)
  })
})

describe('стража скрывающих классов: экзотические записи нулевого opacity', () => {
  // Классы собираются из частей: Tailwind 4 сканирует и тестовые файлы, а готовая строка
  // с arbitrary-классом добавила бы неиспользуемые утилиты в собранный index.css.
  const join = (...parts: string[]) => parts.join('')
  const hidingTokens = [
    join('opacity-[', '_0', ']'),
    join('opacity-[', '0_', ']'),
    join('opacity-[0', 'e0', ']'),
    join('opacity-[0', 'e+0', ']'),
    join('opacity-[', 'calc(', '0)]'),
    join('[opacity:', 'calc(', '0)]'),
    join('[opacity:0', 'e0', ']'),
  ]
  const visibleTokens = [
    join('opacity-', '50'),
    join('opacity-[', '0.5', ']'),
    join('opacity-', '100'),
    join('opacity-[', '1', ']'),
  ]

  it('нулевой opacity в экзотической записи считается скрывающим, в том числе с вариантом и !important', () => {
    for (const token of hidingTokens) {
      expect(isHidingToken(token), token + ' должен считаться скрывающим').toBe(true)
      expect(isHidingToken('sm:' + token), 'sm:' + token).toBe(true)
      expect(isHidingToken('!' + token), '!' + token).toBe(true)
    }
  })

  it('видимые значения opacity не считаются скрывающими', () => {
    for (const token of visibleTokens) {
      expect(isHidingToken(token), token + ' не должен считаться скрывающим').toBe(false)
    }
  })
})
