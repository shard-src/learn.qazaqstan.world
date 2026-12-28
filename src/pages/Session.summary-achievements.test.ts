import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SUMMARY_OPEN_EVENT } from '@/components/AchievementsToast'
import { ACHIEVEMENTS_KEY, collectNewAchievements, unlockedAchievements } from '@/lib/achievements'
import { blankState, gradeWord } from '@/lib/store'
import type { AppState, Course, Lang, Word } from '@/lib/types'

// Курс, состояние и данные подменяются целиком: страница занятия проверяется без загрузки данных
// и реального хранилища. Магазин обновляет состояние синхронно, как это делает приложение.
const mocks = vi.hoisted(() => {
  const course = {
    version: 1,
    lessonSize: 10,
    lessonsPerCategory: 4,
    categories: [
      {
        id: 'a',
        icon: 'A',
        grammar: 'g',
        kk: 'А',
        name: { ru: 'Тема А', en: 'Topic A' },
        level: 'a1',
      },
    ],
    grammar: [],
  } as unknown as Course
  const mocks = {
    course,
    state: null as unknown as AppState,
    data: null as unknown,
    segments: ['practice', 'cards', 'a'] as string[],
    onUpdate: null as null | ((next: AppState) => void),
    update: null as unknown as (updater: (s: AppState) => AppState) => void,
  }
  mocks.update = (updater: (s: AppState) => AppState): void => {
    mocks.state = updater(mocks.state)
    mocks.onUpdate?.(mocks.state)
  }
  return mocks
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  dataClient: {},
  useAsync: () => ({ data: mocks.data, loading: false, error: false, retry: () => {} }),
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
  const cache = new Map<Lang, { lang: Lang; t: (key: string, vars?: Record<string, string | number>) => string; plural: (n: number, key: string) => string }>()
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

import { SessionPage, Summary } from './Session'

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

function createHooks(lang: Lang = 'ru'): HookState {
  return { lang, slots: [], index: 0, effects: [], dirty: false }
}

let activeHooks: HookState = createHooks()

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
  ctx: HookState
  tree: ReactNode
  act: (fn: () => void) => ReactNode
  rerender: () => ReactNode
}

function mountComponent<P>(Component: (props: P) => ReactNode, props: P, lang: Lang = 'ru'): Mounted {
  const ctx = createHooks(lang)
  const mounted: Mounted = {
    ctx,
    tree: renderStable(ctx, Component, props),
    act(fn: () => void) {
      activeHooks = ctx
      fn()
      ctx.dirty = true
      mounted.tree = renderStable(ctx, Component, props)
      return mounted.tree
    },
    rerender() {
      ctx.dirty = true
      mounted.tree = renderStable(ctx, Component, props)
      return mounted.tree
    },
  }
  return mounted
}

function mountElement(el: ReactElement, lang: Lang = 'ru'): Mounted {
  const Component = el.type as unknown as (props: Record<string, unknown>) => ReactNode
  return mountComponent(Component, el.props as Record<string, unknown>, lang)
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

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (isValidElement(node)) {
    const props = node.props as { children?: ReactNode } | null
    return props ? textOf(props.children) : ''
  }
  return ''
}

function findElement(tree: ReactNode, predicate: (el: ReactElement) => boolean): ReactElement | undefined {
  return flatten(tree).find(predicate)
}

function hasFn(el: ReactElement, name: string): boolean {
  const props = el.props as Record<string, unknown> | null
  return !!props && typeof props[name] === 'function'
}

function rowCount(block: ReactElement): number {
  return flatten(block).filter((el) => el.type === 'li').length
}

const WORDS: Word[] = Array.from({ length: 60 }, (_, i) => ({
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
  content: { words: WORDS, morph: [], quiz: [] },
}

function announcedStorage(ids: string[] | null) {
  const data = new Map<string, string>()
  if (ids !== null) data.set(ACHIEVEMENTS_KEY, JSON.stringify({ v: 1, ids }))
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value)
    },
    removeItem: (key: string): void => {
      data.delete(key)
    },
  }
}

function announcedIds(storage: { data: Map<string, string> }): string[] {
  const raw = storage.data.get(ACHIEVEMENTS_KEY)
  return raw ? ((JSON.parse(raw) as { ids?: string[] }).ids ?? []) : []
}

function stubSessionEnv(storage: ReturnType<typeof announcedStorage>) {
  const dispatchEvent = vi.fn()
  const win = {
    location: { href: 'https://learn.qazaqstan.world/practice/cards/a', hash: '' },
    dispatchEvent,
    scrollTo: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  }
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', win)
  return { storage, dispatchEvent, win }
}

function setupSession(state: AppState, ids: string[] | null = [], data: unknown = SESSION_DATA, lang: Lang = 'ru') {
  mocks.state = state
  mocks.data = data
  mocks.segments = ['practice', 'cards', 'a']
  mocks.onUpdate = null
  const env = stubSessionEnv(announcedStorage(ids))
  const page = mountComponent<{ kind: 'practice' }>((props) => SessionPage(props), { kind: 'practice' }, lang)
  return { page, ...env }
}

function stageOf(page: Mounted): ReactElement {
  const el = findElement(page.tree, (item) => hasFn(item, 'onResult') && hasFn(item, 'onNext'))
  expect(el, 'экран задания не найден').toBeDefined()
  return el as ReactElement
}

function answerAll(
  page: Mounted,
  opts: { afterResult?: (index: number, total: number) => void } = {},
): void {
  for (let guard = 0; guard < 200; guard += 1) {
    const stage = stageOf(page)
    const session = (stage.props as { session: { tasks: unknown[]; index: number } }).session
    const total = session.tasks.length
    const index = session.index
    if (index >= total) break
    page.act(() => {
      ;(stage.props as { onResult: (ok: boolean) => void }).onResult(true)
    })
    opts.afterResult?.(index, total)
    const stage2 = stageOf(page)
    page.act(() => {
      ;(stage2.props as { onNext: () => void }).onNext()
    })
    if (index + 1 >= total) break
  }
}

function summaryOf(page: Mounted): ReactElement {
  const el = findElement(page.tree, (item) => item.type === Summary)
  expect(el, 'итог занятия не найден').toBeDefined()
  return el as ReactElement
}

function renderSummary(el: ReactElement, lang: Lang = 'ru'): Mounted {
  return mountElement(el, lang)
}

function summaryBlock(tree: ReactNode): ReactElement | undefined {
  return findElement(tree, (el) => (el.props as Record<string, unknown>)['data-summary-achievements'] === '')
}

function buttonByText(tree: ReactNode, text: string): ReactElement | undefined {
  return flatten(tree).find((el) => hasFn(el, 'onClick') && textOf(el).trim() === text)
}

/** Кнопка внутри открытого диалога подтверждения (Radix Dialog получает open и onOpenChange). */
function openDialogButton(tree: ReactNode, text: string): ReactElement | undefined {
  const dialog = flatten(tree).find((el) => {
    const props = el.props as { open?: boolean } | null
    return !!props && props.open === true && hasFn(el, 'onOpenChange')
  })
  return dialog ? buttonByText(dialog, text) : undefined
}

function answerAllExcept(page: Mounted, wrong: readonly number[]): void {
  const wrongSet = new Set(wrong)
  for (let guard = 0; guard < 200; guard += 1) {
    const stage = stageOf(page)
    const session = (stage.props as { session: { tasks: unknown[]; index: number } }).session
    const total = session.tasks.length
    const index = session.index
    if (index >= total) break
    page.act(() => {
      ;(stage.props as { onResult: (ok: boolean) => void }).onResult(!wrongSet.has(index))
    })
    const stage2 = stageOf(page)
    page.act(() => {
      ;(stage2.props as { onNext: () => void }).onNext()
    })
    if (index + 1 >= total) break
  }
}

function setupLessonSession(state: AppState, ids: string[] | null = [], data: unknown = SESSION_DATA, lang: Lang = 'ru') {
  mocks.state = state
  mocks.data = data
  mocks.segments = ['lesson', 'a', '1']
  mocks.onUpdate = null
  const env = stubSessionEnv(announcedStorage(ids))
  const page = mountComponent<{ kind: 'lesson' }>((props) => SessionPage(props), { kind: 'lesson' }, lang)
  return { page, ...env }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('итог занятия: достижения, открытые за занятие, попадают в блок итога', () => {
  it('достижение, открытое последним ответом (плашка уже объявила), попадает в блок итога', () => {
    const { page, storage, dispatchEvent } = setupSession(blankState({ goal: 20 }), [])
    answerAll(page, {
      afterResult: (index, total) => {
        if (index + 1 !== total) return
        const opened = { ...mocks.state, streak: 7 }
        mocks.state = opened
        collectNewAchievements(opened)
        page.rerender()
      },
    })

    const summary = summaryOf(page)
    const child = renderSummary(summary)
    const block = summaryBlock(child.tree)
    expect(block, 'блок достижений не найден в итоге занятия').toBeDefined()
    const text = textOf(block as ReactElement)
    expect(text).toContain('Достижение открыто')
    expect(text).toContain('7 дней подряд')
    expect(rowCount(block as ReactElement)).toBe(1)
    expect(announcedIds(storage)).toEqual(['streak7'])
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    expect((dispatchEvent.mock.calls[0]?.[0] as Event).type).toBe(SUMMARY_OPEN_EVENT)
    expect(collectNewAchievements(mocks.state)).toEqual([])
  })

  it('достижение, открытое в середине занятия, попадает в блок итога', () => {
    const { page, storage } = setupSession(blankState({ goal: 20 }), [])
    answerAll(page, {
      afterResult: (index) => {
        if (index !== 2) return
        const opened = { ...mocks.state, streak: 7 }
        mocks.state = opened
        collectNewAchievements(opened)
        page.rerender()
      },
    })

    const child = renderSummary(summaryOf(page))
    const block = summaryBlock(child.tree)
    expect(block, 'блок достижений не найден в итоге занятия').toBeDefined()
    expect(textOf(block as ReactElement)).toContain('7 дней подряд')
    expect(announcedIds(storage)).toEqual(['streak7'])
  })

  it('ещё не объявленное достижение показывается один раз, а collectNewAchievements на итоге помечает его объявленным', () => {
    const { page, storage } = setupSession(blankState({ goal: 20 }), [])
    answerAll(page, {
      afterResult: (index, total) => {
        if (index + 1 !== total) return
        mocks.state = { ...mocks.state, streak: 7 }
        page.rerender()
      },
    })

    const child = renderSummary(summaryOf(page))
    const block = summaryBlock(child.tree)
    expect(block, 'блок достижений не найден в итоге занятия').toBeDefined()
    const text = textOf(block as ReactElement)
    // Одно достижение — строка «Достижение открыто», а не список с дублем.
    expect(text).toContain('Достижение открыто')
    expect(text).not.toContain('Новые достижения')
    expect(text).toContain('7 дней подряд')
    expect(rowCount(block as ReactElement)).toBe(1)
    expect(announcedIds(storage)).toEqual(['streak7'])
    expect(collectNewAchievements(mocks.state)).toEqual([])
  })

  it('достижения, открытые до начала занятия, в блок не попадают', () => {
    const initial = { ...blankState({ goal: 20 }), streak: 7 }
    const { page, storage } = setupSession(initial, ['streak7'])
    answerAll(page)

    const child = renderSummary(summaryOf(page))
    expect(summaryBlock(child.tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
  })

  it('снимок обновляется на старте занятия после загрузки данных: старое достижение не становится новым', () => {
    const { page, storage } = setupSession(blankState({ goal: 20 }), ['streak7'], null)
    expect(findElement(page.tree, (el) => hasFn(el, 'onResult'))).toBeUndefined()
    // Пока данные грузились, достижение уже было открыто (например, в другой вкладке).
    mocks.state = { ...mocks.state, streak: 7 }
    mocks.data = SESSION_DATA
    page.rerender()

    answerAll(page)
    const child = renderSummary(summaryOf(page))
    expect(summaryBlock(child.tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
  })

  it('после «Пройти ещё раз» достижения первой попытки не показываются', () => {
    const { page, storage } = setupSession(blankState({ goal: 20 }), [])
    answerAll(page, {
      afterResult: (index, total) => {
        if (index + 1 !== total) return
        const opened = { ...mocks.state, streak: 7 }
        mocks.state = opened
        collectNewAchievements(opened)
        page.rerender()
      },
    })

    const summary = summaryOf(page)
    const first = renderSummary(summary)
    const firstBlock = summaryBlock(first.tree)
    expect(firstBlock, 'блок достижений не найден в первой попытке').toBeDefined()
    expect(textOf(firstBlock as ReactElement)).toContain('7 дней подряд')

    // В приложении ответы записывают слова в state.words; здесь отмечаем слова первой попытки,
    // чтобы повтор собрал новые карточки из оставшегося пула.
    const session = (summary.props as { session: { tasks: { word?: { id: string } }[] } }).session
    const words = { ...mocks.state.words }
    for (const task of session.tasks) {
      if (task.word) {
        words[task.word.id] = { l: 1, n: 1, c: 1, w: 0, due: Date.now() + 86_400_000, t: Date.now() }
      }
    }
    mocks.state = { ...mocks.state, words }
    page.rerender()

    page.act(() => {
      ;(summary.props as { onAgain: () => void }).onAgain()
    })
    // Вторая попытка: новых достижений нет, первая уже была в снимке на её старте.
    answerAll(page)
    const second = renderSummary(summaryOf(page))
    expect(summaryBlock(second.tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
  })

  it('первый запуск (ключа нет): журнал пишется без уведомлений, достижение с начала занятия в блок не попадает', () => {
    const initial = { ...blankState({ goal: 20 }), streak: 7 }
    const { page, storage } = setupSession(initial, null)
    answerAll(page)

    const child = renderSummary(summaryOf(page))
    expect(summaryBlock(child.tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
    expect(collectNewAchievements(mocks.state)).toEqual([])
  })

  it('сбой записи в журнал: collect возвращает [] и не бросает, блок без новых достижений не рисуется', () => {
    const base = announcedStorage([])
    let writes = 0
    const storage = {
      data: base.data,
      getItem: base.getItem,
      removeItem: base.removeItem,
      setItem: (_key: string, _value: string): void => {
        writes += 1
        throw new Error('quota')
      },
    }
    const initial = { ...blankState({ goal: 20 }), streak: 7 }
    mocks.state = initial
    mocks.data = SESSION_DATA
    mocks.segments = ['practice', 'cards', 'a']
    mocks.onUpdate = null
    stubSessionEnv(storage as unknown as ReturnType<typeof announcedStorage>)
    const page = mountComponent<{ kind: 'practice' }>((props) => SessionPage(props), { kind: 'practice' }, 'ru')
    answerAll(page)

    const child = renderSummary(summaryOf(page))
    expect(summaryBlock(child.tree)).toBeUndefined()
    expect(writes).toBeGreaterThanOrEqual(1)
  })

  it('после «Начать заново» второй итог не показывает достижения первой попытки', () => {
    // Окружение теста — Node: диалогу подтверждения нужен только activeElement документа.
    vi.stubGlobal('document', { activeElement: null })
    vi.stubGlobal('HTMLElement', class {})
    const { page, storage } = setupLessonSession(blankState({ goal: 20 }), [])
    const stage = stageOf(page)
    expect((stage.props as { onIntro?: () => void }).onIntro, 'кнопка «Вступление» недоступна').toBeTypeOf('function')
    // Первая попытка: один ответ, затем достижение открывается и его объявляет плашка.
    page.act(() => {
      ;(stage.props as { onResult: (ok: boolean) => void }).onResult(true)
    })
    const opened = { ...mocks.state, streak: 7 }
    mocks.state = opened
    collectNewAchievements(opened)
    page.rerender()

    // «Вступление» посреди занятия: в черновике уже есть ответ, поэтому «Начать заново» спрашивает подтверждение.
    const during = stageOf(page)
    page.act(() => {
      ;(during.props as { onIntro: () => void }).onIntro()
    })
    const intro = findElement(page.tree, (item) => hasFn(item, 'onStart') && hasFn(item, 'onResume'))
    expect(intro, 'вступление урока не найдено').toBeDefined()
    expect(((intro as ReactElement).props as { draft?: unknown }).draft, 'черновик вступления не показан').toBeTruthy()
    page.act(() => {
      ;((intro as ReactElement).props as { onStart: () => void }).onStart()
    })
    const confirm = openDialogButton(page.tree, 'Начать заново')
    expect(confirm, 'кнопка подтверждения «Начать заново» не найдена').toBeDefined()
    page.act(() => {
      ;((confirm as ReactElement).props as { onClick: () => void }).onClick()
    })

    // Новая попытка: урок завершается и открывает свои достижения, но достижение первой попытки уже в снимке.
    answerAll(page)
    const second = renderSummary(summaryOf(page))
    const secondBlock = summaryBlock(second.tree)
    expect(secondBlock, 'итог второй попытки не показал открытые в ней достижения урока').toBeDefined()
    const text = textOf(secondBlock as ReactElement)
    expect(text).not.toContain('7 дней подряд')
    expect(text).toContain('Первый шаг')
    expect(text).toContain('Урок без ошибок')
    expect(rowCount(secondBlock as ReactElement)).toBe(2)
    expect(announcedIds(storage).sort()).toEqual(['firstLesson', 'perfectLesson', 'streak7'])
    expect(collectNewAchievements(mocks.state)).toEqual([])
  })

  it('после «Работы над ошибками» второй итог не показывает достижения первой попытки', () => {
    const { page, storage } = setupSession(blankState({ goal: 20 }), [])
    // Первая попытка: первый ответ неверный, остальные верные.
    answerAllExcept(page, [0])
    const opened = { ...mocks.state, streak: 7 }
    mocks.state = opened
    collectNewAchievements(opened)
    page.rerender()

    const summary = summaryOf(page)
    expect((summary.props as { session: { mistakes: unknown[] } }).session.mistakes.length).toBe(1)
    const first = renderSummary(summary)
    const firstBlock = summaryBlock(first.tree)
    expect(firstBlock, 'блок достижений не найден в первой попытке').toBeDefined()
    expect(textOf(firstBlock as ReactElement)).toContain('7 дней подряд')
    const retryButton = findElement(first.tree, (el) => hasFn(el, 'onClick') && textOf(el).includes('Повторить ошибки'))
    expect(retryButton, 'кнопка «Повторить ошибки» не найдена на итоге').toBeDefined()
    page.act(() => {
      ;((retryButton as ReactElement).props as { onClick: () => void }).onClick()
    })

    // Повтор ошибок — новая попытка: отвечаем на её задания и смотрим второй итог.
    answerAll(page)
    const second = renderSummary(summaryOf(page))
    expect(summaryBlock(second.tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
  })
})

describe('итог занятия: снимок достижений на старте попытки (Summary)', () => {
  it('Summary получает снимок достижений, открытых к началу занятия', () => {
    const initial = { ...blankState({ goal: 20 }), streak: 7 }
    const { page } = setupSession(initial, ['streak7'])
    answerAll(page)
    const summary = summaryOf(page)
    const baseline = (summary.props as { baseline: ReadonlySet<string> }).baseline
    expect(Array.from(baseline)).toEqual(Array.from(unlockedAchievements(initial)))
  })
})

describe('занятие: тост цели дня', () => {
  const CHEER = 'Цель дня выполнена! Так держать.'

  it('показывается один раз при достижении цели, гаснет через 4,5 с и не повторяется на следующий ответ', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      // Цель дня — 1 ответ, сегодня ещё ни одного.
      const { page } = setupSession(blankState({ goal: 1 }), [])
      expect(textOf(page.tree)).not.toContain(CHEER)

      // Первый ответ дня: цель 0 → 1 достигнута — тост один.
      page.act(() => {
        mocks.update((s) => gradeWord(s, 'a:w0', true))
      })
      expect(textOf(page.tree)).toContain(CHEER)
      const toasts = flatten(page.tree).filter((el) => {
        const props = el.props as Record<string, unknown> | null
        return el.type === 'div' && !!props && props['role'] === 'status' && props['aria-live'] === 'polite' && textOf(el).includes(CHEER)
      })
      expect(toasts).toHaveLength(1)

      // 4,5 с прошло — тост скрыт.
      page.act(() => {
        vi.advanceTimersByTime(4500)
      })
      expect(textOf(page.tree)).not.toContain(CHEER)

      // Следующий ответ (цель уже выполнена) тост не возвращает.
      page.act(() => {
        mocks.update((s) => gradeWord(s, 'a:w1', true))
      })
      expect(textOf(page.tree)).not.toContain(CHEER)
    } finally {
      vi.useRealTimers()
    }
  })

  it('если цель дня выполнена ещё до занятия, тост не показывается', () => {
    const metAlready = gradeWord(blankState({ goal: 1 }), 'a:w0', true)
    const { page } = setupSession(metAlready, [])
    expect(textOf(page.tree)).not.toContain(CHEER)
    page.act(() => {
      mocks.update((s) => gradeWord(s, 'a:w1', true))
    })
    expect(textOf(page.tree)).not.toContain(CHEER)
  })
})
