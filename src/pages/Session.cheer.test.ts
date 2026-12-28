import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { translate } from '@/app/i18n'
import { blankState, todayKey } from '@/lib/store'
import type { AppState, Course, Lang, Word } from '@/lib/types'

// Страница занятия рендерится через минимальный прогон хуков (как в Session.summary-achievements.test.ts):
// проверяется поведение тоста цели дня — присутствие в постоянном слоте под шапкой, доступные
// атрибуты, показ ровно один раз при переходе цели в «выполнена» и скрытие по таймеру.
const mocks = vi.hoisted(() => {
  const course = {
    version: 1,
    lessonSize: 10,
    lessonsPerCategory: 4,
    categories: [{ id: 'a', icon: 'A', grammar: 'g', kk: 'А', name: { ru: 'Тема А', en: 'Topic A' }, level: 'a1' }],
    grammar: [],
  } as unknown as Course
  return {
    course,
    state: null as unknown as AppState,
    data: null as unknown,
    error: false,
    segments: ['practice', 'cards', 'a'] as string[],
    update: (updater: (s: AppState) => AppState): void => {
      mocks.state = updater(mocks.state)
    },
  }
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  dataClient: {},
  useAsync: () => ({ data: mocks.data, loading: false, error: mocks.error, retry: () => {} }),
}))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state, update: mocks.update }),
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ segments: mocks.segments }),
  navigate: () => {},
  Link: 'a',
}))

vi.mock('@/components/SpeakButton', () => ({
  SpeakButton: () => null,
  speak: () => {},
  useKazakhVoice: () => null,
}))

vi.mock('@/lib/audio', () => ({
  hasAudioClips: () => false,
  loadAudioManifest: async () => null,
  playAudioClip: () => {},
  resolveClipUrl: () => null,
  useAudioManifest: () => ({ manifest: null, settled: true }),
  useSoundPrefs: () => ({ enabled: true, rate: 1, setEnabled: () => {}, setRate: () => {} }),
}))

vi.mock('@/lib/explain.js', () => ({
  createExplainer: () => ({}),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: fakeUseState,
    useEffect: fakeUseEffect,
    useRef: fakeUseRef,
    useMemo: fakeUseMemo,
    useCallback: fakeUseCallback,
  }
})

vi.mock('@/app/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/i18n')>()
  const cache = new Map<
    Lang,
    {
      lang: Lang
      t: (key: string, vars?: Record<string, string | number>) => string
      plural: (n: number, key: string) => string
    }
  >()
  return {
    ...actual,
    useI18n: () => {
      const lang = activeHooks.lang
      let api = cache.get(lang)
      if (!api) {
        api = {
          lang,
          t: (key: string, vars?: Record<string, string | number>) => actual.translate(lang, key, vars),
          plural: (n: number, key: string) => actual.plural(lang, n, key),
        }
        cache.set(lang, api)
      }
      return api
    },
  }
})

import { SessionPage } from './Session'

type Deps = readonly unknown[] | undefined

interface EffectSlot {
  kind: 'effect'
  deps: Deps
  cleanup?: (() => void) | void
}
interface StateSlot {
  kind: 'state'
  value: unknown
}
interface RefSlot {
  kind: 'ref'
  box: { current: unknown }
}
interface MemoSlot {
  kind: 'memo'
  value: unknown
  deps: Deps
}
interface CallbackSlot {
  kind: 'callback'
  value: unknown
  deps: Deps
}
type Slot = EffectSlot | StateSlot | RefSlot | MemoSlot | CallbackSlot

interface HookState {
  lang: Lang
  slots: Slot[]
  index: number
  effects: (() => void)[]
  dirty: boolean
}

let activeHooks: HookState = { lang: 'ru', slots: [], index: 0, effects: [], dirty: false }

function sameDeps(a: Deps, b: Deps): boolean {
  if (a === undefined || b === undefined) return false
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) if (!Object.is(a[i], b[i])) return false
  return true
}

function fakeUseState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
  const ctx = activeHooks
  const at = ctx.index++
  let slot = ctx.slots[at] as StateSlot | undefined
  if (!slot) {
    slot = { kind: 'state', value: typeof initial === 'function' ? (initial as () => T)() : initial }
    ctx.slots[at] = slot
  }
  const set = (next: T | ((prev: T) => T)): void => {
    const prev = slot.value as T
    const value = typeof next === 'function' ? (next as (prev: T) => T)(prev) : next
    if (!Object.is(prev, value)) {
      slot.value = value
      ctx.dirty = true
    }
  }
  return [slot.value as T, set]
}

function fakeUseRef<T>(initial: T): { current: T } {
  const ctx = activeHooks
  const at = ctx.index++
  let slot = ctx.slots[at] as RefSlot | undefined
  if (!slot) {
    slot = { kind: 'ref', box: { current: initial } }
    ctx.slots[at] = slot
  }
  return slot.box as { current: T }
}

function fakeUseMemo<T>(factory: () => T, deps?: readonly unknown[]): T {
  const ctx = activeHooks
  const at = ctx.index++
  const existing = ctx.slots[at] as MemoSlot | undefined
  if (existing && existing.kind === 'memo' && deps !== undefined && sameDeps(existing.deps, deps)) {
    return existing.value as T
  }
  const value = factory()
  ctx.slots[at] = { kind: 'memo', value, deps }
  return value
}

function fakeUseCallback<T extends (...args: never[]) => unknown>(fn: T, deps?: readonly unknown[]): T {
  const ctx = activeHooks
  const at = ctx.index++
  const existing = ctx.slots[at] as CallbackSlot | undefined
  if (existing && existing.kind === 'callback' && deps !== undefined && sameDeps(existing.deps, deps)) {
    return existing.value as T
  }
  ctx.slots[at] = { kind: 'callback', value: fn, deps }
  return fn
}

function fakeUseEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void {
  const ctx = activeHooks
  const at = ctx.index++
  const existing = ctx.slots[at] as EffectSlot | undefined
  const shouldRun = !existing || existing.kind !== 'effect' || deps === undefined || !sameDeps(existing.deps, deps)
  if (!shouldRun) return
  const slot: EffectSlot = existing && existing.kind === 'effect' ? existing : { kind: 'effect', deps }
  slot.deps = deps
  ctx.slots[at] = slot
  ctx.effects.push(() => {
    if (typeof slot.cleanup === 'function') slot.cleanup()
    slot.cleanup = effect()
  })
}

function renderStable<P>(ctx: HookState, Component: (props: P) => ReactNode, props: P): ReactNode {
  for (let pass = 0; pass < 60; pass += 1) {
    activeHooks = ctx
    ctx.index = 0
    ctx.dirty = false
    const tree = Component(props)
    const pending = ctx.effects.splice(0)
    for (const effect of pending) effect()
    if (!ctx.dirty) return tree
  }
  throw new Error('рендер не стабилизировался за 60 проходов')
}

interface Mounted {
  tree: ReactNode
  act: (fn: () => void) => void
  rerender: () => void
}

function mountSession(lang: Lang = 'ru'): Mounted {
  const ctx: HookState = { lang, slots: [], index: 0, effects: [], dirty: false }
  const mounted: Mounted = {
    tree: renderStable(ctx, (props: { kind: 'practice' }) => SessionPage(props), { kind: 'practice' }),
    act(fn: () => void) {
      activeHooks = ctx
      fn()
      ctx.dirty = true
      mounted.tree = renderStable(ctx, (props: { kind: 'practice' }) => SessionPage(props), { kind: 'practice' })
    },
    rerender() {
      ctx.dirty = true
      mounted.tree = renderStable(ctx, (props: { kind: 'practice' }) => SessionPage(props), { kind: 'practice' })
    },
  }
  return mounted
}

function flatten(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) flatten(child, out)
    return out
  }
  if (!isValidElement(node)) return out
  out.push(node)
  const props = node.props as { children?: ReactNode } | null
  if (props && props.children !== undefined) flatten(props.children, out)
  return out
}

/** Путь от корня до первого элемента, удовлетворяющего условию (включая его). */
function findPath(node: ReactNode, predicate: (el: ReactElement) => boolean): ReactElement[] | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findPath(child, predicate)
      if (found) return found
    }
    return null
  }
  if (!isValidElement(node)) return null
  if (predicate(node)) return [node]
  const props = node.props as { children?: ReactNode } | null
  if (!props || props.children === undefined) return null
  const children = Array.isArray(props.children) ? props.children : [props.children]
  for (const child of children) {
    const found = findPath(child, predicate)
    if (found) return [...found, node].reverse()
  }
  return null
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode } | null
    return props ? textOf(props.children) : ''
  }
  return ''
}

function classList(el: ReactElement): string[] {
  const props = el.props as { className?: unknown } | null
  return typeof props?.className === 'string' ? props.className.split(/\s+/).filter(Boolean) : []
}

function tagNameOf(el: ReactElement): string {
  return typeof el.type === 'string' ? el.type : (el.type as { name?: string } | null)?.name ?? ''
}

const WORD: Word[] = Array.from({ length: 20 }, (_, i) => ({
  id: 'a:w' + i,
  catId: 'a',
  kk: 'сөз' + i,
  ex: 'сөз' + i + ' мысал',
  ru: { w: 'слово' + i, ex: 'пример' + i },
  en: { w: 'word' + i, ex: 'example' + i },
}))

const SESSION_DATA = {
  endings: { groups: [] },
  stems: {},
  content: { words: WORD, morph: [], quiz: [] },
}

interface FakeTimer {
  id: number
  fn: () => void
  ms: number
  cleared: boolean
}

const timers: FakeTimer[] = []
let timerSeq = 0

function stubEnv() {
  const storage = new Map<string, string>()
  const win = {
    location: { href: 'https://learn.qazaqstan.world/practice/cards/a', hash: '' },
    dispatchEvent: vi.fn(),
    scrollTo: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout: (fn: () => void, ms?: number): number => {
      timerSeq += 1
      timers.push({ id: timerSeq, fn, ms: ms ?? 0, cleared: false })
      return timerSeq
    },
    clearTimeout: (id: number): void => {
      const timer = timers.find((item) => item.id === id)
      if (timer) timer.cleared = true
    },
  }
  vi.stubGlobal('localStorage', {
    getItem: (key: string): string | null => storage.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      storage.set(key, value)
    },
    removeItem: (key: string): void => {
      storage.delete(key)
    },
  })
  vi.stubGlobal('window', win)
  // Эквивалентная замена window.setTimeout на setTimeout в продукте не должна ломать тест.
  vi.stubGlobal('setTimeout', win.setTimeout)
  vi.stubGlobal('clearTimeout', win.clearTimeout)
  return win
}

function todayState(count: number, goal = 1): AppState {
  return blankState({ goal, days: count > 0 ? { [todayKey()]: count } : {} })
}

function setup(state: AppState, data: unknown = SESSION_DATA, error = false) {
  mocks.state = state
  mocks.data = data
  mocks.error = error
  mocks.segments = ['practice', 'cards', 'a']
  stubEnv()
  timers.length = 0
  return mountSession()
}

const CHEER_TEXT = translate('ru', 'lesson.daily.cheer')

function isToast(el: ReactElement): boolean {
  const props = el.props as { role?: unknown; 'aria-live'?: unknown } | null
  return props?.role === 'status' && props['aria-live'] === 'polite' && textOf(el).includes(CHEER_TEXT)
}

function toasts(tree: ReactNode): ReactElement[] {
  return flatten(tree).filter(isToast)
}

/** Постоянный слот тоста в потоке: div высотой h-12 перед <main>, не оверлей. */
function slotOf(tree: ReactNode): ReactElement | undefined {
  return flatten(tree).find((el) => {
    if (tagNameOf(el) !== 'div') return false
    const cls = classList(el)
    return cls.includes('h-12') && cls.includes('shrink-0') && cls.includes('pointer-events-none')
  })
}

function mainOf(tree: ReactNode): ReactElement | undefined {
  return flatten(tree).find((el) => tagNameOf(el) === 'main')
}

function headerOf(tree: ReactNode): ReactElement | undefined {
  return flatten(tree).find((el) => tagNameOf(el) === 'SessionHeader')
}

function pathHasOverlay(path: ReactElement[]): boolean {
  return path.some((el) => {
    const cls = classList(el)
    return cls.includes('fixed') || cls.includes('absolute')
  })
}

beforeEach(() => {
  mocks.error = false
})

afterEach(() => {
  vi.unstubAllGlobals()
  timers.length = 0
})

describe('занятие: тост цели дня не перекрывает варианты, «Дальше» и текст задания', () => {
  it('тост живёт в постоянном слоте под шапкой и до main: h-12, shrink-0, pointer-events-none, без fixed', () => {
    const page = setup(todayState(0))
    const tree = page.tree
    const slot = slotOf(tree)
    expect(slot, 'постоянный слот тоста (h-12 shrink-0 pointer-events-none) не найден').toBeDefined()
    const slotCls = classList(slot as ReactElement)
    expect(slotCls).not.toContain('fixed')
    expect(slotCls).not.toContain('absolute')
    const elements = flatten(tree)
    const headerAt = elements.indexOf(headerOf(tree) as ReactElement)
    const slotAt = elements.indexOf(slot as ReactElement)
    const mainAt = elements.indexOf(mainOf(tree) as ReactElement)
    expect(headerAt, 'шапка занятия не найдена').toBeGreaterThanOrEqual(0)
    expect(mainAt, 'main занятия не найден').toBeGreaterThanOrEqual(0)
    expect(slotAt, 'слот должен идти после шапки').toBeGreaterThan(headerAt)
    expect(slotAt, 'слот должен идти до main').toBeLessThan(mainAt)

    // main не резервирует место под тост снизу и не зависит от показа тоста.
    const mainCls = classList(mainOf(tree) as ReactElement)
    expect(mainCls).not.toContain('pb-24')
    expect(mainCls).not.toContain('cheer')
    // Слот постоянный: без тоста в нём пусто, но он в разметке.
    expect(toasts(tree)).toEqual([])
    expect(findPath(tree, (el) => el === slot)).toBeTruthy()
    expect(pathHasOverlay(findPath(tree, (el) => el === slot) ?? [])).toBe(false)
    // Старый fixed-оверлей тоста не вернулся.
    for (const el of flatten(tree)) {
      expect(classList(el)).not.toEqual(expect.arrayContaining(['fixed', 'inset-x-0', 'bottom-4']))
    }
  })

  it('тост перехода цели: role=status, aria-live=polite, motion-safe анимация, показ ровно один раз до 4,5 с', () => {
    const page = setup(todayState(0))
    const mainBefore = mainOf(page.tree) as ReactElement
    expect(toasts(page.tree)).toEqual([])

    // Цель дня выполнена: переход false → true показывает тост.
    mocks.state = { ...mocks.state, days: { ...mocks.state.days, [todayKey()]: 1 } }
    const timersBefore = timers.length
    page.rerender()

    const shown = toasts(page.tree)
    expect(shown, 'тост цели дня должен появиться при достижении цели').toHaveLength(1)
    const toast = shown[0]
    const slot = slotOf(page.tree) as ReactElement
    expect(slot, 'слот тоста должен оставаться на месте').toBeDefined()
    expect(classList(slot)).toEqual(expect.arrayContaining(['h-12', 'shrink-0', 'pointer-events-none']))
    const toastPath = findPath(page.tree, (el) => el === toast) ?? []
    expect(toastPath, 'тост должен рендериться внутри постоянного слота').toContain(slot)
    expect(pathHasOverlay(toastPath), 'тост не должен быть fixed/absolute оверлеем').toBe(false)
    expect(textOf(toast).split(CHEER_TEXT)).toHaveLength(2) // текст ровно один раз
    // main и слот не изменили классы от показа тоста.
    expect(classList(mainOf(page.tree) as ReactElement)).toEqual(classList(mainBefore))

    // Анимация только при разрешённом движении (reduced-motion не ломает показ).
    const pill = flatten(toast).find((el) => tagNameOf(el) === 'p')
    expect(pill, 'плашка тоста не найдена').toBeDefined()
    const pillCls = classList(pill as ReactElement)
    // Имена утилит собираем из частей: Tailwind v4 сканирует и тестовые файлы,
    // и литеральные bare-токены добавили бы в собранный CSS неиспользуемые правила.
    const j = (...parts: string[]): string => parts.join('-')
    const motionUtilities = [j('animate', 'in'), j('fade', 'in', '0'), j('slide', 'in', 'from', 'bottom', '2')]
    expect(pillCls).toEqual(expect.arrayContaining(motionUtilities.map((name) => `motion-safe:${name}`)))
    for (const bare of motionUtilities) expect(pillCls).not.toContain(bare)

    // Таймер скрытия: один, положительный и не больше 4,5 с.
    const created = timers.slice(timersBefore)
    expect(created, 'таймер скрытия тоста не создан').toHaveLength(1)
    expect(created[0].ms).toBeGreaterThan(0)
    expect(created[0].ms).toBeLessThanOrEqual(4500)

    // Повторный рендер при выполненной цели не дублирует тост и не запускает новый таймер.
    page.rerender()
    expect(toasts(page.tree)).toHaveLength(1)
    expect(timers.slice(timersBefore)).toHaveLength(1)

    // Таймер скрывает тост.
    page.act(() => created[0].fn())
    expect(toasts(page.tree)).toEqual([])
    expect(slotOf(page.tree), 'слот остаётся после скрытия тоста').toBeDefined()

    // Следующий ответ в тот же день (цель по-прежнему выполнена) тост повторно не показывает.
    mocks.state = { ...mocks.state, days: { ...mocks.state.days, [todayKey()]: 2 } }
    page.rerender()
    expect(toasts(page.tree), 'тост показывается ровно один раз за переход цели').toEqual([])
    expect(timers.slice(timersBefore)).toHaveLength(1)
  })

  it('если цель уже выполнена при открытии занятия, тост не показывается', () => {
    const page = setup(todayState(1))
    expect(toasts(page.tree)).toEqual([])
    expect(timers).toEqual([])
    expect(slotOf(page.tree), 'слот тоста виден и без показа').toBeDefined()
  })

  it('слот под шапкой сохраняется в состояниях загрузки и ошибки', () => {
    const loading = setup(todayState(0), null, false)
    expect(slotOf(loading.tree), 'слот в состоянии загрузки не найден').toBeDefined()
    const loadingEls = flatten(loading.tree)
    expect(loadingEls.indexOf(headerOf(loading.tree) as ReactElement)).toBeLessThan(
      loadingEls.indexOf(slotOf(loading.tree) as ReactElement),
    )
    expect(loadingEls.indexOf(slotOf(loading.tree) as ReactElement)).toBeLessThan(
      loadingEls.indexOf(mainOf(loading.tree) as ReactElement),
    )

    const failed = setup(todayState(0), null, true)
    expect(slotOf(failed.tree), 'слот в состоянии ошибки не найден').toBeDefined()
    const errEls = flatten(failed.tree)
    expect(errEls.indexOf(slotOf(failed.tree) as ReactElement)).toBeLessThan(
      errEls.indexOf(mainOf(failed.tree) as ReactElement),
    )
  })
})
