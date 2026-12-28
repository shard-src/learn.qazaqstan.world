import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import type { LevelId } from '@/lib/types'
import { GamePlayPage } from './GamePlay'

// Значение селекта уровня и поведение выбора уровня в GamePlayPage: рендерим настоящую
// страницу с подменёнными роутером, хранилищем и загрузчиком данных. Примитивы диалога
// и селекта заменены простыми элементами, чтобы разметка селекта уровня и его обработчик
// были видны без DOM и без чтения исходника.
const mocks = vi.hoisted(() => {
  const course = {
    version: 1,
    lessonSize: 25,
    lessonsPerCategory: 4,
    grammar: [],
    categories: [
      { id: 'g', icon: 'G', grammar: 'intro', kk: 'Сәлем', name: { ru: 'Привет', en: 'Hi' }, level: 'a1' },
      { id: 'f', icon: 'F', grammar: 'possessive', kk: 'Отбасы', name: { ru: 'Семья', en: 'Family' }, level: 'a1' },
      { id: 'c', icon: 'C', grammar: 'locative', kk: 'Қала', name: { ru: 'Город', en: 'City' }, level: 'a2' },
      { id: 'u', icon: 'U', grammar: 'dative', kk: 'Еңбек', name: { ru: 'Труд', en: 'Work' }, level: 'b1' },
      { id: 't', icon: 'T', grammar: 'plural', kk: 'Технология', name: { ru: 'Технологии', en: 'Tech' }, level: 'b1' },
      { id: 'e', icon: 'E', grammar: 'tenses', kk: 'Экономика', name: { ru: 'Экономика', en: 'Economy' }, level: 'b2' },
      { id: 'p', icon: 'P', grammar: 'accusative', kk: 'Саясат', name: { ru: 'Политика', en: 'Politics' }, level: 'c1' },
    ],
  }
  return {
    course,
    route: { path: '/games/pairs', segments: ['games', 'pairs'] as string[] },
    level: null as LevelId | null,
    words: vi.fn(async (_ids: readonly string[]) => [] as unknown[]),
    navigate: vi.fn(),
    selects: [] as Array<{ value: string; onValueChange: (value: string) => void; options: string[] }>,
  }
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  dataClient: { words: mocks.words },
  useAsync: () => ({ data: [], loading: false, error: false, retry: () => {} }),
}))

vi.mock('@/app/router', () => ({
  useRoute: () => mocks.route,
  navigate: (...args: unknown[]) => mocks.navigate(...args),
  Link: ({ children }: { children?: unknown }) => children,
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return {
    useStore: () => ({ state: blankState({ level: mocks.level }), update: () => {} }),
  }
})

vi.mock('@/components/ui/dialog', async () => {
  const { createElement: h } = await import('react')
  const box = (children?: ReactNode) => h('div', null, children)
  return {
    Dialog: ({ children }: { children?: ReactNode }) => box(children),
    DialogContent: ({ children }: { children?: ReactNode }) => h('div', { role: 'dialog' }, children),
    DialogHeader: ({ children }: { children?: ReactNode }) => box(children),
    DialogTitle: ({ children }: { children?: ReactNode }) => h('h2', null, children),
    DialogDescription: ({ children }: { children?: ReactNode }) => h('p', null, children),
    DialogFooter: ({ children }: { children?: ReactNode }) => box(children),
    DialogTrigger: ({ children }: { children?: ReactNode }) => box(children),
  }
})

vi.mock('@/components/ui/select', async () => {
  const { createElement: h, isValidElement } = await import('react')
  const valuesOf = (node: unknown, out: string[] = []): string[] => {
    if (Array.isArray(node)) {
      for (const child of node) valuesOf(child, out)
      return out
    }
    if (!isValidElement(node)) return out
    const props = node.props as { value?: unknown; children?: unknown }
    if (typeof props.value === 'string') out.push(props.value)
    if (props.children !== undefined) valuesOf(props.children, out)
    return out
  }
  const SelectItem = ({ value, children }: { value: string; children?: ReactNode }) =>
    h('option', { value }, children)
  const SelectContent = ({ children }: { children?: ReactNode }) => h('span', null, children)
  return {
    Select: ({
      value,
      onValueChange,
      children,
    }: {
      value?: string
      onValueChange?: (value: string) => void
      children?: ReactNode
    }) => {
      const options = valuesOf(children)
      const isLevel = options.includes('all')
      if (isLevel) mocks.selects.push({ value: value ?? '', onValueChange: onValueChange ?? (() => {}), options })
      return h(
        'select',
        {
          'data-select': isLevel ? 'level' : 'rounds',
          value: value ?? '',
          onChange: (event: { target: { value: string } }) => onValueChange?.(event.target.value),
        },
        children,
      )
    },
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent,
    SelectItem,
  }
})

function routeOf(path: string) {
  return { path, segments: path.split('/').filter(Boolean) }
}

/** Рендерит страницу игры и возвращает разметку; селекты и вызовы navigate сбрасываются. */
function renderPage(path: string, level: LevelId | null): string {
  mocks.route = routeOf(path)
  mocks.level = level
  mocks.selects.length = 0
  mocks.navigate.mockClear()
  return renderToStaticMarkup(h(I18nProvider, { lang: 'ru', children: h(GamePlayPage) }))
}

/** Единственный селект уровня (его пункты включают «all»), отрендеренный страницей. */
function levelSelect() {
  const found = mocks.selects.filter((select) => select.options.includes('all'))
  expect(found, 'селект уровня не отрендерен').toHaveLength(1)
  return found[0]!
}

/** Значение выбранного пункта в разметке селекта уровня. */
function selectedLevel(html: string): string {
  const block = /<select\b[^>]*\bdata-select="level"[^>]*>([\s\S]*?)<\/select>/.exec(html)
  expect(block, 'в разметке нет селекта уровня').not.toBeNull()
  const selected = /<option\b[^>]*\bselected\b[^>]*>/.exec(block![1] ?? '')
  expect(selected, 'в селекте уровня нет выбранного пункта').not.toBeNull()
  const value = /\bvalue="([^"]*)"/.exec(selected![0])
  return value ? value[1]! : ''
}

beforeEach(() => {
  mocks.navigate.mockClear()
  mocks.selects.length = 0
})

describe('игры: значение селекта уровня в GamePlayPage', () => {
  it.each([
    ['новичок без уровня на /games/pairs', '/games/pairs', null, 'a1'],
    ['новичок без уровня на /games/pairs/a1', '/games/pairs/a1', null, 'a1'],
    ['явный all в адресе при уровне без выбора', '/games/pairs/all', null, 'all'],
    ['явный all в адресе при выбранном уровне', '/games/pairs/all', 'b1', 'all'],
    ['выбранный уровень b1 на /games/pairs', '/games/pairs', 'b1', 'b1'],
    ['уровень b1 в адресе при уровне без выбора', '/games/pairs/b1', null, 'b1'],
    ['уровень a2 в адресе при выбранном b1', '/games/pairs/a2', 'b1', 'a2'],
    ['уровень b1 в адресе при выбранном a1', '/games/pairs/b1', 'a1', 'b1'],
    ['другая игра: новичок без уровня на /games/speed', '/games/speed', null, 'a1'],
  ] as const)('%s: селект показывает %s', (_name, path, level, expected) => {
    const html = renderPage(path, level)
    expect(levelSelect().value).toBe(expected)
    expect(selectedLevel(html)).toBe(expected)
  })
})

describe('игры: выбор уровня в селекте (requestLevel)', () => {
  it('выбор уже текущего уровня (a1 у новичка) ничего не делает', () => {
    renderPage('/games/pairs', null)
    levelSelect().onValueChange('a1')
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('выбор уже текущего уровня из адреса (a2 при выбранном b1) ничего не делает', () => {
    renderPage('/games/pairs/a2', 'b1')
    levelSelect().onValueChange('a2')
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('выбор уже текущего «all» ничего не делает', () => {
    renderPage('/games/pairs/all', 'b1')
    levelSelect().onValueChange('all')
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('выбор другого уровня переключает игру', () => {
    renderPage('/games/pairs', null)
    levelSelect().onValueChange('b1')
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/games/pairs/b1')
  })

  it('выбор «all» при текущем уровне переключает игру на все уровни', () => {
    renderPage('/games/pairs/b1', null)
    levelSelect().onValueChange('all')
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/games/pairs/all')
  })

  it('выбор уровня, совпадающего с выбранным b1, но не с текущим адресом a2, переключает игру', () => {
    renderPage('/games/pairs/a2', 'b1')
    levelSelect().onValueChange('b1')
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/games/pairs/b1')
  })
})
