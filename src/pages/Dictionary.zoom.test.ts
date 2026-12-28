import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { DictionaryPage } from './Dictionary'

// Страж ряда фильтров словаря: при 200% текста на 1280 px фиксированные колонки
// (1fr, 11, 15 и 13 rem) не помещались в строку и давали scrollWidth 1417 при 1280.
// На широком экране ряд должен переноситься и сжиматься, а не прокручиваться.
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

const LG_PREFIX = 'lg:'
const BASIS_UTIL = 'basis-'

function render(lang: 'ru' | 'en'): string {
  return renderToStaticMarkup(h(I18nProvider, { lang, children: h(DictionaryPage) }))
}

type Tag = { classes: string[]; attrs: string }

/** Открывающие теги <div> разметки: классы-токены и сырые атрибуты. */
function divTags(html: string): Tag[] {
  return [...html.matchAll(/<div\b([^>]*)>/g)].map((m) => {
    const cls = /\bclass="([^"]*)"/.exec(m[1])
    return { classes: cls ? cls[1].split(/\s+/).filter(Boolean) : [], attrs: m[1] }
  })
}

/** Инлайновый style в теге: перекрывает классы раскладки, поэтому запрещён (fail closed). */
function inlineStyle(attrs: string): string | null {
  const m = /\bstyle="([^"]*)"/.exec(attrs)
  return m ? m[1] : null
}

/** Произвольные CSS-переменные в классах (квадратные скобки с именем через два дефиса) с любыми префиксами и важностью. */
function arbitraryVars(classes: string[]): string[] {
  return classes.filter((c) => /\[--[^\]]*\]/.test(c))
}

/**
 * Произвольные свойства раскладки в классах: flex-wrap, display, height, min-height,
 * margin*, padding* и смежные (gap, overflow, flex, width). White-space сюда не входит:
 * запрет переноса проверяется отдельно, а произвольный white-space замерен как безвредный.
 */
const LAYOUT_PROPERTY =
  /\[(?:flex-wrap|flex-flow|flex|flex-basis|flex-grow|flex-shrink|display|height|max-height|min-height|width|min-width|max-width|margin(?:-[a-z-]+)?|padding(?:-[a-z-]+)?|gap|row-gap|column-gap|overflow(?:-[a-z]+)?)\s*:[^\]]*\]/

/** Произвольные свойства раскладки, обходящие именованные утилиты. */
function arbitraryLayout(classes: string[]): string[] {
  return classes.filter((c) => LAYOUT_PROPERTY.test(c))
}

function rem(n: number): string {
  return Number(n.toFixed(4)) + 'rem'
}

/**
 * Значение flex-basis из токена колонки в rem: шкала Tailwind (шаг 0.25rem)
 * и эквивалентная произвольная запись в квадратных скобках (rem или px при корне 16px).
 * Неизвестная форма — null: стража не принимает неверные значения.
 */
function basisRem(token: string): string | null {
  const prefix = LG_PREFIX + BASIS_UTIL
  if (!token.startsWith(prefix)) return null
  const raw = token.slice(prefix.length)
  if (/^\d+$/.test(raw)) return rem(Number(raw) * 0.25)
  if (raw.length > 2 && raw.startsWith('[') && raw.endsWith(']')) {
    const inner = raw.slice(1, -1).trim()
    const inRem = /^(\d*\.?\d+)rem$/.exec(inner)
    if (inRem) return rem(Number(inRem[1]))
    const inPx = /^(\d*\.?\d+)px$/.exec(inner)
    if (inPx) return rem(Number(inPx[1]) / 16)
  }
  return null
}

describe('словарь: ряд фильтров переносится и сжимается вместо горизонтальной прокрутки', () => {
  const html = render('ru')
  const divs = divTags(html)
  const rows = divs.filter((t) => t.classes.includes('grid') && t.classes.includes('lg:flex') && t.classes.includes('lg:flex-wrap'))
  const columns = divs.filter((t) => t.classes.includes('flex') && t.classes.includes('flex-col') && t.classes.includes('min-w-0'))

  it('на lg ряд фильтров — flex-wrap, а не фиксированная сетка rem-колонок', () => {
    expect(rows, 'нужен один ряд с grid и lg:flex lg:flex-wrap').toHaveLength(1)
    const row = rows[0].classes
    expect(row).toEqual(expect.arrayContaining(['grid', 'grid-cols-2', 'md:grid-cols-2', 'gap-x-3', 'gap-y-2']))
    // Возврат к жёсткой сетке с фиксированными rem-колонками снова даст переполнение на 200%.
    expect(row.filter((c) => /^lg:grid-cols/.test(c))).toEqual([])
    expect(row.filter((c) => /\d+rem/.test(c))).toEqual([])
  })

  it('ряд не отменяет перенос и не прокручивает или прячет переполнение', () => {
    expect(rows, 'нужен один ряд с grid и lg:flex lg:flex-wrap').toHaveLength(1)
    const tag = rows[0]
    const row = tag.classes
    // Важен смысл, а не точное написание токена: запрещает любой запрет переноса
    // (в том числе с маркером важности и произвольным свойством) и любую форму горизонтального переполнения на самом ряду.
    expect(row.filter((c) => c.includes('nowrap')), 'на ряду фильтров не должно быть nowrap').toEqual([])
    expect(
      row.filter((c) => c.includes('overflow-x')),
      'ряд не должен прокручивать или обрезать содержимое по горизонтали',
    ).toEqual([])
    expect(arbitraryVars(row), 'на ряду не должно быть произвольных CSS-переменных').toEqual([])
    expect(arbitraryLayout(row), 'на ряду не должно быть произвольных свойств раскладки').toEqual([])
    expect(inlineStyle(tag.attrs), 'у ряда не должно быть инлайновых стилей').toBeNull()
  })

  it('все четыре колонки фильтров с min-w-0 и lg-базисом; поиск растягивается на свободное место', () => {
    expect(columns, 'поиск, уровень, тема и статус — четыре колонки с min-w-0').toHaveLength(4)
    const basisTokens = columns.map((t) =>
      t.classes.filter((c) => c.startsWith(LG_PREFIX) && c.startsWith(BASIS_UTIL, LG_PREFIX.length)),
    )
    for (const tokens of basisTokens) {
      expect(tokens, 'у каждой колонки ровно один lg-базис').toHaveLength(1)
    }
    expect(basisTokens.map((tokens) => basisRem(tokens[0]))).toEqual(['12rem', '11rem', '15rem', '13rem'])
    expect(columns[0].classes).toContain('lg:grow')
    for (const column of columns) {
      expect(arbitraryVars(column.classes), 'у колонки не должно быть произвольных CSS-переменных').toEqual([])
      expect(arbitraryLayout(column.classes), 'у колонки не должно быть произвольных свойств раскладки').toEqual([])
      expect(inlineStyle(column.attrs), 'у колонки не должно быть инлайновых стилей').toBeNull()
    }
  })

  it('горизонтальной прокрутки внутри блока и nowrap у подписей нет', () => {
    for (const lang of ['ru', 'en'] as const) {
      const markup = render(lang)
      expect(markup).not.toMatch(/overflow-x-(?:auto|scroll)/)
      const labels = [...markup.matchAll(/<label\b[^>]*>/g)].map((m) => m[0])
      expect(labels, lang + ': в фильтрах должны быть подписи полей').toHaveLength(4)
      for (const tag of labels) {
        // Подпись не должна запрещать перенос ни в какой форме: ни утилитой с маркером важности, ни произвольным свойством.
        const cls = (/\bclass="([^"]*)"/.exec(tag)?.[1] ?? '').split(/\s+/).filter(Boolean)
        expect(
          cls.filter((c) => c.includes('nowrap')),
          lang + ': подпись не должна содержать nowrap',
        ).toEqual([])
        expect(arbitraryVars(cls), lang + ': подпись не должна содержать произвольных CSS-переменных').toEqual([])
        expect(arbitraryLayout(cls), lang + ': подпись не должна содержать произвольных свойств раскладки').toEqual([])
        const style = /\bstyle="([^"]*)"/.exec(tag)
        expect(style, lang + ': подпись не должна содержать инлайновых стилей').toBeNull()
      }
    }
  })

  it('английские подписи фильтров в разметке целые', () => {
    const en = render('en')
    expect(en).toContain('>Search the dictionary<')
    expect(en).toContain('>Reset filters<')
    expect(en).toContain('>Status<')
  })
})
