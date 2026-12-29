import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { cleanupTestClients, mountClient, type TestClient } from '@/components/ui/test-dom'
import type { Course, Lang, LevelId, LevelsData } from '@/lib/types'
import { LevelsPage } from './Levels'

// Страница уровней монтируется в DOM-шиммер test-dom; страж работает на allowlist-контракте:
// всё, что не разрешено явно, — нарушение.
// - Списки находятся по структуре (ближайший общий предок ссылок /dict/ и /grammar/); при
//   отсутствии ссылок страж падает в beforeAll. Ссылки распознаются только по тегу A
//   (реальная разметка — Link); элемент с href на другом теге ссылкой не считается, и при
//   отсутствии настоящих ссылок страж падает в beforeAll — fail closed.
// - Токены классов контейнера и всех элементов поддерева — только из TOKEN_ALLOWLIST;
//   сравнение точное (полный токен с вариантным префиксом и маркером важности).
//   Allowlist иконок собран по реальным данным всех уровней a1…c1 (data/course.json).
// - Строка class делится на токены строго по HTML ASCII whitespace (U+0020, U+0009, U+000A,
//   U+000C, U+000D) вне квадратных и круглых скобок — ровно так же, как атрибут class разбирает
//   HTML-парсер; нормализации нет (ни trim, ни lower-case, ни замены пробелов, ни Unicode-
//   нормализации). Любой неASCII-символ (VT U+000B, NBSP U+00A0, BOM U+FEFF, U+2028, U+2029,
//   U+2009, U+3000, ZWSP U+200B, U+1680, U+202F, U+205F и т.п.) остаётся внутри токена → токен не
//   совпадает с allowlist → нарушение (fail closed) у предков, контейнера, охраняемых элементов
//   и в поддереве: страж видит ровно те токены, которые видит браузер.
// - Инлайновый style контейнера и элементов поддерева — только безопасные свойства из
//   STYLE_ALLOWLIST; всё остальное, любая CSS-переменная и динамическое значение — нарушение.
// - Атрибуты контейнера и поддерева: hidden и inert запрещены всем; aria-hidden=true
//   запрещён всем, кроме декоративной svg-иконки (реальная разметка NamedIcon ставит ей
//   aria-hidden=true).
// - Предки контейнера до корня документа: allowlist классов привязан к позиции (номеру от
//   контейнера вверх) и тегу предка, а набор токенов класса каждого предка должен совпадать с
//   allowlist этой позиции точно — ни одного лишнего, ни одного недостающего, ни одного дубля.
//   Удаление любого разрешённого токена, любой неизвестный токен, вариант, маркер важности или
//   произвольное значение — нарушение (сообщение называет позицию, тег и недостающий или лишний
//   токен). Проверка останавливается на первом предке с нарушением. Поэтому любое изменение
//   классов предков на странице требует осознанного обновления ANCESTOR_ALLOWLIST вместе с
//   пересборкой CSS-нейтральности. Атрибуты предков — только из ANCESTOR_ATTRIBUTE_ALLOWLIST
//   (hidden, inert, aria-hidden и прочие — нарушение). Инлайновый style предков — по тому же
//   STYLE_ALLOWLIST.
// - Независимо сохраняются проверки вертикальности (flex и flex-col без вариантных префиксов)
//   и зазора >= 8 px по нормализованному токену с обязательным базовым зазором >= 8 px.

/** Реальные данные курса и уровней для проверки стражи на всех уровнях a1…c1 и обеих локалях. */
const REAL_COURSE = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../data/course.json', import.meta.url)), 'utf8'),
) as unknown as Course
const REAL_LEVELS = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../data/levels.json', import.meta.url)), 'utf8'),
) as unknown as LevelsData
const REAL_LEVEL_IDS: readonly LevelId[] = ['a1', 'a2', 'b1', 'b2', 'c1']
const REAL_LANGS: readonly Lang[] = ['ru', 'en']

const fixtureCourse: Course = {
  version: 1,
  lessonSize: 2,
  lessonsPerCategory: 1,
  categories: [
    {
      id: 'greetings',
      icon: 'book',
      grammar: 'harmony',
      kk: 'Сәлемдесу',
      name: { ru: 'Знакомство', en: 'Greetings' },
      level: 'a1',
    },
    {
      id: 'family',
      icon: 'compass',
      grammar: 'plural',
      kk: 'Отбасы',
      name: { ru: 'Семья', en: 'Family' },
      level: 'a1',
    },
  ],
  grammar: [
    { id: 'harmony', kk: 'Үндестік', title: { ru: 'Гармония гласных', en: 'Vowel harmony' }, level: 'a1' },
    { id: 'plural', kk: 'Көптік', title: { ru: 'Множественное число', en: 'Plural' }, level: 'a1' },
  ],
}

const fixtureLevels: LevelsData = {
  version: 1,
  note: { ru: 'Примечание', en: 'Note' },
  kaztest: { ru: 'Описание КАЗТЕСТ', en: 'KAZTEST description' },
  sources: [{ id: 'src', title: { ru: 'Источник', en: 'Source' }, url: 'https://example.org/' }],
  levels: [
    {
      id: 'a1',
      kk: 'Қарапайым деңгей',
      name: { ru: 'Начальный', en: 'Beginner' },
      cefr: 'A1',
      cefrName: { ru: 'Breakthrough', en: 'Breakthrough' },
      kaztest: true,
      vocab: null,
      spheres: { kk: ['күнделікті'], ru: ['бытовая'], en: ['everyday'] },
      official: { ru: 'Официальное описание', en: 'Official description' },
      can: { ru: ['Умеет'], en: ['Can'] },
      cefrCan: { ru: ['Может'], en: ['Can do'] },
      study: { ru: ['Учить'], en: ['Study'] },
      focus: { ru: 'Фокус уровня', en: 'Level focus' },
    },
  ],
}

const mocked: { course: Course; levels: LevelsData; level: LevelId } = {
  course: fixtureCourse,
  levels: fixtureLevels,
  level: 'a1',
}

vi.mock('@/app/data', () => ({
  useCourse: () => mocked.course,
  useAsync: () => ({ data: mocked.levels, loading: false, error: false, retry: () => {} }),
  dataClient: { levels: async () => mocked.levels },
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return {
    useStore: () => ({ state: blankState({ level: mocked.level }), update: () => {} }),
  }
})

/**
 * Allowlist иконок: все 27 иконок тем курса (data/course.json, уровни a1…c1) плюс два
 * алиаса lucide-react, которые рендерятся на реальной странице (lucide-home для house,
 * lucide-fork-knife для utensils) — собрано прогоном страницы на реальных данных всех
 * уровней и обеих локалей; покрытие проверяется тестом ниже.
 */
const ICON_ALLOWLIST = [
  'lucide',
  'lucide-book',
  'lucide-book-open',
  'lucide-briefcase',
  'lucide-bus',
  'lucide-clock',
  'lucide-compass',
  'lucide-dumbbell',
  'lucide-footprints',
  'lucide-fork-knife',
  'lucide-graduation-cap',
  'lucide-hand',
  'lucide-heart',
  'lucide-home',
  'lucide-hospital',
  'lucide-house',
  'lucide-landmark',
  'lucide-languages',
  'lucide-laptop',
  'lucide-list-music',
  'lucide-mountain',
  'lucide-newspaper',
  'lucide-paw-print',
  'lucide-scale',
  'lucide-shirt',
  'lucide-shopping-cart',
  'lucide-stethoscope',
  'lucide-trending-up',
  'lucide-users',
  'lucide-utensils',
  'mt-1',
  'size-4',
  'shrink-0',
  'text-muted-foreground',
] as const

/**
 * Allowlist токенов классов, собранный с реальной страницы (реальные данные a1…c1, ru и en).
 * Таблица «элемент → токены»:
 * - контейнер списка (тег не важен): flex, flex-col, gap-2;
 * - li: классов нет;
 * - ссылка темы (/dict/...): flex, items-start, gap-2, rounded-md, py-1, hover:text-primary;
 * - ссылка правила (/grammar/...): flex, flex-col, rounded-md, py-1, hover:text-primary;
 * - svg-иконка NamedIcon: ICON_ALLOWLIST (все 27 иконок курса, их алиасы и общие классы);
 * - span: min-w-0, block, kk, text-caption, text-muted-foreground;
 * - прочие элементы (дети svg, незнакомые теги): классов нет.
 */
const TOKEN_ALLOWLIST = {
  container: ['flex', 'flex-col', 'gap-2'],
  linkTopics: ['flex', 'items-start', 'gap-2', 'rounded-md', 'py-1', 'hover:text-primary'],
  linkGrammar: ['flex', 'flex-col', 'rounded-md', 'py-1', 'hover:text-primary'],
  icon: ICON_ALLOWLIST,
  span: ['min-w-0', 'block', 'kk', 'text-caption', 'text-muted-foreground'],
  empty: [] as readonly string[],
} as const

/**
 * Короткий allowlist свойств инлайнового style: только безопасные для видимости и раскладки.
 * Свойства, способные скрыть элемент или вывести его из потока (opacity, visibility, clip,
 * clip-path, mask, filter, transform, position, content-visibility), не разрешены.
 */
const STYLE_ALLOWLIST = new Set(['color', 'background-color', 'text-decoration', 'cursor'])

interface AncestorRule {
  /** Ожидаемый тег предка (nodeName в верхнем регистре). */
  tag: string
  /** Роль предка на реальной странице (для сообщений). */
  role: string
  /** Точные токены классов, допустимые у этого предка. */
  tokens: readonly string[]
}

/**
 * Allowlist предков: привязан к позиции (0 — родитель контейнера, далее вверх до корня
 * документа) и тегу предка. Набор токенов класса предка должен совпадать с этим списком
 * точно (ни лишних, ни недостающих, ни дублей); токен, разрешённый одному предку, у другого —
 * нарушение. Любое изменение классов предков на странице требует осознанного обновления
 * этого allowlist.
 * Собран с реальной страницы (одинаков для уровней a1…c1 и обеих локалей):
 * 0 — section карточки списка: clay flex min-w-0 flex-col gap-3 p-5;
 * 1 — div сетки карточек: grid gap-4 md:grid-cols-2;
 * 2 — article карточки уровня: flex min-w-0 flex-col gap-4;
 * 3 — div сетки страницы: grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start;
 * 4 — div страницы «Уровни»: flex flex-col gap-6;
 * 5 — div контейнера монтирования, 6 — body, 7 — html: классов нет.
 */
const ANCESTOR_ALLOWLIST: Readonly<Record<string, readonly AncestorRule[]>> = {
  '/dict/': [
    { tag: 'SECTION', role: 'секция карточки тем', tokens: ['clay', 'flex', 'min-w-0', 'flex-col', 'gap-3', 'p-5'] },
    { tag: 'DIV', role: 'сетка карточек тем и правил', tokens: ['grid', 'gap-4', 'md:grid-cols-2'] },
    { tag: 'ARTICLE', role: 'карточка уровня', tokens: ['flex', 'min-w-0', 'flex-col', 'gap-4'] },
    {
      tag: 'DIV',
      role: 'сетка страницы (навигация уровней и карточка)',
      tokens: ['grid', 'gap-6', 'lg:grid-cols-[15rem_minmax(0,1fr)]', 'lg:items-start'],
    },
    { tag: 'DIV', role: 'обёртка страницы «Уровни»', tokens: ['flex', 'flex-col', 'gap-6'] },
    { tag: 'DIV', role: 'контейнер монтирования', tokens: [] },
    { tag: 'BODY', role: 'body', tokens: [] },
    { tag: 'HTML', role: 'html', tokens: [] },
  ],
  '/grammar/': [
    { tag: 'SECTION', role: 'секция карточки правил', tokens: ['clay', 'flex', 'min-w-0', 'flex-col', 'gap-3', 'p-5'] },
    { tag: 'DIV', role: 'сетка карточек тем и правил', tokens: ['grid', 'gap-4', 'md:grid-cols-2'] },
    { tag: 'ARTICLE', role: 'карточка уровня', tokens: ['flex', 'min-w-0', 'flex-col', 'gap-4'] },
    {
      tag: 'DIV',
      role: 'сетка страницы (навигация уровней и карточка)',
      tokens: ['grid', 'gap-6', 'lg:grid-cols-[15rem_minmax(0,1fr)]', 'lg:items-start'],
    },
    { tag: 'DIV', role: 'обёртка страницы «Уровни»', tokens: ['flex', 'flex-col', 'gap-6'] },
    { tag: 'DIV', role: 'контейнер монтирования', tokens: [] },
    { tag: 'BODY', role: 'body', tokens: [] },
    { tag: 'HTML', role: 'html', tokens: [] },
  ],
}

/** Атрибуты предков: только class; style разбирается отдельно по STYLE_ALLOWLIST. */
const ANCESTOR_ATTRIBUTE_ALLOWLIST: readonly string[] = ['class']

interface FakeStyleLike {
  cssText?: unknown
  [key: string]: unknown
}

interface FakeEl {
  nodeName: string
  childNodes: FakeEl[]
  textContent: string
  parentNode?: FakeEl | null
  style?: FakeStyleLike
  attributes?: Map<string, string>
  getAttribute?(name: string): string | null
}

const body = () => (globalThis as unknown as { document: { body: FakeEl } }).document.body
const attr = (el: FakeEl, name: string) => (el.getAttribute ? el.getAttribute(name) : null)
const isElement = (node: FakeEl) => typeof node.getAttribute === 'function'

/** Имена атрибутов элемента (в test-dom атрибуты хранятся в Map attributes). */
function attributeNamesOf(el: FakeEl): string[] {
  const map = el.attributes
  return map && typeof map.keys === 'function' ? [...map.keys()] : []
}

function describeElement(el: FakeEl): string {
  const href = attr(el, 'href')
  return '<' + String(el.nodeName).toLowerCase() + (href ? ' href="' + href + '"' : '') + '>'
}

function all(root: FakeEl, predicate: (el: FakeEl) => boolean): FakeEl[] {
  const found: FakeEl[] = []
  const visit = (node: FakeEl) => {
    if (predicate(node)) found.push(node)
    for (const child of node.childNodes) visit(child)
  }
  visit(root)
  return found
}

/** Только элементы (не текстовые узлы) поддерева, включая корень. */
function subtreeElements(root: FakeEl): FakeEl[] {
  const elements: FakeEl[] = []
  const visit = (node: FakeEl) => {
    if (isElement(node)) elements.push(node)
    for (const child of node.childNodes) visit(child)
  }
  visit(root)
  return elements
}

function contains(parent: FakeEl, child: FakeEl): boolean {
  let node: FakeEl | null | undefined = child
  while (node) {
    if (node === parent) return true
    node = node.parentNode
  }
  return false
}

/** Ближайший общий предок ссылок — контейнер списка независимо от имени тега. */
function commonAncestor(links: FakeEl[]): FakeEl {
  let node: FakeEl | null | undefined = links[0]?.parentNode
  while (node && !links.every((link) => contains(node as FakeEl, link))) node = node.parentNode
  if (!node) throw new Error('Levels: у ссылок списка нет общего контейнера')
  return node
}

/** Ссылки списка: реальная разметка — Link (тег A); элемент с href на другом теге не ссылка. */
function linksIn(root: FakeEl, path: string): FakeEl[] {
  return all(root, (el) => el.nodeName === 'A' && (attr(el, 'href') ?? '').includes(path))
}

function findList(path: string, label: string): FakeEl {
  const links = linksIn(body(), path)
  expect(links.length, 'Levels: на странице нет ссылок списка «' + label + '» (' + path + ')').toBeGreaterThan(0)
  let container = commonAncestor(links)
  // При единственной ссылке общий предок — её обёртка без класса (пункт списка):
  // поднимаемся, пока элемент без собственного класса содержит ровно одну ссылку списка.
  // Пустой class — строго по ASCII-разбору (splitClassTokens): класс из одних неASCII-пробелов
  // (NBSP, BOM, U+2028 и т.п.) считается непустым и остаётся на своей позиции — fail closed.
  while (
    linksIn(container, path).length === 1 &&
    splitClassTokens(attr(container, 'class') ?? '').length === 0 &&
    container.parentNode
  ) {
    container = container.parentNode
  }
  expect(container.nodeName, 'Levels: список «' + label + '» не найден — контейнер оказался ссылкой').not.toBe('A')
  return container
}

/** HTML ASCII whitespace: только эти пять символов делят атрибут class на токены (HTML §2.4.4). */
function isAsciiWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\f' || ch === '\r'
}

/** Обрезка только ASCII whitespace (без JS trim, который снимает NBSP, BOM, U+2028 и т.п.). */
function trimAsciiWhitespace(raw: string): string {
  let start = 0
  let end = raw.length
  while (start < end && isAsciiWhitespace(raw[start])) start += 1
  while (end > start && isAsciiWhitespace(raw[end - 1])) end -= 1
  return raw.slice(start, end)
}

/**
 * Делит class на токены строго по HTML ASCII whitespace (U+0020, U+0009, U+000A, U+000C,
 * U+000D) вне квадратных и круглых скобок — так же, как атрибут class разбирает HTML-парсер.
 * Нормализации нет (ни trim(), ни lower-case, ни замены пробелов, ни Unicode-нормализации):
 * любой символ, не являющийся ASCII whitespace (VT U+000B, NBSP U+00A0, BOM U+FEFF, U+2028,
 * U+2029, U+2009, U+3000, ZWSP U+200B, U+1680, U+202F, U+205F и т.п.), остаётся внутри токена.
 * Такой токен не совпадает с allowlist → нарушение (fail closed) у предков, контейнера,
 * охраняемых элементов и в поддереве.
 */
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

/** Отделяет вариантные префиксы (sm:, md:, max-md:, dark:, произвольный селектор) от утилиты. */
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

/** Снимает маркер важности в начале или в конце утилиты. */
function stripImportant(utility: string): string {
  return utility.replace(/^!+/, '').replace(/!+$/, '')
}

/** Базовые (без вариантных префиксов) утилиты класса. */
function baseUtilities(className: string): string[] {
  const result: string[] = []
  for (const token of splitClassTokens(className)) {
    const { variants, utility } = splitVariants(token)
    if (variants !== '') continue
    const clean = stripImportant(utility)
    if (clean) result.push(clean)
  }
  return result
}

/** Длина CSS (px или rem) в пикселях; null — значение не разобрано. */
function cssLengthPx(raw: string): number | null {
  const value = trimAsciiWhitespace(raw)
  if (value === '0') return 0
  const px = /^(-?\d+(?:\.\d+)?)px$/i.exec(value)
  if (px) return Number(px[1])
  const rem = /^(-?\d+(?:\.\d+)?)rem$/i.exec(value)
  if (rem) return Number(rem[1]) * 16
  return null
}

/** Шкала отступов Tailwind 4: --spacing = 0.25rem = 4 px при корневом кегле 16 px. */
const SPACING_STEP_PX = 4

/** Значение шкалы отступа: px, число, произвольное [Npx]/[Nrem]; null — не разобрано. */
function spacingValuePx(value: string): number | null {
  if (value === 'px') return 1
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value) * SPACING_STEP_PX
  const arbitrary = /^\[(.+)\]$/.exec(value)
  if (arbitrary) return cssLengthPx(arbitrary[1])
  return null
}

/** Значение с динамической функцией (var/calc/env/min/max/clamp) не проверяется — fail closed. */
function hasDynamicValue(value: string): boolean {
  return /(?:var|calc|env|min|max|clamp)\s*\(/i.test(value)
}

interface VerticalSpacing {
  /** Вертикальный зазор в пикселях; null — токен задаёт зазор, но значение не разобрано (fail closed). */
  px: number | null
  /** true — токен без вариантного префикса, действует на всех ширинах. */
  base: boolean
}

/** Утилита вертикального зазора: gap-y-*, gap-* (кроме gap-x-*), space-y-*; null — не зазор. */
function verticalSpacingOf(clean: string, base: boolean): VerticalSpacing | null {
  const gapY = /^-?gap-y-(.+)$/.exec(clean)
  if (gapY) return { px: spacingValuePx(gapY[1]), base }
  const gap = /^-?gap-(.+)$/.exec(clean)
  if (gap && !gap[1].startsWith('x-')) return { px: spacingValuePx(gap[1]), base }
  const spaceY = /^-?space-y-(.+)$/.exec(clean)
  if (spaceY) return { px: spacingValuePx(spaceY[1]), base }
  return null
}

const ARBITRARY_PROPERTY = /^\[([A-Za-z-]+):([\s\S]+)\]$/

/**
 * Независимая проверка вертикального зазора (сохранена с прошлых раундов): нормализует варианты
 * и маркер важности, переводит значение в px; любой вертикальный токен < 8 px, неразобранное
 * значение или отсутствие базового зазора >= 8 px — нарушение.
 */
function verticalGapViolations(className: string): { violations: string[]; baseGaps: number[] } {
  const violations: string[] = []
  const baseGaps: number[] = []
  for (const token of splitClassTokens(className)) {
    const { variants, utility } = splitVariants(token)
    const base = variants === ''
    const clean = stripImportant(utility)
    if (!clean) continue
    const property = ARBITRARY_PROPERTY.exec(clean)
    if (property) {
      const name = property[1].toLowerCase()
      if (name !== 'row-gap' && name !== 'gap') continue
      const px = cssLengthPx(property[2])
      if (px === null) violations.push(token + ': вертикальный зазор не определён (нужно >= 8 px)')
      else if (px < 8) violations.push(token + ': вертикальный зазор ' + px + ' px < 8 px')
      else if (base) baseGaps.push(px)
      continue
    }
    const spacing = verticalSpacingOf(clean, base)
    if (!spacing) continue
    if (spacing.px === null) violations.push(token + ': вертикальный зазор не определён (нужно >= 8 px)')
    else if (spacing.px < 8) violations.push(token + ': вертикальный зазор ' + spacing.px + ' px < 8 px')
    else if (base) baseGaps.push(spacing.px)
  }
  if (baseGaps.length === 0) violations.push('нет базового (без брейкпоинт-префикса) вертикального зазора >= 8 px')
  return { violations, baseGaps }
}

/** Разрешённые токены класса для элемента списка по его роли (см. таблицу TOKEN_ALLOWLIST). */
function allowedTokensFor(el: FakeEl, list: FakeEl, path: string): readonly string[] {
  if (el === list) return TOKEN_ALLOWLIST.container
  if (el.nodeName === 'LI') return TOKEN_ALLOWLIST.empty
  if (el.nodeName === 'A') {
    const href = attr(el, 'href') ?? ''
    if (href.includes(path)) return path === '/dict/' ? TOKEN_ALLOWLIST.linkTopics : TOKEN_ALLOWLIST.linkGrammar
    return TOKEN_ALLOWLIST.empty
  }
  if (el.nodeName === 'SVG') return TOKEN_ALLOWLIST.icon
  if (el.nodeName === 'SPAN') return TOKEN_ALLOWLIST.span
  return TOKEN_ALLOWLIST.empty
}

/** Нарушения allowlist токенов: контейнер и все элементы поддерева. */
function classNameViolations(list: FakeEl, path: string): string[] {
  const violations: string[] = []
  for (const el of subtreeElements(list)) {
    const allowed = allowedTokensFor(el, list, path)
    const cls = attr(el, 'class') ?? ''
    for (const token of splitClassTokens(cls)) {
      if (!allowed.includes(token)) {
        violations.push(describeElement(el) + ': токен класса «' + token + '» вне allowlist')
      }
    }
  }
  return violations
}

interface StyleEntry {
  property: string
  value: string
}

/** Разбор объявлений инлайнового style (атрибут или cssText) на пары свойство–значение. */
function parseStyleDeclarations(raw: string): StyleEntry[] {
  const entries: StyleEntry[] = []
  for (const chunk of raw.split(';')) {
    const text = chunk.trim()
    if (!text) continue
    const colon = text.indexOf(':')
    if (colon <= 0) continue
    const property = text.slice(0, colon).trim().toLowerCase()
    const value = text.slice(colon + 1).trim()
    if (!property || !value) continue
    entries.push({ property, value })
  }
  return entries
}

function camelToKebab(name: string): string {
  if (name.startsWith('--')) return name
  if (name === 'cssFloat') return 'float'
  return name.replace(/[A-Z]/g, (ch) => '-' + ch.toLowerCase()).toLowerCase()
}

/** Все объявления инлайнового style: атрибут style, cssText (включая setProperty) и собственные ключи style. */
function styleEntriesOf(el: FakeEl): StyleEntry[] {
  const entries: StyleEntry[] = []
  const rawAttribute = attr(el, 'style')
  if (rawAttribute) entries.push(...parseStyleDeclarations(rawAttribute))
  const style = el.style
  if (style && typeof style === 'object') {
    if (typeof style.cssText === 'string' && style.cssText !== '') {
      entries.push(...parseStyleDeclarations(style.cssText))
    }
    for (const key of Object.keys(style)) {
      if (key === 'props' || key === 'cssText') continue
      const value = style[key]
      if (typeof value !== 'string' && typeof value !== 'number') continue
      const text = String(value).trim()
      if (!text) continue
      entries.push({ property: camelToKebab(key), value: text })
    }
  }
  return entries
}

/**
 * Нарушения allowlist инлайнового style: разрешены только свойства STYLE_ALLOWLIST; любая
 * CSS-переменная, значение с var()/calc()/env()/min()/max()/clamp() и любое другое свойство —
 * нарушение.
 */
function styleViolationsOf(el: FakeEl): string[] {
  const violations: string[] = []
  const tag = describeElement(el)
  for (const { property, value } of styleEntriesOf(el)) {
    if (property.startsWith('--')) {
      violations.push(tag + ': инлайновая CSS-переменная ' + property + ' меняет наследуемые токены')
      continue
    }
    if (hasDynamicValue(value)) {
      violations.push(tag + ': значение style у ' + property + ' содержит var()/calc()/env()/min()/max()/clamp()')
      continue
    }
    if (!STYLE_ALLOWLIST.has(property)) {
      violations.push(tag + ': свойство style ' + property + ' вне allowlist')
    }
  }
  return violations
}

/**
 * Нарушения атрибутов поддерева: hidden и inert запрещены всем элементам; aria-hidden="true"
 * запрещён всем, кроме декоративной svg-иконки (в реальной разметке NamedIcon ставит ей
 * aria-hidden="true").
 */
function attributeViolationsOf(el: FakeEl): string[] {
  const violations: string[] = []
  const tag = describeElement(el)
  if (attr(el, 'hidden') !== null) violations.push(tag + ': атрибут hidden скрывает элемент')
  if (attr(el, 'inert') !== null) violations.push(tag + ': атрибут inert скрывает элемент из взаимодействия')
  const ariaHidden = attr(el, 'aria-hidden')
  if (ariaHidden !== null && ariaHidden.trim().toLowerCase() === 'true' && el.nodeName !== 'SVG') {
    violations.push(tag + ': атрибут aria-hidden="true" скрывает элемент от вспомогательных технологий')
  }
  return violations
}

/**
 * Нарушения предков контейнера: обход идёт до корня документа (пока есть parentNode) — включая
 * секцию карточки, сетку, статью, корень страницы, контейнер монтирования, BODY и HTML.
 * Allowlist привязан к позиции и тегу предка: у каждого предка набор токенов класса должен
 * совпадать с allowlist этой позиции точно (ни лишнего, ни недостающего, ни дубля), допустимы
 * только разрешённые атрибуты (class; style — по STYLE_ALLOWLIST) и только безопасные свойства
 * инлайнового style. Лишний предок, несовпадение тега, лишний или недостающий токен (в том числе
 * вариантный, с маркером важности или в квадратных скобках), дубль токена, любой другой атрибут
 * (hidden, inert, aria-hidden и т.п.) — нарушение. Проверка останавливается на первом предке с
 * нарушением: при лишней обёртке позиции сдвигаются и остальные строки были бы каскадом.
 */
function ancestorViolationsOf(container: FakeEl, path: string): string[] {
  const rules = ANCESTOR_ALLOWLIST[path] ?? []
  const violations: string[] = []
  const ancestors: FakeEl[] = []
  let node: FakeEl | null | undefined = container.parentNode
  while (node) {
    if (isElement(node)) ancestors.push(node)
    node = node.parentNode
  }
  for (let i = 0; i < ancestors.length; i += 1) {
    const el = ancestors[i]
    const rule = rules[i]
    const tag = describeElement(el)
    const local: string[] = []
    if (!rule) {
      local.push('предок #' + i + ' ' + tag + ': лишний предок (в allowlist ' + rules.length + ' предков)')
    } else {
      if (el.nodeName !== rule.tag) {
        local.push(
          'предок #' + i + ' ' + tag + ': тег вне allowlist, ожидается <' + rule.tag.toLowerCase() + '> (' + rule.role + ')',
        )
      } else {
        const actual = splitClassTokens(attr(el, 'class') ?? '')
        const seen = new Set<string>()
        const dups: string[] = []
        for (const token of actual) {
          if (seen.has(token)) {
            if (!dups.includes(token)) dups.push(token)
          } else {
            seen.add(token)
          }
        }
        const extra = [...seen].filter((token) => !rule.tokens.includes(token))
        const missing = rule.tokens.filter((token) => !seen.has(token))
        if (extra.length > 0 || missing.length > 0 || dups.length > 0) {
          const parts: string[] = []
          if (missing.length > 0) parts.push('не хватает ' + missing.map((t) => '«' + t + '»').join(', '))
          if (extra.length > 0) parts.push('лишние ' + extra.map((t) => '«' + t + '»').join(', '))
          if (dups.length > 0) parts.push('дубли ' + dups.map((t) => '«' + t + '»').join(', '))
          local.push(
            'предок #' + i + ' ' + tag + ': токены классов не совпадают с allowlist (' + rule.role + '): ' + parts.join('; '),
          )
        }
      }
      const attrNames = new Set(attributeNamesOf(el))
      for (const name of ['hidden', 'inert', 'aria-hidden']) {
        if (attr(el, name) !== null) attrNames.add(name)
      }
      for (const name of attrNames) {
        if (name === 'style') continue
        if (!ANCESTOR_ATTRIBUTE_ALLOWLIST.includes(name)) {
          local.push('предок #' + i + ' ' + tag + ': атрибут «' + name + '» вне allowlist')
        }
      }
      for (const message of styleViolationsOf(el)) local.push('предок #' + i + ' ' + message)
    }
    if (local.length > 0) {
      for (const v of local) violations.push(v)
      return violations
    }
  }
  for (let i = ancestors.length; i < rules.length; i += 1) {
    violations.push('предок #' + i + ': не найден ожидаемый предок <' + rules[i].tag.toLowerCase() + '> (' + rules[i].role + ')')
    break
  }
  return violations
}

/** Полный набор нарушений списка (структура, зазор, классы, style, атрибуты, предки) — для реальных данных. */
function listViolationsOf(list: FakeEl, path: string, label: string): string[] {
  const violations: string[] = []
  const cls = attr(list, 'class') ?? ''
  const base = baseUtilities(cls)
  if (!base.includes('flex')) violations.push('контейнер не flex: ' + cls)
  if (!base.includes('flex-col')) violations.push('контейнер не flex-col: ' + cls)
  const gap = verticalGapViolations(cls)
  for (const v of gap.violations) violations.push(v)
  if (gap.baseGaps.length === 0) violations.push('нет базового вертикального зазора >= 8 px: ' + cls)
  for (const v of classNameViolations(list, path)) violations.push(v)
  for (const el of subtreeElements(list)) {
    for (const v of styleViolationsOf(el)) violations.push(v)
    for (const v of attributeViolationsOf(el)) violations.push(v)
  }
  for (const v of ancestorViolationsOf(list, path)) violations.push(v)
  return violations.map((v) => 'Levels (' + label + '): ' + v)
}

const LISTS = [
  { key: 'topics', label: 'темы', path: '/dict/' },
  { key: 'grammar', label: 'правила грамматики', path: '/grammar/' },
] as const

describe('уровни: список тем и правил грамматики — зазор >= 8 px, allowlist-контракт', () => {
  let client: TestClient
  const lists: Record<string, FakeEl> = {}

  beforeAll(async () => {
    client = await mountClient()
    await client.render(h(I18nProvider, { lang: 'ru', children: h(LevelsPage) }))
    for (const target of LISTS) lists[target.key] = findList(target.path, target.label)
  })

  afterAll(async () => {
    await cleanupTestClients()
  })

  for (const target of LISTS) {
    describe(target.label, () => {
      it('список найден по структуре: контейнер содержит ссылки ' + target.path, () => {
        const list = lists[target.key]
        expect(list, 'Levels: список «' + target.label + '» не найден').toBeTruthy()
        const links = linksIn(list, target.path)
        expect(links.length, 'Levels: в контейнере списка нет ссылок ' + target.path).toBeGreaterThan(0)
      })

      it('список вертикальный: flex и flex-col без вариантных префиксов; зазор >= 8 px с базовым зазором', () => {
        const cls = attr(lists[target.key], 'class') ?? ''
        const base = baseUtilities(cls)
        expect(base, 'Levels: список «' + target.label + '» не flex: ' + cls).toContain('flex')
        expect(base, 'Levels: список «' + target.label + '» не flex-col: ' + cls).toContain('flex-col')
        const { violations, baseGaps } = verticalGapViolations(cls)
        expect(violations, 'Levels: список «' + target.label + '» может задать зазор < 8 px: ' + cls).toEqual([])
        expect(baseGaps.length, 'Levels: список «' + target.label + '» без базового зазора >= 8 px: ' + cls).toBeGreaterThan(0)
      })

      it('allowlist классов: токены контейнера и всех элементов поддерева только из разрешённого списка', () => {
        const violations = classNameViolations(lists[target.key], target.path)
        const cls = attr(lists[target.key], 'class') ?? ''
        expect(violations, 'Levels: в списке «' + target.label + '» есть токены классов вне allowlist (' + cls + ')').toEqual([])
      })

      it('allowlist инлайнового style: только color, background-color, text-decoration, cursor', () => {
        const violations: string[] = []
        for (const el of subtreeElements(lists[target.key])) violations.push(...styleViolationsOf(el))
        expect(violations, 'Levels: в списке «' + target.label + '» есть инлайновый style вне allowlist').toEqual([])
      })

      it('атрибуты: hidden, inert и aria-hidden="true" запрещены (кроме декоративной svg-иконки)', () => {
        const violations: string[] = []
        for (const el of subtreeElements(lists[target.key])) violations.push(...attributeViolationsOf(el))
        expect(violations, 'Levels: в списке «' + target.label + '» есть скрывающие атрибуты').toEqual([])
      })

      it('предки до корня документа: точное совпадение токенов класса с allowlist по позиции и тегу, атрибуты и style', () => {
        const violations = ancestorViolationsOf(lists[target.key], target.path)
        expect(violations, 'Levels: у предков списка «' + target.label + '» есть нарушения allowlist').toEqual([])
      })
    })
  }
})

describe('уровни: стража на реальных данных всех уровней a1…c1 и обеих локалей', () => {
  afterEach(async () => {
    await cleanupTestClients()
    mocked.course = fixtureCourse
    mocked.levels = fixtureLevels
    mocked.level = 'a1'
  })

  for (const levelId of REAL_LEVEL_IDS) {
    for (const lang of REAL_LANGS) {
      it('зелёная на реальных данных: уровень ' + levelId + ', локаль ' + lang, async () => {
        mocked.course = REAL_COURSE
        mocked.levels = REAL_LEVELS
        mocked.level = levelId
        const client = await mountClient()
        await client.render(h(I18nProvider, { lang, children: h(LevelsPage) }))
        const expectedCounts: Record<string, number> = {
          '/dict/': REAL_COURSE.categories.filter((c) => c.level === levelId).length,
          '/grammar/': REAL_COURSE.grammar.filter((g) => g.level === levelId).length,
        }
        for (const target of LISTS) {
          const list = findList(target.path, target.label)
          expect(
            linksIn(list, target.path).length,
            'Levels: список «' + target.label + '» уровня ' + levelId + ' (' + lang + ')',
          ).toBe(expectedCounts[target.path])
          expect(listViolationsOf(list, target.path, target.label + ', ' + levelId + ', ' + lang)).toEqual([])
        }
      })
    }
  }

  it('allowlist иконок собран по реальным данным: все иконки тем курса a1…c1 в allowlist, лишних нет', () => {
    const aliases = ['lucide-home', 'lucide-fork-knife']
    const dataIcons = new Set(REAL_COURSE.categories.map((c) => 'lucide-' + c.icon))
    expect(dataIcons.size, 'Levels: в data/course.json должно быть 27 иконок тем').toBe(27)
    for (const token of dataIcons) {
      expect(TOKEN_ALLOWLIST.icon, 'Levels: иконка данных ' + token + ' отсутствует в allowlist').toContain(token)
    }
    const allowIcons = TOKEN_ALLOWLIST.icon.filter((t) => t.startsWith('lucide-') && !aliases.includes(t))
    expect(allowIcons.length, 'Levels: дубли в allowlist иконок').toBe(new Set(allowIcons).size)
    expect(new Set(allowIcons), 'Levels: allowlist иконок должен точно совпадать с иконками data/course.json').toEqual(dataIcons)
    for (const alias of aliases) {
      expect(TOKEN_ALLOWLIST.icon, 'Levels: алиас ' + alias + ' отсутствует в allowlist иконок').toContain(alias)
    }
    // Уровень c2 в data/course.json тем не имеет: списков на нём нет, и стража падает в beforeAll (fail closed).
    expect(REAL_COURSE.categories.some((c) => String(c.level) === 'c2')).toBe(false)
  })
})
