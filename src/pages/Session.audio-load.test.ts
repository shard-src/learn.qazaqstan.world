import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blankState } from '@/lib/store'
import type { Endings, LevelId, Stems } from '@/lib/types'
import type { AppState, CategoryData, Course } from '@/lib/types'

/*
 * Загрузчик занятия проверяется поведенчески: SessionPage рендерится в строку (SSR),
 * useAsync подменяется и отдаёт свой колбэк-загрузчик, dataClient и модуль озвучки — моки.
 * Проверяется, что загрузчик делает: какие запросы и с какими аргументами шлёт,
 * параллельно ли стартуют данные и манифест, что возвращает и как переживает зависший манифест.
 * Привязки к списку импортов, именам локальных переменных и форматированию нет.
 */

const mocks = vi.hoisted(() => ({
  dataClient: {
    explainDictionaries: vi.fn(),
    category: vi.fn(),
    allCategories: vi.fn(),
    categories: vi.fn(),
  },
  waitForAudioManifest: vi.fn(),
  loadAudioManifest: vi.fn(),
  state: {
    segments: [] as string[],
    course: null as unknown as Course,
    appState: null as unknown as AppState,
    loads: [] as Array<(signal: AbortSignal) => Promise<unknown>>,
  },
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.state.course,
  dataClient: mocks.dataClient,
  useAsync: (load: (signal: AbortSignal) => Promise<unknown>) => {
    mocks.state.loads.push(load)
    return { data: null, loading: true, error: false, retry: () => {} }
  },
}))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state.appState, update: () => {} }),
}))

vi.mock('@/app/i18n', () => ({
  useI18n: () => ({ lang: 'ru', t: (key: string) => key, plural: () => '' }),
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ path: '/' + mocks.state.segments.join('/'), segments: mocks.state.segments }),
  navigate: vi.fn(),
  Link: ({ children }: { children?: unknown }) => children ?? null,
}))

vi.mock('@/lib/audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/audio')>()
  return {
    ...actual,
    waitForAudioManifest: (...args: unknown[]) => mocks.waitForAudioManifest(...args),
    loadAudioManifest: (...args: unknown[]) => mocks.loadAudioManifest(...args),
    useAudioManifest: () => ({ manifest: null, settled: true }),
    hasAudioClips: () => false,
  }
})

import { AUDIO_MANIFEST_WAIT_MS } from '@/lib/audio'
import { SessionPage } from './Session'

const DICTS = { endings: { groups: [] } as unknown as Endings, stems: {} as unknown as Stems }
const CATEGORY = { words: [], morph: [], quiz: [] } as unknown as CategoryData
const CATEGORIES = [CATEGORY] as unknown as CategoryData[]
const ALL_CATEGORIES = [{ words: [], morph: [], quiz: [] }] as unknown as CategoryData[]

/** Курс: две темы A1 и две темы A2 — «Тренировка дня» на уровне A1 отбирает только первые две. */
const COURSE_CATEGORY_IDS = ['greetings', 'family', 'city', 'work']

function courseFixture(): Course {
  return {
    version: 1,
    lessonSize: 10,
    lessonsPerCategory: 4,
    categories: COURSE_CATEGORY_IDS.map((id) => ({
      id,
      icon: 'book',
      grammar: id,
      kk: id,
      name: { ru: id, en: id },
      level: 'a1',
    })),
    grammar: [],
  } as unknown as Course
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
}

function resetMocks() {
  mocks.dataClient.explainDictionaries.mockReset().mockResolvedValue(DICTS)
  mocks.dataClient.category.mockReset().mockResolvedValue(CATEGORY)
  mocks.dataClient.categories.mockReset().mockResolvedValue(CATEGORIES)
  mocks.dataClient.allCategories.mockReset().mockResolvedValue(ALL_CATEGORIES)
  mocks.waitForAudioManifest.mockReset().mockResolvedValue(null)
  // Безграничное ожидание манифеста при зависшей сети не резолвится никогда.
  mocks.loadAudioManifest.mockReset().mockImplementation(() => new Promise(() => {}))
}

beforeEach(() => {
  vi.stubGlobal('window', { location: { hash: '' } })
  mocks.state.course = courseFixture()
  mocks.state.segments = []
  mocks.state.loads = []
  resetMocks()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/**
 * Рендерит SessionPage в строку и возвращает колбэк-загрузчик, который она передала в useAsync.
 * Первым useAsync вызывает сам SessionPage; дочерние компоненты (например, GrammarSheet)
 * вызывают его позже — их загрузчики не берём.
 */
function captureLoader(kind: 'lesson' | 'practice', segments: string[], level: LevelId = 'a1') {
  mocks.state.segments = segments
  mocks.state.appState = blankState({ level })
  mocks.state.loads = []
  renderToStaticMarkup(h(SessionPage, { kind }))
  const load = mocks.state.loads[0]
  expect(load, 'SessionPage не передал загрузчик в useAsync').toBeDefined()
  return load as (signal: AbortSignal) => Promise<unknown>
}

describe('загрузчик занятия: запросы данных по spec', () => {
  it('одна тема: category(catId, signal, kinds), результат — словари и content', async () => {
    const load = captureLoader('practice', ['practice', 'cards', 'greetings'])
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledWith(signal)
    expect(mocks.dataClient.category).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.category).toHaveBeenCalledWith('greetings', signal, ['words'])
    expect(mocks.dataClient.categories).not.toHaveBeenCalled()
    expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()

    expect(result).toEqual({ ...DICTS, content: CATEGORY })
    expect(result.content).toBe(CATEGORY)
    expect(result.endings).toBe(DICTS.endings)
    expect(result.stems).toBe(DICTS.stems)
    expect(Object.keys(result).sort()).toEqual(['content', 'endings', 'stems'])
  })

  it('все темы с отбором по уровню (quick на all): categories(topicIds, signal, kinds)', async () => {
    const load = captureLoader('practice', ['practice', 'quick', 'all'], 'a1')
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledWith(signal)
    expect(mocks.dataClient.categories).toHaveBeenCalledTimes(1)
    // Явный список тем уровня A1, а не вызов dataTopicIdsFor: правило отбора проверяется по смыслу.
    expect(mocks.dataClient.categories).toHaveBeenCalledWith(['greetings', 'family'], signal, ['words'])
    expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(result.content).toBe(CATEGORIES)
  })

  it('quick на all, когда уровень покрывает все темы: allCategories(signal, kinds)', async () => {
    const load = captureLoader('practice', ['practice', 'quick', 'all'], 'c1')
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>

    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledWith(signal, ['words'])
    expect(mocks.dataClient.categories).not.toHaveBeenCalled()
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(result.content).toBe(ALL_CATEGORIES)
  })

  it.each([
    ['cards, одна тема', 'practice', ['practice', 'cards', 'greetings'], ['words'], 'category'],
    ['cards, все темы', 'practice', ['practice', 'cards', 'all'], ['words'], 'allCategories'],
    ['quick, одна тема', 'practice', ['practice', 'quick', 'greetings'], ['words'], 'category'],
    ['choice, одна тема', 'practice', ['practice', 'choice', 'greetings'], ['words'], 'category'],
    ['type, одна тема', 'practice', ['practice', 'type', 'greetings'], ['words'], 'category'],
    ['sentence, одна тема', 'practice', ['practice', 'sentence', 'greetings'], ['words'], 'category'],
    ['context, одна тема', 'practice', ['practice', 'context', 'greetings'], ['words'], 'category'],
    ['weak, одна тема', 'practice', ['practice', 'weak', 'greetings'], ['words'], 'category'],
    ['morph, одна тема', 'practice', ['practice', 'morph', 'greetings'], ['morph'], 'category'],
    ['morph, все темы', 'practice', ['practice', 'morph', 'all'], ['morph'], 'allCategories'],
    ['quiz, одна тема', 'practice', ['practice', 'quiz', 'greetings'], ['quiz'], 'category'],
    ['quiz, все темы', 'practice', ['practice', 'quiz', 'all'], ['quiz'], 'allCategories'],
    ['mix, одна тема', 'practice', ['practice', 'mix', 'greetings'], ['words', 'morph', 'quiz'], 'category'],
    ['урок', 'lesson', ['lesson', 'greetings', '1'], ['words', 'morph', 'quiz'], 'category'],
  ] as const)('виды данных по режиму: %s', async (_name, kind, segments, kinds, method) => {
    const load = captureLoader(kind, [...segments], 'a1')
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>
    const expectedKinds = [...kinds]

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledWith(signal)
    if (method === 'category') {
      expect(mocks.dataClient.category).toHaveBeenCalledTimes(1)
      expect(mocks.dataClient.category).toHaveBeenCalledWith('greetings', signal, expectedKinds)
      expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()
      expect(mocks.dataClient.categories).not.toHaveBeenCalled()
      expect(result.content).toBe(CATEGORY)
    } else {
      expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
      expect(mocks.dataClient.allCategories).toHaveBeenCalledWith(signal, expectedKinds)
      expect(mocks.dataClient.category).not.toHaveBeenCalled()
      expect(mocks.dataClient.categories).not.toHaveBeenCalled()
      expect(result.content).toBe(ALL_CATEGORIES)
    }
    expect(result).toEqual({ ...DICTS, content: result.content })
  })
})

describe('загрузчик занятия: границы, параллельность и ограниченное ожидание манифеста', () => {
  it('spec === null: возвращает null и не делает запросов', async () => {
    const load = captureLoader('practice', ['practice', 'unknown-mode', 'greetings'])
    const result = await load(new AbortController().signal)

    expect(result).toBeNull()
    expect(mocks.dataClient.explainDictionaries).not.toHaveBeenCalled()
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(mocks.dataClient.categories).not.toHaveBeenCalled()
    expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()
    expect(mocks.waitForAudioManifest).not.toHaveBeenCalled()
    expect(mocks.loadAudioManifest).not.toHaveBeenCalled()
  })

  it('данные и манифест стартуют параллельно: при висящих словарях манифест уже запрошен', async () => {
    const dicts = deferred<typeof DICTS>()
    const manifest = deferred<unknown>()
    mocks.dataClient.explainDictionaries.mockReturnValue(dicts.promise)
    mocks.waitForAudioManifest.mockReturnValue(manifest.promise)
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    const loading = load(new AbortController().signal)
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.waitForAudioManifest).toHaveBeenCalledTimes(1)

    dicts.resolve(DICTS)
    manifest.resolve(null)
    await expect(loading).resolves.toEqual({ ...DICTS, content: ALL_CATEGORIES })
  })

  it('данные и манифест стартуют параллельно: при висящем манифесте данные уже запрошены', async () => {
    const manifest = deferred<unknown>()
    mocks.waitForAudioManifest.mockReturnValue(manifest.promise)
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    const loading = load(new AbortController().signal)
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(mocks.waitForAudioManifest).toHaveBeenCalledTimes(1)

    manifest.resolve(null)
    await expect(loading).resolves.toEqual({ ...DICTS, content: ALL_CATEGORIES })
  })

  it('висящий манифест: загрузка завершается через ~AUDIO_MANIFEST_WAIT_MS с данными и без манифеста', async () => {
    vi.useFakeTimers()
    // Ограниченное ожидание ведёт себя как waitForAudioManifest: по таймеру AUDIO_MANIFEST_WAIT_MS → null.
    mocks.waitForAudioManifest.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(null), AUDIO_MANIFEST_WAIT_MS)
        }),
    )
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    let settled = false
    const loading = load(new AbortController().signal).then((value) => {
      settled = true
      return value
    })
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.waitForAudioManifest).toHaveBeenCalledTimes(1)
    expect(mocks.loadAudioManifest).not.toHaveBeenCalled()
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(AUDIO_MANIFEST_WAIT_MS - 1)
    await flush()
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    await flush()
    expect(settled).toBe(true)

    const result = (await loading) as Record<string, unknown>
    // Манифест не входит в результат и не блокирует данные: только словари и content.
    expect(result).toEqual({ ...DICTS, content: ALL_CATEGORIES })
    expect(Object.keys(result).sort()).toEqual(['content', 'endings', 'stems'])
  })
})

describe('занятие: «на слух» по манифесту или голосу', () => {
  it('listen — дизъюнкция голоса и наличия клипов; без манифеста заданий «на слух» нет', () => {
    const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')
    const flat = src.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ')
    // Единственная проверка по исходнику: флаг listen вычисляется при рендере и читается
    // в сборке заданий — без браузера и правки продуктового кода это поведение не проверить.
    // Привязки к списку импортов, форматированию и конкретным именам переменных нет.
    expect(flat).toMatch(/listen:\s*!!\s*[A-Za-z_$][\w$]*\s*\|\|\s*[A-Za-z_$][\w$]*/)
  })
})
