import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { DictionaryPage } from './Dictionary'

// Страж ряда фильтров словаря: при 200% текста на 1280 px фиксированные rem-колонки
// (1fr 11rem 15rem 13rem) не помещались в строку и давали scrollWidth 1417 при 1280.
// На lg ряд должен переноситься (flex-wrap) и сжиматься (min-w-0), а не прокручиваться.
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

/** Открывающие теги <div> разметки с их классами-токенами. */
function divClasses(html: string): string[][] {
  return [...html.matchAll(/<div\b[^>]*>/g)].map((m) => {
    const cls = m[0].match(/\bclass="([^"]*)"/)
    return cls ? cls[1].split(/\s+/).filter(Boolean) : []
  })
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
  const divs = divClasses(html)
  const rows = divs.filter((t) => t.includes('grid') && t.includes('lg:flex') && t.includes('lg:flex-wrap'))
  const columns = divs.filter((t) => t.includes('flex') && t.includes('flex-col') && t.includes('min-w-0'))

  it('на lg ряд фильтров — flex-wrap, а не фиксированная сетка rem-колонок', () => {
    expect(rows, 'нужен один ряд с grid и lg:flex lg:flex-wrap').toHaveLength(1)
    const row = rows[0]
    expect(row).toEqual(expect.arrayContaining(['grid', 'grid-cols-2', 'md:grid-cols-2', 'gap-x-3', 'gap-y-2']))
    // Возврат к жёсткой сетке с фиксированными rem-колонками снова даст переполнение на 200%.
    expect(row.filter((c) => /^lg:grid-cols/.test(c))).toEqual([])
    expect(row.filter((c) => /\d+rem/.test(c))).toEqual([])
  })

  it('ряд не отменяет перенос и не прокручивает или прячет переполнение', () => {
    expect(rows, 'нужен один ряд с grid и lg:flex lg:flex-wrap').toHaveLength(1)
    const row = rows[0]
    // Важен смысл, а не точное написание токена: запрещает любое nowrap (flex-nowrap, lg:flex-nowrap,
    // important-суффикс, произвольное свойство) и любую форму overflow-x на самом ряду.
    expect(row.filter((c) => c.includes('nowrap')), 'на ряду фильтров не должно быть nowrap').toEqual([])
    expect(
      row.filter((c) => c.includes('overflow-x')),
      'ряд не должен прокручивать или обрезать содержимое по горизонтали',
    ).toEqual([])
  })

  it('все четыре колонки фильтров с min-w-0 и lg-базисом; поиск растягивается на свободное место', () => {
    expect(columns, 'поиск, уровень, тема и статус — четыре колонки с min-w-0').toHaveLength(4)
    const basisTokens = columns.map((t) => t.filter((c) => c.startsWith(LG_PREFIX) && c.startsWith(BASIS_UTIL, LG_PREFIX.length)))
    for (const tokens of basisTokens) {
      expect(tokens, 'у каждой колонки ровно один lg-базис').toHaveLength(1)
    }
    expect(basisTokens.map((tokens) => basisRem(tokens[0]))).toEqual(['12rem', '11rem', '15rem', '13rem'])
    expect(columns[0]).toContain('lg:grow')
  })

  it('горизонтальной прокрутки внутри блока и nowrap у подписей нет', () => {
    for (const lang of ['ru', 'en'] as const) {
      const markup = render(lang)
      expect(markup).not.toMatch(/overflow-x-(?:auto|scroll)/)
      const labels = [...markup.matchAll(/<label\b[^>]*>/g)].map((m) => m[0])
      expect(labels, lang + ': в фильтрах должны быть подписи полей').toHaveLength(4)
      for (const tag of labels) {
        // Подпись не должна запрещать перенос ни в какой форме: whitespace-nowrap, важный суффикс, произвольное свойство.
        const cls = /\bclass="([^"]*)"/.exec(tag)?.[1] ?? ''
        expect(
          cls.split(/\s+/).filter(Boolean).filter((c) => c.includes('nowrap')),
          lang + ': подпись не должна содержать nowrap',
        ).toEqual([])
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
