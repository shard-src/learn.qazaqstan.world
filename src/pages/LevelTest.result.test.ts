import { createElement as h, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { SUMMARY_OPEN_EVENT } from '@/components/AchievementsToast'
import { ACHIEVEMENTS_KEY } from '@/lib/achievements'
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

/* --- ResultView с выполнением эффектов: сбор новых достижений через журнал объявленных --- */

interface HookState {
  lang: Lang
  states: unknown[]
  index: number
  effects: (() => void)[]
}

const hooks: HookState = { lang: 'ru', states: [], index: 0, effects: [] }

function fakeUseState<T>(initial: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
  const at = hooks.index++
  if (!(at in hooks.states)) hooks.states[at] = typeof initial === 'function' ? (initial as () => T)() : initial
  return [
    hooks.states[at] as T,
    (next) => {
      hooks.states[at] = typeof next === 'function' ? (next as (prev: T) => T)(hooks.states[at] as T) : next
    },
  ]
}

function fakeUseEffect(effect: () => void): void {
  hooks.effects.push(effect)
}

let mod: typeof import('./LevelTest')

beforeAll(async () => {
  vi.resetModules()
  vi.doMock('react', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react')>()
    return { ...actual, useState: fakeUseState, useEffect: fakeUseEffect }
  })
  vi.doMock('@/app/i18n', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/app/i18n')>()
    return {
      ...actual,
      useI18n: () => ({
        lang: hooks.lang,
        t: (key: string, vars?: Record<string, string | number>) => actual.translate(hooks.lang, key, vars),
        plural: (n: number, key: string) => actual.plural(hooks.lang, n, key),
      }),
    }
  })
  mod = await import('./LevelTest')
})

/** Рендер ResultView с подменёнными хуками: эффекты выполняются один раз, затем — повторный рендер. */
function renderResultWithHooks(state: AppState, lang: Lang, level: LevelId = 'a1', ok = 17): ReactNode {
  mocks.state = state
  hooks.lang = lang
  hooks.states = []
  hooks.effects = []
  hooks.index = 0
  const props = () => ({ level, result: resultOf(5, ok), onAgain: () => {}, onExit: () => {} })
  mod.ResultView(props())
  const effects = hooks.effects.slice()
  hooks.effects = []
  for (const effect of effects) effect()
  hooks.index = 0
  return mod.ResultView(props())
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

function stubResultEnv(ids: string[] | null) {
  const storage = announcedStorage(ids)
  const dispatchEvent = vi.fn()
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', { location: { href: 'https://learn.qazaqstan.world/test/a1' }, dispatchEvent })
  return { storage, dispatchEvent }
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

