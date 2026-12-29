import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { LEVEL_IDS } from '@/lib/levels'
import { DAY, blankState, todayKey } from '@/lib/store'
import type { AppState } from '@/lib/types'
import { ProgressPage } from './Progress'

// Страж сводки «Прогресса» на allowlist-контракте (как в #135, #137 и #138).
// Охраняемая зона — секция сводки (aria-labelledby=progress-summary-title) и всё её поддерево:
// - любой токен класса вне документированного allowlist, закреплённого за ролью элемента,
//   — нарушение: без префикса, с любым вариантным префиксом, с маркером важности,
//   произвольным значением или произвольным свойством (fail closed); дубли токенов — тоже;
// - allowlist собран с реальной страницы (сборка + браузер, ru и en, и с реальных состояний:
//   пустое, заморозка использована, ненулевой прогресс, уровни a1…c1, тёмная тема): только
//   фактические токены; ссылка Link (Progress.tsx) в моке роутера рисует настоящий <a>,
//   её токены закреплены за ролью level-link;
// - инлайновый style — только безопасные свойства (color, background-color, text-decoration,
//   cursor) без CSS-переменных и динамических значений; значения, делающие элемент невидимым
//   (color/background-color: transparent и цвета с нулевой альфой), — нарушение; свойства
//   скрытия/вывода из потока/некликабельности (opacity, visibility, pointer-events, clip,
//   clip-path, mask, filter, transform, position, content-visibility) не разрешены;
//   роль-специфично: квадрат кольца — точный размер продукта 148×148 px (Ring size=148),
//   у круга дуги — только runtime stroke-dashoffset числом;
// - атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных узлов кольца и иконки
//   заморозки, у которых aria-hidden базовый;
// - предки секции: вся цепочка до body (корень страницы, main#main, каркас AppShell, #root, body)
//   на allowlist по позиции и тегу: только точные токены, атрибуты только class/style/id/tabindex
//   с точными id=main, tabindex=-1, id=root; hidden, inert, aria-hidden в любом регистре,
//   лишний/недостающий предок, чужой тег, неизвестный токен или атрибут — нарушение;
// - если секция не найдена или структура ролей изменилась, тест падает (fail closed).
// - W14-02: значение плитки переносится (роль tile-value: wrap-anywhere вместо
//   whitespace-nowrap), чтобы при 200 % длинное значение оставалось внутри плитки; в
//   центрированных плитках StatTile значение получает симметричное -mx-1, но на /progress
//   плитки с выравниванием по краю, поэтому у здешних span его нет. Строгость контракта
//   сохранена по решению ПМ: эквивалентные md:flex-wrap и lg:flex-wrap с маркером
//   важности (L-2), flex-1 с маркером важности (L-3), md:grid (L-4) и произвольное
//   overflow-x-свойство (L-1) остаются красными как токены вне allowlist; сообщение
//   аудита называет роль и токен.
// Моки — как в Dictionary.zoom.test.ts: страница рендерится без DOM и сети.
const mocks = vi.hoisted(() => ({
  course: {
    version: 1,
    lessonSize: 2,
    lessonsPerCategory: 1,
    grammar: [],
    categories: [
      {
        id: 'greetings',
        icon: 'Hand',
        grammar: 'greetings',
        kk: 'Сәлемдесу',
        name: { ru: 'Знакомство и общение', en: 'Introductions and communication' },
        level: 'a1',
      },
    ],
  },
  store: { state: null as AppState | null },
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  useAsync: () => ({ data: [], loading: false, error: null, retry: () => {} }),
  dataClient: { words: async () => [] },
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ path: '/progress', segments: ['progress'] }),
  navigate: vi.fn(),
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode; [key: string]: unknown }) =>
    h('a', { href: '#' + (to.startsWith('/') ? to : '/' + to), ...props }, children),
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return { useStore: () => ({ state: mocks.store.state ?? blankState() }) }
})

// Синтетическая цепочка предков повторяет реальный документ: index.html (body, div#root),
// AppShell (div.flex.min-h-dvh.flex-col, main#main) и корень страницы Progress.
const MAIN_TOKENS = [
  'mx-auto',
  'w-full',
  'max-w-6xl',
  'flex-1',
  'px-4',
  'pt-6',
  'pb-[calc(6rem_+_env(safe-area-inset-bottom))]',
  'outline-hidden',
  'sm:px-6',
  'md:pb-12',
]
const APP_SHELL_TOKENS = ['flex', 'min-h-dvh', 'flex-col']
const MAIN_CLASS = MAIN_TOKENS.join(' ')
const APP_SHELL_CLASS = APP_SHELL_TOKENS.join(' ')

function wrap(page: ReactNode): ReactNode {
  return h(
    'body',
    null,
    h(
      'div',
      { id: 'root' },
      h(
        'div',
        { className: APP_SHELL_CLASS },
        h('main', { id: 'main', tabIndex: -1, className: MAIN_CLASS }, page),
      ),
    ),
  )
}

function render(lang: 'ru' | 'en', state: AppState): string {
  mocks.store.state = state
  return renderToStaticMarkup(h(I18nProvider, { lang, children: wrap(h(ProgressPage)) }))
}

// --- Разбор отрендеренной разметки в дерево элементов ---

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

/** Ключи элементов поддерева: тег и порядковый номер среди одноимённых братьев (не зависит от классов). */
function collectPaths(root: El, rootKey: string): { key: string; el: El }[] {
  const nodes: { key: string; el: El }[] = [{ key: rootKey, el: root }]
  const visit = (el: El, prefix: string) => {
    const counts = new Map<string, number>()
    for (const child of el.children) {
      const ordinal = (counts.get(child.tag) ?? 0) + 1
      counts.set(child.tag, ordinal)
      const key = prefix + '/' + child.tag + '[' + ordinal + ']'
      nodes.push({ key, el: child })
      visit(child, key)
    }
  }
  visit(root, rootKey)
  return nodes
}

// --- Состояния страницы: реальные данные для проверки полноты allowlist ---

const NOW = Date.now()
const TODAY = todayKey(NOW)

const STATE_EMPTY = blankState()
const STATE_FREEZE_USED = blankState({
  freeze: { day: TODAY, at: NOW - 60_000 },
  streak: 4,
  lastDay: TODAY,
  days: { [TODAY]: 6 },
  xp: 340,
  c: 8,
  w: 2,
  level: 'a2',
})
const STATE_NONZERO = blankState({
  xp: 340,
  streak: 4,
  lastDay: TODAY,
  days: { [TODAY]: 12 },
  c: 9,
  w: 3,
  level: 'b1',
  tests: { b1: { best: 80, last: 80, passed: true, attempts: 2, at: NOW - 1000, seen: [] } },
  words: { 'greetings:w1': { l: 4, n: 5, c: 4, w: 1, due: NOW + 3 * DAY, t: NOW } },
})
const STATE_DARK = blankState({
  theme: 'dark',
  xp: 999,
  streak: 9,
  lastDay: TODAY,
  days: { [TODAY]: 20 },
  c: 20,
  w: 3,
  level: 'c1',
  tests: { c1: { best: 90, last: 90, passed: true, attempts: 1, at: NOW - 1000, seen: [] } },
})

const STATES: { name: string; state: AppState }[] = [
  { name: 'пустое состояние', state: STATE_EMPTY },
  { name: 'заморозка использована', state: STATE_FREEZE_USED },
  { name: 'ненулевой прогресс', state: STATE_NONZERO },
  { name: 'тёмная тема и уровень c1', state: STATE_DARK },
]

const LEVEL_STATES: { name: string; state: AppState }[] = LEVEL_IDS.map((level) => ({
  name: 'уровень ' + level,
  state: blankState({
    level,
    tests: { [level]: { best: 85, last: 85, passed: true, attempts: 1, at: NOW - 1000, seen: [] } },
    xp: 120,
    streak: 2,
    lastDay: TODAY,
    days: { [TODAY]: 3 },
    c: 3,
    w: 1,
  }),
}))

// --- Allowlist: роль элемента -> токены, обязательные токены, разрешения ---

interface RoleSpec {
  /** Полный allowlist токенов класса, собранный с реальной страницы (ru и en, все состояния). */
  tokens: string[]
  /** Токены, без которых требование раскладки/доступности нарушено. */
  required: string[]
  /** Разрешён ли базовый aria-hidden="true" (служебные иконки, подпись и дуга кольца). */
  ariaHidden?: boolean
  /** Роль-специфичная форма инлайнового style. */
  style?: 'ring-box' | 'ring-arc'
}

const ROLES: Record<string, RoleSpec> = {
  section: {
    tokens: ['clay', 'clay-raised', 'flex', 'scroll-mt-20', 'flex-col', 'gap-6', 'p-6', 'md:flex-row', 'md:flex-wrap', 'md:items-center', 'md:p-8'],
    required: ['clay', 'clay-raised', 'flex', 'flex-col', 'gap-6', 'p-6', 'md:flex-row', 'md:flex-wrap', 'md:items-center', 'md:p-8'],
  },
  heading: { tokens: ['sr-only'], required: ['sr-only'] },
  'ring-block': {
    tokens: ['flex', 'max-w-full', 'flex-col', 'items-center', 'gap-2'],
    required: ['flex', 'max-w-full', 'flex-col', 'items-center', 'gap-2'],
  },
  'ring-box': {
    tokens: ['relative', 'grid', 'shrink-0', 'place-items-center'],
    required: ['relative', 'grid', 'shrink-0', 'place-items-center'],
    style: 'ring-box',
  },
  'ring-svg': { tokens: ['absolute', 'inset-0', '-rotate-90'], required: ['absolute', 'inset-0', '-rotate-90'], ariaHidden: true },
  'ring-circle-muted': { tokens: ['stroke-muted'], required: ['stroke-muted'] },
  'ring-circle-primary': { tokens: ['stroke-primary'], required: ['stroke-primary'], style: 'ring-arc' },
  'ring-value': { tokens: ['num', 'relative', 'text-title'], required: ['num', 'relative', 'text-title'], ariaHidden: true },
  'ring-caption': { tokens: ['text-caption', 'text-muted-foreground'], required: ['text-caption', 'text-muted-foreground'] },
  'ring-caption-num': {
    tokens: ['num', 'text-caption', 'text-muted-foreground'],
    required: ['num', 'text-caption', 'text-muted-foreground'],
  },
  'ring-caption-hint': {
    tokens: ['max-w-[34ch]', 'text-center', 'text-caption', 'text-muted-foreground'],
    required: ['max-w-[34ch]', 'text-center', 'text-caption', 'text-muted-foreground'],
  },
  column: {
    tokens: ['flex', 'min-w-0', 'flex-col', 'gap-3', 'md:grow', 'md:basis-56'],
    required: ['flex', 'min-w-0', 'flex-col', 'gap-3', 'md:grow', 'md:basis-56'],
  },
  row: {
    tokens: ['grid', 'grid-cols-2', 'gap-3', 'lg:flex', 'lg:flex-wrap'],
    required: ['grid', 'grid-cols-2', 'gap-3', 'lg:flex', 'lg:flex-wrap'],
  },
  tile: {
    tokens: [
      'clay',
      'flex',
      'h-full',
      'min-w-0',
      'flex-col',
      'gap-1',
      'px-2.5',
      'py-3',
      'sm:px-4',
      'lg:h-auto',
      'lg:min-w-0',
      'lg:grow',
      'lg:basis-32',
    ],
    required: ['clay', 'flex', 'h-full', 'min-w-0', 'flex-col', 'lg:h-auto', 'lg:grow', 'lg:basis-32'],
  },
  'tile-value': {
    tokens: ['num', 'flex', 'min-w-0', 'items-center', 'gap-2', 'wrap-anywhere', 'text-heading', 'sm:text-title'],
    required: ['num', 'flex', 'min-w-0', 'items-center', 'gap-2', 'wrap-anywhere', 'text-heading', 'sm:text-title'],
  },
  'tile-label': { tokens: ['text-caption', 'text-muted-foreground'], required: ['text-caption', 'text-muted-foreground'] },
  'freeze-status': {
    tokens: ['flex', 'items-start', 'gap-1.5', 'text-caption', 'text-foreground', 'text-muted-foreground'],
    required: ['flex', 'items-start', 'gap-1.5', 'text-caption'],
  },
  'freeze-icon': {
    tokens: ['lucide', 'lucide-snowflake', 'mt-0.5', 'size-3.5', 'shrink-0', 'text-primary', 'text-muted-foreground'],
    required: ['lucide-snowflake', 'size-3.5', 'shrink-0'],
    ariaHidden: true,
  },
  'freeze-text': { tokens: [], required: [] },
  'level-row': {
    tokens: ['flex', 'flex-wrap', 'items-center', 'gap-x-2', 'gap-y-1', 'text-caption', 'text-muted-foreground'],
    required: ['flex', 'flex-wrap', 'items-center'],
  },
  'level-text': { tokens: ['min-w-0'], required: ['min-w-0'] },
  'level-link': {
    tokens: ['shrink-0', 'text-primary', 'underline', 'underline-offset-4'],
    required: ['shrink-0', 'text-primary', 'underline', 'underline-offset-4'],
  },
  glyph: { tokens: [], required: [] },
}

const KEY_ROLES: Record<string, string> = {
  section: 'section',
  'section/h2[1]': 'heading',
  'section/div[1]': 'ring-block',
  'section/div[1]/div[1]': 'ring-box',
  'section/div[1]/div[1]/svg[1]': 'ring-svg',
  'section/div[1]/div[1]/svg[1]/circle[1]': 'ring-circle-muted',
  'section/div[1]/div[1]/svg[1]/circle[2]': 'ring-circle-primary',
  'section/div[1]/div[1]/span[1]': 'ring-value',
  'section/div[1]/p[1]': 'ring-caption',
  'section/div[1]/p[2]': 'ring-caption-num',
  'section/div[1]/p[3]': 'ring-caption-hint',
  'section/div[2]': 'column',
  'section/div[2]/div[1]': 'row',
  'section/div[2]/div[1]/div[1]': 'tile',
  'section/div[2]/div[1]/div[2]': 'tile',
  'section/div[2]/div[1]/div[3]': 'tile',
  'section/div[2]/div[1]/div[4]': 'tile',
  'section/div[2]/div[1]/div[1]/span[1]': 'tile-value',
  'section/div[2]/div[1]/div[1]/span[2]': 'tile-label',
  'section/div[2]/div[1]/div[2]/span[1]': 'tile-value',
  'section/div[2]/div[1]/div[2]/span[2]': 'tile-label',
  'section/div[2]/div[1]/div[2]/span[3]': 'freeze-status',
  'section/div[2]/div[1]/div[2]/span[3]/svg[1]': 'freeze-icon',
  'section/div[2]/div[1]/div[2]/span[3]/span[1]': 'freeze-text',
  'section/div[2]/div[1]/div[3]/span[1]': 'tile-value',
  'section/div[2]/div[1]/div[3]/span[2]': 'tile-label',
  'section/div[2]/div[1]/div[4]/span[1]': 'tile-value',
  'section/div[2]/div[1]/div[4]/span[2]': 'tile-label',
  'section/div[2]/p[1]': 'level-row',
  'section/div[2]/p[1]/span[1]': 'level-text',
  'section/div[2]/p[1]/a[1]': 'level-link',
}

const EXPECTED_ROLE_COUNTS: Record<string, number> = {
  section: 1,
  heading: 1,
  'ring-block': 1,
  'ring-box': 1,
  'ring-svg': 1,
  'ring-circle-muted': 1,
  'ring-circle-primary': 1,
  'ring-value': 1,
  'ring-caption': 1,
  'ring-caption-num': 1,
  'ring-caption-hint': 1,
  column: 1,
  row: 1,
  tile: 4,
  'tile-value': 4,
  'tile-label': 4,
  'freeze-status': 1,
  'freeze-icon': 1,
  'freeze-text': 1,
  'level-row': 1,
  'level-text': 1,
  'level-link': 1,
}

const GLYPH_TAGS = new Set(['path', 'circle', 'line', 'rect', 'polyline', 'polygon', 'ellipse'])

// --- Инлайновый style: безопасные свойства, значения и роль-специфичные формы ---

/**
 * Короткий allowlist свойств инлайнового style (единый с #135 и #137): только безопасные для
 * видимости и раскладки. Свойства, способные скрыть элемент, вывести его из потока или сделать
 * некликабельным (opacity, visibility, pointer-events, clip, clip-path, mask, filter, transform,
 * position, content-visibility), не разрешены нигде.
 */
const STYLE_ALLOWLIST = new Set(['color', 'background-color', 'text-decoration', 'cursor'])

function hasDynamicValue(value: string): boolean {
  return /(?:var|calc|env|min|max|clamp)\s*\(/i.test(value)
}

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

/** Безопасный style: только allowlist свойств, без CSS-переменных, динамики и невидимых значений. */
function isSafeStyle(decls: StyleDecl[]): boolean {
  return decls.every(
    (decl) =>
      !decl.property.startsWith('--') &&
      STYLE_ALLOWLIST.has(decl.property) &&
      !hasDynamicValue(decl.value) &&
      !isInvisibleValue(decl.value),
  )
}

/** Точный размер кольца продукта: Ring по умолчанию size=148 (квадрат 148×148 px). */
const RING_SIZE_PX = 148

function isRingBoxStyle(decls: StyleDecl[]): boolean {
  if (decls.length !== 2) return false
  const width = decls.find((decl) => decl.property === 'width')
  const height = decls.find((decl) => decl.property === 'height')
  if (!width || !height) return false
  const px = /^(\d+(?:\.\d+)?)px$/
  const w = px.exec(width.value)
  const hpx = px.exec(height.value)
  return w !== null && hpx !== null && Number(w[1]) === RING_SIZE_PX && Number(hpx[1]) === RING_SIZE_PX
}

/**
 * Runtime-стиль дуги кольца: Ring в effect пишет strokeDashoffset числом (SVG-атрибут
 * stroke-dashoffset остаётся исходным). Свойство меняет только длину дуги и не скрывает элемент.
 */
function isRingArcStyle(decls: StyleDecl[]): boolean {
  return decls.length === 1 && decls[0].property === 'stroke-dashoffset' && /^\d+(?:\.\d+)?$/.test(decls[0].value)
}

function isAllowedStyle(spec: RoleSpec, decls: StyleDecl[]): boolean {
  if (spec.style === 'ring-box') return isRingBoxStyle(decls)
  if (spec.style === 'ring-arc') return isRingArcStyle(decls)
  return isSafeStyle(decls)
}

// --- Скрывающие атрибуты ---

const HIDDEN_ATTR = ['hid', 'den'].join('')

function attrViolations(el: El, spec: RoleSpec | null, where: string): string[] {
  const violations: string[] = []
  if (HIDDEN_ATTR in el.attrs) violations.push(where + ': атрибут ' + HIDDEN_ATTR)
  if ('inert' in el.attrs) violations.push(where + ': атрибут inert')
  if ((el.attrs['aria-hidden'] ?? '').toLowerCase() === 'true' && !(spec?.ariaHidden ?? false)) {
    violations.push(where + ': атрибут aria-hidden="true"')
  }
  return violations
}

// --- Предки секции: allowlist по позиции и тегу (никакого денилиста) ---

interface AncestorSpec {
  /** Ожидаемый тег предка. */
  tag: string
  /** Роль предка на реальной странице (для сообщений и отчёта). */
  role: string
  /** Полный набор токенов класса (порядок свободный; пропуск, дубль и лишний токен — нарушение). */
  tokens: string[]
  /** Разрешённые атрибуты: точное значение, либо null — class (по токенам) / style (по allowlist). */
  attrs: Record<string, string | null>
}

/**
 * Цепочка предков секции от корня страницы вверх (как в реальном документе: 5 предков до body,
 * html не входит). Собрано с реальной страницы (сборка + браузер, ru и en, состояния).
 */
const ANCESTOR_ALLOWLIST: AncestorSpec[] = [
  {
    tag: 'div',
    role: 'корень страницы «Прогресс»',
    tokens: ['flex', 'flex-col', 'gap-8'],
    attrs: { class: null, style: null },
  },
  {
    tag: 'main',
    role: 'main каркаса AppShell',
    tokens: MAIN_TOKENS,
    attrs: { class: null, style: null, id: 'main', tabindex: '-1' },
  },
  {
    tag: 'div',
    role: 'каркас AppShell',
    tokens: APP_SHELL_TOKENS,
    attrs: { class: null, style: null },
  },
  { tag: 'div', role: 'контейнер монтирования #root', tokens: [], attrs: { id: 'root', style: null } },
  { tag: 'body', role: 'body', tokens: [], attrs: { style: null } },
]

/**
 * Предки секции: обход до body (#root парсера — граница). Точный allowlist по позиции и тегу:
 * лишний или недостающий предок, чужой тег, неизвестный/вариантный/произвольный токен, дубль,
 * отсутствие токена, атрибут вне allowlist (включая hidden, inert, aria-hidden в любом регистре),
 * раскладочный или невидимый style — нарушение.
 */
function auditAncestors(section: El): string[] {
  const violations: string[] = []
  const chain: El[] = []
  let node = section.parent
  while (node && node.tag !== '#root') {
    chain.push(node)
    node = node.parent
  }
  if (chain.length !== ANCESTOR_ALLOWLIST.length) {
    violations.push('предков: ожидалось ' + ANCESTOR_ALLOWLIST.length + ', найдено ' + chain.length)
  }
  const total = Math.max(chain.length, ANCESTOR_ALLOWLIST.length)
  for (let i = 0; i < total; i += 1) {
    const el = chain[i]
    const spec = ANCESTOR_ALLOWLIST[i]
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
      if (!(name in spec.attrs)) {
        violations.push(where + ': атрибут вне allowlist: ' + name)
        continue
      }
      if (name === 'class' || name === 'style') continue
      const expected = spec.attrs[name]
      if (expected !== null && el.attrs[name] !== expected) {
        violations.push(where + ': ' + name + '="' + el.attrs[name] + '", ожидалось "' + expected + '"')
      }
    }
    for (const [name, expected] of Object.entries(spec.attrs)) {
      if (expected !== null && !(name in el.attrs)) {
        violations.push(where + ': нет обязательного атрибута ' + name + '="' + expected + '"')
      }
    }
    const rawStyle = el.attrs['style']
    if (rawStyle !== undefined) {
      const decls = parseStyle(rawStyle)
      if (decls === null || !isSafeStyle(decls)) {
        violations.push(where + ': style вне allowlist: ' + rawStyle)
      }
    }
  }
  return violations
}

// --- Аудит охраняемой зоны ---

function findSection(root: El): El {
  const found: El[] = []
  walk(root, (el) => {
    if (el.tag === 'section' && el.attrs['aria-labelledby'] === 'progress-summary-title') found.push(el)
  })
  if (found.length !== 1) {
    throw new Error('Progress: секция сводки (aria-labelledby=progress-summary-title) не найдена: ' + found.length)
  }
  return found[0]
}

interface Audit {
  structure: string[]
  tokens: string[]
  style: string[]
  attrs: string[]
  ancestors: string[]
}

function auditSummary(section: El): Audit {
  const audit: Audit = { structure: [], tokens: [], style: [], attrs: [], ancestors: [] }
  const nodes = collectPaths(section, 'section')
  const counts = new Map<string, number>()
  for (const { key, el } of nodes) {
    const role = KEY_ROLES[key] ?? (GLYPH_TAGS.has(el.tag) ? 'glyph' : undefined)
    const where = key + ' <' + el.tag + '>'
    if (!role) {
      audit.structure.push(where + ': элемент вне документированной структуры')
      continue
    }
    counts.set(role, (counts.get(role) ?? 0) + 1)
    const spec = ROLES[role]
    const tokens = classTokens(el)
    const allowed = new Set(spec.tokens)
    const seen = new Map<string, number>()
    for (const token of tokens) {
      seen.set(token, (seen.get(token) ?? 0) + 1)
      if (!allowed.has(token)) audit.tokens.push(where + ' (' + role + '): токен вне allowlist: ' + token)
      else if ((seen.get(token) ?? 0) > 1) audit.tokens.push(where + ' (' + role + '): дубль токена: ' + token)
    }
    for (const token of spec.required) {
      if (!tokens.includes(token)) audit.tokens.push(where + ' (' + role + '): нет обязательного токена: ' + token)
    }
    const rawStyle = el.attrs['style']
    if (rawStyle === undefined) {
      if (spec.style === 'ring-box') {
        audit.style.push(where + ' (' + role + '): нет обязательного style размера кольца')
      }
    } else {
      const decls = parseStyle(rawStyle)
      if (decls === null || !isAllowedStyle(spec, decls)) {
        audit.style.push(where + ' (' + role + '): style вне allowlist: ' + rawStyle)
      }
    }
    audit.attrs.push(...attrViolations(el, spec, where))
  }
  for (const [role, expected] of Object.entries(EXPECTED_ROLE_COUNTS)) {
    const got = counts.get(role) ?? 0
    if (got !== expected) audit.structure.push('роль ' + role + ': ожидалось ' + expected + ', найдено ' + got)
  }
  audit.ancestors.push(...auditAncestors(section))
  return audit
}

function auditOf(lang: 'ru' | 'en', state: AppState = STATE_EMPTY): Audit {
  return auditSummary(findSection(parseHtml(render(lang, state))))
}

describe('прогресс: сводка и плитки — allowlist-контракт (токены, Link, style, атрибуты, предки, состояния)', () => {
  for (const lang of ['ru', 'en'] as const) {
    describe(lang, () => {
      it('секция сводки найдена по aria-labelledby', () => {
        expect(findSection(parseHtml(render(lang, STATE_EMPTY))).tag).toBe('section')
      })

      it('структура охраняемой зоны на месте: кольцо, подписи, колонка, ряд, четыре плитки, ссылка на уровни', () => {
        for (const { name, state } of STATES) {
          expect(auditOf(lang, state).structure, lang + ' (' + name + '): структура сводки изменилась или содержит лишние элементы').toEqual([])
        }
      })

      it('токены классов охраняемых элементов — только из allowlist ролей, обязательные на месте', () => {
        for (const { name, state } of STATES) {
          expect(auditOf(lang, state).tokens, lang + ' (' + name + '): токены классов сводки вне allowlist').toEqual([])
        }
      })

      it('инлайновый style — только безопасные свойства или точные формы кольца (148×148 px, stroke-dashoffset)', () => {
        for (const { name, state } of STATES) {
          expect(auditOf(lang, state).style, lang + ' (' + name + '): инлайновый style сводки вне allowlist').toEqual([])
        }
      })

      it('атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных узлов кольца и иконки заморозки', () => {
        for (const { name, state } of STATES) {
          expect(auditOf(lang, state).attrs, lang + ' (' + name + '): скрывающие атрибуты в сводке').toEqual([])
        }
      })

      it('предки секции — вся цепочка до body: allowlist по позиции и тегу (страница, main, каркас, #root, body)', () => {
        for (const { name, state } of STATES) {
          expect(auditOf(lang, state).ancestors, lang + ' (' + name + '): предки сводки нарушают allowlist-контракт').toEqual([])
        }
      })
    })
  }

  it('все уровни a1…c1 (ru и en): стража зелёная на каждом уровне', () => {
    for (const lang of ['ru', 'en'] as const) {
      for (const { name, state } of LEVEL_STATES) {
        const audit = auditOf(lang, state)
        expect(audit.structure, lang + ' (' + name + '): структура').toEqual([])
        expect(audit.tokens, lang + ' (' + name + '): токены').toEqual([])
        expect(audit.style, lang + ' (' + name + '): style').toEqual([])
        expect(audit.attrs, lang + ' (' + name + '): атрибуты').toEqual([])
        expect(audit.ancestors, lang + ' (' + name + '): предки').toEqual([])
      }
    }
  })

  it('заморозка использована: статус и иконка получают text-muted-foreground и проходят allowlist', () => {
    for (const lang of ['ru', 'en'] as const) {
      const section = findSection(parseHtml(render(lang, STATE_FREEZE_USED)))
      const nodes = collectPaths(section, 'section')
      const status = nodes.find((node) => KEY_ROLES[node.key] === 'freeze-status')?.el
      const icon = nodes.find((node) => KEY_ROLES[node.key] === 'freeze-icon')?.el
      expect(status, 'статус заморозки не найден').toBeTruthy()
      expect(icon, 'иконка заморозки не найдена').toBeTruthy()
      expect(classTokens(status!)).toContain('text-muted-foreground')
      expect(classTokens(icon!)).toContain('text-muted-foreground')
      const audit = auditOf(lang, STATE_FREEZE_USED)
      expect(audit.tokens).toEqual([])
      expect(audit.structure).toEqual([])
    }
  })

  it('ссылка «К уровням» из Link отрисована настоящим <a> с href и токенами роли level-link', () => {
    for (const lang of ['ru', 'en'] as const) {
      const section = findSection(parseHtml(render(lang, STATE_EMPTY)))
      const nodes = collectPaths(section, 'section')
      const link = nodes.find((node) => KEY_ROLES[node.key] === 'level-link')?.el
      expect(link, 'ссылка уровня (a) не найдена в секции сводки').toBeTruthy()
      expect(link!.tag).toBe('a')
      expect(link!.attrs['href']).toBe('#/levels')
      const audit = auditOf(lang, STATE_EMPTY)
      expect(audit.structure).toEqual([])
      expect(audit.tokens).toEqual([])
      expect(audit.attrs).toEqual([])
    }
  })

  it('английские подписи сводки и пустого состояния целые', () => {
    const en = render('en', STATE_EMPTY)
    const section = findSection(parseHtml(en))
    const text: string[] = []
    walk(section, (el) => text.push(el.tag))
    expect(text.length, 'в сводке должны быть элементы').toBeGreaterThan(20)
    expect(en).toContain('>Accuracy<')
    expect(en).toContain('>Experience<')
    expect(en).toContain('>Day streak<')
    expect(en).toContain('Daily goal: answers today')
    expect(en).toContain('Your progress will appear here')
  })
})
