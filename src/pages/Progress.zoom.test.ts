import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { ProgressPage } from './Progress'

// Страж сводки «Прогресса» на allowlist-контракте (как в #135 и #137).
// Охраняемая зона — секция сводки (aria-labelledby=progress-summary-title) и всё её поддерево:
// - любой токен класса вне документированного allowlist, закреплённого за ролью элемента,
//   — нарушение: без префикса, с любым вариантным префиксом, с маркером важности,
//   произвольным значением или произвольным свойством (fail closed);
// - allowlist собран с реальной отрендеренной страницы (ru и en): только фактические токены;
// - инлайновый style — только безвредные свойства (цвет, фон, прозрачность, оформление текста,
//   указатель, анимации, переходы, маска) без динамических значений, либо роль-специфичная форма
//   кольца: квадрат фиксированного размера не больше 320 px на обёртке кольца; всё остальное —
//   нарушение;
// - атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных узлов кольца и иконки
//   заморозки, у которых aria-hidden базовый;
// - предки секции: токены произвольных CSS-переменных, скрывающие токены, раскладочные
//   инлайновые стили и скрывающие атрибуты — нарушение;
// - если секция не найдена или структура ролей изменилась, тест падает (fail closed).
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
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  useAsync: () => ({ data: [], loading: false, error: null, retry: () => {} }),
  dataClient: { words: async () => [] },
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ path: '/progress', segments: ['progress'] }),
  navigate: vi.fn(),
  Link: ({ children }: { children?: unknown }) => children,
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return { useStore: () => ({ state: blankState() }) }
})

function render(lang: 'ru' | 'en'): string {
  return renderToStaticMarkup(h(I18nProvider, { lang, children: h(ProgressPage) }))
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
  /** Разрешён ли базовый aria-hidden="true" (служебные иконки и подпись кольца). */
  ariaHidden?: boolean
  /** Роль-специфичная форма инлайнового style. */
  style?: 'ring-box'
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
  'ring-circle-primary': { tokens: ['stroke-primary'], required: ['stroke-primary'] },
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
    tokens: ['num', 'flex', 'min-w-0', 'items-center', 'gap-2', 'whitespace-nowrap', 'text-heading', 'sm:text-title'],
    required: ['num', 'flex', 'min-w-0', 'items-center', 'gap-2', 'whitespace-nowrap', 'text-heading', 'sm:text-title'],
  },
  'tile-label': { tokens: ['text-caption', 'text-muted-foreground'], required: ['text-caption', 'text-muted-foreground'] },
  'freeze-status': {
    tokens: ['flex', 'items-start', 'gap-1.5', 'text-caption', 'text-foreground'],
    required: ['flex', 'items-start', 'gap-1.5', 'text-caption'],
  },
  'freeze-icon': {
    tokens: ['lucide', 'lucide-snowflake', 'mt-0.5', 'size-3.5', 'shrink-0', 'text-primary'],
    required: ['lucide-snowflake', 'size-3.5', 'shrink-0'],
    ariaHidden: true,
  },
  'freeze-text': { tokens: [], required: [] },
  'level-row': {
    tokens: ['flex', 'flex-wrap', 'items-center', 'gap-x-2', 'gap-y-1', 'text-caption', 'text-muted-foreground'],
    required: ['flex', 'flex-wrap', 'items-center'],
  },
  'level-text': { tokens: ['min-w-0'], required: ['min-w-0'] },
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

const MAX_RING_PX = 320
const RING_BOX_STYLE = /^width:(\d+(?:\.\d+)?)px;height:(\d+(?:\.\d+)?)px$/

function isAllowedStyle(spec: RoleSpec, raw: string, decls: StyleDecl[]): boolean {
  if (spec.style === 'ring-box') {
    const box = RING_BOX_STYLE.exec(raw.trim())
    if (box) return Number(box[1]) <= MAX_RING_PX && Number(box[2]) <= MAX_RING_PX
  }
  return isHarmlessStyle(decls)
}

// --- Скрывающие токены и атрибуты (для заголовка и предков) ---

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
  return auditSummary(findSection(parseHtml(render(lang))))
}

describe('прогресс: сводка и плитки — allowlist-контракт (токены, style, атрибуты, предки)', () => {
  for (const lang of ['ru', 'en'] as const) {
    describe(lang, () => {
      it('секция сводки найдена по aria-labelledby', () => {
        expect(findSection(parseHtml(render(lang))).tag).toBe('section')
      })

      it('структура охраняемой зоны на месте: кольцо, подписи, колонка, ряд, четыре плитки', () => {
        expect(auditOf(lang).structure, lang + ': структура сводки изменилась или содержит лишние элементы').toEqual([])
      })

      it('токены классов охраняемых элементов — только из allowlist ролей, обязательные на месте', () => {
        expect(auditOf(lang).tokens, lang + ': токены классов сводки вне allowlist').toEqual([])
      })

      it('инлайновый style — только безвредные свойства или квадрат кольца не больше 320 px', () => {
        expect(auditOf(lang).style, lang + ': инлайновый style сводки вне allowlist').toEqual([])
      })

      it('атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных узлов кольца и иконки заморозки', () => {
        expect(auditOf(lang).attrs, lang + ': скрывающие атрибуты в сводке').toEqual([])
      })

      it('предки секции: без CSS-переменных, скрытия, раскладочных стилей и hidden', () => {
        expect(auditOf(lang).ancestors, lang + ': предки сводки нарушают контракт').toEqual([])
      })
    })
  }

  it('английские подписи сводки и пустого состояния целые', () => {
    const en = render('en')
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
