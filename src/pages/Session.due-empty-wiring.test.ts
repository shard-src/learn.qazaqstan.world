import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { unlockedAchievements } from '@/lib/achievements'
import { blankState } from '@/lib/store'
import type { AppState, Course } from '@/lib/types'

interface CapturedButton {
  variant: string
  onClick?: () => void
  label: string
}

// Кнопки и переходы перехватываются: проверяется поведение — что именно делает каждая кнопка пустого экрана.
const mocks = vi.hoisted(() => ({
  state: null as unknown as AppState,
  buttons: [] as CapturedButton[],
  navigate: vi.fn(),
}))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state, update: () => {} }),
}))

vi.mock('@/app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/app/router')>()
  return { ...actual, navigate: (...args: Parameters<typeof actual.navigate>) => mocks.navigate(...args) }
})

vi.mock('@/components/ui/button', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/ui/button')>()
  const React = await import('react')
  return {
    ...actual,
    Button: (props: { variant?: string; onClick?: () => void; children?: ReactNode }) => {
      const label = typeof props.children === 'string' ? props.children : ''
      mocks.buttons.push({ variant: props.variant ?? 'default', onClick: props.onClick, label })
      return React.createElement(
        'button',
        { type: 'button', 'data-captured-variant': props.variant ?? 'default', onClick: props.onClick },
        props.children,
      )
    },
  }
})

import { Summary, type Spec } from './Session'

const course: Course = { version: 1, lessonSize: 10, lessonsPerCategory: 4, categories: [], grammar: [] }

const noop = () => {}

beforeEach(() => {
  mocks.state = blankState()
  mocks.buttons.length = 0
  mocks.navigate.mockReset()
  vi.stubGlobal('window', {
    location: { href: 'https://learn.qazaqstan.world/#/practice/cards/all?due=1' },
    dispatchEvent: () => true,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function emptySession() {
  return {
    title: 'Карточки',
    tasks: [],
    index: 0,
    ok: 0,
    bad: 0,
    mistakes: [],
    results: {},
    answered: false,
    startedAt: 1_700_000_000_000,
    xp0: 0,
    bonus: 0,
    retry: false,
    intro: false,
    finished: true,
    pct: 0,
  }
}

function specOf(over: Partial<Spec> = {}): Spec {
  return { kind: 'practice', catId: 'all', lessonIndex: -1, number: 0, mode: 'cards', ...over }
}

/** Рендер настоящего Summary с перехватом кнопок: возвращает кнопки в порядке разметки и onExit. */
function render(spec: Spec): { buttons: CapturedButton[]; onExit: ReturnType<typeof vi.fn> } {
  mocks.buttons.length = 0
  const onExit = vi.fn()
  renderToStaticMarkup(
    h(I18nProvider, {
      lang: 'ru',
      children: h(Summary, {
        session: emptySession(),
        baseline: unlockedAchievements(mocks.state),
        course,
        spec,
        onRetryMistakes: noop,
        onAgain: noop,
        onExit,
      }),
    }),
  )
  return { buttons: [...mocks.buttons], onExit }
}

function buttonByLabel(buttons: CapturedButton[], label: string): CapturedButton {
  const found = buttons.filter((button) => button.label === label)
  expect(found, 'кнопка «' + label + '»').toHaveLength(1)
  return found[0]!
}

function click(button: CapturedButton): void {
  expect(button.onClick, 'у кнопки «' + button.label + '» нет onClick').toBeTypeOf('function')
  button.onClick?.()
}

const T = (key: string) => translate('ru', key)

describe('занятие: проводка кнопок пустого экрана due-сессии', () => {
  it('due-экран: основная кнопка ведёт на «/», вторичная (outline) вызывает onExit', () => {
    const { buttons, onExit } = render(specOf({ due: true }))
    expect(buttons.map((button) => button.label)).toEqual([T('lesson.summary.toCourse'), T('lesson.summary.toPractice')])
    const home = buttonByLabel(buttons, T('lesson.summary.toCourse'))
    const exit = buttonByLabel(buttons, T('lesson.summary.toPractice'))
    expect(home.variant).toBe('default')
    expect(exit.variant).toBe('outline')
    expect(home.onClick, 'нет onClick у кнопки «' + home.label + '»').toBeTypeOf('function')
    expect(exit.onClick, 'нет onClick у кнопки «' + exit.label + '»').toBeTypeOf('function')

    click(home)
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/')
    expect(onExit).not.toHaveBeenCalled()

    mocks.navigate.mockClear()
    click(exit)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('«Слабые слова»: «Тренировка дня» ведёт в quick, вторичная кнопка (outline) вызывает onExit', () => {
    const { buttons, onExit } = render(specOf({ mode: 'weak' }))
    expect(buttons).toHaveLength(2)
    const quick = buttonByLabel(buttons, T('practice.weak.tryQuick'))
    const exit = buttonByLabel(buttons, T('lesson.summary.toPractice'))
    expect(quick.variant).toBe('default')
    expect(exit.variant).toBe('outline')

    click(quick)
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/practice/quick/all')
    expect(onExit).not.toHaveBeenCalled()

    mocks.navigate.mockClear()
    click(exit)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('«Тренировка дня»: основная кнопка ведёт на «/», вторичная (outline) вызывает onExit', () => {
    const { buttons, onExit } = render(specOf({ mode: 'quick' }))
    expect(buttons.map((button) => button.label)).toEqual([T('lesson.summary.toCourse'), T('lesson.summary.toPractice')])
    const home = buttonByLabel(buttons, T('lesson.summary.toCourse'))
    const exit = buttonByLabel(buttons, T('lesson.summary.toPractice'))
    expect(home.variant).toBe('default')
    expect(exit.variant).toBe('outline')

    click(home)
    expect(mocks.navigate).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).toHaveBeenCalledWith('/')
    expect(onExit).not.toHaveBeenCalled()

    mocks.navigate.mockClear()
    click(exit)
    expect(onExit).toHaveBeenCalledTimes(1)
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('общий пустой экран практики и урок: одна кнопка вызывает onExit и не уводит по navigate', () => {
    for (const spec of [
      specOf({ mode: 'cards' }),
      specOf({ mode: 'mix' }),
      specOf({ kind: 'lesson', mode: null, catId: 't1', lessonIndex: 0, number: 1 }),
    ]) {
      const { buttons, onExit } = render(spec)
      expect(buttons).toHaveLength(1)
      const exit = spec.kind === 'lesson' ? buttonByLabel(buttons, T('lesson.summary.toCourse')) : buttonByLabel(buttons, T('lesson.summary.toPractice'))
      expect(exit.variant).toBe('default')
      click(exit)
      expect(onExit).toHaveBeenCalledTimes(1)
      expect(mocks.navigate).not.toHaveBeenCalled()
      mocks.navigate.mockClear()
    }
  })
})
