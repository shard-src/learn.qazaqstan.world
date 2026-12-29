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

/** HTML делит атрибут class только по ASCII whitespace: U+0020, U+0009, U+000A, U+000C, U+000D. */
const isAsciiWhitespace = (ch: string) =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\f' || ch === '\r'

/** Делит class на токены по ASCII whitespace вне квадратных и круглых скобок: [display: none] остаётся одним токеном. */
function splitClassTokens(raw: string): string[] {
  const tokens: string[] = []
  let current = ''
  let depth = 0
  for (const ch of raw) {
    if (ch === '[' || ch === '(') depth += 1
    else if ((ch === ']' || ch === ')') && depth > 0) depth -= 1
    if (isAsciiWhitespace(ch) && depth === 0) {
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
/**
 * Галочка — настоящий <svg> с токеном lucide-check и фигурой (path): span с тем же токеном
 * (как и пустой svg без фигур) галочку не рисует. В Chromium 1255 подмена на
 * <span class="lucide-check size-4"> даёт svg.lucide-check: 0 и пустой бокс 16×16 без штриха.
 */
const isCheckIcon = (el: FakeEl) =>
  el.nodeName === 'SVG' &&
  classesOf(el).includes('lucide-check') &&
  el.childNodes.some((child) => child.nodeName === 'PATH')
const checkIcons = (root: FakeEl) => all(root, isCheckIcon)
/** Элементы с токеном галочки, не являющиеся настоящим svg (подделка: галочки нет). */
const checkIconImpostors = (root: FakeEl) =>
  all(root, (el) => classesOf(el).includes('lucide-check') && !isCheckIcon(el))

/** Токен с неASCII-пробелом (или ZWSP) HTML считает одним именем класса — утилита не применяется. */
const isMalformedToken = (token: string) =>
  [...token].some((ch) => ch === '\u200B' || (/\s/.test(ch) && !isAsciiWhitespace(ch)))

/** Предки элемента с токенами классов, содержащими неASCII-пробел: HTML не делит по нему class. */
function malformedAncestors(el: FakeEl): string[] {
  const hits: string[] = []
  let current: FakeEl | null | undefined = el.parentNode
  while (current) {
    const bad = classesOf(current).filter(isMalformedToken)
    if (bad.length > 0) hits.push(`<${current.nodeName.toLowerCase()}>: [${bad.join(' ')}]`)
    current = current.parentNode
  }
  return hits
}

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

interface CssNumber {
  value: number
  percent: boolean
}

/** Токены calc()-выражения: числа (с экспонентой и %), знаки, скобки и вложенный calc(). */
function calcTokens(expression: string): string[] | null {
  const tokens: string[] = []
  let i = 0
  while (i < expression.length) {
    const ch = expression[i] as string
    if (/\s/.test(ch)) {
      i += 1
      continue
    }
    if ('+-*/()'.includes(ch)) {
      tokens.push(ch)
      i += 1
      continue
    }
    const rest = expression.slice(i)
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?/i.exec(rest)
    if (number) {
      tokens.push(number[0])
      i += number[0].length
      continue
    }
    const calc = /^calc(?=\s*\()/i.exec(rest)
    if (calc) {
      tokens.push('calc')
      i += calc[0].length
      continue
    }
    return null
  }
  return tokens
}

/**
 * Значение calc()-выражения по правилам CSS: + и - только для однотипных операндов (число или %),
 * * и / — на число, поддерживаются унарный знак, скобки и вложенный calc(). null — выражение
 * не разобрано или невалидно (например, смешение числа и процента: Chromium его отбрасывает).
 */
function evaluateCalc(expression: string): CssNumber | null {
  const parsed = calcTokens(expression)
  if (!parsed) return null
  const tokens: string[] = parsed
  let pos = 0
  function parseFactor(): CssNumber | null {
    const token = tokens[pos]
    if (token === '+') {
      pos += 1
      return parseFactor()
    }
    if (token === '-') {
      pos += 1
      const operand = parseFactor()
      return operand && { value: -operand.value, percent: operand.percent }
    }
    if (token === '(') {
      pos += 1
      const inner = parseSum()
      if (!inner || tokens[pos] !== ')') return null
      pos += 1
      return inner
    }
    if (token !== undefined && token.toLowerCase() === 'calc' && tokens[pos + 1] === '(') {
      pos += 2
      const inner = parseSum()
      if (!inner || tokens[pos] !== ')') return null
      pos += 1
      return inner
    }
    if (token === undefined || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(token)) return null
    pos += 1
    return { value: Number(token.replace(/%$/, '')), percent: token.endsWith('%') }
  }
  function parseProduct(): CssNumber | null {
    let left = parseFactor()
    if (!left) return null
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      const operator = tokens[pos]
      pos += 1
      const right = parseFactor()
      if (!right) return null
      if (operator === '*') {
        if (left.percent && right.percent) return null
        left = { value: left.value * right.value, percent: left.percent || right.percent }
      } else {
        if (right.percent) return null
        left = { value: left.value / right.value, percent: left.percent }
      }
    }
    return left
  }
  function parseSum(): CssNumber | null {
    let left = parseProduct()
    if (!left) return null
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      const operator = tokens[pos]
      pos += 1
      const right = parseProduct()
      if (!right) return null
      if (left.percent !== right.percent) return null
      left = { value: operator === '+' ? left.value + right.value : left.value - right.value, percent: left.percent }
    }
    return left
  }
  const result = parseSum()
  return result && pos === tokens.length ? result : null
}

/** CSS-число или calc()-выражение: значение и признак процента; null — не число. */
function parseCssNumber(raw: string): CssNumber | null {
  const value = raw.trim()
  const fn = /^calc\(([\s\S]+)\)$/i.exec(value)
  if (fn) return evaluateCalc(fn[1] as string)
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(value)) return null
  return { value: Number(value.replace(/%$/, '')), percent: value.endsWith('%') }
}

/**
 * Значение opacity скрывает элемент, если после ограничения [0, 1] оно равно нулю.
 * Так же ведёт себя Chromium: отрицательные значения и подмашинные числа дают 0,
 * деление 0/0 (NaN) — тоже 0, а положительная бесконечность (деление на 0) — 1 (видимо).
 */
function isHidingOpacityValue(raw: string): boolean {
  const parsed = parseCssNumber(raw)
  if (!parsed) return false
  const value = parsed.percent ? parsed.value / 100 : parsed.value
  const opacity = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value))
  return opacity === 0
}

/** Произвольное значение opacity-[…] с нулём: opacity-[0], opacity-[0%], opacity-[.0], opacity-[0.0]. Подчёркивания — как пробелы. */
function isZeroArbitraryOpacity(utility: string): boolean {
  const match = /^opacity-\[([\s\S]+)\]$/.exec(utility)
  // В произвольных значениях Tailwind 4 подчёркивание означает пробел.
  return match !== null && isHidingOpacityValue(match[1].replace(/_/g, ' '))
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
  if (property === 'opacity') return isHidingOpacityValue(value)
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
      expect(cls.filter(isMalformedToken), 'классы описания без неASCII-пробелов: ' + id).toEqual([])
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
      // Соседний span заголовка («название + галочка»): NBSP/ZWSP внутри токена ломает его flex-раскладку.
      const nameText = all(button, (el) => el.nodeName === '#text' && el.textContent === name)[0]
      expect(nameText, 'текст названия режима ' + id).toBeDefined()
      const titleEl = nameText?.parentNode?.parentNode
      expect(titleEl?.nodeName, 'span заголовка режима ' + id).toBe('SPAN')
      const titleTokens = classesOf(titleEl as FakeEl)
      expect(
        titleTokens.filter(isMalformedToken),
        'классы заголовка режима без неASCII-пробелов: ' + id,
      ).toEqual([])
      const tokens = classesOf(descEl as FakeEl)
      expect(tokens.filter(isMalformedToken), 'классы описания без неASCII-пробелов: ' + id).toEqual([])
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
      const malformedReport = malformedAncestors(descEl as FakeEl)
      expect(
        malformedReport,
        `предок описания режима ${id} (${name}) не должен содержать классов с неASCII-пробелами: ${malformedReport.join('; ') || 'нет'}`,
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
    expect(cls.filter(isMalformedToken), 'классы группы без неASCII-пробелов').toEqual([])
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
      expect(cls.filter(isMalformedToken), 'классы кнопки без неASCII-пробелов').toEqual([])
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
    expect(checkIconImpostors(mix), 'поддельная галочка выбранного режима mix').toEqual([])
    for (const { id } of MODES.filter((item) => item.id !== 'mix')) {
      const button = buttonFor(id) as FakeEl
      expect(attr(button, 'aria-pressed'), 'aria-pressed режима ' + id).toBe('false')
      expect(checkIcons(button), 'галочка режима ' + id).toHaveLength(0)
      expect(checkIconImpostors(button), 'поддельная галочка режима ' + id).toEqual([])
    }

    await client.clickButton(translate('ru', 'practice.mode.cards'))
    const cards = buttonFor('cards') as FakeEl
    const mixAfter = buttonFor('mix') as FakeEl
    expect(attr(cards, 'aria-pressed')).toBe('true')
    expect(checkIcons(cards)).toHaveLength(1)
    expect(checkIconImpostors(cards), 'поддельная галочка выбранного режима cards').toEqual([])
    expect(attr(mixAfter, 'aria-pressed')).toBe('false')
    expect(checkIcons(mixAfter)).toHaveLength(0)
    expect(checkIconImpostors(mixAfter), 'поддельная галочка снятого режима mix').toEqual([])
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
    // Арифметика в calc(): Tailwind нормализует запись, Chromium даёт opacity 0.
    join('opacity-[', 'calc(', '1-1', ')]'),
    join('opacity-[', 'calc(', '0+0', ')]'),
    join('opacity-[', 'calc(', '0*1', ')]'),
    join('opacity-[', 'calc(', '0.5-0.5', ')]'),
    join('opacity-[', 'calc(', '0/0', ')]'),
    join('opacity-[', 'calc(', '1_-_1', ')]'),
    join('[opacity:', 'calc(', '1-1', ')]'),
    join('opacity-[', 'calc(', '-1', ')]'),
  ]
  const visibleTokens = [
    join('opacity-', '50'),
    join('opacity-[', '0.5', ']'),
    join('opacity-', '100'),
    join('opacity-[', '1', ']'),
    // Ненулевая арифметика, подчёркивания-пробелы и невалидное смешение единиц: элемент видим.
    join('opacity-[', 'calc(', '0.5+0.5', ')]'),
    join('opacity-[', 'calc(', '1*0.5', ')]'),
    join('opacity-[', 'calc(', '50%+10%', ')]'),
    join('opacity-[', 'calc(', '1_-_0.5', ')]'),
    join('opacity-[', 'calc(', '1_-_100%', ')]'),
    join('opacity-[', 'calc(', '2/0', ')]'),
  ]

  it('нулевой opacity и арифметика calc() считаются скрывающими, в том числе с вариантом и !important', () => {
    for (const token of hidingTokens) {
      expect(isHidingToken(token), token + ' должен считаться скрывающим').toBe(true)
      expect(isHidingToken('sm:' + token), 'sm:' + token).toBe(true)
      expect(isHidingToken('!' + token), '!' + token).toBe(true)
    }
  })

  it('видимые значения opacity и ненулевая арифметика calc() не считаются скрывающими', () => {
    for (const token of visibleTokens) {
      expect(isHidingToken(token), token + ' не должен считаться скрывающим').toBe(false)
    }
  })
})
