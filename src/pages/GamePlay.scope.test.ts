import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import type { LevelId } from '@/lib/types'
import { GamePlayPage } from './GamePlay'

// Проверка проводки правила уровня в GamePlayPage: рендерим страницу с подменёнными
// роутером, хранилищем и загрузчиком данных, но с настоящими gameScope/categoryIds,
// и смотрим, какие темы реально запрашиваются в dataClient.words.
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
    loaders: [] as ((signal: AbortSignal) => Promise<unknown>)[],
  }
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  dataClient: { words: mocks.words },
  useAsync: (load: (signal: AbortSignal) => Promise<unknown>) => {
    mocks.loaders.push(load)
    return { data: [], loading: false, error: false, retry: () => {} }
  },
}))

vi.mock('@/app/router', () => ({
  useRoute: () => mocks.route,
  navigate: vi.fn(),
  Link: ({ children }: { children?: unknown }) => children,
}))

vi.mock('@/app/store', async () => {
  const { blankState } = await import('@/lib/store')
  return {
    useStore: () => ({ state: blankState({ level: mocks.level }), update: () => {} }),
  }
})

const ALL = ['g', 'f', 'c', 'u', 't', 'e', 'p']
const A1 = ['g', 'f']
const A2 = ['c']
const B1 = ['u', 't']

function routeOf(path: string) {
  return { path, segments: path.split('/').filter(Boolean) }
}

/** Какие id тем запрашивает страница игры для адреса и выбранного уровня пользователя. */
async function requestedCategories(path: string, level: LevelId | null): Promise<string[]> {
  mocks.route = routeOf(path)
  mocks.level = level
  mocks.words.mockClear()
  mocks.loaders.length = 0
  renderToStaticMarkup(h(I18nProvider, { lang: 'ru', children: h(GamePlayPage) }))
  const load = mocks.loaders.at(-1)
  if (!load) throw new Error(path + ': страница игры не запросила слова')
  await load(new AbortController().signal)
  expect(mocks.words, path + ': dataClient.words не вызван').toHaveBeenCalledTimes(1)
  const ids = mocks.words.mock.calls[0]?.[0]
  return Array.isArray(ids) ? [...ids] : []
}

beforeEach(() => {
  mocks.words.mockClear()
})

describe('игры: уровень слов по адресу и выбранному уровню (проводка в GamePlay)', () => {
  it('новичок без выбранного уровня на /games/pairs получает темы A1, а не все уровни', async () => {
    expect(await requestedCategories('/games/pairs', null)).toEqual(A1)
  })

  it('пользователь с выбранным уровнем на /games/pairs получает темы своего уровня', async () => {
    expect(await requestedCategories('/games/pairs', 'b1')).toEqual(B1)
    expect(await requestedCategories('/games/pairs', 'a2')).toEqual(A2)
  })

  it('явный уровень в адресе применяется как есть при любом выбранном уровне', async () => {
    expect(await requestedCategories('/games/pairs/a2', null)).toEqual(A2)
    expect(await requestedCategories('/games/pairs/a2', 'b1')).toEqual(A2)
    expect(await requestedCategories('/games/pairs/b1', null)).toEqual(B1)
    expect(await requestedCategories('/games/pairs/b1', 'a1')).toEqual(B1)
  })

  it('явный all в адресе включает все темы при любом выбранном уровне', async () => {
    expect(await requestedCategories('/games/pairs/all', 'b1')).toEqual(ALL)
    expect(await requestedCategories('/games/pairs/all', null)).toEqual(ALL)
  })

  it('«Сортировка» всегда получает все темы, независимо от выбранного уровня и адреса', async () => {
    expect(await requestedCategories('/games/sort', null)).toEqual(ALL)
    expect(await requestedCategories('/games/sort', 'b1')).toEqual(ALL)
    expect(await requestedCategories('/games/sort/a2', 'b1')).toEqual(ALL)
  })

  it('неизвестный сегмент в адресе — как без уровня', async () => {
    expect(await requestedCategories('/games/pairs/xyz', 'b1')).toEqual(B1)
    expect(await requestedCategories('/games/pairs/xyz', null)).toEqual(A1)
  })
})
