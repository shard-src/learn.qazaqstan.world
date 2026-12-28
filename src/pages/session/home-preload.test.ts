import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataKind } from '@/lib/data'
import type { Course, LevelId } from '@/lib/types'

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
import {
  canStartHomePreload,
  homePrimaryPath,
  homePreloadTarget,
  pathPreloadTarget,
  scheduleHomePreload,
  type HomePreloadState,
  type HomePreloadTarget,
} from './home-preload'
import { sessionPreloadKey } from './preload'
import { SessionPrefetch } from './SessionPrefetch'
import { specFromRoute } from './spec'

const A1_TOPICS_EXPECTED = ['endings.json', 'stems.json', 'words/family.json', 'words/greetings.json']
const A2_TOPICS_EXPECTED = [
  'endings.json',
  'stems.json',
  'words/city.json',
  'words/family.json',
  'words/greetings.json',
]
const LESSON_EXPECTED = [
  'endings.json',
  'quiz/intro.json',
  'morph/intro.json',
  'stems.json',
  'words/greetings.json',
].sort()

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
    }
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
      expect([...h.calls].sort(), effectiveType).toEqual(A1_TOPICS_EXPECTED)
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
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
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
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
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
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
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
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
    cancel()
    await flush()
  })
})

describe('главная: клик по главной кнопке не дублирует запросы', () => {
  it('«Тренировка дня»: чанк и каждый файл данных запрошены ровно один раз', async () => {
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
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)

    // Клик по главной кнопке: маршрут занятия, SessionPrefetch забирает ту же запись.
    h.segments = ['practice', 'quick', 'all']
    h.level = target.level ?? null
    const prefetch = mountPrefetch('practice')
    await flush()
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
    expect(h.calls.length).toBe(A1_TOPICS_EXPECTED.length)
    expect(new Set(h.calls).size).toBe(h.calls.length)

    // Главная размонтировалась после клика: release() не рвёт запрос, который ждёт SessionPrefetch.
    cancel()
    await flush()
    expect(h.aborted).toEqual([])

    h.resolvePending()
    await flush()
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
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
      expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
      expect(h.calls.length).toBe(A1_TOPICS_EXPECTED.length)

      cancel()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect([...new Set(h.aborted)].sort()).toEqual(A1_TOPICS_EXPECTED)
      expect(unhandled).toEqual([])
      expect(h.calls.length).toBe(A1_TOPICS_EXPECTED.length)

      // Отменённые записи ушли из кэша: повторный вход снова идёт в сеть.
      h.calls.length = 0
      h.aborted.length = 0
      h.autoResolve = true
      const again = scheduleHomePreload(COURSE, quickTarget(), { idle: idle.idle, loadChunk: chunkLoads })
      idle.runAll()
      await flush()
      expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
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
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
    expect(h.calls.length).toBe(A1_TOPICS_EXPECTED.length)
    expect(chunkLoads).toHaveBeenCalledTimes(1)
    expect(h.aborted).toEqual([])

    h.resolvePending()
    await flush()
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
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
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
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
      expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)

      old()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect([...new Set(h.aborted)].sort()).toEqual(A1_TOPICS_EXPECTED)
      expect(unhandled).toEqual([])

      h.calls.length = 0
      h.aborted.length = 0
      const next = scheduleHomePreload(COURSE, a2, { idle: idle.idle, loadChunk: chunkLoads })
      await flush()
      expect(h.calls).toEqual([])
      expect(chunkLoads).toHaveBeenCalledTimes(1)
      idle.runAll()
      await flush()
      expect([...h.calls].sort()).toEqual(A2_TOPICS_EXPECTED)
      expect(chunkLoads).toHaveBeenCalledTimes(2)
      next()
      await flush()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})

/** Вырезает комментарии // и блочные, не трогая строки: проверки идут по коду, а не по тексту комментариев. */
function stripComments(source: string): string {
  let out = ''
  let quote: string | null = null
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    const next = source[i + 1]
    if (quote) {
      out += ch
      if (ch === '\\') {
        out += next ?? ''
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      out += ch
      continue
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1
      out += '\n'
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i += 1
      out += ' '
      continue
    }
    out += ch
  }
  return out
}

describe('главная: подключение предзагрузки без статического чанка Session', () => {
  const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
  const courseCode = stripComments(readFileSync(fileURLToPath(new URL('../Course.tsx', import.meta.url)), 'utf8'))
  const preloadCode = stripComments(readFileSync(fileURLToPath(new URL('./home-preload.ts', import.meta.url)), 'utf8'))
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

  it('Session грузится только динамическим импортом: статического импорта в главном чанке нет', () => {
    // Главная вообще не упоминает чанк Session в коде (только через home-preload.ts).
    expect(courseCode).not.toContain('@/pages/Session')
    expect(preloadCode).not.toMatch(/\bfrom\s*['"]@\/pages\/Session['"]/)
    expect(preloadCode).not.toMatch(/\bimport\s+['"]@\/pages\/Session['"]/)
    expect(preloadFlat).toMatch(/import\s*\(\s*['"]@\/pages\/Session['"]\s*\)/)
  })
})
