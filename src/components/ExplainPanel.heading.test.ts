import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import '@/i18n/lesson'
import { ExplainPanel, FeedbackPanel, type Explanation, type Issue } from './ExplainPanel'

// Страж заголовка панели обратной связи: h2 с классом text-heading, без пропуска уровня h3.
// Дополнительно (L5) заголовок не должен быть скрыт: ни токенами классов (скрывающие и скрывающие
// обрезающие утилиты hidden/invisible/sr-only/collapse/opacity-0/h-0/max-h-0/w-0/max-w-0/overflow-hidden/
// overflow-clip/scale-0/text-transparent/leading-0 и их варианты/важность, opacity-* и opacity-[…]
// со значением ≤ 5% (Chromium 1255: opacity 0.05 — 13/255 контраста, opacity 0.01 — 4/255),
// произвольные свойства display/visibility/opacity/color/background/height/max-height/width/max-width/
// font-size/line-height/clip/clip-path/mask/filter/transform/position/content-visibility и произвольные
// нулевые значения, произвольные text-[transparent]/text-[<нулевая длина>] и отрицательные
// произвольные внешние отступы (Chromium 1255: margin-top −9999 px уводит h2 на top −9982 px за
// экран), а также инлайновым style (только безопасные
// свойства color, background-color, text-decoration, cursor; без CSS-переменных, динамики,
// transparent и нулевой альфы; opacity/visibility/display/pointer-events и прочие — нарушение),
// ни атрибутами hidden / inert / aria-hidden="true".
// Предки h2 внутри панели — на allowlist по позиции и тегу: обёртки и секция (по тону
// FeedbackPanel и по ветке ExplainPanel) с точными токенами; любой неизвестный/вариантный/
// произвольный токен, дубль, пропуск токена, атрибут вне allowlist (hidden, inert, aria-hidden
// в любом регистре) и небезопасный style — нарушение. Лишние не скрывающие атрибуты и классы
// у самого h2 и маркер важности у text-heading допустимы (M5/M8/M9/M11/M13/M28/M29/M30/M31).

// --- Разбор разметки в дерево элементов ---

interface El {
  tag: string
  attrs: Record<string, string>
  children: El[]
  parent?: El
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function parseHtml(html: string): El {
  const root: El = { tag: '#root', attrs: {}, children: [] }
  const stack: El[] = [root]
  const source = html.replace(/<!--[\s\S]*?-->/g, '')
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(source))) {
    const tag = match[2].toLowerCase()
    if (match[1] === '/') {
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i
          break
        }
      }
      continue
    }
    const attrs: Record<string, string> = {}
    const attrRe = /(:[\w-]+|[\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g
    let attr: RegExpExecArray | null
    while ((attr = attrRe.exec(match[3]))) {
      attrs[attr[1].toLowerCase()] = decodeEntities(attr[2] ?? attr[3] ?? '')
    }
    const parent = stack[stack.length - 1]
    const el: El = { tag, attrs, children: [], parent }
    parent.children.push(el)
    if (match[4] !== '/') stack.push(el)
  }
  return root
}

function walk(root: El, visit: (el: El) => void): void {
  for (const child of root.children) {
    visit(child)
    walk(child, visit)
  }
}

/**
 * HTML делит атрибут class только по ASCII whitespace (U+0020, U+0009, U+000A, U+000C, U+000D).
 * JS \s дополнительно режет U+000B, U+00A0, U+FEFF, U+2028, U+2029, U+2009, U+3000 и т.п.: для
 * браузера это один класс (утилиты не применены), поэтому токены — только по ASCII whitespace.
 */
const ASCII_WS = /[ \t\n\f\r]+/

function classTokens(el: El): string[] {
  return (el.attrs['class'] ?? '').split(ASCII_WS).filter(Boolean)
}

interface Heading {
  tag: string
  classes: string[]
  attrs: Record<string, string>
  text: string
}

/** Заголовки разметки: имя тега, классы, атрибуты и текст без вложенных тегов. */
function headings(html: string): Heading[] {
  return [...html.matchAll(/<(h[1-6])\b([^>]*)>([\s\S]*?)<\/\1>/gi)].map((m) => {
    const cls = /\bclass="([^"]*)"/.exec(m[2])
    return {
      tag: m[1].toLowerCase(),
      classes: cls ? decodeEntities(cls[1]).split(ASCII_WS).filter(Boolean) : [],
      attrs: attrMap(m[2]),
      text: m[3].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
    }
  })
}

function attrMap(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /(:[\w-]+|[\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? '')
  return attrs
}

/** Утилита токена без вариантных префиксов и маркеров важности. */
function utilityOf(token: string): string {
  let depth = 0
  let lastColon = -1
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i]
    if (ch === '[' || ch === '(') depth += 1
    else if ((ch === ']' || ch === ')') && depth > 0) depth -= 1
    else if (ch === ':' && depth === 0) lastColon = i
  }
  const utility = lastColon >= 0 ? token.slice(lastColon + 1) : token
  return utility.replace(/^!+/, '').replace(/!+$/, '')
}

// --- Скрытие токенами классов и style (включая визуальное и обрезание) ---

const HIDING_UTILITIES = new Set([
  ['hid', 'den'].join(''),
  ['invis', 'ible'].join(''),
  ['sr', '-only'].join(''),
  ['coll', 'apse'].join(''),
  ['opac', 'ity-0'].join(''),
  ['text', '-transparent'].join(''),
  ['leading', '-0'].join(''),
  ['h', '-0'].join(''),
  ['max', '-h-0'].join(''),
  ['w', '-0'].join(''),
  ['max', '-w-0'].join(''),
  ['overflow', '-hidden'].join(''),
  ['overflow', '-clip'].join(''),
  ['scale', '-0'].join(''),
])

/** Значение, делающее элемент невидимым: transparent или цвет с нулевой альфой. */
function isInvisibleValue(value: string): boolean {
  const v = value.toLowerCase().replace(/\s+/g, ' ').trim()
  if (v.includes('transparent')) return true
  if (/^#[0-9a-f]{4}$/.test(v) && /0$/.test(v)) return true
  if (/^#[0-9a-f]{8}$/.test(v) && /00$/.test(v)) return true
  const fn = /^(rgba?|hsla?|oklch|oklab|lab|lch|color)\(([^)]*)\)$/.exec(v)
  if (!fn) return false
  const body = fn[2]
  let alpha: string | undefined
  if (body.includes('/')) alpha = body.split('/').pop()?.trim()
  else if (/^(rgba|hsla)\(/.test(v)) {
    const parts = body.split(',')
    if (parts.length === 4) alpha = parts[3].trim()
  }
  if (alpha === undefined) return false
  const num = Number.parseFloat(alpha)
  return Number.isFinite(num) && num === 0
}

function isZeroLength(value: string): boolean {
  const v = value.toLowerCase().replace(/\s+/g, '')
  return /^0+(?:\.0+)?(?:px|rem|em|%|vh|vw)?$/.test(v)
}

/**
 * Порог opacity, при котором заголовок фактически не читается: в Chromium 1255 opacity 0.05 даёт
 * 13/255 разницы каналов (baseline 229/255), opacity 0.01 — 4/255.
 */
const HIDING_OPACITY_MAX = 0.05

/** Значение opacity ≤ 5% (в т.ч. проценты и отрицательные, которые CSS ограничивает нулём). */
function isHidingOpacityValue(raw: string): boolean {
  const value = raw.replace(/\s+/g, '').toLowerCase()
  const percent = value.endsWith('%')
  const num = Number.parseFloat(value)
  if (!Number.isFinite(num)) return false
  return (percent ? num / 100 : num) <= HIDING_OPACITY_MAX
}

/** Произвольный text-токен: невидимый цвет (transparent/нулевая альфа) или нулевой размер шрифта. */
function isHidingTextArbitrary(raw: string): boolean {
  const value = raw.replace(/^[a-z-]+:/i, '')
  return isInvisibleValue(value) || isZeroLength(value.replace(/\s+/g, '').toLowerCase())
}

/** Отрицательный произвольный внешний отступ уводит заголовок за экран: margin-top −9999 px даёт top −9982 px. */
function isNegativeArbitraryMargin(utility: string): boolean {
  const match = /^(-)?m([trblxy])?-\[([\s\S]+)\]$/.exec(utility)
  if (!match) return false
  if (match[1] === '-') return true
  return /^-\s*\d/.test(match[3].replace(/_/g, ' '))
}

const HIDING_ARBITRARY_PROPERTIES = new Set([
  'clip',
  'clip-path',
  'mask',
  'mask-image',
  'filter',
  'transform',
  'position',
  'content-visibility',
  'scale',
  'zoom',
])

/** Токен скрывает или обрезает заголовок: утилита (в любом варианте) или произвольное значение. */
function isHidingToken(token: string): boolean {
  const utility = utilityOf(token)
  if (HIDING_UTILITIES.has(utility)) return true
  const namedOpacity = /^opacity-(\d+(?:\.\d+)?)$/.exec(utility)
  if (namedOpacity && Number(namedOpacity[1]) / 100 <= HIDING_OPACITY_MAX) return true
  if (isNegativeArbitraryMargin(utility)) return true
  const arbitrary = /^\[([A-Za-z-]+)\s*:\s*([\s\S]+)\]$/.exec(utility)
  if (arbitrary) {
    const property = arbitrary[1].toLowerCase()
    if (property.startsWith('--')) return false
    const value = arbitrary[2].replace(/\s+/g, '').toLowerCase()
    if (property === 'display' && value === 'none') return true
    if (property === 'visibility' && (value === 'hidden' || value === 'collapse')) return true
    if (property === 'opacity' && isHidingOpacityValue(arbitrary[2])) return true
    if (property === 'color' || property === 'background' || property === 'background-color') {
      if (isInvisibleValue(arbitrary[2])) return true
    }
    if (
      property === 'height' ||
      property === 'max-height' ||
      property === 'width' ||
      property === 'max-width' ||
      property === 'font-size' ||
      property === 'line-height'
    ) {
      if (isZeroLength(value)) return true
    }
    if (/^margin(?:-[a-z-]+)?$/.test(property) && value.startsWith('-')) return true
    if (HIDING_ARBITRARY_PROPERTIES.has(property)) return true
    return false
  }
  const arbitraryValue = /^(opacity|h|max-h|w|max-w|scale|leading)-\[([^\]]+)\]$/.exec(utility)
  if (arbitraryValue) {
    const kind = arbitraryValue[1]
    const value = arbitraryValue[2].replace(/\s+/g, '').toLowerCase()
    if (kind === 'opacity') {
      if (isHidingOpacityValue(arbitraryValue[2])) return true
    } else if (kind === 'scale') {
      const num = Number.parseFloat(value)
      if (Number.isFinite(num) && num <= 0) return true
    } else if (isZeroLength(value)) return true
  }
  const textArbitrary = /^text-\[([\s\S]+)\]$/.exec(utility)
  if (textArbitrary && isHidingTextArbitrary(textArbitrary[1])) return true
  return false
}

/** Безопасные свойства инлайнового style (единый allowlist с #135/#137): без скрытия и раскладки. */
const STYLE_ALLOWLIST = new Set(['color', 'background-color', 'text-decoration', 'cursor'])

function hasDynamicValue(value: string): boolean {
  return /(?:var|calc|env|min|max|clamp)\s*\(/i.test(value)
}

interface StyleDecl {
  property: string
  value: string
}

/** Разбор инлайнового style на объявления; null — синтаксис не разобран (fail closed). */
function parseStyle(raw: string): StyleDecl[] | null {
  const decls: StyleDecl[] = []
  let depth = 0
  let start = 0
  const parts: string[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch === '(') depth += 1
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ';' && depth === 0) {
      parts.push(raw.slice(start, i))
      start = i + 1
    }
  }
  parts.push(raw.slice(start))
  for (const part of parts) {
    const text = part.trim()
    if (text === '') continue
    const colon = text.indexOf(':')
    if (colon <= 0) return null
    const property = text.slice(0, colon).trim().toLowerCase()
    const value = text.slice(colon + 1).trim()
    if (property === '' || value === '') return null
    decls.push({ property, value })
  }
  return decls
}

function isSafeStyle(decls: StyleDecl[]): boolean {
  return decls.every(
    (decl) =>
      !decl.property.startsWith('--') &&
      STYLE_ALLOWLIST.has(decl.property) &&
      !hasDynamicValue(decl.value) &&
      !isInvisibleValue(decl.value),
  )
}

/** Инлайновый style заголовка вне allowlist (fail closed). */
function styleViolation(raw: string): boolean {
  const decls = parseStyle(raw)
  return decls === null || !isSafeStyle(decls)
}

// --- Предки h2: allowlist по позиции и тегу ---

interface AncestorSpec {
  tag: string
  role: string
  tokens: string[]
  attrs: string[]
}

const FEEDBACK_SECTION_BASE = ['rise', 'rounded-lg', 'border', 'p-4']

const FEEDBACK_STACKS: Record<'ok' | 'bad' | 'neutral', AncestorSpec[]> = {
  ok: [
    { tag: 'div', role: 'обёртка текста', tokens: ['min-w-0', 'break-words'], attrs: ['class'] },
    { tag: 'div', role: 'строка иконки и текста', tokens: ['flex', 'items-start', 'gap-3'], attrs: ['class'] },
    {
      tag: 'section',
      role: 'секция FeedbackPanel (тон ok)',
      tokens: [...FEEDBACK_SECTION_BASE, 'border-success/40', 'bg-success-soft/60'],
      attrs: ['class', 'aria-label'],
    },
  ],
  bad: [
    { tag: 'div', role: 'обёртка текста', tokens: ['min-w-0', 'break-words'], attrs: ['class'] },
    { tag: 'div', role: 'строка иконки и текста', tokens: ['flex', 'items-start', 'gap-3'], attrs: ['class'] },
    {
      tag: 'section',
      role: 'секция FeedbackPanel (тон bad)',
      tokens: [...FEEDBACK_SECTION_BASE, 'border-destructive/40', 'bg-danger-soft/50'],
      attrs: ['class', 'aria-label'],
    },
  ],
  neutral: [
    { tag: 'div', role: 'обёртка текста', tokens: ['min-w-0', 'break-words'], attrs: ['class'] },
    { tag: 'div', role: 'строка иконки и текста', tokens: ['flex', 'items-start', 'gap-3'], attrs: ['class'] },
    {
      tag: 'section',
      role: 'секция FeedbackPanel (тон neutral)',
      tokens: [...FEEDBACK_SECTION_BASE, 'border-border', 'bg-sunken/60'],
      attrs: ['class', 'aria-label'],
    },
  ],
}

const EXPLAIN_OK_STACK: AncestorSpec[] = [
  { tag: 'div', role: 'обёртка текста (ExplainPanel ok)', tokens: ['min-w-0'], attrs: ['class'] },
  { tag: 'div', role: 'строка иконки и текста', tokens: ['flex', 'items-start', 'gap-3'], attrs: ['class'] },
  {
    tag: 'section',
    role: 'секция ExplainPanel (ok)',
    tokens: ['rise', 'rounded-lg', 'border', 'border-success/40', 'bg-success-soft/60', 'p-4'],
    attrs: ['class', 'aria-label'],
  },
]

const EXPLAIN_ERROR_STACK: AncestorSpec[] = [
  { tag: 'div', role: 'строка иконки и заголовка (ExplainPanel error)', tokens: ['flex', 'items-start', 'gap-3'], attrs: ['class'] },
  {
    tag: 'section',
    role: 'секция ExplainPanel (error)',
    tokens: ['rise', 'rounded-lg', 'border', 'border-destructive/40', 'bg-danger-soft/50', 'p-4'],
    attrs: ['class', 'aria-label'],
  },
]

const HIDDEN_ATTR = ['hid', 'den'].join('')

/** Нарушения предков h2: точный allowlist по позиции и тегу, атрибуты и style. */
function auditAncestors(h2: El, expected: AncestorSpec[]): string[] {
  const violations: string[] = []
  const chain: El[] = []
  let node = h2.parent
  while (node && node.tag !== '#root') {
    chain.push(node)
    node = node.parent
  }
  if (chain.length !== expected.length) {
    violations.push('предков у h2: ожидалось ' + expected.length + ', найдено ' + chain.length)
  }
  const total = Math.max(chain.length, expected.length)
  for (let i = 0; i < total; i += 1) {
    const el = chain[i]
    const spec = expected[i]
    if (!el) {
      violations.push('предок #' + i + ': не найден ожидаемый <' + (spec?.tag ?? '?') + '>')
      continue
    }
    const where = 'предок #' + i + ' <' + el.tag + '>'
    if (!spec) {
      violations.push(where + ': лишний предок')
      continue
    }
    if (el.tag !== spec.tag) {
      violations.push(where + ': тег ' + el.tag + ', ожидался ' + spec.tag + ' (' + spec.role + ')')
      continue
    }
    const tokens = classTokens(el)
    const counts = new Map<string, number>()
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1)
    for (const [token, count] of counts) {
      if (!spec.tokens.includes(token)) violations.push(where + ': токен вне allowlist: ' + token)
      else if (count > 1) violations.push(where + ': дубль токена: ' + token)
    }
    for (const token of spec.tokens) {
      if (!counts.has(token)) violations.push(where + ': нет обязательного токена: ' + token)
    }
    for (const name of Object.keys(el.attrs)) {
      if (name === HIDDEN_ATTR || name === 'inert' || name === 'aria-hidden') {
        violations.push(where + ': скрывающий атрибут ' + name)
        continue
      }
      if (name === 'style') {
        const raw = el.attrs['style']
        if (styleViolation(raw)) violations.push(where + ': style вне allowlist: ' + raw)
        continue
      }
      if (!spec.attrs.includes(name)) violations.push(where + ': атрибут вне allowlist: ' + name)
    }
  }
  return violations
}

/** Требование к панели: есть видимый h2 с классом text-heading, тегов h3 нет; предки — по allowlist. */
function expectHeading(html: string, expectedAncestors: AncestorSpec[]): Heading {
  const hs = headings(html)
  const h2 = hs.find((item) => item.tag === 'h2' && item.classes.some((token) => utilityOf(token) === 'text-heading'))
  expect(h2, 'нужен заголовок h2 с классом text-heading').toBeTruthy()
  expect(hs.filter((item) => item.tag === 'h3'), 'в панели не должно быть h3').toEqual([])
  const heading = h2!
  const hiding = heading.classes.filter(isHidingToken)
  expect(hiding, 'заголовок h2 не должен содержать скрывающих токенов: ' + hiding.join(', ')).toEqual([])
  expect(heading.attrs[HIDDEN_ATTR], 'у заголовка h2 не должно быть атрибута hidden').toBeUndefined()
  expect(heading.attrs['inert'], 'у заголовка h2 не должно быть атрибута inert').toBeUndefined()
  expect(heading.attrs['aria-hidden'] ?? '', 'у заголовка h2 не должно быть aria-hidden="true"').not.toBe('true')
  const style = heading.attrs['style']
  if (style !== undefined) {
    expect(styleViolation(style), 'инлайновый style заголовка h2 вне allowlist: ' + style).toBe(false)
  }
  const tree = parseHtml(html)
  const candidates: El[] = []
  walk(tree, (el) => {
    if (el.tag === 'h2' && classTokens(el).some((token) => utilityOf(token) === 'text-heading')) candidates.push(el)
  })
  expect(candidates.length, 'в дереве должен быть ровно один h2.text-heading').toBe(1)
  expect(
    auditAncestors(candidates[0], expectedAncestors),
    'предки h2 нарушают allowlist-контракт',
  ).toEqual([])
  return heading
}

function issue(): Issue {
  return {
    type: 'ending',
    pos: 0,
    wrong: '-ды',
    right: '-ді',
    wrongLabel: null,
    rightLabel: null,
    rule: null,
    reason: 'Нужно другое окончание.',
    grammar: [],
    title: 'Не то окончание',
  }
}

describe('панель обратной связи: заголовок h2, без пропуска уровня h1 → h2', () => {
  it('FeedbackPanel во всех тонах рисует h2.text-heading и не содержит h3', () => {
    const tones = [
      ['ok', 'Верно!'],
      ['bad', 'Не совсем так'],
      ['neutral', 'Вы не знали это слово'],
    ] as const
    for (const [tone, title] of tones) {
      const html = renderToStaticMarkup(h(FeedbackPanel, { tone, title }, h('p', null, 'пояснение')))
      const h2 = expectHeading(html, FEEDBACK_STACKS[tone])
      expect(h2.text).toContain(title)
    }
  })

  it('ExplainPanel в ветках «верно» и «ошибка» рисует h2.text-heading и не содержит h3', () => {
    const error: Explanation = {
      ok: false,
      title: 'Почему это неверно',
      issues: [issue()],
      hint: '',
      solution: 'балаға',
      prompt: 'ребёнку',
    }
    const right: Explanation = { ok: true, title: '', issues: [], hint: '', solution: 'сәлем', prompt: '' }
    const branches: [Explanation, AncestorSpec[]][] = [
      [error, EXPLAIN_ERROR_STACK],
      [right, EXPLAIN_OK_STACK],
    ]
    for (const [result, stack] of branches) {
      const html = renderToStaticMarkup(
        h(I18nProvider, {
          lang: 'ru',
          children: h(ExplainPanel, {
            result,
            lang: 'ru',
            grammar: [],
            onOpenGrammar: () => {},
            showSolution: false,
            onToggleSolution: () => {},
          }),
        }),
      )
      expectHeading(html, stack)
    }
  })
})
