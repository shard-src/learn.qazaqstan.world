import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { testPercent, type TestQuestion } from '@/lib/leveltest'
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
  return { course, state: null as unknown as AppState }
})

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.course,
  dataClient: {},
  useAsync: () => ({ data: null, loading: false, error: false, retry: () => {} }),
}))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state, update: () => {} }),
}))

import { ResultView } from './LevelTest'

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
function renderResult(opts: { level: LevelId; topicCount: number; ok: number; lang?: Lang }): string {
  const total = 20
  const questions = Array.from({ length: total }, (_, i) => question(i, 't' + ((i % opts.topicCount) + 1)))
  const result = {
    ok: opts.ok,
    total,
    pct: testPercent(opts.ok, total),
    seconds: 125,
    xp0: 100,
    questions,
    answers: questions.map((_, i) => i < opts.ok),
  }
  return renderToStaticMarkup(
    h(I18nProvider, {
      lang: opts.lang ?? 'ru',
      children: h(ResultView, { level: opts.level, result, onAgain: () => {}, onExit: () => {} }),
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
