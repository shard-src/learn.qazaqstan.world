// Стража W14-06 (L4 ревью #149): загрузочное состояние футера фильтров словаря.
// Во время загрузки счётчик заменён скелетоном той же высоты 20 px (h-5), что и p после
// данных (min-h-5); панель фильтров между состояниями отличается только счётчиком, поэтому
// её высота не меняется и список не сдвигается после прихода данных. Скелетоны помечены
// aria-hidden, чтобы скринридер не читал декоративные заглушки.
// Стража работает на SSR-разметке (как Dictionary.zoom.test.ts): классы высоты сверяются
// точно, порядок классов не важен (токены-множества), текст ссылок и комментарии не влияют.
import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { DictionaryPage } from './Dictionary'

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
  async: {
    data: null as unknown,
    loading: true,
    error: false,
    retry: () => {},
  },
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  useAsync: () => mocks.async,
  dataClient: { words: async () => [] },
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ path: '/dict', segments: ['dict'] }),
  navigate: vi.fn(),
  Link: ({ to, children, ...props }: { to: string; children?: ReactNode; [key: string]: unknown }) =>
    h('a', { href: '#' + (to.startsWith('/') ? to : '/' + to), ...props }, children),
}))

vi.mock('@/app/store', async () => {
  const { blankState: blank } = await import('@/lib/store')
  return { useStore: () => ({ state: blank() }) }
})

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

function all(root: El): El[] {
  const out: El[] = []
  walk(root, (el) => out.push(el))
  return out
}

const ASCII_WS = /[ \t\n\f\r]+/

function classTokens(el: El): string[] {
  return (el.attrs['class'] ?? '').split(ASCII_WS).filter(Boolean)
}

function sortedTokens(el: El): string[] {
  return classTokens(el).slice().sort()
}

function hasToken(el: El, token: string): boolean {
  return classTokens(el).includes(token)
}

const HEIGHT_RE = /^(?:[a-z0-9-]+:)*(?:min-)?h-/

function heightTokens(el: El): string[] {
  return classTokens(el).filter((token) => HEIGHT_RE.test(token))
}

function isSkeleton(el: El): boolean {
  return el.attrs['data-slot'] === 'skeleton'
}

/** Секция фильтров: ближайший section вокруг поля поиска dict-search. */
function filterSection(root: El): El {
  const input = all(root).find((el) => el.tag === 'input' && el.attrs.id === 'dict-search')
  expect(input, 'не найдено поле поиска dict-search').toBeDefined()
  let node = input?.parent
  while (node && node.tag !== 'section') node = node.parent
  expect(node, 'поле поиска не внутри секции фильтров').toBeDefined()
  return node as El
}

/**
 * Отпечаток поддерева по тегам и множествам классов (порядок классов и текст игнорируются);
 * элемент счётчика заменяется одинаковым маркером, чтобы сравнить панель до и после данных.
 */
function fingerprint(el: El, counter: El | null): string {
  if (el === counter) return '<counter/>'
  const classes = sortedTokens(el).join(' ')
  const inner = el.children.map((child) => fingerprint(child, counter)).join('')
  return '<' + el.tag + ' class="' + classes + '">' + inner + '</' + el.tag + '>'
}

function render(asyncState: typeof mocks.async): El {
  mocks.async = asyncState
  const html = renderToStaticMarkup(h(I18nProvider, { lang: 'ru', children: h(DictionaryPage) }))
  return parseHtml(html)
}

const LOADING = { data: null, loading: true, error: false, retry: () => {} }
const READY = { data: [], loading: false, error: false, retry: () => {} }
const FAILED = { data: null, loading: false, error: true, retry: () => {} }

describe('стража W14-06: счётчик фильтров словаря не меняет высоту панели при загрузке', () => {
  it('во время загрузки счётчик заменён скелетоном высоты h-5 с aria-hidden, скелетоны скрыты', () => {
    const root = render(LOADING)
    const section = filterSection(root)
    const panel = all(section)
    const skeletonsInPanel = panel.filter(isSkeleton)
    expect(skeletonsInPanel.length, 'в панели фильтров ровно один скелетон — счётчик').toBe(1)
    const counterSkeleton = skeletonsInPanel[0] as El
    expect(heightTokens(counterSkeleton), 'скелетон счётчика резервирует высоту h-5 (20 px)').toEqual(['h-5'])
    expect(counterSkeleton.attrs['aria-hidden'], 'скелетон счётчика скрыт от скринридера').toBe('true')
    const numericParagraphs = panel.filter((el) => el.tag === 'p' && hasToken(el, 'num'))
    expect(numericParagraphs, 'во время загрузки p-счётчика нет').toEqual([])

    const skeletons = all(root).filter(isSkeleton)
    expect(skeletons.length).toBeGreaterThanOrEqual(2)
    for (const skeleton of skeletons) {
      expect(skeleton.attrs['aria-hidden'], 'каждый скелетон загрузки скрыт от скринридера').toBe('true')
    }
    const status = all(root).find((el) => el.attrs.role === 'status')
    expect(status, 'область загрузки карточек role=status есть').toBeDefined()
    const cardSkeletons = all(status as El).filter(isSkeleton)
    expect(cardSkeletons.length, 'скелетоны карточек лежат в области загрузки').toBeGreaterThanOrEqual(1)
  })

  it('после данных счётчик — p с резервом min-h-5; панель отличается от загрузки только счётчиком', () => {
    const loadingRoot = render(LOADING)
    const loadingSection = filterSection(loadingRoot)
    const loadingCounter = all(loadingSection).find(isSkeleton) as El

    const readyRoot = render(READY)
    const readySection = filterSection(readyRoot)
    const readyPanel = all(readySection)
    const counterParagraphs = readyPanel.filter((el) => el.tag === 'p' && hasToken(el, 'num'))
    expect(counterParagraphs.length, 'после данных ровно один счётчик-параграф').toBe(1)
    const counter = counterParagraphs[0] as El
    expect(counter.tag).toBe('p')
    expect(sortedTokens(counter), 'счётчик имеет класс num и резерв высоты min-h-5').toEqual(
      expect.arrayContaining(['min-h-5', 'num', 'text-caption', 'text-muted-foreground']),
    )
    expect(heightTokens(counter), 'p-счётчик резервирует ту же высоту min-h-5 (20 px), что h-5 у скелетона').toEqual([
      'min-h-5',
    ])
    expect(readyPanel.filter(isSkeleton), 'после данных скелетонов в панели нет').toEqual([])

    // Родитель счётчика — футер фильтров: та же колонка на mobile и та же строка с sm.
    const loadingFooter = loadingCounter.parent as El
    const readyFooter = counter.parent as El
    expect(loadingFooter.tag).toBe('div')
    expect(readyFooter.tag).toBe('div')
    expect(sortedTokens(loadingFooter), 'футер фильтров сохраняет раскладку между состояниями').toEqual(
      sortedTokens(readyFooter),
    )
    expect(sortedTokens(readyFooter)).toEqual(
      expect.arrayContaining([
        'flex',
        'flex-col',
        'items-start',
        'gap-2',
        'sm:flex-row',
        'sm:flex-wrap',
        'sm:items-center',
        'sm:justify-between',
      ]),
    )
    expect(readyFooter.children.length, 'в футере счётчик и кнопка сброса').toBe(2)
    expect(loadingFooter.children.length).toBe(2)
    expect((loadingFooter.children[1] as El).tag).toBe((readyFooter.children[1] as El).tag)
    expect(sortedTokens(loadingFooter.children[1] as El)).toEqual(sortedTokens(readyFooter.children[1] as El))

    // Вся панель фильтров отличается только узлом счётчика: высота панели не меняется.
    expect(fingerprint(readySection, counter)).toBe(fingerprint(loadingSection, loadingCounter))
  })

  it('в ошибке загрузки панель сохраняет ту же высоту счётчика (p с min-h-5), скелетонов нет', () => {
    const loadingRoot = render(LOADING)
    const loadingSection = filterSection(loadingRoot)
    const loadingCounter = all(loadingSection).find(isSkeleton) as El

    const failedRoot = render(FAILED)
    const failedSection = filterSection(failedRoot)
    const failedPanel = all(failedSection)
    expect(failedPanel.filter(isSkeleton)).toEqual([])
    const counter = failedPanel.find((el) => el.tag === 'p' && hasToken(el, 'num'))
    expect(counter, 'в ошибке p-счётчик остаётся на месте').toBeDefined()
    expect(heightTokens(counter as El)).toEqual(['min-h-5'])
    expect(fingerprint(failedSection, counter as El)).toBe(fingerprint(loadingSection, loadingCounter))
  })
})
