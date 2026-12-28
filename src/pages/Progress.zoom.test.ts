import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { ProgressPage } from './Progress'

// Страж сводки «Прогресса»: при 200% текста на 1280 px правая колонка сводки
// с плитками сжималась до 418 px, четыре плитки получали по 87 px, и значение
// «26 / 20» с nowrap из StatTile вылезало за вьюпорт (scrollWidth 1288 при 1280).
// На md сводка должна переноситься (flex-wrap), колонка плиток — расти от базиса,
// а плитки на lg — переноситься flex-wrap с гибким базисом и без фиксированной сетки.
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

/** Открывающие теги разметки с их классами и сырыми атрибутами. */
function openingTags(html: string): { tag: string; classes: string[]; attrs: string }[] {
  return [...html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/gi)].map((m) => {
    const cls = /\bclass="([^"]*)"/.exec(m[2])
    return { tag: m[1].toLowerCase(), classes: cls ? cls[1].split(/\s+/).filter(Boolean) : [], attrs: m[2] }
  })
}

/** Инлайновый style в открывающем теге (атрибут, способный перекрыть классы раскладки). */
function inlineStyle(tag: { attrs: string }): string | null {
  const m = /\bstyle="([^"]*)"/.exec(tag.attrs)
  return m ? m[1] : null
}

/**
 * Инлайновый style в любом теге сводки (секция, кольцо, ряд, плитки, вложенные подписи и значения):
 * перекрывает классы раскладки, поэтому запрещён (fail closed). Allowlist — только собственное
 * оформление кольца Ring (компонент, не страница): квадрат-обёртка фиксированного размера до 320 px
 * и его svg с width:min(100%, Npx) до 320 px; они не шире секции.
 */
function inlineStyleOffenders(tags: { tag: string; attrs: string }[]): string[] {
  const RING_BOX = /^width:(\d+(?:\.\d+)?)px;height:(\d+(?:\.\d+)?)px$/
  const RING_SVG = /^width:min\(100%, (\d+(?:\.\d+)?)px\);aspect-ratio:1 \/ 1$/
  const MAX_RING_PX = 320
  return tags
    .map((tag) => ({ tag: tag.tag, style: inlineStyle(tag) }))
    .filter((item): item is { tag: string; style: string } => item.style !== null)
    .filter((item) => {
      const style = item.style.trim()
      const box = item.tag === 'div' ? RING_BOX.exec(style) : null
      if (box) return Number(box[1]) > MAX_RING_PX || Number(box[2]) > MAX_RING_PX
      const svg = item.tag === 'svg' ? RING_SVG.exec(style) : null
      if (svg) return Number(svg[1]) > MAX_RING_PX
      return true
    })
    .map((item) => item.tag + ' style="' + item.style + '"')
}

/**
 * Произвольные свойства Tailwind в классах (квадратные скобки со свойством и значением),
 * включая произвольные CSS-переменные и любые варианты с префиксами и важностью. Такие
 * классы задают стили в обход именованных утилит, поэтому в сводке запрещены (fail closed).
 */
function arbitraryProperties(classes: string[]): string[] {
  return classes.filter((c) => /\[[^\]]*:[^\]]*\]/.test(c))
}

/** Разметка секции сводки (внутри неё нет вложенных section). */
function summaryMarkup(html: string): string {
  const start = html.search(/<section\b[^>]*aria-labelledby="progress-summary-title"[^>]*>/)
  if (start < 0) return ''
  const end = html.indexOf('</section>', start)
  return end < 0 ? html.slice(start) : html.slice(start, end)
}

/** Базис flex-элемента в rem: токен шкалы basis-32 → 8rem; произвольная запись той же длины (8rem или 128px) — тоже 8rem. */
function basisRem(cls: string): number | null {
  const m = /^(?:[a-z0-9]+:)?basis-(.+)$/.exec(cls)
  if (!m) return null
  const tail = m[1]
  if (tail.startsWith('[') && tail.endsWith(']')) {
    const u = /^(\d+(?:\.\d+)?)(rem|px)$/.exec(tail.slice(1, -1).trim())
    if (!u) return null
    return u[2] === 'rem' ? Number(u[1]) : Number(u[1]) / 16
  }
  if (!/^\d+(?:\.\d+)?$/.test(tail)) return null
  return Number(tail) / 4
}

/** Токен без маркера важности Tailwind v4: суффикс важности не меняет смысл обязательного класса. */
function unmark(token: string): string {
  return token.endsWith('!') ? token.slice(0, -1) : token
}

/** Обязательные классы без маркера важности: запись с суффиксом важности закрывает требование обычной. */
function classesOf(classes: string[]): string[] {
  return classes.map(unmark)
}

/**
 * Токены горизонтальной прокрутки в любой записи: утилита по оси X со значением auto или scroll
 * и произвольное свойство в квадратных скобках с тем же смыслом.
 */
function scrollXTokens(classes: string[]): string[] {
  return classes.filter((c) => {
    if (/(?:^|:)overflow-x-(?:auto|scroll)/.test(c)) return true
    const bracket = c.includes('[') ? c.slice(c.indexOf('[')) : ''
    return bracket.includes('overflow-x') && /(?:auto|scroll)/.test(bracket)
  })
}

describe('прогресс: сводка и плитки не дают горизонтальной прокрутки при 200% текста', () => {
  const html = render('ru')
  const summary = summaryMarkup(html)
  const tags = openingTags(summary)
  const sections = tags.filter((t) => t.tag === 'section')
  const divs = tags.filter((t) => t.tag === 'div')

  it('секция сводки — flex-wrap на md, без жёсткой сетки с auto-колонкой', () => {
    expect(sections, 'нужна одна секция сводки').toHaveLength(1)
    const s = sections[0].classes
    expect(classesOf(s)).toEqual(
      expect.arrayContaining(['clay', 'clay-raised', 'flex', 'flex-col', 'gap-6', 'p-6', 'md:flex-row', 'md:flex-wrap', 'md:items-center', 'md:p-8']),
    )
    expect(s).not.toContain('grid')
    expect(s.filter((c) => /(^|:)grid-cols-/.test(c))).toEqual([])
    expect(s.filter((c) => /nowrap/.test(c))).toEqual([])
    expect(scrollXTokens(tags.flatMap((t) => t.classes)), 'сводка не должна прокручивать содержимое по горизонтали').toEqual([])
    expect(arbitraryProperties(tags.flatMap((t) => t.classes)), 'в сводке не должно быть произвольных CSS-свойств в классах').toEqual([])
    expect(inlineStyle(sections[0]), 'у секции сводки не должно быть инлайновых стилей').toBeNull()
    expect(inlineStyleOffenders(tags), 'в сводке не должно быть инлайновых стилей (кроме кольца Ring)').toEqual([])
  })

  it('кольцо не шире секции, колонка плиток растёт от базиса и переносится', () => {
    const ring = divs.find((t) => t.classes.includes('items-center') && t.classes.includes('max-w-full'))
    expect(ring, 'блок кольца с max-w-full').toBeTruthy()
    expect(classesOf(ring!.classes)).toEqual(expect.arrayContaining(['flex', 'flex-col', 'items-center', 'gap-2', 'max-w-full']))
    expect(inlineStyle(ring!), 'у блока кольца не должно быть инлайновых стилей').toBeNull()
    expect(arbitraryProperties(ring!.classes), 'у блока кольца не должно быть произвольных CSS-свойств').toEqual([])
    const column = divs.find((t) => t.classes.includes('min-w-0') && t.classes.includes('flex-col') && t.classes.includes('gap-3'))
    expect(column, 'колонка плиток').toBeTruthy()
    expect(classesOf(column!.classes)).toEqual(expect.arrayContaining(['flex', 'min-w-0', 'flex-col', 'gap-3', 'md:grow']))
    expect(inlineStyle(column!), 'у колонки плиток не должно быть инлайновых стилей').toBeNull()
    expect(arbitraryProperties(column!.classes), 'у колонки плиток не должно быть произвольных CSS-свойств').toEqual([])
    expect(column!.classes.filter((c) => /(^|:)flex-1$/.test(c)), 'flex-1 обнулил бы базис колонки').toEqual([])
    const basis = column!.classes.map(basisRem).filter((n): n is number => n !== null)
    expect(basis.length, 'базис колонки плиток (например md:basis-56)').toBeGreaterThan(0)
    expect(basis.every((n) => n >= 10), 'базис колонки не меньше 10rem').toBe(true)
  })

  it('ряд плиток на lg — flex-wrap, а не фиксированная сетка из четырёх колонок', () => {
    const row = divs.find((t) => t.classes.includes('grid') && t.classes.includes('lg:flex'))
    expect(row, 'ряд плиток').toBeTruthy()
    expect(classesOf(row!.classes)).toEqual(expect.arrayContaining(['grid', 'grid-cols-2', 'gap-3', 'lg:flex', 'lg:flex-wrap']))
    expect(row!.classes.filter((c) => /(^|:)grid-cols-/.test(c) && c !== 'grid-cols-2')).toEqual([])
    expect(row!.classes.filter((c) => /nowrap|\d+rem/.test(c))).toEqual([])
    expect(scrollXTokens(row!.classes), 'ряд плиток не должен прокручивать содержимое по горизонтали').toEqual([])
    expect(inlineStyle(row!), 'у ряда плиток не должно быть инлайновых стилей').toBeNull()
    expect(arbitraryProperties(row!.classes), 'у ряда плиток не должно быть произвольных CSS-свойств').toEqual([])
  })

  it('все четыре плитки сводки с min-w-0, гибким базисом и растяжкой по высоте', () => {
    const tiles = divs.filter((t) => t.classes.includes('clay') && t.classes.includes('h-full'))
    expect(tiles, 'четыре плитки сводки').toHaveLength(4)
    for (const tile of tiles) {
      expect(classesOf(tile.classes)).toEqual(expect.arrayContaining(['clay', 'flex', 'h-full', 'min-w-0', 'flex-col', 'lg:h-auto', 'lg:grow']))
      expect(inlineStyle(tile), 'у плитки не должно быть инлайновых стилей').toBeNull()
      expect(arbitraryProperties(tile.classes), 'у плитки не должно быть произвольных CSS-свойств').toEqual([])
      expect(tile.classes.filter((c) => /(^|:)flex-1$/.test(c)), 'flex-1 обнулил бы базис плитки').toEqual([])
      const basis = tile.classes.map(basisRem).filter((n): n is number => n !== null)
      expect(basis.length, 'базис плитки').toBeGreaterThan(0)
      expect(basis.every((n) => n > 0 && n <= 8.5), 'базис не больше 8.5rem: четыре плитки помещаются в строку на 1024').toBe(true)
    }
  })

  it('английские подписи сводки и пустого состояния целые', () => {
    const en = render('en')
    const s = summaryMarkup(en)
    expect(s).toContain('>Accuracy<')
    expect(s).toContain('>Experience<')
    expect(s).toContain('>Day streak<')
    expect(s).toContain('Daily goal: answers today')
    expect(en).toContain('Your progress will appear here')
  })
})
