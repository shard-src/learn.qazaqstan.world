import { createElement as h } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataKind } from '@/lib/data'
import type { AppState, Course } from '@/lib/types'
import { blankState, setLevel } from '@/lib/store'
import { cleanupTestClients, installTestDom, mountClient, type TestClient } from '@/components/ui/test-dom'

// Главная + онбординг новичка: клик по «Начать первый урок» во время идущей idle-предзагрузки
// не отменяет и не запрашивает заново файлы занятия, если ключ предзагрузки не изменился (S1).
// Компоненты настоящие (CoursePage, Onboarding, SessionPrefetch), DOM — шиммер test-dom.

const env = vi.hoisted(() => ({
  calls: [] as string[],
  aborted: [] as string[],
  pending: [] as Array<{ path: string; resolve: () => void }>,
  autoResolve: true,
  respond: (path: string): unknown => {
    throw new Error('нет ответа для ' + path)
  },
  state: null as AppState | null,
  listeners: new Set<() => void>(),
  route: { path: '/', segments: [] as string[] },
  routeListeners: new Set<() => void>(),
  navCalls: [] as string[],
  idleItems: new Map<number, { run: () => void; cancelled: boolean }>(),
  idleSeq: 0,
  idleRegistered: 0,
  update: (_fn: (state: AppState) => AppState): AppState => {
    throw new Error('store ещё не подключён')
  },
  resetClient: () => {},
  loadCourse: async () => {},
  resolvePending: () => {},
  drafts: { draft: null, quickDraft: null, position: (i: number) => i + 1 } as unknown,
  soundEnabled: true,
  manifestCalls: 0,
}))

const COURSE = {
  version: 1,
  lessonSize: 10,
  lessonsPerCategory: 4,
  categories: [
    { id: 'greetings', grammar: 'intro', level: 'a1' },
    { id: 'family', grammar: 'possessive', level: 'a1' },
    { id: 'city', grammar: 'locative', level: 'a2' },
  ].map((c) => ({ ...c, icon: 'book', kk: c.id, name: { ru: c.id, en: c.id } })),
  grammar: [],
} as unknown as Course

// S-4: и урок, и «все темы» (Тренировка дня) в простое грузят данные темы следующего урока,
// а не все темы уровня: один файл слов (words/greetings.json) и словари/викторина темы.
const LESSON_FILES = ['endings.json', 'morph/intro.json', 'quiz/intro.json', 'stems.json', 'words/greetings.json']

vi.mock('@/pages/Session', () => ({ SessionPage: () => null }))

vi.mock('@/app/data', async () => {
  const { createDataClient } = await import('@/lib/data')
  const base = 'data/'
  const json = (payload: unknown) => ({ ok: true, status: 200, json: async () => payload }) as unknown as Response
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const path = raw.startsWith(base) ? raw.slice(base.length) : raw
    env.calls.push(path)
    if (env.autoResolve) return json(env.respond(path))
    return new Promise<Response>((resolve, reject) => {
      const signal = init?.signal
      const fail = () => {
        env.aborted.push(path)
        reject(new Error('запрос прерван: ' + path))
      }
      if (signal?.aborted) {
        fail()
        return
      }
      signal?.addEventListener('abort', fail, { once: true })
      env.pending.push({ path, resolve: () => resolve(json(env.respond(path))) })
    })
  }
  const make = () => createDataClient({ base, fetch: fetchStub as unknown as typeof fetch, timeoutMs: 0 })
  let client = make()
  env.resetClient = () => {
    env.calls.length = 0
    env.aborted.length = 0
    env.pending.length = 0
    client = make()
  }
  env.loadCourse = async () => {
    await client.course()
  }
  env.resolvePending = () => {
    const list = env.pending.splice(0)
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

vi.mock('@/app/store', async () => {
  const React = await import('react')
  const subscribe = (listener: () => void) => {
    env.listeners.add(listener)
    return () => {
      env.listeners.delete(listener)
    }
  }
  const getSnapshot = () => env.state as AppState
  env.update = (fn) => {
    const prev = env.state as AppState
    const next = fn(prev)
    if (next !== prev) {
      env.state = next
      for (const listener of [...env.listeners]) listener()
    }
    return next
  }
  return {
    useStore: () => {
      const state = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
      return { state, update: env.update }
    },
  }
})

vi.mock('@/app/router', async () => {
  const React = await import('react')
  const subscribe = (listener: () => void) => {
    env.routeListeners.add(listener)
    return () => {
      env.routeListeners.delete(listener)
    }
  }
  const getSnapshot = () => env.route
  return {
    useRoute: () => React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot),
    navigate: (to: string) => {
      env.navCalls.push(to)
      // Как hashchange в браузере: маршрут меняется отдельной задачей после клика.
      setTimeout(() => {
        const path = to.split('?')[0]
        env.route = { path, segments: path.split('/').filter(Boolean) }
        for (const listener of [...env.routeListeners]) listener()
      }, 15)
    },
    Link: ({ to, children, ...props }: { to: string; children?: unknown }) =>
      React.createElement('a', { href: '#' + (to.startsWith('/') ? to : '/' + to), ...props }, children as never),
  }
})

vi.mock('@/app/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      lang: 'ru' as const,
      t: (key: string, vars?: Record<string, string | number>) => actual.translate('ru', key, vars),
      plural: (n: number, key: string, vars?: Record<string, string | number>) => actual.plural('ru', n, key, vars),
    }),
  }
})

vi.mock('@/lib/draft-loader', () => ({
  readCourseDrafts: () => env.drafts,
  preloadDraftModules: () => Promise.resolve(),
}))

vi.mock('@/lib/audio', () => ({
  useSoundPrefs: () => ({
    enabled: env.soundEnabled,
    rate: 1,
    setEnabled: () => {},
    setRate: () => {},
  }),
  loadAudioManifest: () => {
    env.manifestCalls += 1
    return Promise.resolve(null)
  },
}))

import { useRoute } from '@/app/router'
import { CoursePage } from '@/pages/Course'
import { SessionPrefetch } from './SessionPrefetch'

function answerFor(path: string): unknown {
  if (path === 'course.json') return COURSE
  if (path === 'endings.json') return { groups: [] }
  if (path === 'stems.json') return {}
  if (path.startsWith('words/')) return { id: path.slice('words/'.length, -'.json'.length), words: [] }
  if (path.startsWith('morph/')) return { id: path.slice('morph/'.length, -'.json'.length), items: [] }
  if (path.startsWith('quiz/')) return { id: path.slice('quiz/'.length, -'.json'.length), items: [] }
  throw new Error('лишний запрос данных: ' + path)
}

function TestApp() {
  const route = useRoute()
  if (route.segments[0] === 'lesson') {
    return h('div', null, h('span', { 'data-testid': 'session' }, 'session'), h(SessionPrefetch, { kind: 'lesson' }))
  }
  return h(CoursePage)
}

/** Планировщик простоя окна: колбэки копятся и запускаются вручную — как requestIdleCallback в браузере. */
function installIdle() {
  const win = (globalThis as unknown as { window: Record<string, unknown> }).window
  env.idleItems.clear()
  env.idleRegistered = 0
  env.idleSeq = 0
  win.requestIdleCallback = (run: () => void) => {
    env.idleRegistered += 1
    const id = ++env.idleSeq
    env.idleItems.set(id, { run, cancelled: false })
    return id
  }
  win.cancelIdleCallback = (id: number) => {
    const item = env.idleItems.get(id)
    if (item) item.cancelled = true
  }
  return {
    pending(): number {
      return [...env.idleItems.values()].filter((item) => !item.cancelled).length
    },
    runAll(): void {
      const items = [...env.idleItems.entries()]
      env.idleItems.clear()
      for (const [, item] of items) if (!item.cancelled) item.run()
    },
  }
}

function dayKeyOf(date: Date): string {
  return (
    date.getFullYear() +
    '-' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(date.getDate()).padStart(2, '0')
  )
}

function yesterdayKey(): string {
  const d = new Date()
  return dayKeyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12))
}

let client: TestClient

async function setup() {
  client = await mountClient()
  return installIdle()
}

beforeEach(async () => {
  installTestDom()
  env.calls.length = 0
  env.aborted.length = 0
  env.pending.length = 0
  env.navCalls.length = 0
  env.listeners.clear()
  env.routeListeners.clear()
  env.route = { path: '/', segments: [] }
  env.state = blankState()
  env.respond = answerFor
  env.autoResolve = true
  env.soundEnabled = true
  env.manifestCalls = 0
  env.resetClient()
  // course.json приложение загружает до отрисовки главной: кладём его в кэш и не считаем запросом.
  await env.loadCourse()
  env.calls.length = 0
  env.autoResolve = false
  vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => setTimeout(() => cb(Date.now()), 0))
  vi.stubGlobal('cancelAnimationFrame', (id: unknown) => clearTimeout(id as ReturnType<typeof setTimeout>))
})

afterEach(async () => {
  await cleanupTestClients()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('главная + онбординг: клик по главной кнопке не отменяет идущую предзагрузку (S1)', () => {
  it('«Начать первый урок» при идущей idle-предзагрузке: файлы урока не отменяются и не запрашиваются заново', async () => {
    env.state = blankState()
    const idle = await setup()
    await client.render(h(TestApp))
    expect(client.hasButton('Начать первый урок')).toBe(true)
    expect(env.idleRegistered).toBe(2)
    expect(env.calls).toEqual([])

    // Простой наступил: предзагрузка первого урока A1 пошла в сеть и ещё в полёте.
    idle.runAll()
    await client.settle(5)
    expect([...env.calls].sort()).toEqual(LESSON_FILES)
    expect(env.aborted).toEqual([])

    // Клик: онбординг ставит уровень a1 и просит переход на вступление урока. Маршрут по хэшу
    // меняется отдельной задачей, поэтому главная успевает перерисоваться ещё на '/' с level = a1.
    await client.clickButton('Начать первый урок')
    await client.settle(2)
    expect((env.state as AppState).level).toBe('a1')
    expect(env.navCalls).toEqual(['/lesson/greetings/1?intro=1'])
    expect(env.aborted).toEqual([])
    expect([...env.calls].sort()).toEqual(LESSON_FILES)
    expect(env.idleRegistered).toBe(2)

    // Приходит hashchange: главная размонтируется, SessionPrefetch встаёт с тем же ключом.
    await client.settle(40)
    expect(client.hasTestId('session')).toBe(true)
    expect(env.aborted).toEqual([])
    expect([...env.calls].sort()).toEqual(LESSON_FILES)
    expect(env.idleRegistered).toBe(2)

    // Файлы догружаются теми же запросами, что уже были в полёте: дублей и отмен нет.
    env.resolvePending()
    await client.settle(10)
    expect([...env.calls].sort()).toEqual(LESSON_FILES)
    expect(env.aborted).toEqual([])
  })

  it('смена уровня a1→a2 на главной: старая предзагрузка отменяется, новая стартует только по idle', async () => {
    const yesterday = yesterdayKey()
    env.state = blankState({ level: 'a1', streak: 2, lastDay: yesterday, days: { [yesterday]: 5 } })
    const idle = await setup()
    await client.render(h(TestApp))
    expect(env.idleRegistered).toBe(2)
    idle.runAll()
    await client.settle(5)
    // S-4: «Тренировка дня» греет только тему следующего урока (1 файл слов), не все темы уровня.
    expect([...env.calls].sort()).toEqual(LESSON_FILES)
    expect(env.aborted).toEqual([])

    // Ключ предзагрузки меняется (уровень a2) — старая загрузка снимается, запросы отменяются.
    await client.act(async () => {
      env.update((s) => setLevel(s, 'a2'))
    })
    await client.settle(5)
    expect((env.state as AppState).level).toBe('a2')
    expect([...new Set(env.aborted)].sort()).toEqual(LESSON_FILES)
    expect(env.calls.length).toBe(LESSON_FILES.length)
    expect(env.idleRegistered).toBe(3)

    // Новая предзагрузка — только по idle: тема следующего урока та же (ключ сменился из-за уровня).
    idle.runAll()
    await client.settle(5)
    expect([...env.calls.slice(LESSON_FILES.length)].sort()).toEqual(LESSON_FILES)
    env.resolvePending()
    await client.settle(10)
    expect(env.aborted.length).toBe(LESSON_FILES.length)
  })

  it('манифест озвучки: при включённом звуке запрашивается один раз после готовности главной и idle, при выключенном — ни разу', async () => {
    env.state = blankState()
    env.soundEnabled = true
    env.manifestCalls = 0
    const idle = await setup()
    await client.render(h(TestApp))
    expect(client.hasButton('Начать первый урок')).toBe(true)
    // Два ожидания простоя: предзагрузка занятия и ранняя загрузка манифеста озвучки.
    expect(env.idleRegistered).toBe(2)
    expect(env.manifestCalls).toBe(0)

    idle.runAll()
    await client.settle(5)
    expect(env.manifestCalls).toBe(1)

    // Повторный простой не запускает манифест заново.
    idle.runAll()
    await client.settle(5)
    expect(env.manifestCalls).toBe(1)

    await client.unmount()

    // Звук выключен: планируется только предзагрузка данных, манифест не запрашивается.
    env.soundEnabled = false
    env.manifestCalls = 0
    const offIdle = await setup()
    await client.render(h(TestApp))
    expect(env.idleRegistered).toBe(1)
    expect(offIdle.pending()).toBe(1)
    expect(env.manifestCalls).toBe(0)
    offIdle.runAll()
    await client.settle(5)
    expect(env.manifestCalls).toBe(0)
  })
})
