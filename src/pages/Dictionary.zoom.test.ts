import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { DictionaryPage } from './Dictionary'

// Страж ряда фильтров словаря на allowlist-контракте (как в #135 и #137).
// Охраняемая зона — секция фильтров (section, внутри которой поле поиска dict-search) и всё её
// поддерево, включая вложенный блок поиска, ряд, четыре колонки, подписи, триггеры Select,
// служебные узлы Radix и кнопку сброса:
// - любой токен класса вне документированного allowlist, закреплённого за ролью элемента,
//   — нарушение: без префикса, с любым вариантным префиксом, с маркером важности,
//   произвольным значением или произвольным свойством (fail closed); это закрывает и
//   position/inset/left/transform/grid-template/flex-direction, и width-произвольные значения,
//   и именованные способы перебить раскладку;
// - allowlist собран с реальной отрендеренной страницы (ru и en): только фактические токены;
// - инлайновый style — только безвредные свойства (цвет, фон, прозрачность, оформление текста,
//   указатель, анимации, переходы, маска) без динамических значений, либо точная строка скрытого
//   нативного select (только на самом элементе select, не на обёртках); всё остальное — нарушение;
// - атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных иконок и скрытого select;
// - предки секции: токены произвольных CSS-переменных, скрывающие токены, раскладочные
//   инлайновые стили и скрывающие атрибуты — нарушение;
// - если секция фильтров не найдена или структура ролей изменилась, тест падает (fail closed).
// Моки — как в GamePlay.scope.test.ts: страница рендерится без DOM и сети.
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
  route: { path: '/dict', segments: ['dict'] as string[] },
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  useAsync: () => ({ data: [], loading: false, error: null, retry: () => {} }),
  dataClient: { words: async () => [] },
}))

vi.mock('@/app/router', () => ({
  useRoute: () => mocks.route,
  navigate: vi.fn(),
  Link: ({ children }: { children?: unknown }) => children,
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return { useStore: () => ({ state: blankState() }) }
})

function render(lang: 'ru' | 'en'): string {
  return renderToStaticMarkup(h(I18nProvider, { lang, children: h(DictionaryPage) }))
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
    const attrRe = /([:\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g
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

function classTokens(el: El): string[] {
  return (el.attrs['class'] ?? '').split(/\s+/).filter(Boolean)
}

function contains(el: El, predicate: (node: El) => boolean): boolean {
  let found = false
  walk(el, (node) => {
    if (predicate(node)) found = true
  })
  return found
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

// --- Allowlist: роль элемента -> токены, обязательные токены, разрешения ---

interface RoleSpec {
  /** Полный allowlist токенов класса, собранный с реальной страницы (ru и en). */
  tokens: string[]
  /** Токены, без которых требование раскладки/доступности нарушено. */
  required: string[]
  /** Разрешён ли базовый aria-hidden="true" (служебные иконки и скрытый select). */
  ariaHidden?: boolean
  /** Роль-специфичная форма инлайнового style. */
  style?: 'radix-select'
}

const INPUT_TOKENS = [
  'h-control',
  'w-full',
  'min-w-0',
  'rounded-md',
  'border',
  'border-input',
  'bg-transparent',
  'px-3',
  'py-1',
  'text-body',
  'shadow-xs',
  'outline-hidden',
  'selection:bg-primary',
  'selection:text-primary-foreground',
  'file:inline-flex',
  'file:h-7',
  'file:border-0',
  'file:bg-transparent',
  'file:text-label',
  'file:text-foreground',
  'placeholder:text-muted-foreground',
  'disabled:pointer-events-none',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  'dark:bg-input/20',
  'focus-visible:border-ring',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'aria-invalid:border-destructive',
  'aria-invalid:ring-destructive/20',
  'dark:aria-invalid:ring-destructive/40',
  'h-10',
  'pl-9',
]

const SELECT_TRIGGER_TOKENS = [
  'flex',
  'items-center',
  'justify-between',
  'gap-2',
  'rounded-md',
  'border',
  'border-input',
  'bg-transparent',
  'px-3',
  'py-2',
  'text-label',
  'whitespace-nowrap',
  'shadow-xs',
  'outline-hidden',
  'focus-visible:border-ring',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  'aria-invalid:border-destructive',
  'aria-invalid:ring-destructive/20',
  'data-[placeholder]:text-muted-foreground',
  'data-[size=default]:h-control',
  'data-[size=sm]:h-control-sm',
  '*:data-[slot=select-value]:line-clamp-1',
  '*:data-[slot=select-value]:flex',
  '*:data-[slot=select-value]:items-center',
  '*:data-[slot=select-value]:gap-2',
  'dark:bg-input/20',
  'dark:hover:bg-accent/50',
  'dark:aria-invalid:ring-destructive/40',
  '[&_svg]:pointer-events-none',
  '[&_svg]:shrink-0',
  "[&_svg:not([class*='size-'])]:size-4",
  "[&_svg:not([class*='text-'])]:text-muted-foreground",
  'h-10',
  'w-full',
]

const RESET_BUTTON_TOKENS = [
  'inline-flex',
  'shrink-0',
  'items-center',
  'justify-center',
  'text-label',
  'whitespace-nowrap',
  'transition-transform',
  'outline-hidden',
  'focus-visible:border-ring',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-solid',
  'focus-visible:outline-ring',
  'disabled:pointer-events-none',
  'disabled:opacity-50',
  'aria-invalid:border-destructive',
  'aria-invalid:ring-destructive/20',
  'dark:aria-invalid:ring-destructive/40',
  '[&_svg]:pointer-events-none',
  '[&_svg]:shrink-0',
  "[&_svg:not([class*='size-'])]:size-4",
  'hover:bg-accent',
  'hover:text-accent-foreground',
  'dark:hover:bg-accent/50',
  'h-9',
  'gap-1.5',
  'rounded-md',
  'px-3',
  'has-[>svg]:px-2.5',
]

const LABEL_TOKENS = [
  'flex',
  'items-center',
  'gap-2',
  'text-label',
  'select-none',
  'group-data-[disabled=true]:pointer-events-none',
  'group-data-[disabled=true]:opacity-50',
  'peer-disabled:cursor-not-allowed',
  'peer-disabled:opacity-50',
]

const ROLES: Record<string, RoleSpec> = {
  section: {
    tokens: ['clay', 'flex', 'flex-col', 'gap-3', 'p-4', 'sm:p-6'],
    required: ['clay', 'flex', 'flex-col', 'gap-3', 'p-4', 'sm:p-6'],
  },
  row: {
    tokens: ['grid', 'grid-cols-2', 'gap-x-3', 'gap-y-2', 'md:grid-cols-2', 'lg:flex', 'lg:flex-wrap'],
    required: ['grid', 'grid-cols-2', 'gap-x-3', 'gap-y-2', 'md:grid-cols-2', 'lg:flex', 'lg:flex-wrap'],
  },
  'col-search': {
    tokens: ['col-span-2', 'flex', 'min-w-0', 'flex-col', 'gap-2', 'md:col-span-2', 'lg:col-span-1', 'lg:grow', 'lg:basis-48'],
    required: ['col-span-2', 'flex', 'min-w-0', 'flex-col', 'gap-2', 'md:col-span-2', 'lg:col-span-1', 'lg:grow', 'lg:basis-48'],
  },
  'col-level': {
    tokens: ['flex', 'min-w-0', 'flex-col', 'gap-2', 'lg:basis-44'],
    required: ['flex', 'min-w-0', 'flex-col', 'gap-2', 'lg:basis-44'],
  },
  'col-topic': {
    tokens: ['flex', 'min-w-0', 'flex-col', 'gap-2', 'lg:basis-60'],
    required: ['flex', 'min-w-0', 'flex-col', 'gap-2', 'lg:basis-60'],
  },
  'col-status': {
    tokens: ['flex', 'min-w-0', 'flex-col', 'gap-2', 'lg:basis-52'],
    required: ['flex', 'min-w-0', 'flex-col', 'gap-2', 'lg:basis-52'],
  },
  label: { tokens: LABEL_TOKENS, required: ['flex', 'items-center', 'gap-2', 'text-label'] },
  'search-wrap': { tokens: ['relative'], required: ['relative'] },
  'search-icon': {
    tokens: ['lucide', 'lucide-search', 'pointer-events-none', 'absolute', 'top-1/2', 'left-3', 'size-4', '-translate-y-1/2', 'text-muted-foreground'],
    required: ['lucide-search', 'pointer-events-none', 'absolute'],
    ariaHidden: true,
  },
  input: { tokens: INPUT_TOKENS, required: ['h-control', 'w-full', 'min-w-0', 'h-10', 'pl-9'] },
  'select-trigger': {
    tokens: SELECT_TRIGGER_TOKENS,
    required: ['flex', 'items-center', 'justify-between', 'gap-2', 'h-10', 'w-full'],
  },
  'select-value': { tokens: [], required: [] },
  'select-chevron': {
    tokens: ['lucide', 'lucide-chevron-down', 'size-4', 'opacity-50'],
    required: ['lucide-chevron-down', 'size-4'],
    ariaHidden: true,
  },
  'select-native': { tokens: [], required: [], ariaHidden: true, style: 'radix-select' },
  footer: {
    tokens: ['flex', 'flex-wrap', 'items-center', 'justify-between', 'gap-2'],
    required: ['flex', 'flex-wrap', 'items-center', 'justify-between', 'gap-2'],
  },
  'footer-count': { tokens: ['num', 'text-caption', 'text-muted-foreground'], required: ['num', 'text-caption', 'text-muted-foreground'] },
  'reset-button': {
    tokens: RESET_BUTTON_TOKENS,
    required: ['inline-flex', 'items-center', 'justify-center', 'text-label', 'h-9', 'gap-1.5', 'rounded-md', 'px-3'],
  },
  'reset-icon': { tokens: ['lucide', 'lucide-rotate-ccw', 'size-4'], required: ['lucide-rotate-ccw', 'size-4'], ariaHidden: true },
  glyph: { tokens: [], required: [] },
}

const COL_KEYS: Record<string, string> = {
  'section/div[1]/div[1]': 'col-search',
  'section/div[1]/div[2]': 'col-level',
  'section/div[1]/div[3]': 'col-topic',
  'section/div[1]/div[4]': 'col-status',
}

const KEY_ROLES: Record<string, string> = {
  section: 'section',
  'section/div[1]': 'row',
  'section/div[1]/div[1]/label[1]': 'label',
  'section/div[1]/div[1]/div[1]': 'search-wrap',
  'section/div[1]/div[1]/div[1]/svg[1]': 'search-icon',
  'section/div[1]/div[1]/div[1]/input[1]': 'input',
  'section/div[1]/div[2]/label[1]': 'label',
  'section/div[1]/div[2]/button[1]': 'select-trigger',
  'section/div[1]/div[2]/button[1]/span[1]': 'select-value',
  'section/div[1]/div[2]/button[1]/svg[1]': 'select-chevron',
  'section/div[1]/div[2]/select[1]': 'select-native',
  'section/div[1]/div[3]/label[1]': 'label',
  'section/div[1]/div[3]/button[1]': 'select-trigger',
  'section/div[1]/div[3]/button[1]/span[1]': 'select-value',
  'section/div[1]/div[3]/button[1]/svg[1]': 'select-chevron',
  'section/div[1]/div[3]/select[1]': 'select-native',
  'section/div[1]/div[4]/label[1]': 'label',
  'section/div[1]/div[4]/button[1]': 'select-trigger',
  'section/div[1]/div[4]/button[1]/span[1]': 'select-value',
  'section/div[1]/div[4]/button[1]/svg[1]': 'select-chevron',
  'section/div[1]/div[4]/select[1]': 'select-native',
  'section/div[2]': 'footer',
  'section/div[2]/p[1]': 'footer-count',
  'section/div[2]/button[1]': 'reset-button',
  'section/div[2]/button[1]/svg[1]': 'reset-icon',
}

const EXPECTED_ROLE_COUNTS: Record<string, number> = {
  section: 1,
  row: 1,
  'col-search': 1,
  'col-level': 1,
  'col-topic': 1,
  'col-status': 1,
  label: 4,
  'search-wrap': 1,
  'search-icon': 1,
  input: 1,
  'select-trigger': 3,
  'select-value': 3,
  'select-chevron': 3,
  'select-native': 3,
  footer: 1,
  'footer-count': 1,
  'reset-button': 1,
  'reset-icon': 1,
}

const GLYPH_TAGS = new Set(['path', 'circle', 'line', 'rect', 'polyline', 'polygon', 'ellipse'])

// --- Инлайновый style: безвредные свойства и роль-специфичные формы ---

const HARMLESS_PROPERTIES = new Set([
  'color',
  'background',
  'background-color',
  'background-image',
  'opacity',
  'text-decoration',
  'text-decoration-color',
  'text-decoration-line',
  'text-decoration-style',
  'text-decoration-thickness',
  'text-underline-offset',
  'cursor',
  'pointer-events',
  'animation',
  'transition',
  'mask-type',
  'mask-image',
])

function isHarmlessProperty(name: string): boolean {
  return (
    HARMLESS_PROPERTIES.has(name) ||
    name.startsWith('animation-') ||
    name.startsWith('transition-') ||
    name.startsWith('text-decoration-')
  )
}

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

/** Безвредный style: только allowlist свойств, без CSS-переменных и динамических значений. */
function isHarmlessStyle(decls: StyleDecl[]): boolean {
  return decls.every((decl) => !decl.property.startsWith('--') && !hasDynamicValue(decl.value) && isHarmlessProperty(decl.property))
}

/**
 * Точная строка служебного скрытого нативного select из Radix Select. Действует только на роли
 * select-native: на обёртке (например, на блоке поиска) она запрещена.
 */
const RADIX_SELECT_STYLE =
  /^position:absolute;border:0;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect\(0, 0, 0, 0\);white-space:nowrap;word-wrap:normal$/

function isAllowedStyle(spec: RoleSpec, raw: string, decls: StyleDecl[]): boolean {
  if (spec.style === 'radix-select' && RADIX_SELECT_STYLE.test(raw.trim())) return true
  return isHarmlessStyle(decls)
}

// --- Скрывающие токены и атрибуты (для предков) ---

const HIDDEN_TOKENS = new Set(['hid' + 'den', 'invis' + 'ible', 'sr' + '-only', 'coll' + 'apse'])

function splitVariants(token: string): { variants: string; utility: string } {
  let depth = 0
  let lastColon = -1
  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i]
    if (ch === '[' || ch === '(') depth += 1
    else if ((ch === ']' || ch === ')') && depth > 0) depth -= 1
    else if (ch === ':' && depth === 0) lastColon = i
  }
  return {
    variants: lastColon >= 0 ? token.slice(0, lastColon) : '',
    utility: lastColon >= 0 ? token.slice(lastColon + 1) : token,
  }
}

function isHidingToken(token: string): boolean {
  const clean = splitVariants(token).utility.replace(/^!+/, '').replace(/!+$/, '')
  if (HIDDEN_TOKENS.has(clean)) return true
  const arbitrary = /^\[([A-Za-z-]+)\s*:\s*([\s\S]+)\]$/.exec(clean)
  if (!arbitrary) return false
  const property = arbitrary[1].toLowerCase()
  const value = arbitrary[2].replace(/\s+/g, '').toLowerCase()
  if (property === 'display' && value === 'none') return true
  if (property === 'visibility' && value === 'hidden') return true
  if (property === 'opacity' && (value === '0' || value === '0%')) return true
  return false
}

const HIDDEN_ATTR = 'hid' + 'den'

function attrViolations(el: El, spec: RoleSpec | null, where: string): string[] {
  const violations: string[] = []
  if (HIDDEN_ATTR in el.attrs) violations.push(where + ': атрибут ' + HIDDEN_ATTR)
  if ('inert' in el.attrs) violations.push(where + ': атрибут inert')
  if ((el.attrs['aria-hidden'] ?? '').toLowerCase() === 'true' && !(spec?.ariaHidden ?? false)) {
    violations.push(where + ': атрибут aria-hidden="true"')
  }
  return violations
}

// --- Аудит охраняемой зоны ---

function findFiltersSection(root: El): El {
  const found: El[] = []
  walk(root, (el) => {
    if (el.tag === 'section' && contains(el, (node) => node.attrs['id'] === 'dict-search')) found.push(el)
  })
  if (found.length !== 1) {
    throw new Error('Dictionary: секция фильтров (section с полем dict-search) не найдена: ' + found.length)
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

function auditFilters(section: El): Audit {
  const audit: Audit = { structure: [], tokens: [], style: [], attrs: [], ancestors: [] }
  const nodes = collectPaths(section, 'section')
  const counts = new Map<string, number>()
  for (const { key, el } of nodes) {
    const role = KEY_ROLES[key] ?? COL_KEYS[key] ?? (GLYPH_TAGS.has(el.tag) ? 'glyph' : undefined)
    const where = key + ' <' + el.tag + '>'
    if (!role) {
      audit.structure.push(where + ': элемент вне документированной структуры')
      continue
    }
    counts.set(role, (counts.get(role) ?? 0) + 1)
    const spec = ROLES[role]
    const tokens = classTokens(el)
    const allowed = new Set(spec.tokens)
    for (const token of tokens) {
      if (!allowed.has(token)) audit.tokens.push(where + ' (' + role + '): токен вне allowlist: ' + token)
    }
    for (const token of spec.required) {
      if (!tokens.includes(token)) audit.tokens.push(where + ' (' + role + '): нет обязательного токена: ' + token)
    }
    const rawStyle = el.attrs['style']
    if (rawStyle !== undefined) {
      const decls = parseStyle(rawStyle)
      if (decls === null || !isAllowedStyle(spec, rawStyle, decls)) {
        audit.style.push(where + ' (' + role + '): style вне allowlist: ' + rawStyle)
      }
    }
    audit.attrs.push(...attrViolations(el, spec, where))
  }
  for (const [role, expected] of Object.entries(EXPECTED_ROLE_COUNTS)) {
    const got = counts.get(role) ?? 0
    if (got !== expected) audit.structure.push('роль ' + role + ': ожидалось ' + expected + ', найдено ' + got)
  }
  // Предки секции: без CSS-переменных и скрытия в классах, без раскладочных стилей и скрывающих атрибутов.
  let ancestor = section.parent
  while (ancestor && ancestor.tag !== '#root') {
    const where = 'предок <' + ancestor.tag + '>'
    for (const token of classTokens(ancestor)) {
      if (token.includes('[--')) audit.ancestors.push(where + ': токен с CSS-переменной: ' + token)
      else if (isHidingToken(token)) audit.ancestors.push(where + ': скрывающий токен: ' + token)
    }
    const rawStyle = ancestor.attrs['style']
    if (rawStyle !== undefined) {
      const decls = parseStyle(rawStyle)
      if (decls === null || !isHarmlessStyle(decls)) audit.ancestors.push(where + ': раскладочный/непроверяемый style: ' + rawStyle)
    }
    audit.ancestors.push(...attrViolations(ancestor, null, where))
    ancestor = ancestor.parent
  }
  return audit
}

function auditOf(lang: 'ru' | 'en'): Audit {
  return auditFilters(findFiltersSection(parseHtml(render(lang))))
}

describe('словарь: ряд фильтров — allowlist-контракт (токены, style, атрибуты, предки)', () => {
  for (const lang of ['ru', 'en'] as const) {
    describe(lang, () => {
      it('секция фильтров найдена по полю поиска dict-search', () => {
        expect(findFiltersSection(parseHtml(render(lang))).tag).toBe('section')
      })

      it('структура охраняемой зоны на месте: ряд, четыре колонки, подписи, триггеры, футер, сброс', () => {
        expect(auditOf(lang).structure, lang + ': структура фильтров изменилась или содержит лишние элементы').toEqual([])
      })

      it('токены классов охраняемых элементов — только из allowlist ролей, обязательные на месте', () => {
        expect(auditOf(lang).tokens, lang + ': токены классов фильтров вне allowlist').toEqual([])
      })

      it('инлайновый style — только безвредные свойства или точная строка скрытого select на самом select', () => {
        expect(auditOf(lang).style, lang + ': инлайновый style фильтров вне allowlist').toEqual([])
      })

      it('атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных иконок и скрытого select', () => {
        expect(auditOf(lang).attrs, lang + ': скрывающие атрибуты в фильтрах').toEqual([])
      })

      it('предки секции: без CSS-переменных, скрытия, раскладочных стилей и hidden', () => {
        expect(auditOf(lang).ancestors, lang + ': предки фильтров нарушают контракт').toEqual([])
      })

      it('горизонтальной прокрутки в разметке нет', () => {
        expect(render(lang)).not.toMatch(/overflow-x-(?:auto|scroll)/)
      })
    })
  }

  it('английские подписи фильтров в разметке целые', () => {
    const en = render('en')
    expect(en).toContain('>Search the dictionary<')
    expect(en).toContain('>Reset filters<')
    expect(en).toContain('>Status<')
  })
})
