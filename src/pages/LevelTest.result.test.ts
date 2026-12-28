import { createElement as h, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { SUMMARY_OPEN_EVENT } from '@/components/AchievementsToast'
import { ACHIEVEMENTS_KEY, collectNewAchievements, unlockedAchievements, type AchievementId } from '@/lib/achievements'
import { testPercent, type ChoiceQuestion, type TestQuestion } from '@/lib/leveltest'
import { blankState } from '@/lib/store'
import type { AppState, Course, Lang, LevelId } from '@/lib/types'

// Курс и состояние подменяются целиком: ResultView проверяется в отрыве от загрузки данных и прогресса.
const mocks = vi.hoisted(() => {
  const categories: Course['categories'] = Array.from({ length: 20 }, (_, i) => ({
    id: 't' + (i + 1),
    icon: 'book',
    grammar: 'g' + (i + 1),
    kk: 'Тақырып ' + (i + 1),
    name: { ru: 'Тема ' + (i + 1), en: 'Topic ' + (i + 1) },
    level: 'a1' as const,
  }))
  const course: Course = { version: 1, lessonSize: 10, lessonsPerCategory: 4, categories, grammar: [] }
  return {
    course,
    state: null as unknown as AppState,
    asyncData: null as unknown,
    segments: ['test', 'a1'] as string[],
    onUpdate: null as null | ((next: AppState) => void),
  }
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  dataClient: {},
  useAsync: () => ({ data: mocks.asyncData, loading: false, error: false, retry: () => {} }),
}))

vi.mock('@/app/store', () => ({
  useStore: () => ({
    state: mocks.state,
    update: (updater: (s: AppState) => AppState) => {
      mocks.state = updater(mocks.state)
      mocks.onUpdate?.(mocks.state)
    },
  }),
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ segments: mocks.segments }),
  navigate: () => {},
  Link: 'a',
}))

import { ResultView, SummaryAchievements } from './LevelTest'

beforeEach(() => {
  mocks.state = { ...blankState(), goal: 10, xp: 120 }
  vi.stubGlobal('window', { location: { href: 'https://learn.qazaqstan.world/test/a1?utm=1#top' } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function question(index: number, topic: string): TestQuestion {
  return {
    key: 'q' + index,
    kind: 'grammar',
    topic,
    q: { ru: 'Вопрос ' + (index + 1), en: 'Question ' + (index + 1) },
    options: { kk: ['а', 'б', 'в', 'г'] },
    correct: 0,
    why: { ru: 'Пояснение', en: 'Explanation' },
  }
}

/** Итог теста из 20 вопросов: topicCount тем и ok верных ответов. */
function resultOf(topicCount: number, ok: number) {
  const total = 20
  const questions = Array.from({ length: total }, (_, i) => question(i, 't' + ((i % topicCount) + 1)))
  return {
    ok,
    total,
    pct: testPercent(ok, total),
    seconds: 125,
    xp0: 100,
    questions,
    answers: questions.map((_, i) => i < ok),
  }
}

function renderResult(opts: { level: LevelId; topicCount: number; ok: number; lang?: Lang }): string {
  const result = resultOf(opts.topicCount, opts.ok)
  return renderToStaticMarkup(
    h(I18nProvider, {
      lang: opts.lang ?? 'ru',
      children: h(ResultView, {
        level: opts.level,
        result,
        baseline: unlockedAchievements(mocks.state),
        onAgain: () => {},
        onExit: () => {},
      }),
    }),
  )
}

interface ActionButton {
  label: string
  variant: string
  attrs: string
}

function buttons(html: string): ActionButton[] {
  const out: ActionButton[] = []
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const attrs = m[1] ?? ''
    const label = (m[2] ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
    const variant = /data-variant="([^"]+)"/.exec(attrs)?.[1] ?? ''
    out.push({ label, variant, attrs })
  }
  return out
}

/** Блок действий итога: от его маркера до следующего за ним заголовка тем. */
function actionsBlock(html: string): string {
  const start = html.indexOf('data-result-actions=""')
  expect(start, 'блок действий итога не найден').toBeGreaterThanOrEqual(0)
  const end = html.indexOf('<h2', start)
  expect(end, 'заголовок тем не найден после блока действий').toBeGreaterThan(start)
  return html.slice(start, end)
}

/** Блок тем: от заголовка «Результат по темам» до конца разметки итога. */
function topicsBlock(html: string): string {
  const start = html.indexOf('<h2', html.indexOf('data-result-actions=""'))
  expect(start, 'заголовок тем не найден').toBeGreaterThanOrEqual(0)
  return html.slice(start)
}

const rowCount = (block: string): number => (block.match(/<li\b/g) ?? []).length

const RU = {
  again: 'Пройти ещё раз',
  levels: 'К уровням',
  share: 'Поделиться',
  nextA2: 'Тест уровня A2',
}

describe('итог теста уровня: действия на первом экране', () => {
  it('провал: блок действий стоит до списка тем, главная кнопка одна — «Пройти ещё раз»', () => {
    const html = renderResult({ level: 'a1', topicCount: 5, ok: 7 })
    expect(html).toContain('Порог пока не взят')
    // Карточка цели дня остаётся выше действий, список тем — ниже.
    expect(html.indexOf('До цели дня осталось')).toBeLessThan(html.indexOf('data-result-actions=""'))
    expect(html.indexOf('data-result-actions=""')).toBeLessThan(html.indexOf('Результат по темам'))

    const actions = buttons(actionsBlock(html))
    expect(actions.map((b) => b.label)).toEqual([RU.again, RU.share, RU.levels])
    expect(actions.filter((b) => b.variant === 'default')).toHaveLength(1)
    expect(actions[0]).toMatchObject({ label: RU.again, variant: 'default' })
    expect(actions.some((b) => b.label === RU.nextA2)).toBe(false)
  })

  it('сдача A1: главная кнопка — тест следующего уровня A2, «Пройти ещё раз» вторичная', () => {
    const html = renderResult({ level: 'a1', topicCount: 5, ok: 17 })
    expect(html).toContain('Уровень A1 сдан')

    const actions = buttons(actionsBlock(html))
    expect(actions.map((b) => b.label)).toEqual([RU.nextA2, RU.again, RU.share, RU.levels])
    expect(actions.filter((b) => b.variant === 'default')).toHaveLength(1)
    expect(actions[0]).toMatchObject({ label: RU.nextA2, variant: 'default' })
    expect(actions[1]).toMatchObject({ label: RU.again, variant: 'outline' })
    expect(actions[2]).toMatchObject({ label: RU.share, variant: 'outline' })
    expect(actions[3]).toMatchObject({ label: RU.levels, variant: 'ghost' })
  })

  it('сдача C1: следующего уровня нет — главная кнопка «Пройти ещё раз», кнопки C2 нет', () => {
    const html = renderResult({ level: 'c1', topicCount: 5, ok: 18 })
    expect(html).toContain('Уровень C1 сдан')
    expect(html).not.toContain('C2')

    const actions = buttons(actionsBlock(html))
    expect(actions.map((b) => b.label)).toEqual([RU.again, RU.share, RU.levels])
    expect(actions.filter((b) => b.variant === 'default')).toHaveLength(1)
    expect(actions[0]).toMatchObject({ label: RU.again, variant: 'default' })
  })

  it('английские подписи и действия те же, что в русской версии', () => {
    const html = renderResult({ level: 'a1', topicCount: 5, ok: 17, lang: 'en' })
    expect(html).toContain('Level A1 passed')
    const actions = buttons(actionsBlock(html))
    expect(actions.map((b) => b.label)).toEqual(['Level A2 test', 'Take it again', 'Share', 'Back to levels'])
    expect(actions.filter((b) => b.variant === 'default')).toHaveLength(1)
    expect(actions[0]).toMatchObject({ label: 'Level A2 test', variant: 'default' })
  })

  it('список тем по умолчанию свёрнут до трёх строк при любом числе тем', () => {
    for (const topicCount of [4, 11, 20]) {
      const html = renderResult({ level: 'a1', topicCount, ok: 7 })
      const topics = topicsBlock(html)
      expect(rowCount(topics), 'тем: ' + topicCount).toBe(3)
      const toggle = buttons(topics)
      expect(toggle, 'тем: ' + topicCount).toHaveLength(1)
      expect(toggle[0].label, 'тем: ' + topicCount).toBe('Показать все темы (' + topicCount + ')')
      expect(toggle[0].attrs, 'тем: ' + topicCount).toContain('aria-expanded="false"')
    }
  })

  it('при трёх темах и меньше список показан целиком, кнопки раскрытия нет', () => {
    for (const topicCount of [1, 2, 3]) {
      const html = renderResult({ level: 'a1', topicCount, ok: 7 })
      const topics = topicsBlock(html)
      expect(rowCount(topics), 'тем: ' + topicCount).toBe(topicCount)
      expect(buttons(topics), 'тем: ' + topicCount).toHaveLength(0)
      expect(topics).not.toContain('Показать все темы')
    }
  })

  it('итог помечен маркером экрана итога: глобальная плашка достижений его не перекрывает', () => {
    const html = renderResult({ level: 'a1', topicCount: 5, ok: 17 })
    expect(html).toContain('data-lesson-summary=""')
    // Плашка уже могла быть показана во время теста — ResultView её гасит тем же событием, что итог занятия.
    expect(html).toContain('data-result-actions=""')
  })

  it('порядок фокуса совпадает с визуальным: действия идут перед раскрытием списка тем', () => {
    const html = renderResult({ level: 'a1', topicCount: 11, ok: 7 })
    const all = buttons(html)
    expect(all.map((b) => b.label)).toEqual([
      RU.again,
      RU.share,
      RU.levels,
      'Показать все темы (11)',
    ])
  })
})

const ITEMS = {
  streak7: { id: 'streak7', titleKey: 'achievements.streak7.title' },
  testA1: { id: 'testA1', titleKey: 'achievements.testA1.title' },
  testC1: { id: 'testC1', titleKey: 'achievements.testC1.title' },
  allTests: { id: 'allTests', titleKey: 'achievements.allTests.title' },
  answers1000: { id: 'answers1000', titleKey: 'achievements.answers1000.title' },
}

/** Разметка блока достижений через SSR: один и тот же компонент, что рисует ResultView. */
function renderAchievements(items: { id: string; titleKey: string }[], total: number, lang: Lang = 'ru'): string {
  return renderToStaticMarkup(h(I18nProvider, { lang, children: h(SummaryAchievements, { items, total }) }))
}

/** Журнал объявленных достижений в памяти: ids = null — ключа ещё нет (первый запуск). */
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

const PASSED_TEST = { best: 85, last: 85, attempts: 1, passed: true, at: 1 }
function passesState(levels: LevelId[]): AppState {
  const tests: AppState['tests'] = {}
  for (const level of levels) tests[level] = { ...PASSED_TEST, seen: [] }
  return { ...blankState(), goal: 10, xp: 120, tests }
}

/** Семь дней подряд по 5 ответов: серия 7 дней открывает streak7, но не goalDays30. */
const WEEK: Record<string, number> = {}
for (let day = 1; day <= 7; day += 1) WEEK['2026-01-0' + day] = 5

describe('итог теста уровня: блок новых достижений (разметка)', () => {
  it('одно достижение — компактная строка с названием, RU и EN', () => {
    const ru = renderAchievements([ITEMS.testA1], 1, 'ru')
    expect(ru).toContain('data-summary-achievements=""')
    expect(ru).toContain('role="status"')
    expect(ru).toContain('Достижение открыто')
    expect(ru).toContain('Тест A1 сдан')

    const en = renderAchievements([ITEMS.testA1], 1, 'en')
    expect(en).toContain('data-summary-achievements=""')
    expect(en).toContain('role="status"')
    expect(en).toContain('Achievement unlocked')
    expect(en).toContain('A1 test passed')
  })

  it('без новых достижений блок не рисуется', () => {
    expect(renderAchievements([], 0)).toBe('')
  })

  it('несколько достижений — заголовок и список до трёх названий, RU и EN', () => {
    const ru = renderAchievements([ITEMS.streak7, ITEMS.testA1, ITEMS.testC1], 3, 'ru')
    expect(ru).toContain('data-summary-achievements=""')
    expect(ru).toContain('role="status"')
    expect(ru).toContain('Новые достижения')
    expect(rowCount(ru)).toBe(3)
    expect(ru).toContain('7 дней подряд')
    expect(ru).toContain('Тест A1 сдан')
    expect(ru).toContain('Тест C1 сдан')
    expect(ru).not.toContain('и ещё')

    const en = renderAchievements([ITEMS.streak7, ITEMS.testA1, ITEMS.testC1], 3, 'en')
    expect(en).toContain('New achievements')
    expect(rowCount(en)).toBe(3)
    expect(en).toContain('7-day streak')
    expect(en).toContain('A1 test passed')
    expect(en).toContain('C1 test passed')
    expect(en).not.toContain('and 2 more')
  })

  it('если достижений больше трёх — показываются три и «и ещё N»', () => {
    const shown = [ITEMS.streak7, ITEMS.testA1, ITEMS.testC1]
    const ru = renderAchievements(shown, 5, 'ru')
    expect(rowCount(ru)).toBe(3)
    expect(ru).toContain('Новые достижения')
    expect(ru).toContain('и ещё 2')
    expect(ru).not.toContain('Все тесты A1–C1')

    const en = renderAchievements(shown, 5, 'en')
    expect(rowCount(en)).toBe(3)
    expect(en).toContain('and 2 more')
  })
})

/* --- ResultView и страница теста: снимок достижений на старте попытки, эффекты выполняются --- */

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

let mod: typeof import('./LevelTest')

const PAGE_QUESTIONS: TestQuestion[] = Array.from({ length: 20 }, (_, i) => question(i, 't1'))
const PAGE_DATA = { bank: { size: 20, pass: 70, items: [] }, words: [] }

beforeAll(async () => {
  vi.resetModules()
  vi.doMock('react', async (importOriginal) => {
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
  vi.doMock('@/app/i18n', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/app/i18n')>()
    return {
      ...actual,
      useI18n: () => ({
        lang: activeHooks.lang,
        t: (key: string, vars?: Record<string, string | number>) => actual.translate(activeHooks.lang, key, vars),
        plural: (n: number, key: string) => actual.plural(activeHooks.lang, n, key),
      }),
    }
  })
  vi.doMock('@/lib/leveltest', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/leveltest')>()
    return { ...actual, buildLevelTest: () => PAGE_QUESTIONS }
  })
  mod = await import('./LevelTest')
})

/** Рендер ResultView с подменёнными хуками: эффекты выполняются, состояние обновляется до стабильного дерева. */
function renderResultWithHooks(
  state: AppState,
  lang: Lang,
  level: LevelId = 'a1',
  ok = 17,
  baseline?: ReadonlySet<AchievementId>,
): ReactNode {
  mocks.state = state
  const ctx = createHooks(lang)
  const props = {
    level,
    result: resultOf(5, ok),
    baseline: baseline ?? unlockedAchievements(state),
    onAgain: () => {},
    onExit: () => {},
  }
  return renderStable(ctx, mod.ResultView, props)
}

/** Все элементы дерева React в порядке разметки. */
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

/** Текст дерева React: строки и числа листьев через пробел. */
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

/** Вспомогательный журнал с отказом записи: чтение работает, setItem бросает. */
function failingWriteStorage(ids: string[] | null) {
  const base = announcedStorage(ids)
  let writes = 0
  return {
    data: base.data,
    getItem: base.getItem,
    removeItem: base.removeItem,
    setItem: (_key: string, _value: string): void => {
      writes += 1
      throw new Error('quota')
    },
    writes: () => writes,
  }
}

function stubWindow(storage: ReturnType<typeof announcedStorage>) {
  const dispatchEvent = vi.fn()
  const win = {
    location: { href: 'https://learn.qazaqstan.world/test/a1', hash: '' },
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

function stubResultEnv(ids: string[] | null) {
  return stubWindow(announcedStorage(ids))
}

describe('итог теста уровня: новые достижения забираются из журнала и показываются в карточке', () => {
  it('новое достижение testA1 помечается объявленным и показывается на итоге', () => {
    const { storage, dispatchEvent } = stubResultEnv([])
    const tree = renderResultWithHooks(passesState(['a1']), 'ru')

    // collectNewAchievements вызван: достижение записано в журнал объявленных и не всплывёт плашкой позже.
    expect(announcedIds(storage)).toContain('testA1')
    // Плашка достижений на итоге погашена тем же событием, что на итоге занятия.
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    expect((dispatchEvent.mock.calls[0]?.[0] as Event).type).toBe(SUMMARY_OPEN_EVENT)

    const flat = flatten(tree)
    const block = flat.find((el) => el.type === mod.SummaryAchievements)
    expect(block, 'блок достижений не найден в дереве итога').toBeDefined()
    const rendered = mod.SummaryAchievements((block as ReactElement).props as { items: { id: string; titleKey: string }[]; total: number })
    expect(rendered).not.toBeNull()
    const blockProps = (rendered as ReactElement).props as Record<string, unknown>
    expect(blockProps['data-summary-achievements']).toBe('')
    expect(blockProps.role).toBe('status')
    const text = textOf(rendered)
    expect(text).toContain('Достижение открыто')
    expect(text).toContain('Тест A1 сдан')

    // Блок достижений стоит после действий и перед списком тем.
    const actionsAt = flat.findIndex((el) => (el.props as Record<string, unknown>)['data-result-actions'] !== undefined)
    const blockAt = flat.findIndex((el) => el.type === mod.SummaryAchievements)
    const topicsAt = flat.findIndex((el) => el.type === 'h2')
    expect(actionsAt).toBeGreaterThanOrEqual(0)
    expect(blockAt).toBeGreaterThan(actionsAt)
    expect(topicsAt).toBeGreaterThan(blockAt)
  })

  it('без новых достижений блока нет, журнал объявленных не меняется', () => {
    const { storage } = stubResultEnv(['testA1'])
    const tree = renderResultWithHooks(passesState(['a1']), 'ru')
    const flat = flatten(tree)
    expect(flat.some((el) => el.type === mod.SummaryAchievements)).toBe(false)
    expect(flat.some((el) => (el.props as Record<string, unknown>)['data-summary-achievements'] !== undefined)).toBe(false)
    expect(announcedIds(storage)).toEqual(['testA1'])
  })

  it('три достижения показываются списком, лишние сворачиваются в «и ещё N»', () => {
    // Ровно три новых: 7 дней подряд, тест A1 сдан, 1000 ответов.
    stubResultEnv([])
    let flat = flatten(renderResultWithHooks({ ...passesState(['a1']), streak: 7, days: WEEK, c: 1000 }, 'ru'))
    let block = flat.find((el) => el.type === mod.SummaryAchievements)
    expect(block, 'блок достижений не найден для трёх достижений').toBeDefined()
    let props = (block as ReactElement).props as { items: { id: string; titleKey: string }[]; total: number }
    expect(props.items.map((item) => item.id)).toEqual(['streak7', 'testA1', 'answers1000'])
    expect(props.total).toBe(3)
    let text = textOf(mod.SummaryAchievements(props))
    expect(text).toContain('Новые достижения')
    expect(text).toContain('7 дней подряд')
    expect(text).toContain('Тест A1 сдан')
    expect(text).toContain('1000 ответов')
    expect(text).not.toContain('и ещё')

    // Пять новых: показываются три названия и «и ещё 2»; все пять помечены объявленными.
    const { storage } = stubResultEnv([])
    const five = { ...passesState(['a1', 'a2', 'b1', 'b2', 'c1']), streak: 7, days: WEEK, c: 1000 }
    flat = flatten(renderResultWithHooks(five, 'ru'))
    block = flat.find((el) => el.type === mod.SummaryAchievements)
    expect(block, 'блок достижений не найден для пяти достижений').toBeDefined()
    props = (block as ReactElement).props as { items: { id: string; titleKey: string }[]; total: number }
    expect(props.items).toHaveLength(3)
    expect(props.total).toBe(5)
    expect(announcedIds(storage)).toEqual(expect.arrayContaining(['streak7', 'testA1', 'testC1', 'allTests', 'answers1000']))
    text = textOf(mod.SummaryAchievements(props))
    expect(text).toContain('Новые достижения')
    expect(text).toContain('и ещё 2')
    expect(text).not.toContain('Все тесты A1–C1')
  })

  it('английские подписи блока достижений', () => {
    stubResultEnv([])
    const flat = flatten(renderResultWithHooks(passesState(['a1']), 'en'))
    const block = flat.find((el) => el.type === mod.SummaryAchievements)
    expect(block).toBeDefined()
    const props = (block as ReactElement).props as { items: { id: string; titleKey: string }[]; total: number }
    const text = textOf(mod.SummaryAchievements(props))
    expect(text).toContain('Achievement unlocked')
    expect(text).toContain('A1 test passed')
  })
})

function blockOf(tree: ReactNode): ReactElement | undefined {
  return flatten(tree).find((el) => el.type === mod.SummaryAchievements)
}

function blockPropsOf(tree: ReactNode): { items: { id: string; titleKey: string }[]; total: number } {
  const block = blockOf(tree)
  expect(block, 'блок достижений не найден в дереве итога').toBeDefined()
  return (block as ReactElement).props as { items: { id: string; titleKey: string }[]; total: number }
}

describe('итог теста уровня: снимок достижений на старте попытки', () => {
  it('достижение, открытое последним ответом и уже объявленное плашкой, попадает в блок итога', () => {
    const { storage, dispatchEvent } = stubResultEnv(['streak7'])
    const state = { ...blankState(), goal: 10, streak: 7, days: WEEK }
    const baseline = unlockedAchievements(blankState())
    const tree = renderResultWithHooks(state, 'ru', 'a1', 7, baseline)

    const props = blockPropsOf(tree)
    expect(props.items.map((item) => item.id)).toEqual(['streak7'])
    expect(props.total).toBe(1)
    const text = textOf(mod.SummaryAchievements(props))
    expect(text).toContain('Достижение открыто')
    expect(text).toContain('7 дней подряд')
    expect(announcedIds(storage)).toEqual(['streak7'])
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    expect((dispatchEvent.mock.calls[0]?.[0] as Event).type).toBe(SUMMARY_OPEN_EVENT)
  })

  it('достижение из середины теста и новое достижение показываются по одному разу', () => {
    const { storage } = stubResultEnv(['streak7'])
    const state = { ...passesState(['a1']), streak: 7, days: WEEK }
    const baseline = unlockedAchievements(blankState())
    const tree = renderResultWithHooks(state, 'ru', 'a1', 17, baseline)

    const props = blockPropsOf(tree)
    // streak7 уже объявлено в середине теста, testA1 — новое: пересечение не дублируется.
    expect(props.items.map((item) => item.id)).toEqual(['streak7', 'testA1'])
    expect(props.total).toBe(2)
    expect(announcedIds(storage)).toEqual(expect.arrayContaining(['streak7', 'testA1']))
    const text = textOf(mod.SummaryAchievements(props))
    expect(text).toContain('Новые достижения')
    expect(text).toContain('7 дней подряд')
    expect(text.match(/Тест A1 сдан/g) ?? []).toHaveLength(1)
  })

  it('достижения, открытые до начала попытки, в блок не попадают', () => {
    const { storage } = stubResultEnv(['streak7'])
    const state = { ...blankState(), goal: 10, streak: 7, days: WEEK }
    const baseline = unlockedAchievements(state)
    const tree = renderResultWithHooks(state, 'ru', 'a1', 7, baseline)
    expect(blockOf(tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
  })

  it('вызов collectNewAchievements на итоге сохраняется: после ухода с итога достижение не объявляется повторно', () => {
    const { storage } = stubResultEnv(['streak7'])
    const state = { ...passesState(['a1']), streak: 7, days: WEEK }
    const baseline = unlockedAchievements(blankState())
    const tree = renderResultWithHooks(state, 'en', 'a1', 17, baseline)
    const props = blockPropsOf(tree)
    expect(props.items.map((item) => item.id)).toEqual(['streak7', 'testA1'])
    expect(announcedIds(storage)).toEqual(expect.arrayContaining(['streak7', 'testA1']))
    // Ушли с итога: то же состояние снова видит плашка, но testA1 уже объявлен карточкой итога.
    expect(collectNewAchievements(state)).toEqual([])
  })

  it('первый запуск (ключа нет): журнал пишется без уведомлений, достижение с начала попытки в блок не попадает', () => {
    const { storage } = stubResultEnv(null)
    const state = { ...blankState(), goal: 10, streak: 7, days: WEEK }
    const baseline = unlockedAchievements(state)
    const tree = renderResultWithHooks(state, 'ru', 'a1', 7, baseline)
    expect(blockOf(tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
    expect(collectNewAchievements(state)).toEqual([])
  })

  it('сбой записи в журнал: collect возвращает [] и не бросает, блок без новых достижений не рисуется', () => {
    const storage = failingWriteStorage([])
    const { dispatchEvent } = stubWindow(storage as unknown as ReturnType<typeof announcedStorage>)
    const state = { ...blankState(), goal: 10, streak: 7, days: WEEK }
    const baseline = unlockedAchievements(state)
    const tree = renderResultWithHooks(state, 'ru', 'a1', 7, baseline)
    expect(blockOf(tree)).toBeUndefined()
    expect(storage.writes()).toBeGreaterThanOrEqual(1)
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
  })
})

/* --- Страница теста уровня целиком: снимок на старте, «Пройти ещё раз» --- */

function findElement(tree: ReactNode, predicate: (el: ReactElement) => boolean): ReactElement | undefined {
  return flatten(tree).find(predicate)
}

function hasFn(el: ReactElement, name: string): boolean {
  const props = el.props as Record<string, unknown> | null
  return !!props && typeof props[name] === 'function'
}

function setupLevelTestPage(state: AppState, storageIds: string[] | null = []) {
  mocks.state = state
  mocks.asyncData = PAGE_DATA
  mocks.segments = ['test', 'a1']
  mocks.onUpdate = null
  const env = stubResultEnv(storageIds)
  const page = mountComponent<Record<string, never>>(() => mod.LevelTestPage(), {}, 'ru')
  return { page, ...env }
}

function startLevelTest(page: Mounted): void {
  const intro = findElement(page.tree, (el) => hasFn(el, 'onStart'))
  expect(intro, 'вступление теста не найдено').toBeDefined()
  const props = (intro as ReactElement).props as { onStart: () => void }
  page.act(() => {
    props.onStart()
  })
}

function currentQuestion(page: Mounted): ReactElement {
  const el = findElement(page.tree, (item) => hasFn(item, 'onPick') && hasFn(item, 'onNext'))
  expect(el, 'вопрос теста не найден').toBeDefined()
  return el as ReactElement
}

function pickCurrent(page: Mounted, correct: boolean): void {
  const el = currentQuestion(page)
  const props = el.props as { onPick: (i: number) => void; question: ChoiceQuestion }
  const options = (props.question.options as { kk: string[] }).kk
  const option = correct ? props.question.correct : (props.question.correct + 1) % options.length
  page.act(() => {
    props.onPick(option)
  })
}

function nextCurrent(page: Mounted): void {
  const el = currentQuestion(page)
  page.act(() => {
    ;(el.props as { onNext: () => void }).onNext()
  })
}

function answerAll(page: Mounted, correct: boolean): void {
  for (let i = 0; i < PAGE_QUESTIONS.length; i += 1) {
    pickCurrent(page, correct)
    nextCurrent(page)
  }
}

function resultElement(page: Mounted): ReactElement {
  const el = findElement(page.tree, (item) => item.type === mod.ResultView)
  expect(el, 'итог теста не найден').toBeDefined()
  return el as ReactElement
}

function renderResultPage(page: Mounted, lang: Lang = 'ru') {
  const el = resultElement(page)
  const child = mountElement(el, lang)
  return { el, child }
}

describe('тест уровня: снимок достижений на старте попытки и «Пройти ещё раз»', () => {
  it('достижение, открытое последним вопросом (плашка уже объявила), попадает в блок итога', () => {
    const { storage } = setupLevelTestPage(blankState({ goal: 10 }), [])
    const page = mountComponent<Record<string, never>>(() => mod.LevelTestPage(), {}, 'ru')
    startLevelTest(page)
    for (let i = 0; i < 19; i += 1) {
      pickCurrent(page, false)
      nextCurrent(page)
    }
    pickCurrent(page, true)
    const opened = { ...mocks.state, streak: 7, days: WEEK }
    mocks.state = opened
    collectNewAchievements(opened)
    page.rerender()
    nextCurrent(page)

    const { child } = renderResultPage(page)
    const props = blockPropsOf(child.tree)
    expect(props.items.map((item) => item.id)).toEqual(['streak7'])
    expect(props.total).toBe(1)
    expect(textOf(mod.SummaryAchievements(props))).toContain('7 дней подряд')
    expect(announcedIds(storage)).toEqual(['streak7'])
  })

  it('достижение, открытое в середине теста, и новое достижение попадают в блок', () => {
    const { storage } = setupLevelTestPage(blankState({ goal: 10 }), [])
    const page = mountComponent<Record<string, never>>(() => mod.LevelTestPage(), {}, 'ru')
    startLevelTest(page)
    for (let i = 0; i < 5; i += 1) {
      pickCurrent(page, true)
      nextCurrent(page)
    }
    const opened = { ...mocks.state, streak: 7, days: WEEK }
    mocks.state = opened
    collectNewAchievements(opened)
    page.rerender()
    for (let i = 5; i < 20; i += 1) {
      pickCurrent(page, true)
      nextCurrent(page)
    }

    const { child } = renderResultPage(page)
    const props = blockPropsOf(child.tree)
    expect(props.items.map((item) => item.id)).toEqual(['streak7', 'testA1'])
    expect(props.total).toBe(2)
    expect(announcedIds(storage)).toEqual(expect.arrayContaining(['streak7', 'testA1']))
    const text = textOf(mod.SummaryAchievements(props))
    expect(text).toContain('Новые достижения')
    expect(text).toContain('7 дней подряд')
    expect(text).toContain('Тест A1 сдан')
  })

  it('достижения, открытые до начала теста, в блок не попадают', () => {
    const initial = { ...blankState({ goal: 10 }), streak: 7, days: WEEK }
    const { storage } = setupLevelTestPage(initial, ['streak7'])
    const page = mountComponent<Record<string, never>>(() => mod.LevelTestPage(), {}, 'ru')
    startLevelTest(page)
    answerAll(page, false)

    const { child } = renderResultPage(page)
    expect(blockOf(child.tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['streak7'])
  })

  it('вызов collectNewAchievements на итоге сохраняется: после ухода с итога плашка не повторяет достижение', () => {
    const { storage } = setupLevelTestPage(blankState({ goal: 10 }), [])
    const page = mountComponent<Record<string, never>>(() => mod.LevelTestPage(), {}, 'ru')
    startLevelTest(page)
    answerAll(page, true)

    const { child } = renderResultPage(page)
    const props = blockPropsOf(child.tree)
    expect(props.items.map((item) => item.id)).toEqual(['testA1'])
    expect(props.total).toBe(1)
    expect(announcedIds(storage)).toEqual(['testA1'])
    expect(collectNewAchievements(mocks.state)).toEqual([])
  })

  it('после «Пройти ещё раз» достижения первой попытки не показываются', () => {
    const { storage } = setupLevelTestPage(blankState({ goal: 10 }), [])
    const page = mountComponent<Record<string, never>>(() => mod.LevelTestPage(), {}, 'ru')
    startLevelTest(page)
    answerAll(page, true)

    const first = renderResultPage(page)
    expect(blockPropsOf(first.child.tree).items.map((item) => item.id)).toEqual(['testA1'])
    expect(announcedIds(storage)).toEqual(['testA1'])

    page.act(() => {
      ;(first.el.props as { onAgain: () => void }).onAgain()
    })
    // Вторая попытка провалена: сданный уровень и testA1 уже открыты до её старта.
    answerAll(page, false)

    const second = renderResultPage(page)
    expect(blockOf(second.child.tree)).toBeUndefined()
    expect(announcedIds(storage)).toEqual(['testA1'])
  })
})

/* --- Первый экран итога: плотная карточка с достижениями и фокус на заголовке --- */

type ResultProps = {
  level: LevelId
  result: ReturnType<typeof resultOf>
  baseline: ReadonlySet<AchievementId>
  onAgain: () => void
  onExit: () => void
}

function resultProps(
  state: AppState,
  opts: { level?: LevelId; ok?: number; baseline?: ReadonlySet<AchievementId> } = {},
): ResultProps {
  return {
    level: opts.level ?? 'a1',
    result: resultOf(5, opts.ok ?? 17),
    baseline: opts.baseline ?? unlockedAchievements(state),
    onAgain: () => {},
    onExit: () => {},
  }
}

/**
 * Монтирование ResultView с подменёнными хуками и заранее заполненной ссылкой на h1:
 * в настоящем React ref выставляется до эффектов, поэтому эффект фокуса видит узел заголовка.
 * Рантайм хуков (ctx) сохраняется между вызовами rerender/act — это перерисовка уже
 * смонтированного экрана: слоты и счётчик focus те же, а изменившиеся зависимости эффектов
 * перезапускают их.
 */
function mountResultWithHeading(
  state: AppState,
  lang: Lang = 'ru',
  opts: { ok?: number; baseline?: ReadonlySet<AchievementId> } = {},
) {
  mocks.state = state
  let props = resultProps(state, opts)
  // Первый проход находит ref заголовка в дереве и его слот в фейковом рантайме хуков.
  const probeCtx = createHooks(lang)
  const probeTree = renderStable(probeCtx, mod.ResultView, props)
  const probeHeading = findElement(probeTree, (el) => el.type === 'h1')
  expect(probeHeading, 'заголовок результата h1 не найден').toBeDefined()
  const box = ((probeHeading as ReactElement).props as Record<string, unknown>).ref as { current: unknown } | undefined
  expect(box, 'у заголовка результата нет ref').toBeDefined()
  const slotAt = probeCtx.slots.findIndex((slot) => slot.kind === 'ref' && slot.box === box)
  expect(slotAt, 'слот ref заголовка не найден в рантайме хуков').toBeGreaterThanOrEqual(0)

  const headingNode = { focus: vi.fn() }
  const ctx = createHooks(lang)
  ctx.slots[slotAt] = { kind: 'ref', box: { current: headingNode } }
  let tree = renderStable(ctx, mod.ResultView, props)
  return {
    ctx,
    focus: headingNode.focus,
    box,
    get tree(): ReactNode {
      return tree
    },
    get props(): ResultProps {
      return props
    },
    /** Перерисовка экрана: новый state хранилища и/или новые пропсы на том же рантайме хуков. */
    rerender(next: { state?: AppState; props?: Partial<ResultProps> } = {}): ReactNode {
      if (next.state !== undefined) mocks.state = next.state
      if (next.props !== undefined) props = { ...props, ...next.props }
      tree = renderStable(ctx, mod.ResultView, props)
      return tree
    },
    /** Действие пользователя: обработчик из дерева меняет состояние хуков, экран перерисовывается. */
    act(fn: () => void): ReactNode {
      activeHooks = ctx
      fn()
      ctx.dirty = true
      tree = renderStable(ctx, mod.ResultView, props)
      return tree
    },
  }
}

/** Рендер ResultView с хуками и заголовком: начальное дерево, h1, фокус и ссылка заголовка. */
function renderResultWithHeading(
  state: AppState,
  lang: Lang = 'ru',
  opts: { ok?: number; baseline?: ReadonlySet<AchievementId> } = {},
) {
  const mounted = mountResultWithHeading(state, lang, opts)
  const tree = mounted.tree
  const heading = findElement(tree, (el) => el.type === 'h1') as ReactElement
  return { tree, heading, focus: mounted.focus, box: mounted.box, props: mounted.props }
}

function summaryElement(tree: ReactNode): ReactElement {
  const el = findElement(tree, (item) => (item.props as Record<string, unknown>)['data-lesson-summary'] !== undefined)
  expect(el, 'карточка итога не найдена').toBeDefined()
  return el as ReactElement
}

function classesOf(el: ReactElement): string[] {
  return String((el.props as Record<string, unknown>).className ?? '')
    .split(/\s+/)
    .filter(Boolean)
}

function achievementBlockElement(rendered: ReactNode): ReactElement {
  const el = findElement(rendered, (item) => (item.props as Record<string, unknown>)['data-summary-achievements'] !== undefined)
  expect(el, 'в блоке достижений нет контейнера data-summary-achievements').toBeDefined()
  return el as ReactElement
}

function mainRingOf(tree: ReactNode, pct: number): ReactElement | undefined {
  return flatten(tree).find(
    (el) =>
      typeof el.type === 'function' &&
      ['value', 'max', 'size', 'stroke'].every((key) => key in ((el.props as Record<string, unknown>) ?? {})) &&
      (el.props as Record<string, unknown>).value === pct,
  )
}

/** Блок из нескольких достижений: плотные отступы, тот же фон и роль, что и раньше. */
function expectCompactAchievementBlock(block: ReactElement): void {
  const cls = classesOf(block)
  expect((block.props as Record<string, unknown>).role).toBe('status')
  expect(cls).toEqual(expect.arrayContaining(['flex', 'flex-col', 'bg-gold-soft', 'px-3', 'py-2', 'gap-0.5']))
  expect(cls).not.toContain('p-3')
  expect(cls).not.toContain('gap-1')
}

/** Карточка итога с достижениями: меньше отступы, кольцо и поля плиток — блок остаётся на первом экране. */
function expectCompactResult(tree: ReactNode, pct: number): void {
  const cls = classesOf(summaryElement(tree))
  expect(cls).toEqual(expect.arrayContaining(['clay', 'clay-raised', 'gap-2', 'p-4', 'sm:gap-3', 'sm:p-6']))
  expect(cls).not.toContain('gap-4')
  expect(cls).not.toContain('sm:gap-6')
  expect(cls).not.toContain('sm:p-10')

  const mainRing = mainRingOf(tree, pct)
  expect(mainRing, 'кольцо точности не найдено').toBeDefined()
  expect(mainRing?.props).toMatchObject({ size: 88, stroke: 9 })

  const flat = flatten(tree)
  const tiles = flat.filter(
    (el) => typeof el.type === 'function' && classesOf(el).includes('items-center') && classesOf(el).includes('text-center'),
  )
  expect(tiles.length, 'плитки показателей не найдены').toBe(3)
  for (const tile of tiles) expect(classesOf(tile)).toEqual(expect.arrayContaining(['py-2']))

  const daily = flat.find((el) => classesOf(el).includes('bg-card') && classesOf(el).includes('border'))
  expect(daily, 'карточка цели дня не найдена').toBeDefined()
  expect(classesOf(daily as ReactElement)).toEqual(expect.arrayContaining(['px-3', 'py-2']))
  expect(classesOf(daily as ReactElement)).not.toContain('p-4')
}

describe('итог теста уровня: фокус на заголовке', () => {
  it('при появлении итога фокус встаёт на h1 результата — RU и EN, с достижениями и без', () => {
    for (const lang of ['ru', 'en'] as const) {
      for (const withAchievements of [true, false]) {
        stubResultEnv([])
        const state = passesState(['a1'])
        const baseline = withAchievements ? unlockedAchievements(blankState()) : unlockedAchievements(state)
        const { tree, heading, focus } = renderResultWithHeading(state, lang, { ok: 17, baseline })

        expect(blockOf(tree) !== undefined, 'блок достижений: ' + withAchievements).toBe(withAchievements)
        // Эффект итога переводит фокус на заголовок один раз и не прокручивает страницу.
        expect(focus).toHaveBeenCalledTimes(1)
        expect(focus).toHaveBeenCalledWith({ preventScroll: true })

        // Заголовок доступен программному фокусу, но не попадает в порядок Tab и не рисует кольцо.
        const props = heading.props as Record<string, unknown>
        expect(props.tabIndex).toBe(-1)
        expect(props.ref).toBeDefined()
        expect(classesOf(heading)).toEqual(expect.arrayContaining(['text-title', 'outline-none']))
        expect(textOf(heading)).toBe(lang === 'ru' ? 'Уровень A1 сдан' : 'Level A1 passed')

        // На экране один h1, положительных tabIndex нет: порядок табуляции не изменился.
        const flat = flatten(tree)
        expect(flat.filter((el) => el.type === 'h1')).toHaveLength(1)
        const positiveTabIndex = flat.filter((el) => {
          const value = (el.props as Record<string, unknown>)?.tabIndex
          return typeof value === 'number' && value >= 0
        })
        expect(positiveTabIndex).toEqual([])
      }
    }
  })
})

/** Кнопка раскрытия/сворачивания списка тем в дереве итога. */
function topicsToggle(tree: ReactNode): ReactElement {
  const el = findElement(
    tree,
    (item) => typeof (item.props as Record<string, unknown>)['aria-expanded'] === 'boolean' && hasFn(item, 'onClick'),
  )
  expect(el, 'кнопка раскрытия списка тем не найдена').toBeDefined()
  return el as ReactElement
}

const listRowCount = (tree: ReactNode): number => flatten(tree).filter((el) => el.type === 'li').length

/** Значение плитки опыта «+N» в дереве итога. */
function xpTileValue(tree: ReactNode): string | undefined {
  const el = findElement(tree, (item) => {
    const value = (item.props as Record<string, unknown>).value
    return typeof value === 'string' && value.startsWith('+')
  })
  return el ? String((el.props as Record<string, unknown>).value) : undefined
}

describe('итог теста уровня: фокус не перехватывается при перерисовках', () => {
  it('новое состояние хранилища: экран перерисован, эффект достижений перезапущен, фокус всё ещё один', () => {
    const { dispatchEvent } = stubResultEnv([])
    const state = passesState(['a1'])
    const baseline = unlockedAchievements(state)
    const mounted = mountResultWithHeading(state, 'ru', { ok: 17, baseline })

    expect(blockOf(mounted.tree)).toBeUndefined()
    expect(xpTileValue(mounted.tree)).toBe('+20')
    expect(mounted.focus).toHaveBeenCalledTimes(1)
    const effectRunsAtMount = dispatchEvent.mock.calls.length

    // Другой объект состояния — как перерисовка после обновления хранилища (xp вырос).
    const nextState = { ...state, xp: state.xp + 25 }
    expect(nextState).not.toBe(state)
    const tree = mounted.rerender({ state: nextState })

    // Перерисовка видна в разметке, а эффект с зависимостями [state, baseline] перезапущен.
    expect(xpTileValue(tree)).toBe('+45')
    expect(dispatchEvent.mock.calls.length).toBe(effectRunsAtMount + 1)
    expect(blockOf(tree)).toBeUndefined()
    expect(mounted.focus).toHaveBeenCalledTimes(1)
    expect(mounted.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('новый baseline с тем же содержимым: эффект достижений перезапущен, фокус всё ещё один', () => {
    const { dispatchEvent } = stubResultEnv([])
    const state = passesState(['a1'])
    const baseline = unlockedAchievements(blankState())
    const mounted = mountResultWithHeading(state, 'ru', { ok: 17, baseline })

    expect(blockPropsOf(mounted.tree).items.map((item) => item.id)).toEqual(['testA1'])
    expect(mounted.focus).toHaveBeenCalledTimes(1)
    const effectRunsAtMount = dispatchEvent.mock.calls.length
    const treeBefore = mounted.tree

    // Другой объект Set с тем же содержимым — как новый снимок достижений на старте попытки.
    const nextBaseline = new Set(baseline)
    expect(nextBaseline).not.toBe(baseline)
    expect([...nextBaseline]).toEqual([...baseline])
    const tree = mounted.rerender({ props: { baseline: nextBaseline } })

    expect(tree).not.toBe(treeBefore)
    expect(dispatchEvent.mock.calls.length).toBe(effectRunsAtMount + 1)
    expect(blockPropsOf(tree).items.map((item) => item.id)).toEqual(['testA1'])
    expect(mounted.focus).toHaveBeenCalledTimes(1)
    expect(mounted.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('разворачивание списка тем: список раскрыт, фокус всё ещё один', () => {
    stubResultEnv(['testA1'])
    const state = passesState(['a1'])
    const baseline = unlockedAchievements(state)
    const mounted = mountResultWithHeading(state, 'ru', { ok: 17, baseline })

    expect(blockOf(mounted.tree)).toBeUndefined()
    expect(listRowCount(mounted.tree)).toBe(3)
    expect(textOf(mounted.tree)).toContain('Показать все темы (5)')
    const toggle = topicsToggle(mounted.tree)
    expect((toggle.props as Record<string, unknown>)['aria-expanded']).toBe(false)
    expect(mounted.focus).toHaveBeenCalledTimes(1)

    const tree = mounted.act(() => {
      ;(toggle.props as { onClick: () => void }).onClick()
    })

    // allTopics изменился: список тем раскрылся с трёх строк до пяти.
    expect(listRowCount(tree)).toBe(5)
    expect(textOf(tree)).toContain('Свернуть список тем')
    expect((topicsToggle(tree).props as Record<string, unknown>)['aria-expanded']).toBe(true)
    expect(mounted.focus).toHaveBeenCalledTimes(1)
    expect(mounted.focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('появление достижений (freshAchievements): блок достижений вырос, фокус всё ещё один', () => {
    const { storage, dispatchEvent } = stubResultEnv(['testA1'])
    const state = passesState(['a1'])
    const baseline = unlockedAchievements(state)
    const mounted = mountResultWithHeading(state, 'ru', { ok: 17, baseline })

    expect(blockOf(mounted.tree)).toBeUndefined()
    expect(mounted.focus).toHaveBeenCalledTimes(1)
    const effectRunsAtMount = dispatchEvent.mock.calls.length

    // Серия 7 дней открывает streak7: эффект достижений перезапускается и обновляет freshAchievements.
    const nextState = { ...state, streak: 7, days: WEEK }
    const tree = mounted.rerender({ state: nextState })

    const props = blockPropsOf(tree)
    expect(props.items.map((item) => item.id)).toEqual(['streak7'])
    expect(props.total).toBe(1)
    expect(announcedIds(storage)).toContain('streak7')
    expect(dispatchEvent.mock.calls.length).toBe(effectRunsAtMount + 1)
    expect(mounted.focus).toHaveBeenCalledTimes(1)
    expect(mounted.focus).toHaveBeenCalledWith({ preventScroll: true })
  })
})

describe('итог теста уровня: плотный блок достижений на первом экране', () => {
  it('2 достижения: две строки списка, плотный блок и компактная карточка итога', () => {
    stubResultEnv([])
    const state = { ...passesState(['a1']), streak: 7, days: WEEK }
    const tree = renderResultWithHooks(state, 'ru', 'a1', 17, unlockedAchievements(blankState()))
    const props = blockPropsOf(tree)
    expect(props.items.map((item) => item.id)).toEqual(['streak7', 'testA1'])
    expect(props.total).toBe(2)

    const rendered = mod.SummaryAchievements(props) as ReactElement
    expectCompactAchievementBlock(achievementBlockElement(rendered))
    expect(flatten(rendered).filter((el) => el.type === 'li')).toHaveLength(2)
    const text = textOf(rendered)
    expect(text).toContain('Новые достижения')
    expect(text).toContain('7 дней подряд')
    expect(text).toContain('Тест A1 сдан')
    expect(text).not.toContain('и ещё')

    expectCompactResult(tree, resultOf(5, 17).pct)
  })

  it('3 достижения: три строки без «и ещё», плотный блок и компактная карточка итога', () => {
    stubResultEnv([])
    const state = { ...passesState(['a1']), streak: 7, days: WEEK, c: 1000 }
    const tree = renderResultWithHooks(state, 'ru', 'a1', 17, unlockedAchievements(blankState()))
    const props = blockPropsOf(tree)
    expect(props.items.map((item) => item.id)).toEqual(['streak7', 'testA1', 'answers1000'])
    expect(props.total).toBe(3)

    const rendered = mod.SummaryAchievements(props) as ReactElement
    expectCompactAchievementBlock(achievementBlockElement(rendered))
    expect(flatten(rendered).filter((el) => el.type === 'li')).toHaveLength(3)
    const text = textOf(rendered)
    expect(text).toContain('1000 ответов')
    expect(text).not.toContain('и ещё')

    expectCompactResult(tree, resultOf(5, 17).pct)
  })

  it('4+ достижений: три строки и «и ещё N» в том же плотном блоке — RU и EN', () => {
    for (const lang of ['ru', 'en'] as const) {
      stubResultEnv([])
      const state = { ...passesState(['a1', 'a2', 'b1', 'b2', 'c1']), streak: 7, days: WEEK, c: 1000 }
      const tree = renderResultWithHooks(state, lang, 'a1', 17, unlockedAchievements(blankState()))
      const props = blockPropsOf(tree)
      expect(props.items).toHaveLength(3)
      expect(props.total).toBe(5)

      const rendered = mod.SummaryAchievements(props) as ReactElement
      expectCompactAchievementBlock(achievementBlockElement(rendered))
      expect(flatten(rendered).filter((el) => el.type === 'li')).toHaveLength(3)
      const text = textOf(rendered)
      expect(text).toContain(lang === 'ru' ? 'Новые достижения' : 'New achievements')
      expect(text).toContain(lang === 'ru' ? 'и ещё 2' : 'and 2 more')
      expect(text).not.toContain(lang === 'ru' ? 'Все тесты A1–C1' : 'All tests A1–C1')

      expectCompactResult(tree, resultOf(5, 17).pct)
    }
  })

  it('одиночное достижение остаётся компактной строкой без списка', () => {
    stubResultEnv([])
    const state = passesState(['a1'])
    const tree = renderResultWithHooks(state, 'ru', 'a1', 17, unlockedAchievements(blankState()))
    const props = blockPropsOf(tree)
    expect(props.items.map((item) => item.id)).toEqual(['testA1'])
    expect(props.total).toBe(1)

    const rendered = mod.SummaryAchievements(props) as ReactElement
    const block = achievementBlockElement(rendered)
    const cls = classesOf(block)
    expect(cls).toEqual(expect.arrayContaining(['flex', 'items-center', 'justify-center', 'bg-gold-soft', 'px-3', 'py-2']))
    expect(flatten(rendered).some((el) => el.type === 'ul' || el.type === 'li')).toBe(false)
    expect(textOf(rendered)).toContain('Достижение открыто')
    expect(textOf(rendered)).toContain('Тест A1 сдан')

    expectCompactResult(tree, resultOf(5, 17).pct)
  })

  it('без новых достижений карточка итога остаётся просторной: прежние отступы и кольцо', () => {
    stubResultEnv(['testA1'])
    const state = passesState(['a1'])
    const tree = renderResultWithHooks(state, 'ru', 'a1', 17, unlockedAchievements(state))
    expect(blockOf(tree)).toBeUndefined()

    const cls = classesOf(summaryElement(tree))
    expect(cls).toEqual(expect.arrayContaining(['gap-4', 'p-6', 'sm:gap-6', 'sm:p-10']))
    expect(cls).not.toContain('sm:gap-3')
    expect(cls).not.toContain('sm:p-6')

    const mainRing = mainRingOf(tree, resultOf(5, 17).pct)
    expect(mainRing?.props).toMatchObject({ size: 132, stroke: 12 })

    const flat = flatten(tree)
    const tiles = flat.filter(
      (el) => typeof el.type === 'function' && classesOf(el).includes('items-center') && classesOf(el).includes('text-center'),
    )
    expect(tiles.length).toBe(3)
    for (const tile of tiles) expect(classesOf(tile)).not.toContain('py-2')

    const daily = flat.find((el) => classesOf(el).includes('bg-card') && classesOf(el).includes('border'))
    expect(classesOf(daily as ReactElement)).toContain('p-4')
    expect(classesOf(daily as ReactElement)).not.toContain('px-3')
  })
})
