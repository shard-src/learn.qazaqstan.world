import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveImageLabels } from '@/lib/share'
import type { Lang } from '@/lib/types'
import { SaveImageButton } from './SaveImageButton'

// Кнопка рендерится с подменёнными хуками (как в Session.summary-achievements.test.ts):
// состояния idle/saved/failed достигаются настоящим вызовом обработчика клика, а проверяется
// отрендеренная разметка кнопки, а не текст исходника.
const mocks = vi.hoisted(() => ({
  lang: 'ru' as Lang,
  draw: null as null | (() => unknown),
  share: vi.fn(async () => {}),
  canShare: vi.fn(() => true),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: fakeUseState,
    useEffect: fakeUseEffect,
    useRef: fakeUseRef,
  }
})

vi.mock('@/app/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/i18n')>()
  return {
    ...actual,
    useI18n: () => ({
      lang: mocks.lang,
      t: (key: string, vars?: Record<string, string | number>) => actual.translate(mocks.lang, key, vars),
      plural: (n: number, key: string) => actual.plural(mocks.lang, n, key),
    }),
  }
})

vi.mock('./share-card', () => ({
  readCardPalette: () => ({}),
  isCardFontLoaded: () => true,
  ensureCardFont: async () => {},
  drawShareCard: () => (mocks.draw ? mocks.draw() : {}),
  shareCardBlob: async () =>
    new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
}))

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
type Slot = EffectSlot | StateSlot | RefSlot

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
  rerender: () => ReactNode
}

function mountButton(): Mounted {
  const ctx: HookState = { slots: [], index: 0, effects: [], dirty: false }
  const props = { card: { fileName: 'qazaq-tili-practice-cards-100.png' } as unknown as Parameters<typeof SaveImageButton>[0]['card'] }
  const mounted: Mounted = {
    tree: renderStable(ctx, SaveImageButton, props),
    rerender() {
      ctx.dirty = true
      mounted.tree = renderStable(ctx, SaveImageButton, props)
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

interface Segment {
  text: string
  classes: string[]
}

/** Атрибуты и содержимое кнопки из отрендеренной разметки. */
function buttonMarkup(html: string): { attrs: string; inner: string } {
  const match = /<button\b([^>]*)>([\s\S]*?)<\/button>/.exec(html)
  expect(match, 'кнопка не найдена в разметке: ' + html).not.toBeNull()
  return { attrs: match![1] ?? '', inner: match![2] ?? '' }
}

/** Открывающие теги вложенных элементов кнопки: проверяются их атрибуты, а не текст. */
function nestedTags(inner: string): string[] {
  const out: string[] = []
  const re = /<([a-zA-Z][\w:-]*)\b([^>]*)>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(inner))) out.push(match[0])
  return out
}

/** Текстовые узлы внутри кнопки с классами всех охватывающих span'ов; SVG-иконки не текст. */
function segmentsOf(inner: string): Segment[] {
  const clean = inner.replace(/<svg\b[\s\S]*?<\/svg>/g, '')
  const out: Segment[] = []
  const stack: string[][] = []
  const re = /<span\b([^>]*)>|<\/span>/g
  let last = 0
  let match: RegExpExecArray | null
  const push = (text: string) => {
    if (text) out.push({ text, classes: stack.flat() })
  }
  while ((match = re.exec(clean))) {
    push(clean.slice(last, match.index))
    if (match[0].startsWith('</')) stack.pop()
    else {
      const cls = /\bclass="([^"]*)"/.exec(match[1] ?? '')?.[1] ?? ''
      stack.push(cls.split(/\s+/).filter(Boolean))
    }
    last = re.lastIndex
  }
  push(clean.slice(last))
  return out
}

const isHiddenAtNarrow = (classes: string[]): boolean => classes.includes('hidden')
const isHiddenAtSm = (classes: string[]): boolean =>
  classes.includes('sm:hidden') ||
  (classes.includes('hidden') &&
    !classes.some((c) => /^sm:(inline|inline-block|block|flex|grid|table|contents)$/.test(c)))
const isSrOnly = (classes: string[]): boolean => classes.includes('sr-only')
const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Видимый текст кнопки на брейкпоинте: без sr-only и без display:none на этом брейкпоинте. */
function visibleText(segments: Segment[], bp: 'narrow' | 'sm'): string {
  const hidden = bp === 'narrow' ? isHiddenAtNarrow : isHiddenAtSm
  return normalize(
    segments
      .filter((s) => !hidden(s.classes) && !isSrOnly(s.classes))
      .map((s) => s.text)
      .join(''),
  )
}

/** Доступное имя кнопки — её текст без display:none на брейкпоинте (sr-only в дерево доступности входит). */
function accessibleName(segments: Segment[], bp: 'narrow' | 'sm'): string {
  const hidden = bp === 'narrow' ? isHiddenAtNarrow : isHiddenAtSm
  return normalize(
    segments
      .filter((s) => !hidden(s.classes))
      .map((s) => s.text)
      .join(''),
  )
}

function hintInSrOnly(segments: Segment[], hint: string): boolean {
  const wanted = normalize(hint)
  return segments.some((s) => isSrOnly(s.classes) && normalize(s.text) === wanted)
}

type CardState = 'idle' | 'saved' | 'failed'

/** Рендер кнопки в состоянии state: saved/failed получаются настоящим кликом по обработчику. */
async function renderState(state: CardState, lang: Lang): Promise<string> {
  mocks.lang = lang
  mocks.draw = state === 'failed' ? () => null : null
  const mounted = mountButton()
  if (state !== 'idle') {
    const button = flatten(mounted.tree).find((el) => {
      const props = el.props as Record<string, unknown> | null
      return !!props && typeof props.onClick === 'function'
    })
    expect(button, 'кнопка с обработчиком клика не найдена').toBeDefined()
    await (button!.props as { onClick: () => Promise<void> | void }).onClick()
    mounted.rerender()
  }
  return renderToStaticMarkup(mounted.tree as ReactElement)
}

beforeEach(() => {
  mocks.lang = 'ru'
  mocks.draw = null
  mocks.share.mockClear()
  mocks.canShare.mockClear()
  vi.stubGlobal('document', { createElement: vi.fn(() => ({})) })
  vi.stubGlobal('window', { setTimeout: () => 1, clearTimeout: () => {} })
  vi.stubGlobal('navigator', { share: mocks.share, canShare: mocks.canShare })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('SaveImageButton: доступное имя из содержимого кнопки (WCAG 2.5.3)', () => {
  for (const lang of ['ru', 'en'] as const) {
    for (const state of ['idle', 'saved', 'failed'] as const) {
      it(`${lang}, ${state}: кнопка без aria-label; видимая подпись short/long, подсказка hint в sr-only внутри кнопки`, async () => {
        const html = await renderState(state, lang)
        const { attrs, inner } = buttonMarkup(html)
        const segments = segmentsOf(inner)
        const labels = saveImageLabels(lang, state)
        const short = normalize(labels.short)
        const long = normalize(labels.long)
        const hint = normalize(labels.hint)
        const context = lang + '/' + state

        // Ни у кнопки, ни у вложенных элементов нет отдельного доступного имени или подсказки,
        // которые могли бы разойтись с содержимым: aria-label/title на вложенном span переопределяют его текст.
        expect(attrs, context + ': aria-label у кнопки').not.toMatch(/\saria-label\s*=/)
        expect(attrs, context + ': aria-labelledby у кнопки').not.toMatch(/\saria-labelledby\s*=/)
        expect(attrs, context + ': title у кнопки').not.toMatch(/\stitle\s*=/)
        for (const tag of nestedTags(inner)) {
          expect(tag, context + ': aria-label у вложенного элемента').not.toMatch(/\saria-label\s*=/)
          expect(tag, context + ': aria-labelledby у вложенного элемента').not.toMatch(/\saria-labelledby\s*=/)
          expect(tag, context + ': title у вложенного элемента').not.toMatch(/\stitle\s*=/)
        }

        // Видимая подпись: «short» на узком экране и «long» на sm+ (в saved short === long).
        const narrow = visibleText(segments, 'narrow')
        const wide = visibleText(segments, 'sm')
        expect(narrow, context + ': видимая подпись на узком экране').toBe(short)
        expect(wide, context + ': видимая подпись на sm+').toBe(long)

        // Доступное имя — содержимое кнопки без display:none; видимая подпись в него входит.
        const nameNarrow = accessibleName(segments, 'narrow')
        const nameWide = accessibleName(segments, 'sm')
        expect(nameNarrow, context + ': доступное имя на узком экране содержит видимую подпись').toContain(narrow)
        expect(nameWide, context + ': доступное имя на sm+ содержит видимую подпись').toContain(wide)

        // Подсказка hint — только внутри кнопки и только в sr-only; без подсказки sr-only внутри кнопки нет.
        if (hint) {
          expect(
            hintInSrOnly(segments, labels.hint),
            context + ': подсказка hint должна лежать внутри кнопки в элементе с классом sr-only',
          ).toBe(true)
        } else {
          expect(
            segments.some((s) => isSrOnly(s.classes)),
            context + ': без подсказки sr-only внутри кнопки не нужен',
          ).toBe(false)
        }
      })
    }
  }
})
