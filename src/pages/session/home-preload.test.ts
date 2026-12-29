import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataKind } from '@/lib/data'
import type { Course, LevelId } from '@/lib/types'
import { stripComments } from './source-scan'

// Предзагрузка занятия с главной: настоящий dataClient с подменённым fetch (умеет держать
// запрос в полёте и сообщать об отмене), SessionPrefetch монтируется через минимальный
// прогон хуков useEffect/useMemo — как в prefetch.test.ts.
const h = vi.hoisted(() => ({
  calls: [] as string[],
  aborted: [] as string[],
  autoResolve: true,
  pending: [] as Array<{ path: string; resolve: () => void }>,
  segments: ['practice', 'quick', 'all'] as string[],
  level: 'a1' as LevelId | null,
  respond: (path: string): unknown => {
    throw new Error('нет ответа для ' + path)
  },
  resetClient: () => {},
  resolvePending: () => {},
}))

vi.mock('@/pages/Session', () => ({ SessionPage: () => null }))

const CATS = [
  { id: 'greetings', grammar: 'intro', level: 'a1' },
  { id: 'family', grammar: 'possessive', level: 'a1' },
  { id: 'city', grammar: 'locative', level: 'a2' },
] as const

const COURSE = {
  version: 1,
  lessonSize: 10,
  lessonsPerCategory: 4,
  categories: CATS.map((c) => ({ ...c, icon: 'book', kk: c.id, name: { ru: c.id, en: c.id } })),
  grammar: [],
} as unknown as Course

vi.mock('@/app/data', async () => {
  const { createDataClient } = await import('@/lib/data')
  const base = 'data/'
  const json = (payload: unknown) => ({ ok: true, status: 200, json: async () => payload }) as unknown as Response
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const path = raw.startsWith(base) ? raw.slice(base.length) : raw
    h.calls.push(path)
    if (h.autoResolve) return json(h.respond(path))
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal
      const fail = () => {
        h.aborted.push(path)
        reject(new Error('запрос прерван: ' + path))
      }
      if (signal?.aborted) {
        fail()
        return
      }
      signal?.addEventListener('abort', fail, { once: true })
      h.pending.push({ path, resolve: () => resolve(json(h.respond(path))) })
    })
  }
  const make = () => createDataClient({ base, fetch: fetchStub as unknown as typeof fetch, timeoutMs: 0 })
  let client = make()
  h.resetClient = () => {
    h.calls.length = 0
    h.aborted.length = 0
    h.pending.length = 0
    client = make()
  }
  h.resolvePending = () => {
    const list = h.pending.splice(0)
    for (const item of list) item.resolve()
  }
  return {
    dataClient: {
      course: (signal?: AbortSignal) => client.course(signal),
      explainDictionaries: (signal?: AbortSignal) => client.explainDictionaries(signal),
      category: (id: string, signal?: AbortSignal, kinds?: readonly DataKind[]) => client.category(id, signal, kinds),
      allCategories: (signal?: AbortSignal, kinds?: readonly DataKind[]) => client.allCategories(signal, kinds),
      categories: (ids: readonly string[], signal?: AbortSignal, kinds?: readonly DataKind[]) =>
        client.categories(ids, signal, kinds),
    },
    useCourse: () => COURSE,
  }
})

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: { level: h.level }, update: () => {} }),
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ path: '/' + h.segments.join('/'), segments: h.segments }),
}))

type Deps = readonly unknown[] | undefined

interface Slot {
  kind: 'effect' | 'memo'
  deps?: Deps
  value?: unknown
  cleanup?: (() => void) | void
}

interface HookCtx {
  slots: Slot[]
  index: number
  effects: Array<() => void>
}

let activeCtx: HookCtx | null = null

function sameDeps(a: Deps, b: Deps): boolean {
  if (a === undefined || b === undefined) return false
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) if (!Object.is(a[i], b[i])) return false
  return true
}

function fakeUseMemo<T>(factory: () => T, deps?: readonly unknown[]): T {
  const ctx = activeCtx!
  const at = ctx.index++
  const existing = ctx.slots[at]
  if (existing && existing.kind === 'memo' && sameDeps(existing.deps, deps)) return existing.value as T
  const value = factory()
  ctx.slots[at] = { kind: 'memo', value, deps }
  return value
}

function fakeUseEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void {
  const ctx = activeCtx!
  const at = ctx.index++
  const existing = ctx.slots[at]
  if (existing && existing.kind === 'effect' && sameDeps(existing.deps, deps)) return
  const slot: Slot = { kind: 'effect', deps }
  ctx.slots[at] = slot
  ctx.effects.push(() => {
    if (typeof slot.cleanup === 'function') slot.cleanup()
    slot.cleanup = effect()
  })
}

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual, useMemo: fakeUseMemo, useEffect: fakeUseEffect }
})

import { dataClient } from '@/app/data'
import { SOUND_KEY } from '@/lib/prefs'
import {
  canStartHomePreload,
  homePrimaryPath,
  homePreloadTarget,
  pathPreloadTarget,
  scheduleAudioManifestPrefetch,
  scheduleHomePreload,
  type HomePreloadState,
  type HomePreloadTarget,
} from './home-preload'
import { sessionPreloadKey } from './preload'
import { SessionPrefetch } from './SessionPrefetch'
import { specFromRoute } from './spec'

const LESSON_EXPECTED = [
  'endings.json',
  'quiz/intro.json',
  'morph/intro.json',
  'stems.json',
  'words/greetings.json',
].sort()
// «Все темы» (Тренировка дня, повтор): в простое греется только тема следующего урока —
// один файл слов (words/greetings.json), а не все темы уровня (words/family.json и т. д., S-4).
const QUICK_PRELOAD_EXPECTED = LESSON_EXPECTED

function routeSpec(kind: 'lesson' | 'practice', segments: string[], query = '') {
  const spec = specFromRoute(kind, segments, COURSE, query)
  if (!spec) throw new Error('маршрут не разобран: ' + segments.join('/'))
  return spec
}

function answerFor(path: string): unknown {
  if (path === 'course.json') return COURSE
  if (path === 'endings.json') return { groups: [] }
  if (path === 'stems.json') return {}
  if (path.startsWith('words/')) return { id: path.slice('words/'.length, -'.json'.length), words: [] }
  if (path.startsWith('morph/')) return { id: path.slice('morph/'.length, -'.json'.length), items: [] }
  if (path.startsWith('quiz/')) return { id: path.slice('quiz/'.length, -'.json'.length), items: [] }
  throw new Error('лишний запрос данных: ' + path)
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
}

function mountPrefetch(kind: 'lesson' | 'practice') {
  const ctx: HookCtx = { slots: [], index: 0, effects: [] }
  activeCtx = ctx
  ctx.index = 0
  SessionPrefetch({ kind })
  const effects = ctx.effects.splice(0)
  for (const run of effects) run()
  return {
    unmount() {
      for (const slot of ctx.slots) {
        if (slot && slot.kind === 'effect' && typeof slot.cleanup === 'function') slot.cleanup()
      }
      activeCtx = null
    },
  }
}

function makeDoc(overrides: { visibilityState?: string; readyState?: string } = {}) {
  const listeners = new Map<string, Set<() => void>>()
  const doc = {
    visibilityState: overrides.visibilityState ?? 'visible',
    readyState: overrides.readyState ?? 'complete',
    addEventListener: vi.fn((type: string, fn: () => void) => {
      const set = listeners.get(type) ?? new Set<() => void>()
      set.add(fn)
      listeners.set(type, set)
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      listeners.get(type)?.delete(fn)
    }),
    fire(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn()
    },
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0
    },
  }
  return doc
}

function makeWin(extra: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<() => void>>()
  const win = {
    location: { hash: '#/practice/quick/all' },
    addEventListener: vi.fn((type: string, fn: () => void) => {
      const set = listeners.get(type) ?? new Set<() => void>()
      set.add(fn)
      listeners.set(type, set)
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      listeners.get(type)?.delete(fn)
    }),
    fire(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn()
    },
    ...extra,
  }
  return win
}

function makeIdle() {
  const queue: Array<{ run: () => void; cancelled: boolean }> = []
  const idle = vi.fn((run: () => void) => {
    const item = { run, cancelled: false }
    queue.push(item)
    return () => {
      item.cancelled = true
    }
  })
  return {
    idle,
    queue,
    runAll() {
      const items = queue.splice(0)
      for (const item of items) if (!item.cancelled) item.run()
    },
    pendingCount() {
      return queue.filter((item) => !item.cancelled).length
    },
  }
}

function setupEnv(opts: { doc?: { visibilityState?: string; readyState?: string }; nav?: unknown } = {}) {
  const doc = makeDoc(opts.doc)
  const win = makeWin()
  const idle = makeIdle()
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', win)
  vi.stubGlobal('navigator', opts.nav ?? { onLine: true })
  return { doc, win, idle }
}

const QUICK_STATE: HomePreloadState = {
  draftsReady: true,
  onboardingOpen: false,
  primaryAction: 'quick',
  continueTo: null,
  level: 'a1',
}

function quickTarget(level: LevelId | null = 'a1'): HomePreloadTarget {
  const target = homePreloadTarget(COURSE, { ...QUICK_STATE, level })
  expect(target).not.toBeNull()
  return target as HomePreloadTarget
}

beforeEach(async () => {
  h.autoResolve = true
  h.respond = answerFor
  h.segments = ['practice', 'quick', 'all']
  h.level = 'a1'
  h.resetClient()
  vi.stubGlobal('window', { location: { hash: '#/practice/quick/all' } })
  // course.json уже загружен приложением до рендера главной.
  await dataClient.course()
  h.calls.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  activeCtx = null
})

describe('главная: состояние → цель предзагрузки', () => {
  it('«Тренировка дня» (угрожаемый день и возврат) ведёт в /practice/quick/all', () => {
    for (const primaryAction of ['quick', 'restart'] as const) {
      const target = homePreloadTarget(COURSE, { ...QUICK_STATE, primaryAction })
      expect(target).not.toBeNull()
      expect(target!.path).toBe('/practice/quick/all')
      expect(target!.spec).toEqual(specFromRoute('practice', ['practice', 'quick', 'all'], COURSE, ''))
      expect(target!.key).toBe(sessionPreloadKey(target!.spec, 'a1'))
      expect(target!.key).toBe(
        sessionPreloadKey(routeSpec('practice', ['practice', 'quick', 'all']), 'a1'),
      )
      // S-4: в простое грузится только тема следующего урока (1 файл слов), а не все темы уровня.
      expect(target!.dataSpec).toEqual(specFromRoute('lesson', ['lesson', 'greetings', '1'], COURSE, ''))
      expect(target!.dataLevel).toBe('a1')
    }
  })

  it('S-4: тема фоновой загрузки для «все темы» — следующий урок из continueTo, иначе первая тема курса', () => {
    // Следующий урок из continueTo (например, family): грузим именно его тему, не все темы уровня.
    const nextFamily = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      primaryAction: 'quick',
      continueTo: '/lesson/family/1',
    })
    expect(nextFamily).not.toBeNull()
    expect(nextFamily!.path).toBe('/practice/quick/all')
    expect(nextFamily!.spec.catId).toBe('all')
    expect(nextFamily!.dataSpec).toEqual(specFromRoute('lesson', ['lesson', 'family', '1'], COURSE, ''))
    expect(nextFamily!.dataSpec!.catId).toBe('family')

    // Нет continueTo — первая тема курса (первый урок A1), тоже один файл слов.
    const fallback = homePreloadTarget(COURSE, { ...QUICK_STATE, continueTo: null })
    expect(fallback).not.toBeNull()
    expect(fallback!.spec.catId).toBe('all')
    expect(fallback!.dataSpec).toEqual(specFromRoute('lesson', ['lesson', 'greetings', '1'], COURSE, ''))

    // Цель с одной темой (урок) не ограничивается: dataSpec не нужен, spec совпадает с маршрутом.
    const lesson = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      primaryAction: 'lesson',
      continueTo: '/lesson/greetings/2',
    })
    expect(lesson).not.toBeNull()
    expect(lesson!.dataSpec).toBeUndefined()
    expect(lesson!.spec.catId).toBe('greetings')
  })

  it('продолжение черновика урока ведёт в тот же урок через specFromRoute', () => {
    const target = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      primaryAction: 'lesson',
      continueTo: '/lesson/greetings/2',
    })
    expect(target).not.toBeNull()
    expect(target!.path).toBe('/lesson/greetings/2')
    expect(target!.spec).toEqual(specFromRoute('lesson', ['lesson', 'greetings', '2'], COURSE, ''))
    expect(target!.key).toBe(
      sessionPreloadKey(routeSpec('lesson', ['lesson', 'greetings', '2']), 'a1'),
    )
  })

  it('продолжение черновика практики ведёт в занятие практики с темой', () => {
    const target = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      primaryAction: 'lesson',
      continueTo: '/practice/choice/family',
    })
    expect(target).not.toBeNull()
    expect(target!.spec).toEqual(specFromRoute('practice', ['practice', 'choice', 'family'], COURSE, ''))
    expect(target!.key).toBe(
      sessionPreloadKey(routeSpec('practice', ['practice', 'choice', 'family']), 'a1'),
    )
  })

  it('«Повторить» с ?due=1 даёт spec с due и отдельный ключ', () => {
    const due = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      primaryAction: 'lesson',
      continueTo: '/practice/cards/all?due=1',
    })
    expect(due).not.toBeNull()
    expect(due!.spec).toEqual(specFromRoute('practice', ['practice', 'cards', 'all'], COURSE, 'due=1'))
    expect(due!.spec.due).toBe(true)
    expect(due!.key).toBe(
      sessionPreloadKey(routeSpec('practice', ['practice', 'cards', 'all'], 'due=1'), 'a1'),
    )
    const plain = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      primaryAction: 'lesson',
      continueTo: '/practice/cards/all',
    })
    expect(plain).not.toBeNull()
    expect(plain!.spec.due).toBeUndefined()
    expect(plain!.key).not.toBe(due!.key)
  })

  it('цель не занятие (список режимов /practice) — ничего не предзагружаем', () => {
    const state: HomePreloadState = { ...QUICK_STATE, primaryAction: 'allDone', continueTo: null }
    expect(homePrimaryPath(state, COURSE)).toBe('/practice')
    expect(homePreloadTarget(COURSE, state)).toBeNull()
    // /practice/<режим> без темы — тоже список, а не маршрут занятия (как в App.tsx).
    expect(pathPreloadTarget(COURSE, '/practice/quick', 'a1')).toBeNull()
  })

  it('онбординг ведёт в первый урок A1 и для нового ученика берёт уровень a1, под которым откроется занятие', () => {
    const target = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      onboardingOpen: true,
      primaryAction: 'allDone',
      level: null,
    })
    expect(target).not.toBeNull()
    expect(target!.path).toBe('/lesson/greetings/1')
    expect(target!.spec).toEqual(specFromRoute('lesson', ['lesson', 'greetings', '1'], COURSE, ''))
    expect(target!.level).toBe('a1')
    expect(target!.key).toBe(
      sessionPreloadKey(routeSpec('lesson', ['lesson', 'greetings', '1']), 'a1'),
    )
  })

  it('пока черновики не прочитаны (draftsReady === false), цель неизвестна — ничего', () => {
    for (const state of [
      { ...QUICK_STATE, draftsReady: false },
      { ...QUICK_STATE, draftsReady: false, primaryAction: 'lesson' as const, continueTo: '/lesson/greetings/1' },
      { ...QUICK_STATE, draftsReady: false, onboardingOpen: true },
    ]) {
      expect(homePrimaryPath(state, COURSE)).toBeNull()
      expect(homePreloadTarget(COURSE, state)).toBeNull()
    }
  })
})

describe('главная: когда предзагрузка не запускается', () => {
  it('офлайн — ни ожидания, ни запросов', async () => {
    const { idle } = setupEnv({ nav: { onLine: false } })
    const chunkLoads = vi.fn()
    const cancel = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
    await flush()
    expect(canStartHomePreload()).toBe(false)
    expect(idle.idle).not.toHaveBeenCalled()
    expect(chunkLoads).not.toHaveBeenCalled()
    expect(h.calls).toEqual([])
    cancel()
  })

  it('saveData — ни ожидания, ни запросов', async () => {
    const { idle } = setupEnv({ nav: { onLine: true, connection: { saveData: true } } })
    const chunkLoads = vi.fn()
    const cancel = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
    await flush()
    expect(canStartHomePreload()).toBe(false)
    expect(idle.idle).not.toHaveBeenCalled()
    expect(chunkLoads).not.toHaveBeenCalled()
    expect(h.calls).toEqual([])
    cancel()
  })

  it('2G (slow-2g и 2g) — ни ожидания, ни запросов', async () => {
    for (const effectiveType of ['slow-2g', '2g']) {
      h.resetClient()
      const { idle } = setupEnv({ nav: { onLine: true, connection: { effectiveType } } })
      const chunkLoads = vi.fn()
      const cancel = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
      await flush()
      expect(canStartHomePreload(), effectiveType).toBe(false)
      expect(idle.idle, effectiveType).not.toHaveBeenCalled()
      expect(chunkLoads, effectiveType).not.toHaveBeenCalled()
      expect(h.calls, effectiveType).toEqual([])
      cancel()
    }
  })

  it('3G и 4G — предзагрузка стартует как раньше', async () => {
    for (const effectiveType of ['3g', '4g']) {
      h.resetClient()
      // course.json уже загружен приложением до старта занятия (как в beforeEach).
      await dataClient.course()
      h.calls.length = 0
      const { idle } = setupEnv({ nav: { onLine: true, connection: { effectiveType } } })
      expect(canStartHomePreload(), effectiveType).toBe(true)
      const chunkLoads = vi.fn(() => import('@/pages/Session'))
      const cancel = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
      await flush()
      idle.runAll()
      await flush()
      expect([...h.calls].sort(), effectiveType).toEqual(QUICK_PRELOAD_EXPECTED)
      expect(chunkLoads, effectiveType).toHaveBeenCalledTimes(1)
      cancel()
      await flush()
    }
  })

  it('без navigator.connection — стартует как раньше', async () => {
    expect(canStartHomePreload({ onLine: true } as Navigator)).toBe(true)
    expect(canStartHomePreload({} as Navigator)).toBe(true)
  })

  it('скрытая вкладка — ждём visibilitychange, потом idle и запросы', async () => {
    const { doc, idle } = setupEnv({ doc: { visibilityState: 'hidden' } })
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const cancel = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
    await flush()
    expect(idle.idle).not.toHaveBeenCalled()
    expect(chunkLoads).not.toHaveBeenCalled()
    expect(h.calls).toEqual([])

    doc.visibilityState = 'visible'
    doc.fire('visibilitychange')
    expect(idle.idle).toHaveBeenCalledTimes(1)
    expect(h.calls).toEqual([])

    idle.runAll()
    await flush()
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    expect(chunkLoads).toHaveBeenCalledTimes(1)
    cancel()
    await flush()
  })

  it('пока страница не догрузилась (readyState !== complete) — ждём load, затем idle', async () => {
    const { win, idle } = setupEnv({ doc: { readyState: 'loading' } })
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const cancel = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
    await flush()
    expect(idle.idle).not.toHaveBeenCalled()
    expect(h.calls).toEqual([])

    win.fire('load')
    expect(idle.idle).toHaveBeenCalledTimes(1)
    idle.runAll()
    await flush()
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    cancel()
    await flush()
  })

  it('по умолчанию планирует через requestIdleCallback с таймаутом', async () => {
    const requestIdleCallback = vi.fn((cb: () => void, _opts?: { timeout: number }) => {
      cb()
      return 7
    })
    const cancelIdleCallback = vi.fn()
    const doc = makeDoc()
    const win = makeWin({ requestIdleCallback, cancelIdleCallback })
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', win)
    vi.stubGlobal('navigator', { onLine: true })
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const cancel = scheduleHomePreload(COURSE, quickTarget(), { loadChunk: chunkLoads })
    await flush()
    expect(requestIdleCallback).toHaveBeenCalledTimes(1)
    expect(requestIdleCallback.mock.calls[0][1]).toEqual({ timeout: 1500 })
    expect(chunkLoads).toHaveBeenCalledTimes(1)
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    cancel()
    await flush()
  })

  it('без requestIdleCallback — запасной setTimeout', async () => {
    const doc = makeDoc()
    const win = makeWin()
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', win)
    vi.stubGlobal('navigator', { onLine: true })
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const cancel = scheduleHomePreload(COURSE, quickTarget(), { loadChunk: chunkLoads })
    await flush()
    expect(chunkLoads).not.toHaveBeenCalled()
    expect(h.calls).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 260))
    await flush()
    expect(chunkLoads).toHaveBeenCalledTimes(1)
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    cancel()
    await flush()
  })
})

describe('главная: клик по главной кнопке не дублирует запросы', () => {
  it('«Тренировка дня» (S-4): предзагруженная тема не дублируется, остальные темы догружаются по требованию один раз', async () => {
    const { idle } = setupEnv()
    h.autoResolve = false
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const target = quickTarget()
    const cancel = scheduleHomePreload(COURSE, target, { idle: idle.idle, loadChunk: chunkLoads })
    await flush()
    expect(h.calls).toEqual([])

    idle.runAll()
    await flush()
    expect(chunkLoads).toHaveBeenCalledTimes(1)
    // В простое загружена только тема следующего урока, а не все темы уровня.
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    expect(h.calls).not.toContain('words/family.json')

    // Клик по главной кнопке: маршрут /practice/quick/all. Общие с предзагрузкой файлы
    // (words/greetings, stems, endings) переиспользуются, остальные темы догружаются по требованию.
    h.segments = ['practice', 'quick', 'all']
    h.level = target.level ?? null
    const prefetch = mountPrefetch('practice')
    await flush()
    const afterClick = [...LESSON_EXPECTED, 'words/family.json'].sort()
    expect([...h.calls].sort()).toEqual(afterClick)
    expect(h.calls.filter((p) => p === 'words/greetings.json')).toHaveLength(1)

    // Главная размонтировалась после клика: общие с SessionPrefetch запросы не рвутся,
    // ненужные практике morph/quiz отменяются.
    cancel()
    await flush()
    expect(h.aborted).not.toContain('words/greetings.json')
    expect([...new Set(h.aborted)].sort()).toEqual(['morph/intro.json', 'quiz/intro.json'])

    h.resolvePending()
    await flush()
    expect([...h.calls].sort()).toEqual(afterClick)
    expect(new Set(h.calls).size).toBe(h.calls.length)
    prefetch.unmount()
    await flush()
  })

  it('продолжение черновика урока: ключ совпадает, каждый файл данных запрошен один раз', async () => {
    const { idle } = setupEnv()
    h.autoResolve = false
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const target = homePreloadTarget(COURSE, {
      ...QUICK_STATE,
      primaryAction: 'lesson',
      continueTo: '/lesson/greetings/1',
    }) as HomePreloadTarget
    expect(target.key).toBe(
      sessionPreloadKey(routeSpec('lesson', ['lesson', 'greetings', '1']), 'a1'),
    )
    const cancel = scheduleHomePreload(COURSE, target, { idle: idle.idle, loadChunk: chunkLoads })
    idle.runAll()
    await flush()
    expect([...h.calls].sort()).toEqual(LESSON_EXPECTED)
    expect(chunkLoads).toHaveBeenCalledTimes(1)

    vi.stubGlobal('window', { location: { hash: '#/lesson/greetings/1' } })
    h.segments = ['lesson', 'greetings', '1']
    h.level = 'a1'
    const prefetch = mountPrefetch('lesson')
    await flush()
    expect([...h.calls].sort()).toEqual(LESSON_EXPECTED)
    expect(h.calls.length).toBe(LESSON_EXPECTED.length)
    cancel()
    await flush()
    expect(h.aborted).toEqual([])
    h.resolvePending()
    await flush()
    prefetch.unmount()
    await flush()
  })
})

describe('главная: уход с главной не в предзагруженное занятие', () => {
  it('отменяет запросы, не даёт unhandled rejection и не оставляет зависших записей в dataClient', async () => {
    const { idle } = setupEnv()
    h.autoResolve = false
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const chunkLoads = vi.fn(() => import('@/pages/Session'))
      const cancel = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
      idle.runAll()
      await flush()
      expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
      expect(h.calls.length).toBe(QUICK_PRELOAD_EXPECTED.length)

      cancel()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect([...new Set(h.aborted)].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
      expect(unhandled).toEqual([])
      expect(h.calls.length).toBe(QUICK_PRELOAD_EXPECTED.length)

      // Отменённые записи ушли из кэша: повторный вход снова идёт в сеть.
      h.calls.length = 0
      h.aborted.length = 0
      h.autoResolve = true
      const again = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
      idle.runAll()
      await flush()
      expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
      again()
      await flush()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('сбой загрузки чанка Session не даёт unhandled rejection', async () => {
    const { idle } = setupEnv()
    h.autoResolve = false
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const cancel = scheduleHomePreload(COURSE, quickTarget(), {
        idle: idle.idle,
        loadChunk: () => Promise.reject(new Error('чанк не загрузился')),
      })
      idle.runAll()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(unhandled).toEqual([])
      cancel()
      await flush()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})

describe('главная: ранняя загрузка манифеста озвучки', () => {
  it('звук включён: после готовности главной и idle манифест запрашивается ровно один раз', async () => {
    const { idle } = setupEnv()
    const loadManifest = vi.fn(() => Promise.resolve(null))
    const cancel = scheduleAudioManifestPrefetch({ idle: idle.idle, loadManifest, enabled: () => true })
    await flush()
    expect(idle.idle).toHaveBeenCalledTimes(1)
    expect(idle.pendingCount()).toBe(1)
    expect(loadManifest).not.toHaveBeenCalled()

    idle.runAll()
    await flush()
    expect(loadManifest).toHaveBeenCalledTimes(1)

    // Повторный вызов колбэка простоя (или новый idle после возврата на главную) не дублирует
    // запуск: у планировщика один запуск, а singleton loadAudioManifest не шлёт второй запрос.
    const callback = idle.idle.mock.calls[0]?.[0] as (() => void) | undefined
    callback?.()
    await flush()
    expect(loadManifest).toHaveBeenCalledTimes(1)
    cancel()
    await flush()
  })

  it('звук выключен: ни ожидания, ни запроса манифеста', async () => {
    const { idle } = setupEnv()
    const loadManifest = vi.fn(() => Promise.resolve(null))
    const cancel = scheduleAudioManifestPrefetch({ idle: idle.idle, loadManifest, enabled: () => false })
    await flush()
    expect(idle.idle).not.toHaveBeenCalled()
    expect(loadManifest).not.toHaveBeenCalled()
    idle.runAll()
    await flush()
    expect(loadManifest).not.toHaveBeenCalled()
    cancel()
  })

  it('по умолчанию звук берётся из настроек: «0» — запрос не планируется, иначе — планируется', async () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    })

    store.set(SOUND_KEY, '0')
    const offEnv = setupEnv()
    const offLoad = vi.fn(() => Promise.resolve(null))
    const offCancel = scheduleAudioManifestPrefetch({ idle: offEnv.idle.idle, loadManifest: offLoad })
    await flush()
    expect(offEnv.idle.idle).not.toHaveBeenCalled()
    expect(offLoad).not.toHaveBeenCalled()
    offCancel()

    store.set(SOUND_KEY, '1')
    const onEnv = setupEnv()
    const onLoad = vi.fn(() => Promise.resolve(null))
    const onCancel = scheduleAudioManifestPrefetch({ idle: onEnv.idle.idle, loadManifest: onLoad })
    await flush()
    expect(onEnv.idle.idle).toHaveBeenCalledTimes(1)
    onEnv.idle.runAll()
    await flush()
    expect(onLoad).toHaveBeenCalledTimes(1)
    onCancel()
  })

  it('сбой манифеста (отклонённый промис) не даёт unhandled rejection', async () => {
    const { idle } = setupEnv()
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const cancel = scheduleAudioManifestPrefetch({
        idle: idle.idle,
        loadManifest: () => Promise.reject(new Error('манифест недоступен')),
        enabled: () => true,
      })
      idle.runAll()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(unhandled).toEqual([])
      cancel()
      await flush()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('отмена до простоя: запрос манифеста не уходит', async () => {
    const { idle } = setupEnv()
    const loadManifest = vi.fn(() => Promise.resolve(null))
    const cancel = scheduleAudioManifestPrefetch({ idle: idle.idle, loadManifest, enabled: () => true })
    await flush()
    expect(idle.pendingCount()).toBe(1)
    cancel()
    expect(idle.pendingCount()).toBe(0)
    idle.runAll()
    await flush()
    expect(loadManifest).not.toHaveBeenCalled()
  })

  it('повторный запуск (StrictMode / возврат на главную) не даёт дублей запроса', async () => {
    const { idle } = setupEnv()
    const loadManifest = vi.fn(() => Promise.resolve(null))
    const first = scheduleAudioManifestPrefetch({ idle: idle.idle, loadManifest, enabled: () => true })
    first()
    const second = scheduleAudioManifestPrefetch({ idle: idle.idle, loadManifest, enabled: () => true })
    await flush()
    expect(idle.pendingCount()).toBe(1)
    idle.runAll()
    await flush()
    expect(loadManifest).toHaveBeenCalledTimes(1)
    second()
    await flush()
  })

  it('ждёт видимую вкладку, загрузку страницы и сеть: скрытая вкладка / loading / офлайн', async () => {
    const hiddenEnv = setupEnv({ doc: { visibilityState: 'hidden' } })
    const hiddenLoad = vi.fn(() => Promise.resolve(null))
    const hiddenCancel = scheduleAudioManifestPrefetch({ idle: hiddenEnv.idle.idle, loadManifest: hiddenLoad, enabled: () => true })
    await flush()
    expect(hiddenEnv.idle.idle).not.toHaveBeenCalled()
    expect(hiddenLoad).not.toHaveBeenCalled()
    hiddenEnv.doc.visibilityState = 'visible'
    hiddenEnv.doc.fire('visibilitychange')
    expect(hiddenEnv.idle.idle).toHaveBeenCalledTimes(1)
    hiddenEnv.idle.runAll()
    await flush()
    expect(hiddenLoad).toHaveBeenCalledTimes(1)
    hiddenCancel()

    const loadingEnv = setupEnv({ doc: { readyState: 'loading' } })
    const loadingLoad = vi.fn(() => Promise.resolve(null))
    const loadingCancel = scheduleAudioManifestPrefetch({ idle: loadingEnv.idle.idle, loadManifest: loadingLoad, enabled: () => true })
    await flush()
    expect(loadingEnv.idle.idle).not.toHaveBeenCalled()
    loadingEnv.win.fire('load')
    expect(loadingEnv.idle.idle).toHaveBeenCalledTimes(1)
    loadingEnv.idle.runAll()
    await flush()
    expect(loadingLoad).toHaveBeenCalledTimes(1)
    loadingCancel()

    for (const nav of [{ onLine: false }, { onLine: true, connection: { saveData: true } }, { onLine: true, connection: { effectiveType: '2g' } }]) {
      const env = setupEnv({ nav })
      const load = vi.fn(() => Promise.resolve(null))
      const cancel = scheduleAudioManifestPrefetch({ idle: env.idle.idle, loadManifest: load, enabled: () => true })
      await flush()
      expect(env.idle.idle).not.toHaveBeenCalled()
      expect(load).not.toHaveBeenCalled()
      cancel()
    }
  })

  it('по умолчанию использует requestIdleCallback с таймаутом 1500 мс, без него — setTimeout', async () => {
    const requestIdleCallback = vi.fn((cb: () => void, _opts?: { timeout: number }) => {
      cb()
      return 11
    })
    const cancelIdleCallback = vi.fn()
    vi.stubGlobal('document', makeDoc())
    vi.stubGlobal('window', makeWin({ requestIdleCallback, cancelIdleCallback }))
    vi.stubGlobal('navigator', { onLine: true })
    const loadManifest = vi.fn(() => Promise.resolve(null))
    const cancel = scheduleAudioManifestPrefetch({ loadManifest, enabled: () => true })
    await flush()
    expect(requestIdleCallback).toHaveBeenCalledTimes(1)
    expect(requestIdleCallback.mock.calls[0][1]).toEqual({ timeout: 1500 })
    expect(loadManifest).toHaveBeenCalledTimes(1)
    cancel()
    await flush()

    vi.stubGlobal('document', makeDoc())
    vi.stubGlobal('window', makeWin())
    vi.stubGlobal('navigator', { onLine: true })
    const fallbackLoad = vi.fn(() => Promise.resolve(null))
    const fallbackCancel = scheduleAudioManifestPrefetch({ loadManifest: fallbackLoad, enabled: () => true })
    await flush()
    expect(fallbackLoad).not.toHaveBeenCalled()
    await new Promise((resolve) => setTimeout(resolve, 260))
    await flush()
    expect(fallbackLoad).toHaveBeenCalledTimes(1)
    fallbackCancel()
  })
})

describe('главная: StrictMode и смена уровня', () => {
  it('StrictMode: снятие и повторный запуск эффекта до idle не дают дубликатов', async () => {
    const { idle } = setupEnv()
    h.autoResolve = false
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const first = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
    first()
    const second = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
    await flush()
    expect(h.calls).toEqual([])
    expect(chunkLoads).not.toHaveBeenCalled()
    expect(idle.pendingCount()).toBe(1)

    idle.runAll()
    await flush()
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    expect(h.calls.length).toBe(QUICK_PRELOAD_EXPECTED.length)
    expect(chunkLoads).toHaveBeenCalledTimes(1)
    expect(h.aborted).toEqual([])

    h.resolvePending()
    await flush()
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    second()
    await flush()
  })

  it('смена уровня до наступления idle запросов не порождает', async () => {
    const { idle } = setupEnv()
    const chunkLoads = vi.fn(() => import('@/pages/Session'))
    const c1 = scheduleHomePreload(COURSE, quickTarget('a1'), { idle: idle.idle, loadChunk: chunkLoads })
    c1()
    const c2 = scheduleHomePreload(COURSE, quickTarget('a2'), { idle: idle.idle, loadChunk: chunkLoads })
    c2()
    const c3 = scheduleHomePreload(COURSE, quickTarget('a1'), { idle: idle.idle, loadChunk: chunkLoads })
    await flush()
    expect(idle.pendingCount()).toBe(1)
    expect(h.calls).toEqual([])
    expect(chunkLoads).not.toHaveBeenCalled()
    idle.runAll()
    await flush()
    expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
    expect(chunkLoads).toHaveBeenCalledTimes(1)
    c3()
    await flush()
  })

  it('смена уровня после старта: старая предзагрузка отменена, новая стартует только по idle', async () => {
    const { idle } = setupEnv()
    h.autoResolve = false
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const chunkLoads = vi.fn(() => import('@/pages/Session'))
      const a1 = quickTarget('a1')
      const a2 = quickTarget('a2')
      expect(a1.key).not.toBe(a2.key)
      const old = scheduleHomePreload(COURSE, a1, { idle: idle.idle, loadChunk: chunkLoads })
      idle.runAll()
      await flush()
      expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)

      old()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect([...new Set(h.aborted)].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
      expect(unhandled).toEqual([])

      h.calls.length = 0
      h.aborted.length = 0
      const next = scheduleHomePreload(COURSE, a2, { idle: idle.idle, loadChunk: chunkLoads })
      await flush()
      expect(h.calls).toEqual([])
      expect(chunkLoads).toHaveBeenCalledTimes(1)
      idle.runAll()
      await flush()
      expect([...h.calls].sort()).toEqual(QUICK_PRELOAD_EXPECTED)
      expect(chunkLoads).toHaveBeenCalledTimes(2)
      next()
      await flush()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})

describe('помощник статических проверок: комментарии не съедают JSX-текст и строки', () => {
  it('апостроф и кавычки в JSX-тексте не открывают строковый литерал', () => {
    const src = [
      'export function Note() {',
      '  return (',
      '    <div>',
      "      <p>об'ём и don't \"так\"</p>",
      '      {/* комментарий внутри JSX-выражения */}',
      '      <span>// не комментарий, а текст</span>',
      '    </div>',
      '  )',
      '}',
      '// настоящий комментарий после JSX',
      "const after = t('lesson.x')",
      '',
    ].join('\n')
    const code = stripComments(src, { jsx: true })
    expect(code).toContain("об'ём и don't \"так\"")
    expect(code).toContain('// не комментарий, а текст')
    expect(code).toContain("const after = t('lesson.x')")
    expect(code).not.toContain('настоящий комментарий')
    expect(code).not.toContain('комментарий внутри JSX-выражения')
  })

  it('апостроф, кавычки и // внутри строковых и шаблонных литералов не ломают разбор', () => {
    const src = [
      'const a = "it\'s ok" // комментарий после строки',
      "const b = 'об\\'ём' /* блок после строки */",
      'const c = `шаблон \'x\' ${f("a\'b")} // не комментарий`',
      'const d = /["\']/g // регулярное выражение с кавычками',
      '/* многострочный',
      "   комментарий с апострофом don't */",
      'const tail = 1',
      '',
    ].join('\n')
    const code = stripComments(src, { jsx: false })
    expect(code).toContain('const a = "it\'s ok"')
    expect(code).toContain("const b = 'об\\'ём'")
    expect(code).toContain('const c = `шаблон \'x\' ${f("a\'b")} // не комментарий`')
    expect(code).toContain('const d = /["\']/g')
    expect(code).toContain('const tail = 1')
    expect(code).not.toContain('комментарий после строки')
    expect(code).not.toContain('блок после строки')
    expect(code).not.toContain('многострочный')
  })

  it('вложенный JSX и фрагменты: апостроф в тексте не скрывает код после компонента', () => {
    const src = [
      'export const Card = () => (',
      '  <>',
      '    <section aria-label="don\'t">',
      '      <Wrapper title="об\'ём">',
      "        <p>текст 'в кавычках' и \"в двойных\"</p>",
      '      </Wrapper>',
      '    </section>',
      '    <span>// текст</span>',
      '  </>',
      ')',
      '// конец',
      'export const guard = () => true',
      '',
    ].join('\n')
    const code = stripComments(src, { jsx: true })
    expect(code).toContain('export const guard = () => true')
    expect(code).toContain("<p>текст 'в кавычках' и \"в двойных\"</p>")
    expect(code).not.toContain('// конец')
  })

  it('реальный Course.tsx разбирается целиком: код после JSX и комментариев сохранён', () => {
    const raw = readFileSync(fileURLToPath(new URL('../Course.tsx', import.meta.url)), 'utf8')
    const code = stripComments(raw, { jsx: true })
    expect(code).toMatch(/return\s+scheduleHomePreload\s*\(\s*course\s*,\s*[A-Za-z_$][\w$]*\s*\)/)
    expect(code).toMatch(/useRef\s*\(\s*[A-Za-z_$][\w$]*\s*\)/)
    // Код после JSX-секций главной (TopicCard в конце файла) сохранён целиком.
    expect(code).toContain('function TopicCard(')
    expect(code).toContain("t('course.lessonAria'")
    expect(code).not.toContain('/*')
  })
})

/** Сбалансированный фрагмент начиная с открывающей скобки (строки и шаблоны пропускаются). */
function balancedSlice(text: string, openIndex: number): string {
  const open = text[openIndex]
  const close = open === '(' ? ')' : open === '{' ? '}' : open === '[' ? ']' : ''
  let depth = 0
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch
      i += 1
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i += 1
        i += 1
      }
      continue
    }
    if (ch === open) depth += 1
    else if (ch === close) {
      depth -= 1
      if (depth === 0) return text.slice(openIndex, i + 1)
    }
  }
  return text.slice(openIndex)
}

interface ManifestPrefetchEffect {
  body: string
  deps: string[]
}

/**
 * Эффект Course.tsx, вызывающий scheduleAudioManifestPrefetch(): тело внутри фигурных
 * скобок (с учётом вложенных блоков и строк) и зависимости массива useEffect. Разбор
 * brace-aware: переформатирование тела эффекта и вложенные `{ ... }` его не ломают.
 */
function manifestPrefetchEffect(code: string): ManifestPrefetchEffect {
  const re = /useEffect\s*\(/g
  let match: RegExpExecArray | null
  while ((match = re.exec(code))) {
    const open = code.indexOf('(', match.index)
    const call = balancedSlice(code, open)
    if (!/\bscheduleAudioManifestPrefetch\b/.test(call)) continue
    const arrow = /=>\s*\{/.exec(call)
    expect(arrow, 'эффект манифеста должен быть стрелочной функцией с телом в фигурных скобках').not.toBeNull()
    const braceAt = call.indexOf('{', (arrow as RegExpExecArray).index)
    const bodySlice = balancedSlice(call, braceAt)
    const rest = call.slice(braceAt + bodySlice.length)
    const depsOpen = rest.indexOf('[')
    expect(depsOpen, 'у эффекта манифеста не найдены зависимости').toBeGreaterThanOrEqual(0)
    const depsSlice = balancedSlice(rest, depsOpen)
    const deps = depsSlice
      .slice(1, -1)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    return { body: bodySlice.slice(1, -1), deps }
  }
  throw new Error('в Course.tsx не найден useEffect с scheduleAudioManifestPrefetch')
}

interface PreloadEffect {
  body: string
  deps: string[]
  target: string
}

/** Эффект Course.tsx, возвращающий scheduleHomePreload(course, <цель>), и его зависимости. */
function preloadEffect(code: string): PreloadEffect {
  const returnMatch = /return\s+scheduleHomePreload\s*\(/.exec(code)
  expect(returnMatch, 'в Course.tsx нет return scheduleHomePreload(...)').not.toBeNull()
  const returnAt = (returnMatch as RegExpExecArray).index
  const effectAt = code.lastIndexOf('useEffect(', returnAt)
  expect(effectAt, 'return scheduleHomePreload не найден внутри useEffect').toBeGreaterThanOrEqual(0)
  const call = balancedSlice(code, code.indexOf('(', effectAt))
  const depsMatch = /,\s*\[([^\]]*)\]\s*\)$/.exec(call)
  expect(depsMatch, 'у эффекта предзагрузки не найдены зависимости').not.toBeNull()
  const deps = (depsMatch as RegExpExecArray)[1].split(',').map((s) => s.trim()).filter(Boolean)
  const targetMatch = /return\s+scheduleHomePreload\s*\(\s*course\s*,\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\)/.exec(call)
  expect(targetMatch, 'scheduleHomePreload вызывается не с целью из состояния').not.toBeNull()
  return { body: call, deps, target: (targetMatch as RegExpExecArray)[1] }
}

/** Условия инструкций if (...) return в участке кода. */
function guardConditions(source: string): string[] {
  const out: string[] = []
  const re = /if\s*\(/g
  let m: RegExpExecArray | null
  while ((m = re.exec(source))) {
    const open = source.indexOf('(', m.index)
    const slice = balancedSlice(source, open)
    const cond = slice.slice(1, -1).trim()
    const after = source.slice(open + slice.length).trimStart()
    if (/^return\b/.test(after)) out.push(cond)
  }
  return out
}

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function negatesName(cond: string, name: string): boolean {
  if (new RegExp('!\\s*' + escapeRe(name) + '(?![\\w$])').test(cond)) return true
  // Форма !(A && B): имя под общим отрицанием конъюнкции.
  const wrapped = /^!\(([\s\S]*)\)$/.exec(cond.replace(/\s+/g, ' ').trim())
  if (wrapped && wrapped[1].includes('&&')) {
    return new RegExp('(^|[^\\w$])' + escapeRe(name) + '(?![\\w$])').test(wrapped[1])
  }
  return false
}

/** Форма условия «хотя бы одного нет»: !A || !B ... либо !(A && B). */
function guardIsDisjunctionOfNegations(cond: string): boolean {
  const c = cond.replace(/\s+/g, ' ').trim()
  if (/^!\(/.test(c) && /\)$/.test(c)) return c.slice(2, -1).includes('&&')
  return c.includes('||') && !c.includes('&&')
}

describe('главная: подключение предзагрузки без статического чанка Session', () => {
  const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
  const courseCode = stripComments(readFileSync(fileURLToPath(new URL('../Course.tsx', import.meta.url)), 'utf8'), { jsx: true })
  const preloadCode = stripComments(readFileSync(fileURLToPath(new URL('./home-preload.ts', import.meta.url)), 'utf8'), { jsx: false })
  const courseFlat = flat(courseCode)
  const preloadFlat = flat(preloadCode)

  it('Course.tsx передаёт homePreloadTarget поля состояния главной и планирует предзагрузку с отменой', () => {
    const imported = /import\s*\{([^}]*)\}\s*from\s*'@\/pages\/session\/home-preload'/.exec(courseFlat)
    expect(imported).not.toBeNull()
    expect(imported?.[1]).toMatch(/\bhomePreloadTarget\b/)
    expect(imported?.[1]).toMatch(/\bscheduleHomePreload\b/)
    const call = /homePreloadTarget\s*\(\s*course\s*,\s*\{([^}]*)\}/.exec(courseFlat)
    expect(call).not.toBeNull()
    const fields = call?.[1] ?? ''
    for (const field of ['draftsReady', 'onboardingOpen', 'primaryAction', 'continueTo']) {
      expect(fields).toMatch(new RegExp(`(^|[\\s,])${field}\\s*([,:]|$)`))
    }
    expect(fields).toMatch(/\blevel\s*:\s*state\.level\b/)
    // Возврат scheduleHomePreload из эффекта — очистка: уход с главной снимает предзагрузку.
    expect(courseFlat).toMatch(/return\s+scheduleHomePreload\s*\(\s*course\s*,\s*[A-Za-z_$][\w$]*\s*\)/)
  })

  it('эффект не планирует предзагрузку без ключа или цели: страж до scheduleHomePreload проверяет оба значения', () => {
    const { body, deps, target } = preloadEffect(courseCode)
    const returnAt = body.search(/return\s+scheduleHomePreload\s*\(/)
    expect(returnAt).toBeGreaterThanOrEqual(0)
    const before = body.slice(0, returnAt)
    const keyDeps = deps.filter((dep) => dep !== 'course' && /^[A-Za-z_$][\w$]*$/.test(dep))
    expect(keyDeps.length, 'в зависимостях эффекта нет ключа предзагрузки: ' + deps.join(', ')).toBeGreaterThan(0)
    // Алиасы цели из ref: preloadTargetRef.current и локальные переменные, получившие его значение.
    const targetAliases = new Set<string>(['preloadTargetRef.current'])
    let grew = true
    while (grew) {
      grew = false
      for (const m of before.matchAll(/const\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g)) {
        const init = m[2].trim()
        if (!targetAliases.has(m[1]) && targetAliases.has(init)) {
          targetAliases.add(m[1])
          grew = true
        }
      }
    }
    const guards = guardConditions(before)
    // Аргумент scheduleHomePreload(course, …) обязан быть именем, которое охраняется
    // ранним выходом (или его алиасом), а не любым другим объектом.
    expect(targetAliases.has(target), 'scheduleHomePreload вызывается не с целью из ref: ' + target).toBe(true)
    const ok = guards.some((cond) => {
      if (!guardIsDisjunctionOfNegations(cond)) return false
      if (!keyDeps.every((dep) => negatesName(cond, dep))) return false
      return [...targetAliases].some((name) => negatesName(cond, name))
    })
    expect(
      ok,
      'нет раннего выхода из эффекта, когда нет ключа или цели (условия: ' + JSON.stringify(guards) + '; ключ: ' + keyDeps.join(',') + '; цель: ' + [...targetAliases].join(',') + ')',
    ).toBe(true)
  })

  it('Session грузится только динамическим импортом: статического импорта в главном чанке нет', () => {
    // Главная вообще не упоминает чанк Session в коде (только через home-preload.ts).
    expect(courseCode).not.toContain('@/pages/Session')
    expect(preloadCode).not.toMatch(/\bfrom\s*['"]@\/pages\/Session['"]/)
    expect(preloadCode).not.toMatch(/\bimport\s+['"]@\/pages\/Session['"]/)
    expect(preloadFlat).toMatch(/import\s*\(\s*['"]@\/pages\/Session['"]\s*\)/)
  })

  it('Course.tsx запускает раннюю загрузку манифеста на главной только при включённом звуке и с отменой', () => {
    const imported = /import\s*\{([^}]*)\}\s*from\s*'@\/pages\/session\/home-preload'/.exec(courseFlat)
    expect(imported).not.toBeNull()
    expect(imported?.[1]).toMatch(/\bscheduleAudioManifestPrefetch\b/)
    // Звук берётся из настроек: выключенная озвучка эффект не запускает.
    expect(courseFlat).toMatch(/const\s+soundEnabled\s*=\s*useSoundPrefs\s*\(\s*\)\s*\.\s*enabled/)
    expect(courseFlat).toMatch(/from\s*'@\/lib\/audio'/)
    const { body, deps } = manifestPrefetchEffect(courseCode)
    expect(deps).toContain('soundEnabled')
    const flatBody = flat(body)
    const returnMatch = /return\s+scheduleAudioManifestPrefetch\s*\(\s*\)/.exec(flatBody)
    expect(returnMatch, 'эффект не возвращает отмену scheduleAudioManifestPrefetch()').not.toBeNull()
    const before = flatBody.slice(0, (returnMatch as RegExpExecArray).index)
    // Ранний выход без звука: `if (!soundEnabled) return` или блочная форма `{ return }`.
    expect(before).toMatch(/\bif\s*\(\s*!\s*soundEnabled\s*\)\s*(?:\{\s*)?return\b/)
    expect(flatBody).toMatch(/return\s+scheduleAudioManifestPrefetch\s*\(\s*\)/)
    // Данные курса к моменту рендера главной уже загружены (DataProvider), эффект — после кадра.
    expect(courseFlat).toMatch(/const\s+course\s*=\s*useCourse\s*\(\s*\)/)
    // Манифест на главной грузится только через планировщик простоя, а не напрямую в рендере/эффекте.
    expect(courseCode).not.toMatch(/\bloadAudioManifest\b/)
  })

  it('main.tsx не запускает загрузку манифеста: ранний запуск только на главной после её данных', () => {
    const mainCode = stripComments(
      readFileSync(fileURLToPath(new URL('../../main.tsx', import.meta.url)), 'utf8'),
      { jsx: true },
    )
    expect(mainCode).not.toMatch(/\bloadAudioManifest\b/)
    expect(mainCode).not.toMatch(/\bscheduleAudioManifestPrefetch\b/)
    expect(mainCode).not.toMatch(/audio\/manifest\.json/)
  })
})
