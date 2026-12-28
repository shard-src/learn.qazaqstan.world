import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { unlockedAchievements } from '@/lib/achievements'
import { blankState } from '@/lib/store'
import type { Task } from '@/lib/tasks'
import type { AppState, Course, Lang, Word } from '@/lib/types'

// Прогресс подменяется целиком: список «Слова для повторения» проверяется в отрыве от хранилища.
const mocks = vi.hoisted(() => ({ state: null as unknown as AppState }))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state, update: () => {} }),
}))

import { Summary, type Spec } from './Session'
import { reviewLines } from './session-summary'

const course = {
  version: 1,
  lessonSize: 10,
  lessonsPerCategory: 4,
  categories: [{ id: 'greetings', icon: 'Hand', grammar: 'greetings', kk: 'Сәлемдесу', name: { ru: 'Знакомство', en: 'Greetings' }, level: 'a1' }],
  grammar: [],
} as unknown as Course

const noop = () => {}

beforeEach(() => {
  mocks.state = blankState()
  vi.stubGlobal('window', {
    location: { href: 'https://learn.qazaqstan.world/#/lesson/greetings/1' },
    dispatchEvent: () => true,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const word = (kk: string, n: number): Word => ({
  id: 'greetings:' + kk.toLowerCase(),
  catId: 'greetings',
  kk,
  ex: kk + ' мысалы ' + n,
  ru: { w: 'перевод ' + n, ex: 'пример перевода ' + n },
  en: { w: 'translation ' + n, ex: 'example ' + n },
})

const card = (key: string, w: Word): Task => ({ key, stage: 'words', kind: 'card', word: w })
const choice = (key: string, w: Word): Task => ({
  key,
  stage: 'check',
  kind: 'choice',
  word: w,
  dir: 'fromKk',
  options: [w],
  correct: 0,
})

const quiz = (key: string, n: number): Task => ({
  key,
  stage: 'grammar',
  kind: 'quiz',
  item: {
    options: { kk: ['сәлем', 'рақмет', 'сау бол'] },
    correct: 0,
    ru: { q: 'Вопрос ' + n, why: 'Почему ' + n },
    en: { q: 'Question ' + n, why: 'Why ' + n },
  },
})

const spec: Spec = { kind: 'lesson', catId: 'greetings', lessonIndex: 0, mode: null, number: 1 }

function render(mistakes: Task[], tasks: Task[], lang: Lang): string {
  const session = {
    title: 'Урок 1',
    tasks,
    index: tasks.length,
    ok: 0,
    bad: tasks.length,
    mistakes,
    results: Object.fromEntries(tasks.map((task) => [task.key, false])),
    answered: false,
    startedAt: 1_700_000_000_000,
    xp0: 0,
    bonus: 0,
    retry: false,
    intro: false,
    finished: true,
    pct: 0,
  }
  return renderToStaticMarkup(
    h(I18nProvider, {
      lang,
      children: h(Summary, {
        session,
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

/** Казахские тексты строк, реально отрисованных в «Словах для повторения». */
function shownKk(html: string, lang: Lang = 'ru'): string[] {
  const at = html.indexOf(translate(lang, 'lesson.summary.review'))
  expect(at).toBeGreaterThanOrEqual(0)
  const section = html.slice(at)
  return [...section.matchAll(/<span class="kk" lang="kk">([^<]*)<\/span>/g)].map((m) => m[1] as string)
}

describe('итог занятия: «Слова для повторения» без дублей и число в кнопке', () => {
  it('две ошибки в одном слове (карточка и выбор) дают одну строку и «Повторить ошибки (1)»', () => {
    const w = word('қайырлы күн', 1)
    const tasks = [card('c1', w), choice('c2', w)]
    const mistakes = [card('c1', w), choice('c2', w)]
    const html = render(mistakes, tasks, 'ru')
    const text = plain(html)
    expect(shownKk(html)).toEqual(['қайырлы күн'])
    expect(text.match(/қайырлы күн — перевод 1/g) ?? []).toHaveLength(1)
    expect(text).toContain(translate('ru', 'lesson.summary.retryCount', { n: 1 }))
    expect(text).not.toContain(translate('ru', 'lesson.summary.more', { n: 1 }))
    expect(text).not.toMatch(/и ещё \d/)
  })

  it('10 уникальных строк: показаны 8, под ними «и ещё 2», в кнопке 10 (дубль не считается)', () => {
    const words = Array.from({ length: 10 }, (_, i) => word('сөз' + i, i + 1))
    // Первое слово встречается в двух заданиях подряд — это один пункт списка.
    const tasks = [card('c0', words[0]), choice('c0b', words[0]), ...words.slice(1).map((w, i) => card('c' + (i + 1), w))]
    const mistakes = [tasks[0], tasks[1], ...tasks.slice(2)]
    const html = render(mistakes, tasks, 'ru')
    const text = plain(html)
    const expected = reviewLines(mistakes, 'ru')
    expect(expected).toHaveLength(10)
    expect(shownKk(html)).toEqual(expected.slice(0, 8).map((line) => line.kk))
    expect(shownKk(html)).toEqual(words.slice(0, 8).map((w) => w.kk))
    expect(text).toContain(translate('ru', 'lesson.summary.retryCount', { n: 10 }))
    expect(text).toContain(translate('ru', 'lesson.summary.more', { n: 2 }))
    // Показанные строки уникальны: первое слово не повторяется в списке.
    expect(text.match(/сөз0 — перевод 1/g) ?? []).toHaveLength(1)
  })

  it.each(['ru', 'en'] as const)('ошибки только в quiz: кнопка считает ошибочные задания, секции «Слова для повторения» нет (%s)', (lang) => {
    const tasks = [quiz('q1', 1), quiz('q2', 2)]
    const html = render(tasks, tasks, lang)
    const text = plain(html)
    expect(reviewLines(tasks, lang)).toEqual([])
    expect(html).not.toContain(translate(lang, 'lesson.summary.review'))
    expect(text).toContain(translate(lang, 'lesson.summary.retryCount', { n: 2 }))
    expect(text).not.toContain(translate(lang, 'lesson.summary.retryCount', { n: 0 }))
  })

  it('смешанные ошибки (quiz и задания со строками): в кнопке число уникальных строк, а не ошибочных заданий', () => {
    const w = word('сәлем', 1)
    const tasks = [quiz('q1', 1), card('c1', w), choice('c2', w)]
    const html = render(tasks, tasks, 'ru')
    const text = plain(html)
    expect(shownKk(html)).toEqual(['сәлем'])
    expect(text).toContain(translate('ru', 'lesson.summary.retryCount', { n: 1 }))
  })

  it.each(['ru', 'en'] as const)('английский и русский итог: порядок по первому появлению ошибки (%s)', (lang) => {
    const w1 = word('сәлем', 1)
    const w2 = word('рақмет', 2)
    const tasks = [card('c1', w1), card('c2', w2), choice('c3', w1)]
    const mistakes = [card('c2', w2), card('c1', w1), choice('c3', w1)]
    const html = render(mistakes, tasks, lang)
    const text = plain(html)
    expect(shownKk(html, lang)).toEqual(['рақмет', 'сәлем'])
    expect(text).toContain(translate(lang, 'lesson.summary.retryCount', { n: 2 }))
  })
})
