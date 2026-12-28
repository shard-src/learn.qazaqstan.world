import { createElement as h } from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { cleanupTestClients, mountClient, type TestClient } from '@/components/ui/test-dom'
import type { Course, LevelsData } from '@/lib/types'
import { LevelsPage } from './Levels'

// Страница уровней монтируется в DOM-шиммер test-dom с данными, где есть и темы, и правила
// грамматики. Страж ищет оба списка по структуре (ближайший общий контейнер ссылок /dict/
// и /grammar/), а не по имени тега, и проверяет вертикальный зазор по нормализованным
// токенам классов: любой токен, способный задать зазор меньше 8 px (включая вариантные
// префиксы, ! и произвольные свойства), валит тест — в том числе рядом с gap-2.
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

function findList(path: string, label: string): FakeEl {
  const links = all(body(), (el) => el.nodeName === 'A' && (attr(el, 'href') ?? '').includes(path))
  expect(links.length, 'Levels: на странице нет ссылок списка «' + label + '» (' + path + ')').toBeGreaterThan(0)
  const container = commonAncestor(links)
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

/** Отделяет вариантные префиксы (sm:, md:, max-md:, dark:, [&>li]: ...) от утилиты. */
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

/** Значение шкалы отступа: gap-1, gap-0.5, gap-px, gap-2.5, gap-[8px], gap-[0.5rem]; null — не разобрано. */
function spacingValuePx(value: string): number | null {
  if (value === 'px') return 1
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value) * SPACING_STEP_PX
  const arbitrary = /^\[(.+)\]$/.exec(value)
  if (arbitrary) return cssLengthPx(arbitrary[1])
  return null
}

interface VerticalSpacing {
  /** Вертикальный зазор в пикселях; null — токен задаёт зазор, но значение не разобрано (fail closed). */
  px: number | null
  /** true — токен без вариантного префикса, действует на всех ширинах. */
  base: boolean
}

/**
 * Токен, задающий вертикальный зазор между соседями списка; null — к вертикальному зазору
 * отношения не имеет. Учитываются gap-y-*, gap-* (кроме gap-x-*), space-y-* и произвольные
 * свойства [row-gap:...] / [gap:...], в любом варианте и с ! в начале или в конце.
 */
function verticalSpacingOf(token: string): VerticalSpacing | null {
  const { variants, utility } = splitVariants(token)
  const base = variants === ''
  const clean = utility.replace(/^!+/, '').replace(/!+$/, '')
  const gapY = /^-?gap-y-(.+)$/.exec(clean)
  if (gapY) return { px: spacingValuePx(gapY[1]), base }
  const gap = /^-?gap-(.+)$/.exec(clean)
  if (gap && !gap[1].startsWith('x-')) return { px: spacingValuePx(gap[1]), base }
  const spaceY = /^-?space-y-(.+)$/.exec(clean)
  if (spaceY) return { px: spacingValuePx(spaceY[1]), base }
  const property = /^\[([a-z-]+):(.+)\]$/i.exec(clean)
  if (property) {
    const name = property[1].toLowerCase()
    if (name === 'row-gap' || name === 'gap') return { px: cssLengthPx(property[2]), base }
  }
  return null
}

/** Нарушения зазора: любой вертикальный токен < 8 px, неразобранный токен или отсутствие базового зазора. */
function gapViolations(className: string): { violations: string[]; baseGaps: number[] } {
  const violations: string[] = []
  const baseGaps: number[] = []
  for (const token of splitClassTokens(className)) {
    const spacing = verticalSpacingOf(token)
    if (!spacing) continue
    if (spacing.px === null) {
      violations.push(token + ': вертикальный зазор не определён (нужно >= 8 px)')
      continue
    }
    if (spacing.px < 8) violations.push(token + ': вертикальный зазор ' + spacing.px + ' px < 8 px')
    if (spacing.base && spacing.px >= 8) baseGaps.push(spacing.px)
  }
  if (baseGaps.length === 0) violations.push('нет базового (без брейкпоинт-префикса) вертикального зазора >= 8 px')
  return { violations, baseGaps }
}

const LISTS = [
  { key: 'topics', label: 'темы', path: '/dict/' },
  { key: 'grammar', label: 'правила грамматики', path: '/grammar/' },
] as const

describe('уровни: зазор между ссылками тем и правил грамматики >= 8 px', () => {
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
        const links = all(list, (el) => el.nodeName === 'A' && (attr(el, 'href') ?? '').includes(target.path))
        expect(links.length, 'Levels: в контейнере списка нет ссылок ' + target.path).toBeGreaterThan(1)
      })

      it('список вертикальный: flex flex-col без вариантных префиксов', () => {
        const cls = attr(lists[target.key], 'class') ?? ''
        const tokens = splitClassTokens(cls)
        expect(tokens, 'Levels: список «' + target.label + '» не flex: ' + cls).toContain('flex')
        expect(tokens, 'Levels: список «' + target.label + '» не flex-col: ' + cls).toContain('flex-col')
      })

      it('вертикальный зазор между ссылками >= 8 px во всех вариантах', () => {
        const cls = attr(lists[target.key], 'class') ?? ''
        const { violations, baseGaps } = gapViolations(cls)
        expect(violations, 'Levels: список «' + target.label + '» может задать зазор < 8 px: ' + cls).toEqual([])
        expect(baseGaps.length, 'Levels: список «' + target.label + '» без базового зазора >= 8 px: ' + cls).toBeGreaterThan(0)
      })
    })
  }
})
