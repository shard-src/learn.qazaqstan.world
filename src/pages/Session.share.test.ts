import '@/i18n/lesson'
import '@/i18n/practice'
import '@/i18n/share'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider, translate } from '@/app/i18n'
import { unlockedAchievements } from '@/lib/achievements'
import type { ShareCardData, ShareText } from '@/lib/share'
import { blankState } from '@/lib/store'
import type { Task } from '@/lib/tasks'
import type { AppState, Course, Lang, Word } from '@/lib/types'

// Компоненты шаринга заменены перехватчиками: проверяется адрес, который Summary
// передаёт в ShareText и в данные PNG-карточки.
const mocks = vi.hoisted(() => ({
  state: null as unknown as AppState,
  share: null as ShareText | null,
  card: null as ShareCardData | null,
}))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state, update: () => {} }),
}))

vi.mock('@/components/share/ShareButton', () => ({
  ShareButton: ({ share }: { share: ShareText }) => {
    mocks.share = share
    return null
  },
}))

vi.mock('@/components/share/SaveImageButton', () => ({
  SaveImageButton: ({ card }: { card: ShareCardData }) => {
    mocks.card = card
    return null
  },
}))

import { Summary, type Spec } from './Session'

const course = {
  version: 1,
  lessonSize: 10,
  lessonsPerCategory: 4,
  categories: [
    { id: 'greetings', icon: 'Hand', grammar: 'greetings', kk: 'Сәлемдесу', name: { ru: 'Знакомство', en: 'Greetings' }, level: 'a1' },
    { id: 'family', icon: 'Users', grammar: 'family', kk: 'Отбасы', name: { ru: 'Семья', en: 'Family' }, level: 'a1' },
  ],
  grammar: [],
} as unknown as Course

const noop = () => {}

const word: Word = {
  id: 'greetings:сәлем',
  catId: 'greetings',
  kk: 'сәлем',
  ex: 'сәлем мысалы',
  ru: { w: 'привет', ex: 'пример перевода' },
  en: { w: 'hello', ex: 'example' },
}

const tasks: Task[] = [{ key: 'c1', stage: 'words', kind: 'card', word }]

beforeEach(() => {
  mocks.state = blankState()
  mocks.share = null
  mocks.card = null
  vi.stubGlobal('window', {
    location: { href: 'https://learn.qazaqstan.world/#/lesson/greetings/1' },
    dispatchEvent: () => true,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function specOf(over: Partial<Spec>): Spec {
  return { kind: 'lesson', catId: 'greetings', lessonIndex: 0, number: 1, mode: null, ...over }
}

function render(spec: Spec, lang: Lang = 'ru'): { share: ShareText; card: ShareCardData } {
  mocks.share = null
  mocks.card = null
  const session = {
    title: 'Урок 1',
    tasks,
    index: tasks.length,
    ok: 1,
    bad: 0,
    mistakes: [],
    results: { c1: true },
    answered: false,
    startedAt: 1_700_000_000_000,
    xp0: 0,
    bonus: 0,
    retry: false,
    intro: false,
    finished: true,
    pct: 100,
  }
  const html = renderToStaticMarkup(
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
  expect(html).toContain('data-lesson-summary')
  expect(mocks.share, 'Summary не отрисовал кнопку «Поделиться»').not.toBeNull()
  expect(mocks.card, 'Summary не передал данные PNG-карточки').not.toBeNull()
  return { share: mocks.share as unknown as ShareText, card: mocks.card as unknown as ShareCardData }
}

/** Адрес одинаков в тексте (fullText), в ShareText.url и на PNG-карточке; текст шаринга прежний. */
function expectUrl(share: ShareText, card: ShareCardData, lang: Lang, expected: string): void {
  expect(share.url).toBe(expected)
  expect(card.url).toBe(expected)
  expect(card.url).toBe(share.url)
  expect(share.fullText).toBe(share.text + ' ' + translate(lang, 'lesson.share.link', { url: expected }))
  expect(share.text).not.toContain('http')
  expect(share.fullText.split(expected)).toHaveLength(2)
}

describe('итог занятия: ссылка «Поделиться» ведёт на SEO-страницу темы', () => {
  it.each([
    ['ru', 'https://learn.qazaqstan.world/topics/greetings/'],
    ['en', 'https://learn.qazaqstan.world/en/topics/greetings/'],
  ] as const)('урок темы greetings (%s): адрес темы в тексте, ShareText.url и карточке', (lang, expected) => {
    const { share, card } = render(specOf({ kind: 'lesson', catId: 'greetings', number: 1 }), lang)
    expectUrl(share, card, lang, expected)
    expect(share.text).toBe(
      translate(lang, 'lesson.share.lesson', { n: 1, topic: lang === 'ru' ? 'Знакомство' : 'Greetings', pct: 100 }),
    )
  })

  it.each([
    ['ru', 'https://learn.qazaqstan.world/topics/family/'],
    ['en', 'https://learn.qazaqstan.world/en/topics/family/'],
  ] as const)('тренировка по конкретной теме family (%s): адрес темы везде одинаков', (lang, expected) => {
    const { share, card } = render(
      specOf({ kind: 'practice', catId: 'family', lessonIndex: -1, number: 0, mode: 'cards' }),
      lang,
    )
    expectUrl(share, card, lang, expected)
    expect(share.text).toBe(
      translate(lang, 'lesson.share.practice', {
        mode: translate(lang, 'practice.mode.cards'),
        topic: lang === 'ru' ? 'Семья' : 'Family',
        pct: 100,
      }),
    )
  })

  it.each([
    ['ru', 'cards'],
    ['en', 'cards'],
    ['ru', 'quick'],
    ['en', 'quick'],
  ] as const)('тренировка «Все темы» (%s, %s): ссылка ведёт на главную', (lang, mode) => {
    const { share, card } = render(
      specOf({ kind: 'practice', catId: 'all', lessonIndex: -1, number: 0, mode }),
      lang,
    )
    expectUrl(share, card, lang, 'https://learn.qazaqstan.world/')
  })

  it.each(['ru', 'en'] as const)('категория не найдена в курсе (%s): ссылка ведёт на главную', (lang) => {
    for (const spec of [
      specOf({ kind: 'lesson', catId: 'missing', number: 1 }),
      specOf({ kind: 'practice', catId: 'missing', lessonIndex: -1, number: 0, mode: 'mix' }),
    ]) {
      const { share, card } = render(spec, lang)
      expectUrl(share, card, lang, 'https://learn.qazaqstan.world/')
    }
  })

  it('сайт из подпапки: адрес темы сохраняет путь и не даёт двойного слэша', () => {
    vi.stubGlobal('window', {
      location: { href: 'https://example.com/trainer/#/practice/cards/greetings' },
      dispatchEvent: () => true,
    })
    const ru = render(specOf({ kind: 'practice', catId: 'greetings', lessonIndex: -1, number: 0, mode: 'cards' }), 'ru')
    expectUrl(ru.share, ru.card, 'ru', 'https://example.com/trainer/topics/greetings/')
    const en = render(specOf({ kind: 'practice', catId: 'greetings', lessonIndex: -1, number: 0, mode: 'cards' }), 'en')
    expectUrl(en.share, en.card, 'en', 'https://example.com/trainer/en/topics/greetings/')
  })
})
