import { createElement as h } from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { cleanupTestClients, mountClient, type TestClient } from '@/components/ui/test-dom'
import type { Course, LevelsData } from '@/lib/types'
import { LevelsPage } from './Levels'

// Страница уровней монтируется в DOM-шиммер test-dom с фикстурой (2 темы и 2 правила A1).
// Страж работает на allowlist-контракте: всё, что не разрешено явно, — нарушение.
// - Списки находятся по структуре (ближайший общий контейнер ссылок /dict/ и /grammar/);
//   при отсутствии ссылок страж падает в beforeAll, а не проходит молча.
// - Токены классов контейнера и всех элементов поддерева — только из TOKEN_ALLOWLIST,
//   собранного с реальной страницы (таблица «элемент → токены» ниже); любой другой токен,
//   в любом варианте и с маркером важности, — нарушение.
// - Инлайновый style — только свойства из STYLE_ALLOWLIST (color, opacity, background-color,
//   text-decoration, cursor), без CSS-переменных и значений var/calc/env/min/max/clamp.
// - Атрибуты hidden, inert и aria-hidden=true запрещены на контейнере и элементах поддерева;
//   исключение — декоративная svg-иконка, которой NamedIcon в реальной разметке ставит
//   aria-hidden=true.
// - Предки контейнера до корня документа: без произвольных CSS-переменных в токенах классов,
//   без инлайнового style вне STYLE_ALLOWLIST и без атрибута hidden.
// - Независимо сохраняются проверки вертикальности (flex и flex-col без вариантных префиксов)
//   и зазора >= 8 px по нормализованному токену с обязательным базовым зазором >= 8 px.

const course: Course = {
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

const levelsData: LevelsData = {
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

vi.mock('@/app/data', () => ({
  useCourse: () => course,
  useAsync: () => ({ data: levelsData, loading: false, error: false, retry: () => {} }),
  dataClient: { levels: async () => levelsData },
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return {
    useStore: () => ({ state: blankState({ level: 'a1' }), update: () => {} }),
  }
})

/**
 * Allowlist токенов классов, собранный с реальной отрендеренной страницы (фикстура — 2 темы
 * с иконками book/compass и 2 правила A1). Таблица «элемент → токены»:
 * - контейнер списка (тег не важен): flex, flex-col, gap-2;
 * - li: классов нет;
 * - ссылка темы (/dict/...): flex, items-start, gap-2, rounded-md, py-1, hover:text-primary;
 * - ссылка правила (/grammar/...): flex, flex-col, rounded-md, py-1, hover:text-primary;
 * - svg-иконка NamedIcon: lucide, lucide-book, lucide-compass, mt-1, size-4, shrink-0,
 *   text-muted-foreground;
 * - span: min-w-0, block, kk, text-caption, text-muted-foreground;
 * - прочие элементы (дети svg, незнакомые теги): классов нет.
 */
const TOKEN_ALLOWLIST = {
  container: ['flex', 'flex-col', 'gap-2'],
  linkTopics: ['flex', 'items-start', 'gap-2', 'rounded-md', 'py-1', 'hover:text-primary'],
  linkGrammar: ['flex', 'flex-col', 'rounded-md', 'py-1', 'hover:text-primary'],
  icon: ['lucide', 'lucide-book', 'lucide-compass', 'mt-1', 'size-4', 'shrink-0', 'text-muted-foreground'],
  span: ['min-w-0', 'block', 'kk', 'text-caption', 'text-muted-foreground'],
  empty: [] as readonly string[],
} as const

/** Короткий allowlist свойств инлайнового style: только безвредные для раскладки. */
const STYLE_ALLOWLIST = new Set(['color', 'opacity', 'background-color', 'text-decoration', 'cursor'])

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
  getAttribute?(name: string): string | null
}

const body = () => (globalThis as unknown as { document: { body: FakeEl } }).document.body
const attr = (el: FakeEl, name: string) => (el.getAttribute ? el.getAttribute(name) : null)
const isElement = (node: FakeEl) => typeof node.getAttribute === 'function'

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

function linksIn(root: FakeEl, path: string): FakeEl[] {
  return all(root, (el) => el.nodeName === 'A' && (attr(el, 'href') ?? '').includes(path))
}

function findList(path: string, label: string): FakeEl {
  const links = linksIn(body(), path)
  expect(links.length, 'Levels: на странице нет ссылок списка «' + label + '» (' + path + ')').toBeGreaterThan(0)
  let container = commonAncestor(links)
  // При единственной ссылке общий предок — её обёртка без класса (пункт списка):
  // поднимаемся, пока элемент без собственного класса содержит ровно одну ссылку списка.
  while (
    linksIn(container, path).length === 1 &&
    (attr(container, 'class') ?? '').trim() === '' &&
    container.parentNode
  ) {
    container = container.parentNode
  }
  expect(container.nodeName, 'Levels: список «' + label + '» не найден — контейнер оказался ссылкой').not.toBe('A')
  return container
}

/** Делит class на токены по пробелам вне квадратных и круглых скобок. */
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
  const value = raw.trim()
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
 * Нарушения атрибутов: hidden и inert запрещены всем элементам поддерева; aria-hidden="true"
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
 * Предки контейнера: обход идёт до корня документа (пока есть parentNode) — включая секцию
 * карточки, сетку, статью, корень страницы, контейнер монтирования, BODY и HTML. У каждого
 * предка запрещены токены с произвольной CSS-переменной (в любом варианте и с маркером
 * важности), инлайновый style вне STYLE_ALLOWLIST (включая переменные и динамические значения)
 * и атрибут hidden.
 */
function ancestorViolationsOf(container: FakeEl): string[] {
  const violations: string[] = []
  let node: FakeEl | null | undefined = container.parentNode
  while (node) {
    if (isElement(node)) {
      const tag = describeElement(node)
      for (const token of splitClassTokens(attr(node, 'class') ?? '')) {
        const clean = stripImportant(splitVariants(token).utility)
        if (clean.startsWith('[--')) {
          violations.push(tag + ': у предка токен с произвольной CSS-переменной «' + token + '»')
        }
      }
      if (attr(node, 'hidden') !== null) violations.push(tag + ': у предка атрибут hidden')
      for (const message of styleViolationsOf(node)) violations.push('предок ' + message)
    }
    node = node.parentNode
  }
  return violations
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

      it('allowlist инлайнового style: только color, opacity, background-color, text-decoration, cursor', () => {
        const violations: string[] = []
        for (const el of subtreeElements(lists[target.key])) violations.push(...styleViolationsOf(el))
        expect(violations, 'Levels: в списке «' + target.label + '» есть инлайновый style вне allowlist').toEqual([])
      })

      it('атрибуты: hidden, inert и aria-hidden="true" запрещены (кроме декоративной svg-иконки)', () => {
        const violations: string[] = []
        for (const el of subtreeElements(lists[target.key])) violations.push(...attributeViolationsOf(el))
        expect(violations, 'Levels: в списке «' + target.label + '» есть скрывающие атрибуты').toEqual([])
      })

      it('предки до корня документа: без произвольных CSS-переменных, layout-стилей и hidden', () => {
        const violations = ancestorViolationsOf(lists[target.key])
        expect(violations, 'Levels: у предков списка «' + target.label + '» есть переменные, layout-стили или hidden').toEqual([])
      })
    })
  }
})
