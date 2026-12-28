import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { course as courseMessages } from '@/i18n/course'
import { progress as progressMessages } from '@/i18n/progress'
import { REVIEW_MAX_TASKS } from '@/lib/tasks'
import { blankState, DAY, LEARNED_LEVEL } from '@/lib/store'
import type { AppState, Course, WordState } from '@/lib/types'
import {
  daysSinceLastDay,
  dueCountOf,
  dueLabelOf,
  msUntilNextDay,
  practicePathOf,
  primaryActionOf,
  scheduleDayRefresh,
  todayStateOf,
  wordProgressOf,
} from './Course'

// Полдень местного времени: соседние дни не зависят от часового пояса.
const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h, 0, 0, 0).getTime()
const NOW = at(2026, 1, 10)
const key = (y: number, m: number, d: number): string =>
  y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0')
const TODAY = key(2026, 1, 10)
const YESTERDAY = key(2026, 1, 9)
const TWO_DAYS_AGO = key(2026, 1, 8)
const THREE_DAYS_AGO = key(2026, 1, 7)

const word = (l: number, n: number, c: number, w: number, due: number): WordState => ({ l, n, c, w, due, t: NOW })

const COURSE: Course = {
  version: 1,
  lessonSize: 2,
  lessonsPerCategory: 2,
  categories: [
    { id: 'a', icon: 'A', grammar: 'g', kk: 'А', name: { ru: 'Тема А', en: 'Topic A' }, level: 'a1' },
    { id: 'b', icon: 'B', grammar: 'g', kk: 'Б', name: { ru: 'Тема Б', en: 'Topic B' }, level: 'a1' },
  ],
  grammar: [],
}

const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
const courseSrc = flat(readFileSync(fileURLToPath(new URL('./Course.tsx', import.meta.url)), 'utf8'))
const progressSrc = flat(readFileSync(fileURLToPath(new URL('./Progress.tsx', import.meta.url)), 'utf8'))

describe('главная: состояние блока «Сегодня»', () => {
  it('первый день без ответов — fresh, главное действие — урок', () => {
    const state = blankState()
    expect(todayStateOf(state, NOW)).toBe('fresh')
    expect(primaryActionOf('fresh', true)).toBe('lesson')
    expect(primaryActionOf('fresh', false)).toBe('allDone')
  })

  it('обычный день: ответы уже есть сегодня — normal, главное действие — продолжить урок', () => {
    const state = blankState({ lastDay: TODAY, streak: 3, days: { [TODAY]: 5 } })
    expect(todayStateOf(state, NOW)).toBe('normal')
    expect(primaryActionOf('normal', true)).toBe('lesson')
  })

  it('угрожаемый день: сегодня ответов 0, серия жива — threat, главное действие — тренировка дня', () => {
    const state = blankState({ lastDay: YESTERDAY, streak: 4, days: { [YESTERDAY]: 25 } })
    expect(todayStateOf(state, NOW)).toBe('threat')
    expect(primaryActionOf('threat', true)).toBe('quick')
    expect(primaryActionOf('threat', false)).toBe('quick')
  })

  it('один пропуск при доступной заморозке — ещё не возврат: серия жива и день угрожаемый', () => {
    const state = blankState({ lastDay: TWO_DAYS_AGO, streak: 5, freeze: null, days: { [TWO_DAYS_AGO]: 25 } })
    expect(daysSinceLastDay(TWO_DAYS_AGO, NOW)).toBe(2)
    expect(todayStateOf(state, NOW)).toBe('threat')
  })

  it('день 2 после первого урока (серия 1) — обычный день: главное действие — продолжить урок', () => {
    const state = blankState({ lastDay: YESTERDAY, streak: 1, days: { [YESTERDAY]: 10 } })
    expect(todayStateOf(state, NOW)).toBe('normal')
    expect(primaryActionOf('normal', true)).toBe('lesson')
  })

  it('пропуск 2+ дней обнуляет серию — return, главное действие — начать с тренировки', () => {
    const state = blankState({ lastDay: THREE_DAYS_AGO, streak: 5, days: { [THREE_DAYS_AGO]: 25 } })
    expect(daysSinceLastDay(THREE_DAYS_AGO, NOW)).toBe(3)
    expect(todayStateOf(state, NOW)).toBe('return')
    expect(primaryActionOf('return', true)).toBe('restart')
    expect(primaryActionOf('return', false)).toBe('restart')
  })

  it('два пропущенных дня при уже потраченной заморозке — тоже возврат', () => {
    const state = blankState({
      lastDay: TWO_DAYS_AGO,
      streak: 5,
      freeze: { day: YESTERDAY, at: NOW - DAY },
      days: { [TWO_DAYS_AGO]: 25 },
    })
    expect(todayStateOf(state, NOW)).toBe('return')
  })

  it('возврат не зависит от того, есть ли слова к повторению', () => {
    const base: AppState = blankState({ lastDay: THREE_DAYS_AGO, streak: 5, days: { [THREE_DAYS_AGO]: 25 } })
    const withDue: AppState = { ...base, words: { 'a:1': word(2, 2, 1, 1, NOW - 1000) } }
    expect(todayStateOf(base, NOW)).toBe('return')
    expect(todayStateOf(withDue, NOW)).toBe('return')
    expect(dueCountOf(base, COURSE, NOW)).toBe(0)
    expect(dueCountOf(withDue, COURSE, NOW)).toBe(1)
  })

  it('дней с последнего ответа: сегодня 0, вчера 1, битая дата 0', () => {
    expect(daysSinceLastDay(TODAY, NOW)).toBe(0)
    expect(daysSinceLastDay(YESTERDAY, NOW)).toBe(1)
    expect(daysSinceLastDay('не дата', NOW)).toBe(0)
  })
})

describe('главная: счётчик «к повторению сегодня»', () => {
  it('в первый день повторять нечего — счётчик скрыт (0)', () => {
    expect(dueCountOf(blankState(), COURSE, NOW)).toBe(0)
  })

  it('считает только слова курса с ответами и наступившим сроком повторения', () => {
    const state = blankState({
      words: {
        'a:1': word(1, 2, 1, 1, NOW - 1000), // срок прошёл — к повторению
        'a:2': word(2, 1, 1, 0, NOW + 10 * 60_000), // срок ещё не наступил
        'a:3': word(0, 0, 0, 0, 0), // ответов не было — не новое повторение
        'b:1': word(3, 4, 4, 0, NOW), // срок ровно сейчас — к повторению
        'z:1': word(2, 1, 1, 0, NOW - 1000), // тема вне курса
      },
    })
    expect(dueCountOf(state, COURSE, NOW)).toBe(2)
  })
})

describe('главная: прогресс слов не обесценивает первый урок', () => {
  it('после первого урока слова «в работе», а не нулевой прогресс', () => {
    const state = blankState({
      words: {
        'a:1': word(2, 2, 2, 0, NOW + 1000),
        'a:2': word(1, 1, 1, 0, NOW + 1000),
        'a:3': word(0, 1, 0, 1, NOW - 1000),
      },
    })
    const p = wordProgressOf(state, COURSE)
    expect(p.learned).toBe(0)
    expect(p.inWork).toBe(3)
    expect(p.total).toBe(8)
  })

  it('изученные считаются с уровня LEARNED_LEVEL, даже если срок повторения уже подошёл', () => {
    const state = blankState({
      words: {
        'a:1': word(2, 2, 1, 1, NOW - 1000), // в работе
        'a:2': word(1, 1, 1, 0, NOW + 1000), // в работе
        'a:3': word(0, 1, 0, 1, NOW - 1000), // в работе
        'b:1': word(LEARNED_LEVEL, 3, 3, 0, NOW + 1000), // изучено
        'b:2': word(4, 4, 4, 0, NOW - 1000), // изучено, хотя пора повторять
        'z:1': word(5, 1, 1, 0, NOW + 1000), // тема вне курса
        'a:4': word(0, 0, 0, 0, 0), // без ответов
      },
    })
    const p = wordProgressOf(state, COURSE)
    expect(p).toMatchObject({ total: 8, learned: 2, inWork: 3 })
    expect(p.byCat).toEqual({ a: 0, b: 2 })
  })
})

describe('главная: разметка и тексты состояний', () => {
  it('главное действие и счётчик повторения собраны из чистых помощников', () => {
    expect(courseSrc).toContain('todayStateOf(state, now)')
    expect(courseSrc).toContain("primaryActionOf(todayState, continueTo !== null || !draftsReady)")
    expect(courseSrc).toContain('dueCountOf(state, course, now)')
    expect(courseSrc).toContain('wordProgressOf(state, course)')
  })

  it('в угрожаемый день и при возврате главная кнопка hero ведёт на тренировку дня, а не на урок', () => {
    expect(courseSrc).toContain(
      '<Button size="lg" className="h-auto max-w-full whitespace-normal py-2 text-left" onClick={() => navigate(\'/practice/quick/all\')}',
    )
    expect(courseSrc).toContain("primaryAction === 'restart' ? t('course.today.restart'")
    expect(courseSrc).toContain("t('course.today.quick', { n: quickMinutes })")
    // В этот момент вторичная кнопка «Тренировка дня» в блоке «Сегодня» не дублируется.
    expect(courseSrc).toContain('{!quickPrimary ? (')
  })

  it('счётчик повторения показывается только при dueCount > 0 и даёт вторичное действие «Повторить»', () => {
    expect(courseSrc).toContain('{dueCount > 0 ? (')
    expect(courseSrc).toContain('dueLabelOf(dueCount, lang)')
    // «Повторить» открывает сессию ровно из слов к повторению, а не обычные «Карточки» с добором.
    expect(courseSrc).toContain("onClick={() => navigate('/practice/cards/all?due=1')}")
    expect(courseSrc).toContain("t('course.today.review')")
  })

  it('сообщение о возврате без упрёка и подсказка о прогрессе на месте', () => {
    expect(courseSrc).toContain('{returnAfterBreak ? (')
    expect(courseSrc).toContain("t('course.today.return', { n: quickMinutes })")
    expect(courseSrc).toContain("t('course.inWork', { words: plural(inWork, 'common.words') })")
    expect(courseSrc).toContain("t('course.learnedHint')")
  })

  it('на «Прогрессе» та же подпись объяснена и не противоречит главной', () => {
    expect(progressSrc).toContain('const inWork = Math.max(0, seen - words.known)')
    expect(progressSrc).toContain("t('progress.summary.inWork', { words: plural(inWork, 'common.words') })")
    expect(progressSrc).toContain("t('progress.summary.learnedHint')")
  })

  it('подсказка об изученных словах точна по store.ts: порог LEARNED_LEVEL в обоих языках', () => {
    const level = String(LEARNED_LEVEL)
    expect(courseMessages['course.learnedHint'].ru).toContain('уровня ' + level)
    expect(courseMessages['course.learnedHint'].en).toContain('level ' + level)
    expect(progressMessages['progress.summary.learnedHint'].ru).toContain('уровня ' + level)
    expect(progressMessages['progress.summary.learnedHint'].en).toContain('level ' + level)
    expect(courseMessages['course.learnedHint'].ru).toContain('на 1')
    expect(courseMessages['course.learnedHint'].ru).toContain('на 2')
  })

  it('новые строки есть на обоих языках и в тоне проекта', () => {
    expect(courseMessages['course.today.due'].ru).toContain('К повторению сегодня')
    expect(courseMessages['course.today.due'].en).toContain('review today')
    for (const form of ['one', 'few', 'many'] as const) {
      const key = ('course.today.dueMore.' + form) as keyof typeof courseMessages
      expect(courseMessages[key].ru).toContain('{shown} из {n}')
      expect(courseMessages[key].en).toContain('{shown} of {n}')
    }
    expect(courseMessages['course.today.dueMore.one'].ru).toContain('слова')
    expect(courseMessages['course.today.dueMore.many'].ru).toContain('слов')
    expect(courseMessages['course.today.dueMore.many'].en).toContain('words')
    expect(courseMessages['course.today.review'].ru.length).toBeGreaterThan(0)
    expect(courseMessages['course.today.restart'].ru).toContain('{n}')
    expect(courseMessages['course.today.restart'].en).toContain('{n}')
    // L2: действие возврата говорит о тренировке, а не о сбросе «Начать заново» из «Прогресса».
    expect(courseMessages['course.today.restart'].ru).toContain('тренировк')
    expect(courseMessages['course.today.restart'].en).toContain('workout')
    expect(courseMessages['course.today.restart'].ru).not.toMatch(/заново/i)
    expect(courseMessages['course.today.restart'].en).not.toMatch(/start over|start again/i)
    expect(courseMessages['course.today.return'].ru).toContain('{n}')
    expect(courseMessages['course.today.return'].en).toContain('{n}')
    expect(courseMessages['course.today.return'].ru).not.toMatch(/пропустили|забросили|виноват/i)
    expect(courseMessages['course.inWork'].ru).toContain('{words}')
    expect(courseMessages['course.inWork'].en).toContain('{words}')
    expect(progressMessages['progress.summary.inWork'].ru).toContain('{words}')
    expect(progressMessages['progress.summary.inWork'].en).toContain('{words}')
  })
})

describe('главная: правки пост-слиятельного ревью', () => {
  it('I1: «В работе» и подсказка об уровне скрыты, пока нет ни одного ответа', () => {
    const gateStart = courseSrc.indexOf('learned > 0 || inWork > 0 ? (')
    expect(gateStart).toBeGreaterThanOrEqual(0)
    const gateEnd = courseSrc.indexOf(') : null}', gateStart)
    expect(gateEnd).toBeGreaterThan(gateStart)
    const gated = courseSrc.slice(gateStart, gateEnd)
    expect(gated).toContain("t('course.inWork'")
    expect(gated).toContain("t('course.learnedHint')")
  })

  it('M2: сообщения о возврате и угрозе, а также счётчик повторения — в hero над сгибом, а не в «Сегодня»', () => {
    const heroStart = courseSrc.indexOf('<section className="clay clay-raised')
    const todayStart = courseSrc.indexOf('aria-labelledby="course-today-title"')
    expect(heroStart).toBeGreaterThanOrEqual(0)
    expect(todayStart).toBeGreaterThan(heroStart)
    const hero = courseSrc.slice(heroStart, todayStart)
    const today = courseSrc.slice(todayStart, courseSrc.indexOf('<section', todayStart + 20))
    expect(hero).toContain('{threat ? (')
    expect(hero).toContain('{returnAfterBreak ? (')
    expect(hero).toContain('{dueCount > 0 ? (')
    expect(today).not.toContain('{threat ? (')
    expect(today).not.toContain('{returnAfterBreak ? (')
    expect(today).not.toContain('{dueCount > 0 ? (')
    // «Повторить» — компактная кнопка рядом со счётчиком, тач-цель не меньше 44 px.
    expect(hero).toContain('className="min-h-touch shrink-0 px-2 text-primary"')
  })

  it('L3: сообщение о возврате и текст угрозы объявляются вспомогательным технологиям', () => {
    for (const marker of ['{threat ? (', '{returnAfterBreak ? (']) {
      const start = courseSrc.indexOf(marker)
      expect(start).toBeGreaterThanOrEqual(0)
      const tag = courseSrc.slice(start, courseSrc.indexOf('<span', start))
      expect(tag).toContain('role="status"')
    }
  })

  it('L6: «сегодня» пересчитывается в полночь и по возвращении на вкладку', () => {
    expect(courseSrc).toContain('const [dayKey, setDayKey] = useState(() => todayKey())')
    expect(courseSrc).toContain('const now = useMemo(() => Date.now(), [state, dayKey])')
    expect(courseSrc).toContain("document.addEventListener('visibilitychange', onVisibility)")
    expect(courseSrc).toContain('nextMidnight')
  })
})

describe('главная: честная подпись счётчика повторения', () => {
  it('N ≤ 20 — N слов, N > 20 — 20 из N слов (RU и EN)', () => {
    expect(REVIEW_MAX_TASKS).toBe(20)
    expect(dueLabelOf(1, 'ru')).toBe('К повторению сегодня: 1 слово')
    expect(dueLabelOf(3, 'ru')).toBe('К повторению сегодня: 3 слова')
    expect(dueLabelOf(5, 'ru')).toBe('К повторению сегодня: 5 слов')
    expect(dueLabelOf(20, 'ru')).toBe('К повторению сегодня: 20 слов')
    expect(dueLabelOf(21, 'ru')).toBe('К повторению сегодня: 20 из 21 слова')
    expect(dueLabelOf(25, 'ru')).toBe('К повторению сегодня: 20 из 25 слов')
    expect(dueLabelOf(1, 'en')).toBe('To review today: 1 word')
    expect(dueLabelOf(3, 'en')).toBe('To review today: 3 words')
    expect(dueLabelOf(20, 'en')).toBe('To review today: 20 words')
    expect(dueLabelOf(25, 'en')).toBe('To review today: 20 of 25 words')
  })

  it('подпись совпадает с числом карточек сессии «Повторить»: 20 при N > 20, N при N ≤ 20', () => {
    for (const n of [3, 5, 20, 25, 40]) {
      const shown = Math.min(n, REVIEW_MAX_TASKS)
      const label = dueLabelOf(n, 'ru')
      const mentioned = Number(/(?:: (\d+))/.exec(label)?.[1])
      expect(mentioned, 'N=' + n).toBe(shown)
      if (n > REVIEW_MAX_TASKS) expect(label).toContain('20 из ' + n)
      else expect(label).toContain(': ' + n + ' ')
    }
  })
})

describe('главная: маршрут черновика повторения', () => {
  it('practicePathOf сохраняет признак due только у черновика повторения', () => {
    expect(practicePathOf({ mode: 'cards', catId: 'all', due: true })).toBe('/practice/cards/all?due=1')
    expect(practicePathOf({ mode: 'cards', catId: 'all' })).toBe('/practice/cards/all')
    expect(practicePathOf({ mode: 'cards', catId: 'food' })).toBe('/practice/cards/food')
    expect(practicePathOf({ mode: 'quick', catId: 'all' })).toBe('/practice/quick/all')
    expect(practicePathOf({ mode: 'choice', catId: 'all' })).toBe('/practice/choice/all')
  })

  it('«Продолжить тренировку» с главной ведёт в сессию повторения, если черновик с due', () => {
    expect(courseSrc).toContain('continueTo = practicePathOf(draft.spec)')
  })
})

describe('главная: порядок фокуса в hero совпадает с визуальным (L1)', () => {
  const hero = (() => {
    const start = courseSrc.indexOf('<section className="clay clay-raised')
    const end = courseSrc.indexOf('aria-labelledby="course-today-title"')
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    return courseSrc.slice(start, end)
  })()

  const classesIn = (text: string): string[] =>
    [...text.matchAll(/className="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean)

  it('контент-колонка первая в DOM, кольцо второе и встаёт слева на десктопе только через md:order-first', () => {
    const contentAt = hero.indexOf('<div className="flex min-w-0 flex-col gap-4">')
    const ringAt = hero.indexOf('<div className="flex flex-col items-center gap-2 md:order-first">')
    expect(contentAt).toBeGreaterThanOrEqual(0)
    expect(ringAt).toBeGreaterThan(contentAt)
    // Кольцо — соседний блок после контент-колонки.
    expect(hero.slice(ringAt)).toMatch(/^<div className="flex flex-col items-center gap-2 md:order-first"> <Ring\b/)
    // В hero нет других order-*: ни на мобильном, ни на десктопе порядок не расходится с DOM.
    expect(classesIn(hero).filter((c) => /(?:^|:)order-/.test(c))).toEqual(['md:order-first'])
    // Внутри контент-колонки order-* нет вовсе: один порядок для мобильного и десктопа.
    const content = hero.slice(contentAt, ringAt)
    expect(classesIn(content).filter((c) => /(?:^|:)order-/.test(c))).toEqual([])
    // В кольце нет интерактивных элементов, поэтому md:order-first не меняет порядок фокуса.
    const ring = hero.slice(ringAt)
    expect(ring).not.toMatch(/<(?:Button|Link|a|button)\b/)
  })

  it('внутри колонки один порядок: заголовок → сообщение → кнопки → счётчик → уровень → статистика', () => {
    const contentAt = hero.indexOf('<div className="flex min-w-0 flex-col gap-4">')
    const ringAt = hero.indexOf('<div className="flex flex-col items-center gap-2 md:order-first">')
    const content = hero.slice(contentAt, ringAt)
    const marks = {
      heading: content.indexOf('<h1'),
      threat: content.indexOf('{threat ? ('),
      back: content.indexOf('{returnAfterBreak ? ('),
      actions: content.indexOf('<div className="flex flex-col items-start gap-3">'),
      due: content.indexOf('{dueCount > 0 ? ('),
      level: content.indexOf("t('levels.current')"),
      stats: content.indexOf('<div className="grid grid-cols-3 gap-3">'),
    }
    for (const [name, at] of Object.entries(marks)) expect(at, name).toBeGreaterThanOrEqual(0)
    const order = Object.values(marks)
    expect(order).toEqual(order.slice().sort((a, b) => a - b))
    // Ссылка «Выбрать уровень» (level = null) идёт после кнопок и счётчика — Tab попадает на неё не первой.
    const pickLevel = content.indexOf('<Link to="/levels"')
    expect(pickLevel).toBeGreaterThan(marks.actions)
    expect(pickLevel).toBeGreaterThan(marks.due)
  })
})

describe('главная: таймер полуночи и очистка (L2)', () => {
  it('msUntilNextDay считает время до следующей полуночи (на секунду позже)', () => {
    const noon = new Date(2026, 0, 10, 12, 0, 0, 0).getTime()
    expect(msUntilNextDay(noon)).toBe(12 * 60 * 60 * 1000 + 1000)
    const nextDay = new Date(2026, 0, 11, 0, 0, 1, 0).getTime()
    expect(msUntilNextDay(noon)).toBe(nextDay - noon)
    // За полсекунды до полуночи ждём ещё полторы секунды, а не 1000 мс «по умолчанию».
    expect(msUntilNextDay(new Date(2026, 0, 10, 23, 59, 59, 500).getTime())).toBe(1500)
    expect(msUntilNextDay(new Date(2026, 0, 10, 23, 59, 59, 999).getTime())).toBe(1001)
  })

  it('scheduleDayRefresh ставит setTimeout на время до полуночи, слушает вкладку и снимает всё при очистке', () => {
    const now = new Date(2026, 0, 10, 12, 0, 0, 0).getTime()
    const expectedDelay = msUntilNextDay(now)
    expect(expectedDelay).toBe(12 * 60 * 60 * 1000 + 1000)
    const timerId = 4242
    const setTimeoutSpy = vi.fn(() => timerId)
    const clearTimeoutSpy = vi.fn()
    const listeners = new Map<string, () => void>()
    const addEventListener = vi.fn((type: string, fn: () => void) => {
      listeners.set(type, fn)
    })
    const removeEventListener = vi.fn((type: string) => {
      listeners.delete(type)
    })
    const fakeWindow = { setTimeout: setTimeoutSpy, clearTimeout: clearTimeoutSpy }
    const fakeDocument = { visibilityState: 'visible', addEventListener, removeEventListener }
    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'document', { value: fakeDocument, configurable: true, writable: true })
    try {
      const refresh = vi.fn()
      const cleanup = scheduleDayRefresh(refresh, now)
      expect(setTimeoutSpy).toHaveBeenCalledTimes(1)
      expect(setTimeoutSpy).toHaveBeenCalledWith(refresh, expectedDelay)
      expect(addEventListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
      const onVisibility = listeners.get('visibilitychange')
      expect(typeof onVisibility).toBe('function')
      // Скрытая вкладка не пересчитывает «сегодня», видимая — пересчитывает.
      fakeDocument.visibilityState = 'hidden'
      onVisibility?.()
      expect(refresh).toHaveBeenCalledTimes(0)
      fakeDocument.visibilityState = 'visible'
      onVisibility?.()
      expect(refresh).toHaveBeenCalledTimes(1)
      cleanup()
      expect(clearTimeoutSpy).toHaveBeenCalledTimes(1)
      expect(clearTimeoutSpy).toHaveBeenCalledWith(timerId)
      expect(removeEventListener).toHaveBeenCalledTimes(1)
      expect(removeEventListener).toHaveBeenCalledWith('visibilitychange', onVisibility)
      expect(listeners.size).toBe(0)
    } finally {
      delete (globalThis as { window?: unknown }).window
      delete (globalThis as { document?: unknown }).document
    }
  })

  it('эффект главной возвращает очистку scheduleDayRefresh при смене дня и размонтировании', () => {
    expect(courseSrc).toContain('return scheduleDayRefresh(refresh)')
    expect(courseSrc).toContain('}, [dayKey])')
  })
})
