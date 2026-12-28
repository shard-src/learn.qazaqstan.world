import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { translate } from '@/app/i18n'
import { Dialog } from '@/components/ui/dialog'
import type { LevelId } from '@/lib/types'
import { GamePlayPage } from './GamePlay'

// Значение селекта уровня и поведение выбора уровня в GamePlayPage: рендерим настоящую
// страницу с подменёнными роутером, хранилищем и загрузчиком данных. Примитивы диалога
// и селекта заменены простыми элементами, чтобы разметка селекта уровня и его обработчик
// были видны без DOM и без чтения исходника. Ветка «идёт партия» (data.length >= 4)
// проверяется хук-стендом проекта (как в Session.summary-achievements.test.ts): выбор
// уровня и подтверждение обновляют состояние страницы, поэтому нужен повторный рендер.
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
    asyncData: [] as unknown[],
    words: vi.fn(async (_ids: readonly string[]) => [] as unknown[]),
    navigate: vi.fn(),
    selects: [] as Array<{ value: string; onValueChange: (value: string) => void; options: string[] }>,
  }
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  dataClient: { words: mocks.words },
  useAsync: () => ({ data: mocks.asyncData, loading: false, error: false, retry: () => {} }),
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

vi.mock('@/app/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/i18n')>()
  const api = {
    lang: 'ru' as const,
    t: (key: string, vars?: Record<string, string | number>) => actual.translate('ru', key, vars),
    plural: (n: number, key: string) => actual.plural('ru', n, key),
  }
  return { ...actual, useI18n: () => api }
})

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

// GamePlay берёт диалог из лёгкой обёртки: отдаём те же примитивы, чтобы мок ui/dialog
// и сравнение el.type === Dialog в openLeaveDialog продолжали работать.
vi.mock('@/components/ui/lazy-dialog', async () => {
  const dialog = await import('@/components/ui/dialog')
  return { ...dialog, preloadDialog: () => {} }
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
  slots: Slot[]
  index: number
  effects: (() => void)[]
  dirty: boolean
}

let activeHooks: HookState = { slots: [], index: 0, effects: [], dirty: false }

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

function mountComponent<P>(Component: (props: P) => ReactNode, props: P): Mounted {
  const ctx: HookState = { slots: [], index: 0, effects: [], dirty: false }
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

function routeOf(path: string) {
  return { path, segments: path.split('/').filter(Boolean) }
}

/** Монтирует страницу игры хук-стендом; data — ответ мока useAsync. */
function mountPage(path: string, level: LevelId | null, data: unknown[]): Mounted {
  mocks.route = routeOf(path)
  mocks.level = level
  mocks.asyncData = data
  mocks.selects.length = 0
  mocks.navigate.mockClear()
  return mountComponent<Record<string, never>>(() => GamePlayPage(), {})
}

/** Рендерит страницу игры в строку (для проверки разметки селекта); данные пустые. */
function renderPage(path: string, level: LevelId | null): string {
  const page = mountPage(path, level, [])
  return renderToStaticMarkup(page.tree as ReactElement)
}

/** Ровно count слов в ответе загрузчика: порог идущей партии — 4. */
function wordsData(count: number): unknown[] {
  return Array.from({ length: count }, (_, i) => ({ id: 'w' + i }))
}

/** Единственный селект уровня (его пункты включают «all»), отрендеренный страницей. */
function levelSelect() {
  const found = mocks.selects.filter((select) => select.options.includes('all'))
  expect(found, 'селект уровня не отрендерен').toHaveLength(1)
  return found[0]!
}

/** Селект уровня в дереве элементов страницы (без рендера в разметку). */
function levelSelectInTree(tree: ReactNode): { value: string; onValueChange: (value: string) => void } {
  const found = flatten(tree).filter((el) => {
    const props = el.props as { value?: unknown; onValueChange?: unknown; children?: ReactNode } | null
    if (!props || typeof props.onValueChange !== 'function' || typeof props.value !== 'string') return false
    return flatten(props.children).some((child) => (child.props as { value?: unknown } | null)?.value === 'all')
  })
  expect(found, 'селект уровня не отрендерен').toHaveLength(1)
  return found[0]!.props as { value: string; onValueChange: (value: string) => void }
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

/** Выбор уровня в селекте с повторным рендером страницы (как по клику пользователя). */
function chooseLevel(page: Mounted, value: string): void {
  page.act(() => {
    levelSelectInTree(page.tree).onValueChange(value)
  })
}

/** Открытый диалог подтверждения выхода из партии: Dialog с open=true. */
function openLeaveDialog(tree: ReactNode): ReactElement | undefined {
  return flatten(tree).find((el) => el.type === Dialog && (el.props as { open?: boolean } | null)?.open === true)
}

/** Кнопка внутри диалога подтверждения по её видимой подписи. */
function dialogButton(dialog: ReactElement, label: string): ReactElement {
  const found = flatten(dialog).find((el) => {
    const props = el.props as { onClick?: unknown; children?: ReactNode } | null
    return !!props && typeof props.onClick === 'function' && textOf(el).trim() === label
  })
  expect(found, 'кнопка «' + label + '» в подтверждении не найдена').toBeDefined()
  return found as ReactElement
}

function click(page: Mounted, el: ReactElement): void {
  page.act(() => {
    ;(el.props as { onClick: () => void }).onClick()
  })
}

beforeEach(() => {
  mocks.route = routeOf('/games/pairs')
  mocks.level = null
  mocks.asyncData = []
  mocks.navigate.mockClear()
  mocks.selects.length = 0
  // rememberOpener() читает document.activeElement и проверяет HTMLElement: в node-окружении их нет.
  vi.stubGlobal('document', { activeElement: null })
  vi.stubGlobal('HTMLElement', class {})
})

afterEach(() => {
  vi.unstubAllGlobals()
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

describe('игры: смена уровня во время идущей партии (слов >= 4)', () => {
  const leaveLabel = translate('ru', 'lesson.exitConfirm.leave')
  const stayLabel = translate('ru', 'lesson.exitConfirm.stay')

  it('выбор другого уровня открывает подтверждение и не переводит сразу', () => {
    const page = mountPage('/games/pairs', null, wordsData(4))
    chooseLevel(page, 'b1')

    expect(mocks.navigate, 'переход без подтверждения').not.toHaveBeenCalled()
    const dialog = openLeaveDialog(page.tree)
    expect(dialog, 'подтверждение смены уровня не открыто').toBeDefined()
    const text = textOf(dialog!)
    expect(text).toContain(translate('ru', 'lesson.exitConfirm.gameTitle'))
    expect(text).toContain(leaveLabel)
    expect(text).toContain(stayLabel)
  })

  it('подтверждение ведёт на выбранный уровень и закрывает подтверждение', () => {
    const page = mountPage('/games/pairs', null, wordsData(4))
    chooseLevel(page, 'b1')
    click(page, dialogButton(openLeaveDialog(page.tree)!, leaveLabel))

    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/games/pairs/b1')
    expect(openLeaveDialog(page.tree)).toBeUndefined()
  })

  it('подтверждение выбора «all» ведёт на все уровни', () => {
    const page = mountPage('/games/pairs', null, wordsData(4))
    chooseLevel(page, 'all')
    click(page, dialogButton(openLeaveDialog(page.tree)!, leaveLabel))

    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/games/pairs/all')
  })

  it('отмена закрывает подтверждение, не переводит и не меняет уровень', () => {
    const page = mountPage('/games/pairs', null, wordsData(4))
    chooseLevel(page, 'b1')
    click(page, dialogButton(openLeaveDialog(page.tree)!, stayLabel))

    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(openLeaveDialog(page.tree)).toBeUndefined()
    expect(levelSelectInTree(page.tree).value).toBe('a1')
  })

  it.each([
    ['выбор текущего уровня a1 у новичка', '/games/pairs', null, 'a1'],
    ['выбор уровня a2 из адреса при выбранном b1', '/games/pairs/a2', 'b1' as LevelId, 'a2'],
  ] as const)('%s в идущей партии ничего не открывает и не переводит', (_name, path, level, value) => {
    const page = mountPage(path, level, wordsData(4))
    chooseLevel(page, value)

    expect(openLeaveDialog(page.tree)).toBeUndefined()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('порог партии: при 3 словах выбор другого уровня переключает сразу, без подтверждения', () => {
    const page = mountPage('/games/pairs', null, wordsData(3))
    chooseLevel(page, 'b1')

    expect(openLeaveDialog(page.tree)).toBeUndefined()
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/games/pairs/b1')
  })

  it('порог партии: при 4 словах выбор другого уровня спрашивает подтверждение', () => {
    const page = mountPage('/games/pairs', null, wordsData(4))
    chooseLevel(page, 'b1')

    expect(openLeaveDialog(page.tree), 'при 4 словах партия идёт — нужно подтверждение').toBeDefined()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })
})
