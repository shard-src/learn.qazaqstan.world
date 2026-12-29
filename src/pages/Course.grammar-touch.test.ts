import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import type { Lang } from '@/lib/types'
import { CoursePage } from './Course'

// Страж блока грамматики в карточке темы главной (Course.tsx, TopicCard).
// Контракт — allowlist: всё, что явно не разрешено, считается нарушением (fail closed).
// Проверяем отрендеренную разметку CoursePage: разбираем её в дерево элементов,
// находим все ссылки грамматики по href и их контейнеры по структуре (родитель ссылки,
// тег не важен). Проверяются контейнер, все элементы его поддерева и все предки
// контейнера до синтетического #root (не включая его):
//  - токены классов — только точные значения из allowlist; любой вариант вне эталонного
//    списка (sm:, max-md:, hover:, *: и т. п.), important (!), дубли токенов и любой другой токен
//    (скрывающие, размерные, отступы, позиционирование, произвольные классы
//    в квадратных скобках) — нарушение;
//  - у каждого предка свой allowlist, привязанный к позиции (уровню от контейнера) и тегу:
//    article -> div сетки -> section -> div страницы; синтетические обёртки, лишние/пропущенные
//    предки, неизвестные токены, варианты, important [!], произвольные классы и дубли — нарушение;
//  - атрибуты предков — только из явного allowlist (class и style); любые другие атрибуты,
//    а также hidden, inert и aria-hidden со значением, отличным от false (без учёта регистра),
//    запрещены на всех проверяемых элементах;
//  - инлайновый style — только безопасные свойства из allowlist; для ссылки дополнительно
//    допустим доказанный min-height >= 44 px (px/rem/0); ошибки разбора и инъекции через ; — нарушение;
//  - ограничение области: стража видит только дерево CoursePage в статическом SSR-выводе;
//    AppShell и его предки (main и выше) вне дерева стражи, клиентские мутации DOM не видны.
// Allowlist собран с реальной отрендеренной страницы; ничего «на будущее» не добавлено.

const mocks = vi.hoisted(() => {
  const grammar = [
    { id: 'ablative', kk: 'Барыс', title: { ru: 'Исходный падеж: откуда? от кого?', en: 'Ablative case: from where? from whom?' }, level: 'a1' as const },
    { id: 'postposition', kk: 'Көмектес', title: { ru: 'Послелоги и союзы', en: 'Postpositions and conjunctions' }, level: 'a1' as const },
    { id: 'intro', kk: 'Танысу', title: { ru: 'Знакомство: местоимения и «быть»', en: 'Introductions: pronouns and “to be”' }, level: 'a1' as const },
  ]
  const course = {
    version: 1,
    lessonSize: 2,
    lessonsPerCategory: 2,
    categories: [
      { id: 'city', icon: 'Map', grammar: 'ablative', grammarExtra: ['postposition'], kk: 'Қала', name: { ru: 'Город и транспорт', en: 'City and transport' }, level: 'a1' as const },
      { id: 'intro', icon: 'Book', grammar: 'intro', kk: 'Танысу', name: { ru: 'Знакомство и общение', en: 'Introductions and communication' }, level: 'a1' as const },
    ],
    grammar,
  }
  return { course }
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  const state = blankState({ xp: 10, level: 'a1' })
  return { useStore: () => ({ state, update: () => {} }) }
})

const EXPECTED_HREFS = ['#/grammar/ablative', '#/grammar/postposition', '#/grammar/intro']
const GAP_Y_MIN = 8
const GAP_X_EXACT = 12
const TOUCH_MIN = 44
const ROOT_FONT_PX = 16

// --- Allowlist (собран с реальной отрендеренной страницы главной) ---

// Контейнер ссылок грамматики: <p> в TopicCard (Course.tsx).
const CONTAINER_TOKENS: readonly string[] = [
  'flex',
  'flex-wrap',
  'items-center',
  'gap-x-3',
  'gap-y-2',
  'text-caption',
  'text-muted-foreground',
]
// Ссылка грамматики: <Link> (рендерится как <a>) в TopicCard (Course.tsx).
const LINK_TOKENS: readonly string[] = [
  'inline-flex',
  'min-h-touch',
  'items-center',
  'text-primary',
  'underline',
  'underline-offset-4',
]
// Взаимозаменяемые токены высоты тач-цели 44 px (min-h-touch = var(--size-touch) = 44px; min-h-11 = 2.75rem).
const ALLOWED_MIN_H: readonly string[] = ['min-h-touch', 'min-h-11']
// Прочие элементы поддерева контейнера (метка <span> и любые будущие дети) классов не имеют.
const OTHER_SUBTREE_TOKENS: readonly string[] = []
// Эталонная цепочка предков контейнера на реальной странице (от родителя контейнера вверх):
// p -> article -> div сетки -> section -> div страницы -> #root (исключён).
// Allowlist классов привязан к конкретному предку (позиция и тег), а не общий на всех.
interface AncestorSpec {
  tag: string
  tokens: readonly string[]
}
const ANCESTOR_CHAIN: readonly AncestorSpec[] = [
  { tag: 'article', tokens: ['clay', 'flex', 'flex-col', 'gap-4', 'p-4'] },
  { tag: 'div', tokens: ['mt-3', 'grid', 'gap-4', 'sm:grid-cols-2', 'lg:grid-cols-4'] },
  { tag: 'section', tokens: [] },
  { tag: 'div', tokens: ['flex', 'flex-col', 'gap-6'] },
]
// Атрибуты предков: только class и style; атрибуты скрытия и любые другие — нарушение.
const ANCESTOR_ATTRS: readonly string[] = ['class', 'style']
// Allowlist инлайновых стилей: только свойства, не способные скрыть элемент, вывести его
// из потока или сделать некликабельным. opacity, visibility, pointer-events, clip,
// clip-path, mask, filter, transform, position, content-visibility, animation, transition
// и подобные — запрещены. Значения разрешённых свойств не проверяются (var/calc безопасны),
// но инъекция второго объявления через ; ловится разбором.
const SAFE_INLINE_PROPS = new Set([
  'color',
  'background',
  'background-color',
  'background-image',
  'text-decoration',
  'text-decoration-color',
  'text-decoration-line',
  'text-underline-offset',
  'cursor',
])

type Role = 'container' | 'anchor' | 'subtree' | 'ancestor'
const ROLE_LABEL: Record<Role, string> = {
  container: 'контейнер ссылок грамматики',
  anchor: 'ссылка грамматики',
  subtree: 'элемент поддерева контейнера',
  ancestor: 'предок контейнера грамматики',
}

const rendered = new Map<Lang, string>()
function homeHtml(lang: Lang): string {
  const cached = rendered.get(lang)
  if (cached !== undefined) return cached
  const html = renderToStaticMarkup(h(I18nProvider, { lang, children: h(CoursePage) }))
  rendered.set(lang, html)
  return html
}

function decodeEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

// --- Минимальный разбор отрендеренного HTML в дерево элементов ---

interface El {
  tag: string
  attrs: Record<string, string>
  children: El[]
  parent: El | null
  rawOpen: string
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'])

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return attrs
}

function parseHtml(html: string): El {
  const root: El = { tag: '#root', attrs: {}, children: [], parent: null, rawOpen: '' }
  const stack: El[] = [root]
  const tagRe = /<(\/?)([A-Za-z][A-Za-z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(html))) {
    const closing = m[1] === '/'
    const tag = m[2].toLowerCase()
    if (closing) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i
          break
        }
      }
      continue
    }
    const rest = m[3]
    const selfClosing = /\/\s*$/.test(rest) || VOID_TAGS.has(tag)
    const el: El = {
      tag,
      attrs: parseAttrs(rest.replace(/\/\s*$/, '')),
      children: [],
      parent: stack[stack.length - 1],
      rawOpen: m[0],
    }
    stack[stack.length - 1].children.push(el)
    if (!selfClosing) stack.push(el)
  }
  return root
}

function walk(node: El, visit: (el: El) => void): void {
  for (const child of node.children) {
    visit(child)
    walk(child, visit)
  }
}

function normalizeGrammarHref(href: string | undefined): string | null {
  if (!href) return null
  if (!/^#?\/grammar\//.test(href)) return null
  return href.startsWith('#') ? href : '#' + href
}

function grammarAnchors(root: El): El[] {
  const out: El[] = []
  walk(root, (el) => {
    if (el.tag === 'a' && normalizeGrammarHref(el.attrs.href) !== null) out.push(el)
  })
  return out
}

// --- Разбор токенов и значений ---

interface ParsedToken {
  raw: string
  hasVariant: boolean
  base: string
  important: boolean
}

/** Префикс-варианты (sm:, max-md:, [&>*]: ...) и important (!) отделяются от имени утилиты. */
function parseToken(token: string): ParsedToken {
  let depth = 0
  let sep = -1
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === '[') depth++
    else if (ch === ']') depth = Math.max(0, depth - 1)
    else if (ch === ':' && depth === 0) sep = i
  }
  const prefix = sep >= 0 ? token.slice(0, sep) : ''
  let base = sep >= 0 ? token.slice(sep + 1) : token
  let important = false
  if (base.endsWith('!')) {
    important = true
    base = base.slice(0, -1)
  }
  if (base.startsWith('!')) {
    important = true
    base = base.slice(1)
  }
  return { raw: token, hasVariant: prefix.length > 0, base, important }
}

/** HTML делит атрибут class только по ASCII whitespace: U+0020, U+0009, U+000A, U+000C, U+000D. */
const isAsciiWhitespace = (ch: string): boolean =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\f' || ch === '\r'

/** Обрезает только ASCII whitespace (HTML/CSS), не трогая NBSP и прочие неASCII-пробелы. */
function trimAsciiWhitespace(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && isAsciiWhitespace(value[start] as string)) start += 1
  while (end > start && isAsciiWhitespace(value[end - 1] as string)) end -= 1
  return value.slice(start, end)
}

function classTokens(el: El): string[] {
  const tokens: string[] = []
  let current = ''
  for (const ch of el.attrs.class ?? '') {
    if (isAsciiWhitespace(ch)) {
      if (current) tokens.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (current) tokens.push(current)
  return tokens
}

/** px/rem/0 в пикселях; остальные единицы (em, pt, %, calc, var) не доказываются — null. */
function parseCssLengthPx(value: string): number | null {
  const v = trimAsciiWhitespace(value)
  if (v === '0') return 0
  const px = /^(-?\d+(?:\.\d+)?)px$/.exec(v)
  if (px) return Number(px[1])
  const rem = /^(-?\d+(?:\.\d+)?)rem$/.exec(v)
  if (rem) return Number(rem[1]) * ROOT_FONT_PX
  return null
}

/** Значение spacing-утилиты Tailwind (шкала 4 px) или произвольное [..] в пикселях. */
function parseSpacingValue(raw: string): number | null {
  if (raw === 'px') return 1
  if (raw === '0') return 0
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw) * 4
  const arbitrary = /^\[(.+)\]$/.exec(raw)
  if (arbitrary) return parseCssLengthPx(arbitrary[1])
  return null
}

// --- Allowlist-проверки ---

function isSafeInlineProp(prop: string): boolean {
  return SAFE_INLINE_PROPS.has(prop)
}

interface InlineDecl {
  prop: string
  value: string
}

/** Разбор inline style на объявления (; внутри скобок не разделитель); null — ошибка разбора (fail closed). */
function parseInlineStyle(style: string): InlineDecl[] | null {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < style.length; i++) {
    const ch = style[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ';' && depth === 0) {
      parts.push(style.slice(start, i))
      start = i + 1
    }
  }
  parts.push(style.slice(start))
  const decls: InlineDecl[] = []
  for (const part of parts) {
    const raw = trimAsciiWhitespace(part)
    if (raw === '') continue
    const idx = raw.indexOf(':')
    if (idx <= 0) return null
    decls.push({ prop: trimAsciiWhitespace(raw.slice(0, idx)).toLowerCase(), value: trimAsciiWhitespace(raw.slice(idx + 1)) })
  }
  return decls
}

/** Токены классов элемента: только точные значения allowlist; варианты, !, дубли и прочее — нарушение. */
function auditClassTokens(el: El, allow: readonly string[], extra: readonly string[], role: Role): string[] {
  const issues: string[] = []
  const seen = new Map<string, number>()
  for (const raw of classTokens(el)) {
    seen.set(raw, (seen.get(raw) ?? 0) + 1)
    const t = parseToken(raw)
    const ok = !t.hasVariant && !t.important && (allow.includes(t.base) || extra.includes(t.base))
    if (!ok) {
      issues.push(ROLE_LABEL[role] + ': класс вне allowlist (fail closed): ' + raw + ': ' + el.rawOpen)
    }
  }
  for (const [raw, count] of seen) {
    if (count > 1) {
      issues.push(ROLE_LABEL[role] + ': дубль класса запрещён (fail closed): ' + raw + ': ' + el.rawOpen)
    }
  }
  return issues
}

/** Скрывающие атрибуты: hidden, inert (присутствие) и aria-hidden со значением не false (без учёта регистра). */
function hasHideAttr(el: El): string | null {
  if ('hidden' in el.attrs) return 'hidden'
  if ('inert' in el.attrs) return 'inert'
  const ariaHidden = el.attrs['aria-hidden']
  if (ariaHidden !== undefined && trimAsciiWhitespace(ariaHidden).toLowerCase() !== 'false') {
    return 'aria-hidden="' + ariaHidden + '"'
  }
  return null
}

/**
 * Инлайновый style: только свойства из allowlist. Для ссылки min-height допустим
 * лишь доказанный >= 44 px (px/rem/0; var/calc/em/pt/% — красное). Всё остальное
 * (gap, row-gap, column-gap, display, flex-*, width/height/max-height, margin*, padding*,
 * position, любые --*) — нарушение (fail closed).
 */
function auditInlineStyle(el: El, role: Role): string[] {
  const issues: string[] = []
  const style = el.attrs.style
  if (style === undefined) return issues
  const label = ROLE_LABEL[role] + ': ' + el.rawOpen
  const decls = parseInlineStyle(style)
  if (decls === null) {
    issues.push(label + ': инлайновый style не разобран (fail closed): ' + style)
    return issues
  }
  for (const d of decls) {
    if (isSafeInlineProp(d.prop)) continue
    if (role === 'anchor' && d.prop === 'min-height') {
      const px = parseCssLengthPx(d.value)
      if (px === null || px < TOUCH_MIN) {
        issues.push(label + ': инлайновый min-height не доказан >= 44 px (значение: ' + d.value + ')')
      }
      continue
    }
    if (d.prop.startsWith('--')) {
      issues.push(label + ': инлайновая CSS-переменная ' + d.prop + ' (fail closed)')
    } else {
      issues.push(label + ': инлайновое свойство ' + d.prop + ' вне allowlist (fail closed)')
    }
  }
  return issues
}

// --- Проверка ссылки грамматики ---

/** Нарушения тач-цели ссылки; пустой список — всё в порядке. */
function auditAnchor(el: El): string[] {
  const issues: string[] = []
  const label = ROLE_LABEL.anchor + ': ' + el.rawOpen
  const tokens = classTokens(el).map(parseToken)
  issues.push(...auditClassTokens(el, LINK_TOKENS, ALLOWED_MIN_H, 'anchor'))

  const unprefixed = tokens.filter((t) => !t.hasVariant && !t.important).map((t) => t.base)
  if (!unprefixed.some((b) => ALLOWED_MIN_H.includes(b))) {
    issues.push(label + ': нет min-h-touch (или min-h-11) — высота тач-цели не доказана')
  }
  if (!unprefixed.includes('inline-flex')) {
    issues.push(label + ': нет inline-flex — min-height не действует на инлайновый элемент')
  }
  if ('data-touch' in el.attrs) {
    issues.push(label + ': data-touch запрещён (обход правила тач-целей)')
  }
  const hide = hasHideAttr(el)
  if (hide) issues.push(label + ': запрещённый атрибут скрытия: ' + hide)
  issues.push(...auditInlineStyle(el, 'anchor'))
  return issues
}

// --- Проверка контейнера, его поддерева и предков ---

/** Все потомки контейнера: ссылки — по allowlist ссылки, прочие элементы — без классов. */
function auditSubtree(container: El): string[] {
  const issues: string[] = []
  const visit = (el: El): void => {
    for (const child of el.children) {
      const isAnchor = child.tag === 'a' && normalizeGrammarHref(child.attrs.href) !== null
      if (isAnchor) {
        issues.push(...auditClassTokens(child, LINK_TOKENS, ALLOWED_MIN_H, 'anchor'))
        issues.push(...auditInlineStyle(child, 'anchor'))
      } else {
        issues.push(...auditClassTokens(child, OTHER_SUBTREE_TOKENS, [], 'subtree'))
        issues.push(...auditInlineStyle(child, 'subtree'))
      }
      const hide = hasHideAttr(child)
      if (hide) {
        issues.push(ROLE_LABEL[isAnchor ? 'anchor' : 'subtree'] + ': запрещённый атрибут скрытия ' + hide + ': ' + child.rawOpen)
      }
      visit(child)
    }
  }
  visit(container)
  return issues
}

/**
 * Один предок контейнера на уровне depth (0 — родитель контейнера): allowlist классов
 * привязан к позиции и тегу эталонной цепочки; набор токенов должен совпадать точно,
 * без вариантов, important, произвольных классов и дублей. Атрибуты — только class/style;
 * hidden, inert, aria-hidden (кроме false) и прочие атрибуты — нарушение; inline style —
 * только safe-набор (без исключения min-height).
 */
function auditAncestorAt(cur: El, depth: number): string[] {
  const issues: string[] = []
  const label = ROLE_LABEL.ancestor + ' (уровень ' + (depth + 1) + '): ' + cur.rawOpen
  const hide = hasHideAttr(cur)
  if (hide) issues.push(label + ': запрещённый атрибут скрытия: ' + hide)
  for (const name of Object.keys(cur.attrs)) {
    if (!ANCESTOR_ATTRS.includes(name)) {
      issues.push(label + ': атрибут предка вне allowlist (fail closed): ' + name)
    }
  }
  const spec = ANCESTOR_CHAIN[depth]
  if (!spec) {
    issues.push(label + ': лишний предок вне эталонной цепочки (fail closed)')
  } else {
    if (cur.tag !== spec.tag) {
      issues.push(label + ': тег предка не совпадает с эталонной цепочкой (ожидался ' + spec.tag + ')')
    }
    const raws = classTokens(cur)
    const seen = new Map<string, number>()
    for (const raw of raws) {
      seen.set(raw, (seen.get(raw) ?? 0) + 1)
      // Точное совпадение строки токена: списки предков содержат и точные варианты
      // реальной страницы (sm:grid-cols-2, lg:grid-cols-4); любой другой вариант,
      // important или произвольный токен в allowlist не входит и отвергается.
      if (!spec.tokens.includes(raw)) {
        issues.push(label + ': класс предка вне allowlist (fail closed): ' + raw)
      }
    }
    for (const [raw, count] of seen) {
      if (count > 1) issues.push(label + ': дубль класса предка запрещён (fail closed): ' + raw)
    }
    const actual = [...seen.keys()].sort()
    const expected = [...spec.tokens].sort()
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      issues.push(label + ': набор классов предка не совпадает с эталонной цепочкой (ожидалось: ' + expected.join(' ') + '; получено: ' + actual.join(' ') + ')')
    }
  }
  issues.push(...auditInlineStyle(cur, 'ancestor'))
  return issues
}

/**
 * Все предки контейнера от родителя до синтетического #root (не включая его), включая
 * синтетические обёртки: цепочка должна совпадать с эталонной по длине, тегам и наборам
 * классов. Ограничение области: AppShell и его предки вне рендера CoursePage и вне стражи;
 * клиентские мутации DOM не видны статическому SSR-анализу.
 */
function auditAncestors(container: El): string[] {
  const issues: string[] = []
  let cur = container.parent
  let depth = 0
  while (cur && cur.tag !== '#root') {
    issues.push(...auditAncestorAt(cur, depth))
    depth++
    cur = cur.parent
  }
  if (depth < ANCESTOR_CHAIN.length) {
    issues.push(ROLE_LABEL.ancestor + ': цепочка предков короче эталонной (' + depth + ' уровней вместо ' + ANCESTOR_CHAIN.length + ')')
  }
  return issues
}

/** Нарушения контейнера: allowlist, flex + flex-wrap, зазоры 8/12 px, поддерево и предки. */
function auditContainer(el: El): string[] {
  const issues: string[] = []
  const label = ROLE_LABEL.container + ': ' + el.rawOpen
  const tokens = classTokens(el).map(parseToken)
  issues.push(...auditClassTokens(el, CONTAINER_TOKENS, [], 'container'))

  const unprefixed = tokens.filter((t) => !t.hasVariant && !t.important).map((t) => t.base)
  if (!unprefixed.includes('flex')) issues.push(label + ': нет flex')
  if (!unprefixed.includes('flex-wrap')) issues.push(label + ': нет flex-wrap — ссылки не переносятся')

  let row: number | null = null
  let col: number | null = null
  for (const t of tokens) {
    if (t.hasVariant || t.important) continue
    const m = /^(gap-y|gap-x|gap)-(.+)$/.exec(t.base)
    if (!m) continue
    const value = parseSpacingValue(m[2])
    if (value === null) continue
    if (m[1] === 'gap-y') row = value
    else if (m[1] === 'gap-x') col = value
    else {
      row = value
      col = value
    }
  }
  if (row === null || row < GAP_Y_MIN) issues.push(label + ': вертикальный зазор не подтверждён >= 8 px')
  if (col === null || col !== GAP_X_EXACT) issues.push(label + ': горизонтальный зазор не подтверждён 12 px')

  const hide = hasHideAttr(el)
  if (hide) issues.push(label + ': запрещённый атрибут скрытия: ' + hide)
  issues.push(...auditInlineStyle(el, 'container'))
  issues.push(...auditSubtree(el))
  issues.push(...auditAncestors(el))
  return issues
}

describe('главная: тач-цели и зазор ссылок грамматики в карточке темы', () => {
  for (const lang of ['ru', 'en'] as const) {
    describe(lang, () => {
      it('карточка с двумя разделами грамматики рендерит обе ссылки, с одним — одну; контейнеры найдены', () => {
        const root = parseHtml(homeHtml(lang))
        const anchors = grammarAnchors(root)
        expect(anchors.map((el) => normalizeGrammarHref(el.attrs.href)).sort()).toEqual([...EXPECTED_HREFS].sort())

        const articles: El[] = []
        walk(root, (el) => {
          if (el.tag === 'article') articles.push(el)
        })
        const cardsWithLinks = articles.map((card) => grammarAnchors(card).length).filter((n) => n > 0)
        expect(cardsWithLinks, 'карточки тем со ссылками грамматики: две (2 и 1 ссылка)').toEqual([2, 1])

        const containers = new Set<El>()
        for (const anchor of anchors) {
          expect(anchor.parent, 'у ссылки грамматики нет родительского элемента-контейнера: ' + anchor.rawOpen).not.toBeNull()
          const parent = anchor.parent as El
          expect(parent.tag, 'ссылка грамматики не должна быть прямой дочерней узла #root').not.toBe('#root')
          containers.add(parent)
        }
        expect(containers.size, 'контейнеры ссылок грамматики не найдены').toBeGreaterThan(0)
      })

      it('каждая ссылка грамматики: allowlist классов, min-h-touch/min-h-11 и inline-flex, без data-touch и скрытия', () => {
        const anchors = grammarAnchors(parseHtml(homeHtml(lang)))
        expect(anchors.length, 'нет ссылок грамматики для проверки тач-целей').toBeGreaterThan(0)
        const issues: string[] = []
        for (const anchor of anchors) issues.push(...auditAnchor(anchor))
        expect(issues, 'нарушения тач-целей ссылок грамматики').toEqual([])
      })

      it('каждый контейнер ссылок грамматики: allowlist, flex + flex-wrap, зазор 8/12 px, поддерево и предки без обходов', () => {
        const root = parseHtml(homeHtml(lang))
        const anchors = grammarAnchors(root)
        expect(anchors.length, 'нет ссылок грамматики для проверки контейнеров').toBeGreaterThan(0)
        const containers = new Set<El>()
        for (const anchor of anchors) {
          if (anchor.parent && anchor.parent.tag !== '#root') containers.add(anchor.parent)
        }
        expect(containers.size, 'контейнеры ссылок грамматики не найдены').toBeGreaterThan(0)
        const issues: string[] = []
        let checked = 0
        for (const container of containers) {
          issues.push(...auditContainer(container))
          checked++
        }
        expect(checked, 'проверки контейнеров не выполнены').toBe(containers.size)
        expect(issues, 'нарушения переноса/зазора/скрытия в контейнере грамматики и его окружении').toEqual([])
      })
    })
  }
})
