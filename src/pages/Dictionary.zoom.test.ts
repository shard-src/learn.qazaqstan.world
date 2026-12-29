import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { Link } from '@/app/router'
import { LEVEL_IDS } from '@/lib/levels'
import { DAY, blankState, todayKey } from '@/lib/store'
import type { AppState } from '@/lib/types'
import { DictionaryPage } from './Dictionary'

// Страж ряда фильтров словаря на allowlist-контракте (как в #135, #137 и #138).
// Охраняемая зона — секция фильтров (section, внутри которой поле поиска dict-search) и всё её
// поддерево, включая вложенный блок поиска, ряд, четыре колонки, подписи, триггеры Select,
// служебные узлы Radix и кнопку сброса:
// - любой токен класса вне документированного allowlist, закреплённого за ролью элемента,
//   — нарушение: без префикса, с любым вариантным префиксом, с маркером важности,
//   произвольным значением или произвольным свойством (fail closed); дубли токенов — тоже;
// - allowlist собран с реальной страницы (сборка + браузер, ru и en, и с реальных состояний:
//   пустое, заморозка использована, ненулевой прогресс, все уровни a1…c1, тёмная тема): только
//   фактические токены; мок роутера рисует Link настоящим <a>;
// - инлайновый style — только безопасные свойства (color, background-color, text-decoration,
//   cursor) без CSS-переменных и динамических значений; значения transparent и цвета с нулевой
//   альфой — нарушение; свойства скрытия/вывода из потока/некликабельности (opacity, visibility,
//   pointer-events, clip, clip-path, mask, filter, transform, position, content-visibility) не
//   разрешены, кроме двух роль-специфичных форм Radix:
//   * select-value (span внутри кнопки-триггера): только pointer-events: none — базовая разметка
//     Radix SelectValue; span неинтерактивный и лежит внутри кнопки, нажатие на триггер не
//     блокирует (событие всплывает к кнопке), текст не скрывается;
//   * select-native (скрытый нативный select — SSR-артефакт Radix): только точная строка
//     RADIX_SELECT_STYLE; в браузерном DOM его нет (0 элементов), в SSR — 3 (по одному на Select);
//     поэтому роль не входит в счётчик EXPECTED_ROLE_COUNTS, но каждый такой узел проверяется,
//     а тест ниже требует ровно 3 в SSR-рендере;
// - атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных иконок и скрытого select;
// - атрибуты disabled и type="hidden" запрещены на ролях input и select-trigger (Chromium 1255:
//   disabled отключает поле/триггер — фокус и ввод/клик не работают, opacity 0.5, у input ещё
//   pointer-events: none; type="hidden" (без учёта ASCII-регистра, без trim) убирает поле из
//   раскладки: display:none, прямоугольник 0×0; у reset-button disabled легален — им управляет
//   пустое состояние фильтров, поэтому роль reset-button не ограничена);
// - предки секции: вся цепочка до body (корень страницы, main#main, каркас AppShell, #root, body)
//   на allowlist по позиции и тегу: только точные токены, атрибуты только class/style/id/tabindex
//   с точными id=main, tabindex=-1, id=root; hidden, inert, aria-hidden в любом регистре,
//   лишний/недостающий предок, чужой тег, неизвестный токен или атрибут — нарушение;
// - если секция фильтров не найдена или структура ролей изменилась, тест падает (fail closed).
// Моки — как в GamePlay.scope.test.ts: страница рендерится без DOM и сети.
const mocks = vi.hoisted(() => ({
  course: {
    version: 1,
    lessonSize: 2,
    lessonsPerCategory: 1,
    grammar: [],
    categories: [
      { id: 'greetings', icon: 'Hand', grammar: 'greetings', kk: 'Сәлемдесу', name: { ru: 'Знакомство и общение', en: 'Introductions and communication' }, level: 'a1' },
      { id: 'family', icon: 'Users', grammar: 'family', kk: 'Отбасы', name: { ru: 'Семья', en: 'Family' }, level: 'a2' },
      { id: 'work', icon: 'Briefcase', grammar: 'work', kk: 'Жұмыс', name: { ru: 'Работа', en: 'Work' }, level: 'b1' },
      { id: 'travel', icon: 'Plane', grammar: 'travel', kk: 'Саяхат', name: { ru: 'Путешествия', en: 'Travel' }, level: 'b2' },
      { id: 'science', icon: 'FlaskConical', grammar: 'science', kk: 'Ғылым', name: { ru: 'Наука', en: 'Science' }, level: 'c1' },
    ],
  },
  route: { path: '/dict', segments: ['dict'] as string[] },
  store: { state: null as AppState | null },
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  useAsync: () => ({ data: [], loading: false, error: null, retry: () => {} }),
  dataClient: { words: async () => [] },
}))

vi.mock('@/app/router', () => ({
  useRoute: () => mocks.route,
  navigate: vi.fn(),
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode; [key: string]: unknown }) =>
    h('a', { href: '#' + (to.startsWith('/') ? to : '/' + to), ...props }, children),
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return { useStore: () => ({ state: mocks.store.state ?? blankState() }) }
})

// Синтетическая цепочка предков повторяет реальный документ: index.html (body, div#root),
// AppShell (div.flex.min-h-dvh.flex-col, main#main) и корень страницы Dictionary.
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

interface RouteStub {
  path: string
  segments: string[]
}
const DEFAULT_ROUTE: RouteStub = { path: '/dict', segments: ['dict'] }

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

function render(lang: 'ru' | 'en', state: AppState, route: RouteStub = DEFAULT_ROUTE): string {
  mocks.store.state = state
  mocks.route = route
  return renderToStaticMarkup(h(I18nProvider, { lang, children: wrap(h(DictionaryPage)) }))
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

// --- Состояния страницы и маршруты: реальные данные для проверки полноты allowlist ---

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

const STATES: { name: string; state: AppState; route: RouteStub }[] = [
  { name: 'пустое состояние', state: STATE_EMPTY, route: DEFAULT_ROUTE },
  { name: 'заморозка использована', state: STATE_FREEZE_USED, route: DEFAULT_ROUTE },
  { name: 'ненулевой прогресс', state: STATE_NONZERO, route: DEFAULT_ROUTE },
  { name: 'тёмная тема и уровень c1', state: STATE_DARK, route: DEFAULT_ROUTE },
  { name: 'активные фильтры', state: STATE_NONZERO, route: { path: '/dict/a1/greetings/learning/слово', segments: ['dict', 'a1', 'greetings', 'learning', 'слово'] } },
]

const LEVEL_ROUTES: { name: string; route: RouteStub }[] = LEVEL_IDS.map((level) => ({
  name: 'уровень ' + level,
  route: { path: '/dict/' + level, segments: ['dict', level] },
}))

// --- Allowlist: роль элемента -> токены, обязательные токены, разрешения ---

interface RoleSpec {
  /** Полный allowlist токенов класса, собранный с реальной страницы (ru и en, все состояния). */
  tokens: string[]
  /** Токены, без которых требование раскладки/доступности нарушено. */
  required: string[]
  /** Разрешён ли базовый aria-hidden="true" (служебные иконки и скрытый select). */
  ariaHidden?: boolean
  /** Роль-специфичная форма инлайнового style. */
  style?: 'radix-select' | 'radix-value'
  /** Запрещён атрибут disabled (Chromium 1255: элемент недоступен, opacity 0.5). */
  forbidDisabled?: boolean
  /** Запрещён type="hidden" (Chromium 1255: display:none, поле исчезает из раскладки). */
  forbidHiddenType?: boolean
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
  input: {
    tokens: INPUT_TOKENS,
    required: ['h-control', 'w-full', 'min-w-0', 'h-10', 'pl-9'],
    forbidDisabled: true,
    forbidHiddenType: true,
  },
  'select-trigger': {
    tokens: SELECT_TRIGGER_TOKENS,
    required: ['flex', 'items-center', 'justify-between', 'gap-2', 'h-10', 'w-full'],
    forbidDisabled: true,
  },
  'select-value': { tokens: [], required: [], style: 'radix-value' },
  'select-chevron': {
    tokens: ['lucide', 'lucide-chevron-down', 'size-4', 'opacity-50'],
    required: ['lucide-chevron-down', 'size-4'],
    ariaHidden: true,
  },
  'select-native': { tokens: [], required: [], ariaHidden: true, style: 'radix-select' },
  footer: {
    tokens: ['flex', 'flex-col', 'items-start', 'gap-2', 'sm:flex-row', 'sm:flex-wrap', 'sm:items-center', 'sm:justify-between'],
    required: ['flex', 'flex-col', 'items-start', 'gap-2', 'sm:flex-row', 'sm:flex-wrap', 'sm:items-center', 'sm:justify-between'],
  },
  'footer-count': { tokens: ['num', 'min-h-5', 'text-caption', 'text-muted-foreground'], required: ['num', 'min-h-5', 'text-caption', 'text-muted-foreground'] },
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

// select-native (скрытый нативный select Radix) — SSR-артефакт: в браузере его нет, поэтому в
// счётчик ролей он не входит; отдельный тест ниже требует 3 скрытых select в SSR-рендере.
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
  footer: 1,
  'footer-count': 1,
  'reset-button': 1,
  'reset-icon': 1,
}

const GLYPH_TAGS = new Set(['path', 'circle', 'line', 'rect', 'polyline', 'polygon', 'ellipse'])

// --- Инлайновый style: безопасные свойства, значения и роль-специфичные формы Radix ---

/**
 * Короткий allowlist свойств инлайнового style (единый с #135 и #137): только безопасные для
 * видимости и раскладки. Свойства, способные скрыть элемент, вывести его из потока или сделать
 * некликабельным (opacity, visibility, pointer-events, clip, clip-path, mask, filter, transform,
 * position, content-visibility), не разрешены нигде, кроме точной формы select-value ниже.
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

/**
 * Точная строка служебного скрытого нативного select из Radix Select (SSR-артефакт).
 * Действует только на роли select-native: на обёртке (например, на блоке поиска) она запрещена.
 */
const RADIX_SELECT_STYLE =
  /^position:absolute;border:0;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect\(0, 0, 0, 0\);white-space:nowrap;word-wrap:normal$/

/**
 * Единственная разрешённая форма pointer-events: none — базовый style Radix SelectValue на
 * неинтерактивном span внутри кнопки-триггера (нажатие на триггер не блокируется, событие
 * всплывает к кнопке; текст видим). На любой другой роли и с любым другим значением — нарушение.
 */
function isRadixValueStyle(decls: StyleDecl[]): boolean {
  return decls.length === 1 && decls[0].property === 'pointer-events' && decls[0].value.toLowerCase() === 'none'
}

function isAllowedStyle(spec: RoleSpec, raw: string, decls: StyleDecl[]): boolean {
  if (spec.style === 'radix-select' && RADIX_SELECT_STYLE.test(raw.trim())) return true
  if (spec.style === 'radix-value') return isRadixValueStyle(decls)
  return isSafeStyle(decls)
}

// --- Скрывающие атрибуты ---

const HIDDEN_ATTR = ['hid', 'den'].join('')

/** ASCII-нижний регистр для перечисляемых ключевых слов HTML: только A–Z, без Unicode-нормализации и trim. */
const asciiLower = (value: string) => value.replace(/[A-Z]/g, (ch) => ch.toLowerCase())

/** type="hidden" в HTML — ключевое слово без учёта ASCII-регистра; пробелы по краям делают значение другим. */
const isHiddenInputType = (value: string) => asciiLower(value) === 'hidden'

function attrViolations(el: El, spec: RoleSpec | null, where: string): string[] {
  const violations: string[] = []
  if (HIDDEN_ATTR in el.attrs) violations.push(where + ': атрибут ' + HIDDEN_ATTR)
  if ('inert' in el.attrs) violations.push(where + ': атрибут inert')
  if ((el.attrs['aria-hidden'] ?? '').toLowerCase() === 'true' && !(spec?.ariaHidden ?? false)) {
    violations.push(where + ': атрибут aria-hidden="true"')
  }
  if (spec?.forbidDisabled && 'disabled' in el.attrs) {
    violations.push(where + ': атрибут disabled запрещён для роли')
  }
  if (spec?.forbidHiddenType && 'type' in el.attrs && isHiddenInputType(el.attrs['type'])) {
    violations.push(where + ': type="hidden" запрещён для роли')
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
    role: 'корень страницы «Словарь»',
    tokens: ['flex', 'flex-col', 'gap-6'],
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
  audit.ancestors.push(...auditAncestors(section))
  return audit
}

function auditOf(lang: 'ru' | 'en', state: AppState = STATE_EMPTY, route: RouteStub = DEFAULT_ROUTE): Audit {
  return auditFilters(findFiltersSection(parseHtml(render(lang, state, route))))
}

describe('словарь: ряд фильтров — allowlist-контракт (токены, style, атрибуты, предки, состояния)', () => {
  for (const lang of ['ru', 'en'] as const) {
    describe(lang, () => {
      it('секция фильтров найдена по полю поиска dict-search', () => {
        expect(findFiltersSection(parseHtml(render(lang, STATE_EMPTY))).tag).toBe('section')
      })

      it('структура охраняемой зоны на месте: ряд, четыре колонки, подписи, триггеры, футер, сброс', () => {
        for (const { name, state, route } of STATES) {
          expect(auditOf(lang, state, route).structure, lang + ' (' + name + '): структура фильтров изменилась или содержит лишние элементы').toEqual([])
        }
      })

      it('токены классов охраняемых элементов — только из allowlist ролей, обязательные на месте', () => {
        for (const { name, state, route } of STATES) {
          expect(auditOf(lang, state, route).tokens, lang + ' (' + name + '): токены классов фильтров вне allowlist').toEqual([])
        }
      })

      it('инлайновый style — только безопасные свойства или точные формы Radix (select-value, select-native)', () => {
        for (const { name, state, route } of STATES) {
          expect(auditOf(lang, state, route).style, lang + ' (' + name + '): инлайновый style фильтров вне allowlist').toEqual([])
        }
      })

      it('атрибуты hidden, inert и aria-hidden="true" запрещены, кроме служебных иконок и скрытого select', () => {
        for (const { name, state, route } of STATES) {
          expect(auditOf(lang, state, route).attrs, lang + ' (' + name + '): скрывающие атрибуты в фильтрах').toEqual([])
        }
      })

      it('предки секции — вся цепочка до body: allowlist по позиции и тегу (страница, main, каркас, #root, body)', () => {
        for (const { name, state, route } of STATES) {
          expect(auditOf(lang, state, route).ancestors, lang + ' (' + name + '): предки фильтров нарушают allowlist-контракт').toEqual([])
        }
      })

      it('горизонтальной прокрутки в разметке нет', () => {
        expect(render(lang, STATE_EMPTY)).not.toMatch(/overflow-x-(?:auto|scroll)/)
      })
    })
  }

  it('все уровни a1…c1 в маршруте фильтра (ru и en): стража зелёная на каждом уровне', () => {
    for (const lang of ['ru', 'en'] as const) {
      for (const { name, route } of LEVEL_ROUTES) {
        const audit = auditOf(lang, STATE_EMPTY, route)
        expect(audit.structure, lang + ' (' + name + '): структура').toEqual([])
        expect(audit.tokens, lang + ' (' + name + '): токены').toEqual([])
        expect(audit.style, lang + ' (' + name + '): style').toEqual([])
        expect(audit.attrs, lang + ' (' + name + '): атрибуты').toEqual([])
        expect(audit.ancestors, lang + ' (' + name + '): предки').toEqual([])
      }
    }
  })

  it('select-native — ровно 3 скрытых нативных select в SSR-рендере с точной строкой Radix', () => {
    for (const lang of ['ru', 'en'] as const) {
      const section = findFiltersSection(parseHtml(render(lang, STATE_EMPTY)))
      const nodes = collectPaths(section, 'section')
      const selects = nodes.filter((node) => KEY_ROLES[node.key] === 'select-native')
      expect(selects, lang + ': в SSR-рендере Radix ожидалось 3 скрытых select').toHaveLength(3)
      for (const { el } of selects) {
        expect(el.tag).toBe('select')
        expect(el.attrs['style']).toMatch(RADIX_SELECT_STYLE)
        expect((el.attrs['aria-hidden'] ?? '').toLowerCase()).toBe('true')
      }
    }
  })

  it('мок роутера рисует Link настоящим <a> с href, className и прочими атрибутами', () => {
    const props = { to: '/levels', className: 'shrink-0', 'data-x': '1' } as unknown as Parameters<typeof Link>[0]
    const html = renderToStaticMarkup(h(Link, props, 'К уровням'))
    expect(html).toContain('<a ')
    expect(html).toContain('href="#/levels"')
    expect(html).toContain('class="shrink-0"')
    expect(html).toContain('data-x="1"')
    expect(html).toContain('>К уровням</a>')
  })

  it('английские подписи фильтров в разметке целые', () => {
    const en = render('en', STATE_EMPTY)
    expect(en).toContain('>Search the dictionary<')
    expect(en).toContain('>Reset filters<')
    expect(en).toContain('>Status<')
  })
})
