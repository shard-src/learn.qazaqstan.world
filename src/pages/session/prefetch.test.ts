import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataKind } from '@/lib/data'
import type { Course, LevelId } from '@/lib/types'

// Ранняя загрузка данных занятия: поведение без DOM — настоящий dataClient с подменённым
// fetch (умеет держать запрос в полёте и сообщать об отмене), SessionPrefetch монтируется
// через минимальный прогон хуков useEffect/useMemo.
const h = vi.hoisted(() => {
  let resolveChunk!: () => void
  const chunkPromise = new Promise<void>((resolve) => {
    resolveChunk = resolve
  })
  return {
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
    chunkPromise,
    resolveChunk: () => resolveChunk(),
  }
})

vi.mock('@/pages/Session', async () => {
  await h.chunkPromise
  return { SessionPage: () => null }
})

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
  // При смене зависимостей React сначала снимает предыдущий эффект, затем запускает новый.
  const previous = existing && existing.kind === 'effect' ? existing.cleanup : undefined
  const slot: Slot = { kind: 'effect', deps }
  ctx.slots[at] = slot
  ctx.effects.push(() => {
    if (typeof previous === 'function') previous()
    slot.cleanup = effect()
  })
}

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return { ...actual, useMemo: fakeUseMemo, useEffect: fakeUseEffect }
})

import { dataClient } from '@/app/data'
import { loadSessionData } from './data'
import { startSessionPreload } from './preload'
import { SessionPrefetch } from './SessionPrefetch'
import { specFromRoute } from './spec'

const A1_TOPICS_EXPECTED = ['endings.json', 'stems.json', 'words/family.json', 'words/greetings.json']
const LESSON_EXPECTED = [
  'endings.json',
  'quiz/intro.json',
  'morph/intro.json',
  'stems.json',
  'words/greetings.json',
].sort()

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
  // Загрузка данных идёт через несколько последовательных звеньев кэша dataClient —
  // даём всем микрозадачам и одной макрозадаче отработать.
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
}

function mountPrefetch(kind: 'lesson' | 'practice') {
  const ctx: HookCtx = { slots: [], index: 0, effects: [] }
  const render = () => {
    activeCtx = ctx
    ctx.index = 0
    SessionPrefetch({ kind })
    const effects = ctx.effects.splice(0)
    for (const run of effects) run()
  }
  render()
  return {
    rerender: render,
    unmount() {
      for (const slot of ctx.slots) {
        if (slot && slot.kind === 'effect' && typeof slot.cleanup === 'function') slot.cleanup()
      }
      activeCtx = null
    },
  }
}

beforeEach(async () => {
  h.autoResolve = true
  h.respond = answerFor
  h.segments = ['practice', 'quick', 'all']
  h.level = 'a1'
  h.resetClient()
  vi.stubGlobal('window', { location: { hash: '#/practice/quick/all' } })
  // course.json уже загружен приложением до рендера занятия.
  await dataClient.course()
  h.calls.length = 0
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('занятие: ранняя загрузка данных параллельно с чанком Session', () => {
  it('данные запрошены, пока чанк Session ещё не разрешился (отложенный динамический импорт)', async () => {
    let chunkSettled = false
    const chunk = import('@/pages/Session')
    chunk.then(
      () => {
        chunkSettled = true
      },
      () => {},
    )
    await flush()
    expect(chunkSettled).toBe(false)

    const mounted = mountPrefetch('practice')
    await flush()
    // Данные уже пошли в сеть, хотя чанк Session ещё висит.
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
    expect(chunkSettled).toBe(false)

    h.resolveChunk()
    await chunk
    expect(chunkSettled).toBe(true)
    mounted.unmount()
    await flush()
  })

  it('смена уровня в другой вкладке при открытом занятии не запускает подгрузку слов нового уровня', async () => {
    h.autoResolve = false
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const prefetch = mountPrefetch('practice')
      await flush()
      expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
      expect(h.calls.length).toBe(A1_TOPICS_EXPECTED.length)

      // Другая вкладка сменила уровень: store обновил state.level, маршрут и spec те же.
      h.calls.length = 0
      h.aborted.length = 0
      h.level = 'a2'
      prefetch.rerender()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(h.calls).toEqual([])
      expect(h.aborted).toEqual([])

      // Уже идущие запросы открытого занятия не прерваны: Session забирает их как раньше.
      h.resolvePending()
      await flush()
      prefetch.unmount()
      await flush()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('смена маршрута занятия по-прежнему запускает подгрузку данных нового spec', async () => {
    const prefetch = mountPrefetch('practice')
    await flush()
    expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)

    h.calls.length = 0
    h.segments = ['practice', 'quiz', 'greetings']
    prefetch.rerender()
    await flush()
    expect([...h.calls].sort()).toEqual(['quiz/intro.json'])
    prefetch.unmount()
    await flush()
  })

  it('ушли с маршрута до открытия занятия: ранняя загрузка отменена, unhandled rejection нет, записи не залипли', async () => {
    h.autoResolve = false
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const first = mountPrefetch('practice')
      await flush()
      expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
      expect(h.calls.length).toBe(A1_TOPICS_EXPECTED.length)

      first.unmount()
      await flush()
      await new Promise((resolve) => setTimeout(resolve, 0))
      // Каждый запрос получил отмену по своему сигналу.
      expect([...new Set(h.aborted)].sort()).toEqual(A1_TOPICS_EXPECTED)
      expect(unhandled).toEqual([])

      // Отменённые записи не застряли в кэше: повторный вход снова идёт в сеть.
      h.calls.length = 0
      h.autoResolve = true
      const second = mountPrefetch('practice')
      await flush()
      expect([...h.calls].sort()).toEqual(A1_TOPICS_EXPECTED)
      second.unmount()
      await flush()
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('загрузчик Session переиспользует раннюю загрузку: fetch по одному разу на URL, отмена prefetch не рвёт запрос Session', async () => {
    h.autoResolve = false
    const spec = specFromRoute('lesson', ['lesson', 'greetings', '1'], COURSE, '')
    expect(spec).not.toBeNull()
    const preload = startSessionPreload(COURSE, spec!, 'a1')
    await flush()
    const started = [...h.calls].sort()
    expect(started).toEqual(LESSON_EXPECTED)

    // Загрузчик Session подключается к тем же запросам (свой signal).
    const session = loadSessionData(COURSE, spec!, 'a1', new AbortController().signal)
    await flush()
    expect([...h.calls].sort()).toEqual(LESSON_EXPECTED) // новых fetch нет

    // Ранняя загрузка завершается (уход/смена эффекта), но запрос уже ждёт Session — он не прерывается.
    preload.release()
    await flush()
    expect(h.aborted).toEqual([])

    h.resolvePending()
    const data = await session
    expect(data.content).toBeDefined()
    expect(new Set(h.calls).size, 'повторные запросы: ' + h.calls.join(', ')).toBe(h.calls.length)
    expect([...h.calls].sort()).toEqual(LESSON_EXPECTED)
  })

  it('двойной эффект StrictMode (запуск → снятие → повторный запуск) не даёт дублирующих запросов и не отменяет загрузку', async () => {
    h.autoResolve = false
    const spec = specFromRoute('lesson', ['lesson', 'greetings', '1'], COURSE, '')
    expect(spec).not.toBeNull()
    const first = startSessionPreload(COURSE, spec!, 'a1')
    first.release()
    const second = startSessionPreload(COURSE, spec!, 'a1')
    await flush()

    expect([...h.calls].sort()).toEqual(LESSON_EXPECTED)
    expect(h.calls.length).toBe(LESSON_EXPECTED.length)
    expect(h.aborted).toEqual([])

    h.resolvePending()
    const session = loadSessionData(COURSE, spec!, 'a1', new AbortController().signal)
    await session
    expect([...h.calls].sort()).toEqual(LESSON_EXPECTED)
    second.release()
    await flush()
  })
})
