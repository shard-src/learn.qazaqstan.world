import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { unlockedAchievements } from '@/lib/achievements'
import { blankState } from '@/lib/store'
import { estimateMinutes, QUICK_MAX_TASKS } from '@/lib/tasks'
import type { AppState, Course, Lang } from '@/lib/types'

// Прогресс подменяется целиком: пустой экран итога проверяется в отрыве от хранилища.
const mocks = vi.hoisted(() => ({ state: null as unknown as AppState }))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state, update: () => {} }),
}))

import { Summary, type Spec } from './Session'

const course: Course = { version: 1, lessonSize: 10, lessonsPerCategory: 4, categories: [], grammar: [] }

const noop = () => {}

beforeEach(() => {
  mocks.state = blankState()
  vi.stubGlobal('window', {
    location: { href: 'https://learn.qazaqstan.world/#/practice/cards/all?due=1' },
    dispatchEvent: () => true,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Сессия без единого задания: её и показывает пустой экран итога. */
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

function render(spec: Spec, lang: Lang): string {
  return renderToStaticMarkup(
    h(I18nProvider, {
      lang,
      children: h(Summary, {
        session: emptySession(),
        baseline: unlockedAchievements(mocks.state),
        course,
        spec,
        onRetryMistakes: noop,
        onAgain: noop,
        onExit: noop,
      }),
    }),
  )
}

/** Текст без тегов; сущности, которыми React экранирует кавычки и апострофы в разметке, раскрываются. */
const plain = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

interface RenderedButton {
  variant: string
  label: string
}

interface EmptyView {
  h1Count: number
  heading: string | null
  hints: string[]
  buttons: RenderedButton[]
}

/** Что реально видит пользователь в карточке пустого состояния: h1, абзацы-подсказки, кнопки по порядку. */
function viewOf(html: string): EmptyView {
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html)
  const hints = [...html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => plain(m[1] ?? ''))
  const buttons: RenderedButton[] = []
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) {
    const attrs = m[1] ?? ''
    buttons.push({
      variant: /data-variant="([^"]*)"/.exec(attrs)?.[1] ?? '',
      label: plain(m[2] ?? ''),
    })
  }
  return {
    h1Count: (html.match(/<h1\b/g) ?? []).length,
    heading: heading ? plain(heading[1] ?? '') : null,
    hints,
    buttons,
  }
}

/** Тексты due-экрана из брифа: проверяем их дословно в обоих языках. */
const DUE: Record<Lang, { heading: string; hint: string }> = {
  ru: {
    heading: 'Слов к повторению пока нет',
    hint: 'Слова появятся здесь, когда придёт время их повторить. Можно продолжить урок или тренировку дня.',
  },
  en: {
    heading: 'No words to review yet',
    hint: "Words will appear here when it's time to review them. You can continue a lesson or the workout of the day.",
  },
}

describe('занятие: пустой экран due-сессии («Повторить» с главной)', () => {
  it('ключи practice.due.empty и practice.due.emptyHint есть в обоих языках и совпадают с текстами брифа', () => {
    for (const lang of ['ru', 'en'] as const) {
      expect(translate(lang, 'practice.due.empty')).toBe(DUE[lang].heading)
      expect(translate(lang, 'practice.due.emptyHint')).toBe(DUE[lang].hint)
    }
  })

  it.each(['ru', 'en'] as const)(
    'due-карточки без слов к повторению (%s): свой заголовок и подсказка, «На главную» основной, «Вернуться в тренажёр» вторичной',
    (lang) => {
      const view = viewOf(render(specOf({ due: true }), lang))
      expect(view.h1Count).toBe(1)
      expect(view.heading).toBe(DUE[lang].heading)
      expect(view.heading).toBe(translate(lang, 'practice.due.empty'))
      expect(view.heading).not.toBe(translate(lang, 'practice.empty'))
      expect(view.hints).toEqual([DUE[lang].hint])
      expect(view.hints).toEqual([translate(lang, 'practice.due.emptyHint')])
      expect(view.buttons).toEqual([
        { variant: 'default', label: translate(lang, 'lesson.summary.toCourse') },
        { variant: 'outline', label: translate(lang, 'lesson.summary.toPractice') },
      ])
    },
  )

  it.each(['ru', 'en'] as const)(
    'обычные «Карточки» без due (%s): прежний practice.empty, без подсказки и с одной кнопкой возврата',
    (lang) => {
      const specs = [specOf({ mode: 'cards' }), specOf({ mode: 'cards', due: false }), specOf()]
      for (const spec of specs) {
        const view = viewOf(render(spec, lang))
        expect(view.h1Count).toBe(1)
        expect(view.heading).toBe(translate(lang, 'practice.empty'))
        expect(view.hints).toEqual([])
        expect(view.buttons).toEqual([{ variant: 'default', label: translate(lang, 'lesson.summary.toPractice') }])
      }
    },
  )

  it.each(['ru', 'en'] as const)('«Слабые слова» (%s): свой текст и действие, признак due их не меняет', (lang) => {
    for (const spec of [specOf({ mode: 'weak' }), specOf({ mode: 'weak', due: true })]) {
      const view = viewOf(render(spec, lang))
      expect(view.heading).toBe(translate(lang, 'practice.weak.empty'))
      expect(view.hints).toEqual([
        translate(lang, 'practice.weak.emptyHint', { n: estimateMinutes(QUICK_MAX_TASKS) }),
      ])
      expect(view.buttons).toEqual([
        { variant: 'default', label: translate(lang, 'practice.weak.tryQuick') },
        { variant: 'outline', label: translate(lang, 'lesson.summary.toPractice') },
      ])
    }
  })

  it.each(['ru', 'en'] as const)('«Тренировка дня» (%s): свой текст, подсказка и две кнопки, как раньше', (lang) => {
    for (const spec of [specOf({ mode: 'quick' }), specOf({ mode: 'quick', due: true })]) {
      const view = viewOf(render(spec, lang))
      expect(view.heading).toBe(translate(lang, 'practice.quick.empty'))
      expect(view.hints).toEqual([translate(lang, 'practice.quick.emptyHint')])
      expect(view.buttons).toEqual([
        { variant: 'default', label: translate(lang, 'lesson.summary.toCourse') },
        { variant: 'outline', label: translate(lang, 'lesson.summary.toPractice') },
      ])
    }
  })

  it.each(['ru', 'en'] as const)('другие режимы практики с due и урок (%s): пустой экран прежний', (lang) => {
    for (const mode of ['mix', 'quiz', 'choice'] as const) {
      const view = viewOf(render(specOf({ mode, due: true }), lang))
      expect(view.heading).toBe(translate(lang, 'practice.empty'))
      expect(view.hints).toEqual([])
      expect(view.buttons).toEqual([{ variant: 'default', label: translate(lang, 'lesson.summary.toPractice') }])
    }
    const lesson = viewOf(render(specOf({ kind: 'lesson', mode: null, catId: 't1', lessonIndex: 0, number: 1 }), lang))
    expect(lesson.heading).toBe(translate(lang, 'lesson.empty'))
    expect(lesson.hints).toEqual([])
    expect(lesson.buttons).toEqual([{ variant: 'default', label: translate(lang, 'lesson.summary.toCourse') }])
  })

  it.each(['ru', 'en'] as const)(
    'синтетический урок с mode: cards и due: true (%s): общий пустой экран урока, а не due-экран',
    (lang) => {
      // Публичный specFromRoute для урока всегда даёт mode: null; вход синтетический — проверяем,
      // что признак due учитывает spec.kind и не срабатывает у урока.
      const lessonSpec = specOf({ kind: 'lesson', mode: 'cards', due: true, catId: 't1', lessonIndex: 0, number: 1 })
      const view = viewOf(render(lessonSpec, lang))
      expect(view.h1Count).toBe(1)
      expect(view.heading).toBe(translate(lang, 'lesson.empty'))
      expect(view.heading).not.toBe(DUE[lang].heading)
      expect(view.hints).toEqual([])
      expect(view.buttons).toEqual([{ variant: 'default', label: translate(lang, 'lesson.summary.toCourse') }])
    },
  )
})

