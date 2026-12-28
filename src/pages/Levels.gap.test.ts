import { createElement as h } from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { cleanupTestClients, mountClient, type TestClient } from '@/components/ui/test-dom'
import type { Course, LevelsData } from '@/lib/types'
import { LevelsPage } from './Levels'

// Страница уровней монтируется в DOM-шиммер test-dom с данными, где есть и темы, и правила
// грамматики. Страж ищет оба списка по структуре (ближайший общий контейнер ссылок /dict/
// и /grammar/), а не по имени тега, и проверяет список fail closed:
// - вертикальный зазор >= 8 px по нормализованным токенам классов (вариантные префиксы,
//   маркер важности, произвольные свойства разбираются);
// - flex и flex-col без вариантных префиксов и без конфликтов направления/переноса;
// - запрет произвольных CSS-переменных: Tailwind 4 выводит шкалу отступов из переменной --spacing,
//   поэтому любой такой токен на контейнере или в его поддереве — нарушение;
// - запрет опасных произвольных свойств; allowlist — только безвредные (цвет, прозрачность,
//   оформление текста, анимации, переходы, указатель, маска);
// - запрет инлайнового style вне того же безвредного allowlist (включая переменные и
//   значения с var()/calc()/env()/min()/max()/clamp());
// - запрет вертикальных margin и space-y на ссылках и пунктах списка;
// - запрет произвольных селекторов в вариантах, несущих отступы, зазор или произвольное свойство.
// Если список не найден, тест падает, а не проходит молча.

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

/** Делит строку вариантов на отдельные варианты по двоеточиям вне скобок. */
function splitVariantList(variants: string): string[] {
  const parts: string[] = []
  let current = ''
  let depth = 0
  for (const ch of variants) {
    if (ch === '[' || ch === '(') depth += 1
    else if ((ch === ']' || ch === ')') && depth > 0) depth -= 1
    if (ch === ':' && depth === 0) {
      parts.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (current) parts.push(current)
  return parts
}

/** Вариант содержит произвольный селектор: звёздочка или амперсанд (например, обращение к детям). */
function isSelectorVariant(variants: string): boolean {
  return splitVariantList(variants).some((part) => {
    const clean = part.replace(/^!+/, '').replace(/!+$/, '')
    return clean === '*' || clean === '**' || clean.includes('&')
  })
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

/** Короткий allowlist свойств, которые не меняют зазор, перенос, направление и высоту. */
const HARMLESS_PROPERTIES = new Set([
  'mask-type',
  'mask-image',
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
])

function isHarmlessProperty(name: string): boolean {
  return (
    HARMLESS_PROPERTIES.has(name) ||
    name.startsWith('animation-') ||
    name.startsWith('transition-') ||
    name.startsWith('text-decoration-')
  )
}

const ARBITRARY_PROPERTY = /^\[([A-Za-z-]+):([\s\S]+)\]$/
const VERTICAL_MARGIN_UTILITY = /^-?(?:m|my|mt|mb|mbs|mbe)-/
const VERTICAL_SPACE_UTILITY = /^-?space-y-/
const SELECTOR_RISK_UTILITY = /^-?(?:m|mx|my|mt|mb|ml|mr|ms|me|mbs|mbe|space-[xy]|gap(?:-[xy])?)-/
const DIRECTION_CONFLICT_UTILITY = /^flex-(?:row|row-reverse|wrap|wrap-reverse)$/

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

type ClassKind = 'container' | 'link' | 'li' | 'descendant'

interface ClassReport {
  violations: string[]
  baseGaps: number[]
}

/**
 * Проверка класса элемента fail closed.
 * kind = container — контейнер списка (требует базовый вертикальный зазор и запрещает конфликт
 * направления/переноса); link и li — ссылки и пункты списка (запрещают вертикальные margin/space-y);
 * descendant — остальные элементы поддерева (только переменные, произвольные свойства и селекторы).
 */
function inspectClasses(className: string, kind: ClassKind): ClassReport {
  const violations: string[] = []
  const baseGaps: number[] = []
  for (const token of splitClassTokens(className)) {
    const { variants, utility } = splitVariants(token)
    const base = variants === ''
    const clean = stripImportant(utility)
    if (!clean) continue

    // Произвольная CSS-переменная в классе: Tailwind 4 считает gap-* как calc(var(--spacing) * N).
    if (clean.startsWith('[--')) {
      violations.push(token + ': произвольная CSS-переменная меняет шкалу отступов')
      continue
    }

    // Произвольный селектор в варианте: действует на детей списка и может съесть зазор.
    if (isSelectorVariant(variants) && (SELECTOR_RISK_UTILITY.test(clean) || clean.startsWith('['))) {
      violations.push(token + ': произвольный селектор в варианте с отступом/зазором/произвольным свойством')
      continue
    }

    // Произвольное свойство: allowlist безвредных; row-gap/gap — по значению >= 8 px; остальные опасны.
    const property = ARBITRARY_PROPERTY.exec(clean)
    if (property) {
      const name = property[1].toLowerCase()
      const value = property[2]
      if (hasDynamicValue(value)) {
        violations.push(token + ': значение с var()/calc()/env()/min()/max()/clamp() не проверяется')
        continue
      }
      if (isHarmlessProperty(name)) continue
      if (name === 'row-gap' || name === 'gap') {
        const px = cssLengthPx(value)
        if (px === null) {
          violations.push(token + ': вертикальный зазор не определён (нужно >= 8 px)')
          continue
        }
        if (px < 8) {
          violations.push(token + ': вертикальный зазор ' + px + ' px < 8 px')
          continue
        }
        if (kind === 'container' && base) baseGaps.push(px)
        continue
      }
      violations.push(token + ': произвольное свойство ' + name + ' может влиять на зазор, перенос, направление или высоту')
      continue
    }

    if (kind === 'container') {
      if (DIRECTION_CONFLICT_UTILITY.test(clean)) {
        violations.push(token + ': конфликт направления/переноса (нужен flex-col без переноса)')
        continue
      }
      const spacing = verticalSpacingOf(clean, base)
      if (spacing) {
        if (spacing.px === null) violations.push(token + ': вертикальный зазор не определён (нужно >= 8 px)')
        else if (spacing.px < 8) violations.push(token + ': вертикальный зазор ' + spacing.px + ' px < 8 px')
        else if (base) baseGaps.push(spacing.px)
        continue
      }
    }

    if (kind === 'link' || kind === 'li') {
      if (VERTICAL_MARGIN_UTILITY.test(clean) || VERTICAL_SPACE_UTILITY.test(clean)) {
        violations.push(token + ': вертикальный отступ на элементе списка меняет зазор')
        continue
      }
    }
  }
  if (kind === 'container' && baseGaps.length === 0) {
    violations.push('нет базового (без брейкпоинт-префикса) вертикального зазора >= 8 px')
  }
  return { violations, baseGaps }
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

/** Все объявления инлайнового style элемента: атрибут style, cssText и собственные свойства style. */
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

/** Нарушения инлайнового style: только безвредный allowlist, без переменных и динамических значений. */
function styleViolationsOf(el: FakeEl): string[] {
  const violations: string[] = []
  const tag = '<' + String(el.nodeName).toLowerCase() + '>'
  for (const { property, value } of styleEntriesOf(el)) {
    if (property.startsWith('--')) {
      violations.push(tag + ' style ' + property + ': инлайновая CSS-переменная меняет шкалу отступов')
      continue
    }
    if (hasDynamicValue(value)) {
      violations.push(tag + ' style ' + property + '=' + value + ': значение с var()/calc()/env()/min()/max()/clamp() не проверяется')
      continue
    }
    if (isHarmlessProperty(property)) continue
    violations.push(tag + ' style ' + property + '=' + value + ': может влиять на зазор, перенос, направление или высоту')
  }
  return violations
}

const LISTS = [
  { key: 'topics', label: 'темы', path: '/dict/' },
  { key: 'grammar', label: 'правила грамматики', path: '/grammar/' },
] as const

describe('уровни: список тем и правил грамматики — вертикальный зазор >= 8 px, стража fail closed', () => {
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

      it('список вертикальный: flex и flex-col без вариантных префиксов и без конфликтов направления/переноса', () => {
        const cls = attr(lists[target.key], 'class') ?? ''
        const base = baseUtilities(cls)
        expect(base, 'Levels: список «' + target.label + '» не flex: ' + cls).toContain('flex')
        expect(base, 'Levels: список «' + target.label + '» не flex-col: ' + cls).toContain('flex-col')
        const conflicts = splitClassTokens(cls).filter((token) =>
          DIRECTION_CONFLICT_UTILITY.test(stripImportant(splitVariants(token).utility)),
        )
        expect(conflicts, 'Levels: список «' + target.label + '» содержит конфликт направления/переноса: ' + cls).toEqual([])
      })

      it('классы контейнера: зазор >= 8 px, без CSS-переменных, опасных свойств и произвольных селекторов', () => {
        const cls = attr(lists[target.key], 'class') ?? ''
        const { violations, baseGaps } = inspectClasses(cls, 'container')
        expect(violations, 'Levels: классы списка «' + target.label + '» не проходят fail-closed проверку: ' + cls).toEqual([])
        expect(baseGaps.length, 'Levels: список «' + target.label + '» без базового зазора >= 8 px: ' + cls).toBeGreaterThan(0)
      })

      it('классы элементов списка: без вертикальных margin/space, CSS-переменных и произвольных селекторов', () => {
        const list = lists[target.key]
        const violations: string[] = []
        for (const el of subtreeElements(list)) {
          if (el === list) continue
          const cls = attr(el, 'class') ?? ''
          if (!cls.trim()) continue
          const kind: ClassKind = el.nodeName === 'A' ? 'link' : el.nodeName === 'LI' ? 'li' : 'descendant'
          for (const message of inspectClasses(cls, kind).violations) {
            violations.push(String(el.nodeName).toLowerCase() + ' ' + message)
          }
        }
        expect(violations, 'Levels: элементы списка «' + target.label + '» нарушают правила отступа/переменных/селекторов').toEqual([])
      })

      it('инлайновый style: только безвредный allowlist', () => {
        const list = lists[target.key]
        const violations: string[] = []
        for (const el of subtreeElements(list)) violations.push(...styleViolationsOf(el))
        expect(violations, 'Levels: в списке «' + target.label + '» есть инлайновый style вне безвредного allowlist').toEqual([])
      })
    })
  }
})
