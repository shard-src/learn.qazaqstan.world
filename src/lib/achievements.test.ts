import { describe, expect, it } from 'vitest'
import { messages } from '../i18n'
import {
  ACHIEVEMENTS,
  ACHIEVEMENTS_KEY,
  ANNOUNCED_VERSION,
  XP_LEVELS,
  XP_THRESHOLDS,
  announcedAchievements,
  collectNewAchievements,
  goalDays,
  learnedWords,
  longestStreak,
  openedAchievements,
  unlockedAchievements,
  xpProgress,
  type Achievement,
  type AchievementId,
  type AnnouncedRecord,
  type XpLevel,
} from './achievements'
import { GAMES } from './games'
import { LEVEL_IDS } from './levels'
import { STORE_KEY, blankState } from './store'
import type { AppState, GameState, LevelId, LevelTestState, WordState } from './types'

const DAY_MS = 86_400_000
const START = Date.UTC(2026, 0, 1)

function dayKey(base: number, offset: number): string {
  return new Date(base + offset * DAY_MS).toISOString().slice(0, 10)
}

function word(level: number, patch: Partial<WordState> = {}): WordState {
  return { l: level, n: 4, c: 3, w: 1, due: 0, t: 0, ...patch }
}

/** Состояние с нужным числом выученных слов и дополнительными записями. */
function withWords(learned: number, extra: Record<string, WordState> = {}): AppState {
  const words: Record<string, WordState> = { ...extra }
  for (let i = 0; i < learned; i += 1) words['w:' + i] = word(3)
  return blankState({ words })
}

/** Дни подряд с указанным числом ответов; step > 1 даёт дни через промежуток. */
function withDays(count: number, answers: number, step = 1, start = START): Record<string, number> {
  const days: Record<string, number> = {}
  for (let i = 0; i < count; i += 1) days[dayKey(start, i * step)] = answers
  return days
}

function passedTest(): LevelTestState {
  return { best: 80, last: 80, attempts: 1, passed: true, at: 1, seen: [] }
}

function failedTest(best: number): LevelTestState {
  return { best, last: best, attempts: 1, passed: false, at: 1, seen: [] }
}

function testsPassed(levels: readonly LevelId[]): Record<string, LevelTestState> {
  const out: Record<string, LevelTestState> = {}
  for (const level of levels) out[level] = passedTest()
  return out
}

function gameState(plays: number): GameState {
  return { best: { '6': 10 }, plays, endless: 0 }
}

function gamesWith(plays: number): Record<string, GameState> {
  const out: Record<string, GameState> = {}
  for (const game of GAMES) out[game.id] = gameState(plays)
  return out
}

type Dict = Record<string, unknown>

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as Dict)) deepFreeze((value as Dict)[key])
    Object.freeze(value)
  }
  return value
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value)
    },
  }
}

function achievement(id: AchievementId): Achievement {
  const item = ACHIEVEMENTS.find((a) => a.id === id)
  if (!item) throw new Error('нет достижения ' + id)
  return item
}

function meterOf(id: AchievementId, state: AppState) {
  return achievement(id).meter(state)
}

/** Пары состояний: до порога достижение закрыто, на пороге — открыто. */
const BOUNDARIES: { id: AchievementId; before: AppState; after: AppState }[] = [
  {
    id: 'firstLesson',
    before: blankState({ lessons: { 'a-1': { done: false, best: 100 } } }),
    after: blankState({ lessons: { 'a-1': { done: true, best: 50 } } }),
  },
  {
    id: 'streak7',
    before: blankState({ days: withDays(6, 5), streak: 6 }),
    after: blankState({ days: withDays(7, 5), streak: 7 }),
  },
  {
    id: 'streak30',
    before: blankState({ days: withDays(29, 5), streak: 29 }),
    after: blankState({ days: withDays(30, 5), streak: 30 }),
  },
  {
    id: 'words100',
    before: withWords(99, { 'w:lazy': word(2) }),
    after: withWords(100, { 'w:lazy': word(2) }),
  },
  {
    id: 'words1000',
    before: withWords(999, { 'w:lazy': word(2) }),
    after: withWords(1000, { 'w:lazy': word(2) }),
  },
  {
    id: 'goalDays30',
    before: blankState({ goal: 20, days: { ...withDays(29, 20, 2), '2026-03-30': 19 } }),
    after: blankState({ goal: 20, days: { ...withDays(29, 20, 2), '2026-03-30': 20 } }),
  },
  {
    id: 'perfectLesson',
    before: blankState({ lessons: { 'a-1': { done: true, best: 99 } } }),
    after: blankState({ lessons: { 'a-1': { done: true, best: 100 } } }),
  },
  {
    id: 'testA1',
    before: blankState({ tests: { a1: failedTest(69) } }),
    after: blankState({ tests: { a1: passedTest() } }),
  },
  {
    id: 'testC1',
    before: blankState({ tests: { c1: failedTest(69) } }),
    after: blankState({ tests: { c1: passedTest() } }),
  },
  {
    id: 'allTests',
    before: blankState({ tests: testsPassed(['a1', 'a2', 'b1', 'b2']) }),
    after: blankState({ tests: testsPassed(LEVEL_IDS) }),
  },
  {
    id: 'allGames',
    before: blankState({
      games: (() => {
        const games = gamesWith(1)
        games[GAMES[0].id] = gameState(0)
        return games
      })(),
    }),
    after: blankState({ games: gamesWith(1) }),
  },
  {
    id: 'answers1000',
    before: blankState({ c: 500, w: 499 }),
    after: blankState({ c: 500, w: 500 }),
  },
]

describe('список достижений', () => {
  it('пустое состояние не открывает ни одного достижения', () => {
    const state = blankState()
    expect(unlockedAchievements(state).size).toBe(0)
    for (const item of ACHIEVEMENTS) {
      expect(item.check(state), `${item.id}: открыто в пустом состоянии`).toBe(false)
      const meter = item.meter(state)
      expect(meter.value, `${item.id}: ненулевой счётчик`).toBe(0)
      expect(meter.target, `${item.id}: нулевая цель`).toBeGreaterThan(0)
    }
  })

  it('id уникальны, иконки известны, ключи текстов и единиц есть в словаре', () => {
    const ids = ACHIEVEMENTS.map((item) => item.id)
    expect(ids.length).toBe(12)
    expect(new Set(ids).size).toBe(ids.length)
    const icons = new Set([
      'BookOpen',
      'Flame',
      'CalendarCheck',
      'BookOpenCheck',
      'Library',
      'Target',
      'Sparkles',
      'GraduationCap',
      'Crown',
      'Trophy',
      'Gamepad2',
      'Zap',
    ])
    for (const item of ACHIEVEMENTS) {
      expect(icons.has(item.icon), `${item.id}: неизвестная иконка`).toBe(true)
      for (const key of [item.titleKey, item.textKey]) {
        expect(messages[key]?.ru ?? '', `${key}: нет ru`).not.toBe('')
        expect(messages[key]?.en ?? '', `${key}: нет en`).not.toBe('')
      }
      if (item.unit !== 'percent') {
        for (const form of ['one', 'few', 'many']) {
          const key = `${item.unit}.${form}`
          expect(messages[key]?.ru ?? '', `${key}: нет ru`).not.toBe('')
          expect(messages[key]?.en ?? '', `${key}: нет en`).not.toBe('')
        }
      }
    }
    for (const level of XP_LEVELS) {
      expect(messages[level.titleKey]?.ru ?? '', `${level.titleKey}: нет ru`).not.toBe('')
      expect(messages[level.titleKey]?.en ?? '', `${level.titleKey}: нет en`).not.toBe('')
    }
  })

  it('каждое достижение открывается на пороге и не открывается раньше', () => {
    for (const { id, before, after } of BOUNDARIES) {
      expect(unlockedAchievements(before).has(id), `${id}: открылось раньше срока`).toBe(false)
      expect(unlockedAchievements(after).has(id), `${id}: не открылось на пороге`).toBe(true)
      // Порог полосы прогресса совпадает с условием открытия.
      for (const state of [before, after]) {
        const item = achievement(id)
        const meter = item.meter(state)
        expect(meter.value, `${id}: счётчик вне 0..target`).toBeGreaterThanOrEqual(0)
        expect(meter.value, `${id}: счётчик вне 0..target`).toBeLessThanOrEqual(meter.target)
        expect(item.check(state), `${id}: check и meter расходятся`).toBe(meter.value >= meter.target)
      }
    }
  })

  it('все 12 достижений покрыты проверкой границ', () => {
    expect(new Set(BOUNDARIES.map((item) => item.id)).size).toBe(ACHIEVEMENTS.length)
    expect(BOUNDARIES.length).toBe(ACHIEVEMENTS.length)
  })
})

describe('условия достижений', () => {
  it('первый урок: запись без done не считается', () => {
    expect(achievement('firstLesson').check(blankState({ lessons: { 'a-1': { done: false, best: 100 } } }))).toBe(false)
    expect(achievement('firstLesson').check(blankState({ lessons: { 'a-1': { done: true, best: 0 } } }))).toBe(true)
    expect(meterOf('firstLesson', blankState({ lessons: { 'a-1': { done: true, best: 50 }, 'a-2': { done: true, best: 70 } } }))).toEqual({
      value: 1,
      target: 1,
    })
  })

  it('серия 7 дней: ровно 7 подряд, разрыв не засчитывается, через границу месяца считается', () => {
    expect(unlockedAchievements(blankState({ days: withDays(6, 1) })).has('streak7')).toBe(false)
    expect(unlockedAchievements(blankState({ days: withDays(7, 1) })).has('streak7')).toBe(true)
    // через границу года: 29 декабря — 4 января
    expect(longestStreak(blankState({ days: withDays(7, 1, 1, Date.UTC(2025, 11, 29)) }))).toBe(7)
    // 3 дня, пропуск, 4 дня — самая длинная серия 4
    const gapped = blankState({
      days: {
        '2026-01-01': 1,
        '2026-01-02': 1,
        '2026-01-03': 1,
        '2026-01-05': 1,
        '2026-01-06': 1,
        '2026-01-07': 1,
        '2026-01-08': 1,
      },
    })
    expect(longestStreak(gapped)).toBe(4)
    expect(unlockedAchievements(gapped).has('streak7')).toBe(false)
    expect(meterOf('streak7', gapped)).toEqual({ value: 4, target: 7 })
  })

  it('серия остаётся открытой после пропуска дня и учитывает state.streak', () => {
    const history = blankState({ days: { ...withDays(7, 2), '2026-02-01': 2 } })
    expect(longestStreak(history)).toBe(7)
    expect(unlockedAchievements(history).has('streak7')).toBe(true)
    // без истории, но с текущей серией в состоянии
    expect(longestStreak(blankState({ streak: 7 }))).toBe(7)
    expect(unlockedAchievements(blankState({ streak: 7 })).has('streak7')).toBe(true)
    expect(unlockedAchievements(blankState({ streak: 30 })).has('streak30')).toBe(true)
    // некорректные ключи дней и дни без ответов серию не создают
    const junk = blankState({ days: { '2026-01-01': 1, '2026-01-02': 0, '2026-02-31': 5, bad: 5 } })
    expect(longestStreak(junk)).toBe(1)
  })

  it('серия 30 дней: ровно 30 подряд', () => {
    expect(unlockedAchievements(blankState({ days: withDays(29, 1) })).has('streak30')).toBe(false)
    expect(unlockedAchievements(blankState({ days: withDays(30, 1) })).has('streak30')).toBe(true)
    expect(meterOf('streak30', blankState({ days: withDays(12, 1) }))).toEqual({ value: 12, target: 30 })
  })

  it('100 и 1000 выученных слов: считаются только слова с уровнем от 3', () => {
    expect(learnedWords(withWords(99, { 'w:lazy': word(2) }))).toBe(99)
    expect(unlockedAchievements(withWords(99, { 'w:lazy': word(2) })).has('words100')).toBe(false)
    expect(unlockedAchievements(withWords(100)).has('words100')).toBe(true)
    expect(learnedWords(blankState({ words: { a: word(2), b: word(3), c: word(6) } }))).toBe(2)
    expect(meterOf('words100', withWords(37))).toEqual({ value: 37, target: 100 })
    expect(unlockedAchievements(withWords(999)).has('words1000')).toBe(false)
    expect(unlockedAchievements(withWords(1000)).has('words1000')).toBe(true)
    // счётчик закрытого достижения не превышает цель
    expect(meterOf('words1000', withWords(1500))).toEqual({ value: 1000, target: 1000 })
  })

  it('цель дня 30 дней: считаются только дни не ниже цели и с корректной датой', () => {
    const state = blankState({
      goal: 20,
      days: { '2026-01-01': 20, '2026-01-02': 19, '2026-01-03': 25, bad: 50, '2026-02-31': 50 },
    })
    expect(goalDays(state)).toBe(2)
    expect(unlockedAchievements(blankState({ goal: 20, days: withDays(29, 20, 2) })).has('goalDays30')).toBe(false)
    expect(unlockedAchievements(blankState({ goal: 20, days: withDays(30, 20, 2) })).has('goalDays30')).toBe(true)
    // невыполненная цель не добавляет дней
    expect(unlockedAchievements(blankState({ goal: 20, days: withDays(30, 19, 2) })).has('goalDays30')).toBe(false)
    expect(meterOf('goalDays30', blankState({ goal: 10, days: withDays(4, 10, 2) }))).toEqual({ value: 4, target: 30 })
  })

  it('урок без ошибок: нужен завершённый урок с best = 100', () => {
    expect(achievement('perfectLesson').check(blankState({ lessons: { 'a-1': { done: true, best: 99 } } }))).toBe(false)
    expect(achievement('perfectLesson').check(blankState({ lessons: { 'a-1': { done: false, best: 100 } } }))).toBe(false)
    expect(achievement('perfectLesson').check(blankState({ lessons: { 'a-1': { done: true, best: 100 } } }))).toBe(true)
    expect(meterOf('perfectLesson', blankState({ lessons: { 'a-1': { done: true, best: 80 } } }))).toEqual({
      value: 80,
      target: 100,
    })
  })

  it('тест A1: нужен флаг passed именно у a1', () => {
    expect(achievement('testA1').check(blankState({ tests: { a1: failedTest(69) } }))).toBe(false)
    expect(achievement('testA1').check(blankState({ tests: { c1: passedTest() } }))).toBe(false)
    expect(achievement('testA1').check(blankState({ tests: { a1: passedTest() } }))).toBe(true)
    expect(achievement('testA1').check(blankState({ tests: { a1: { ...passedTest(), passed: false, best: 95 } } }))).toBe(false)
  })

  it('тест C1: нужен флаг passed именно у c1', () => {
    expect(achievement('testC1').check(blankState({ tests: { c1: failedTest(69) } }))).toBe(false)
    expect(achievement('testC1').check(blankState({ tests: { a1: passedTest() } }))).toBe(false)
    expect(achievement('testC1').check(blankState({ tests: { c1: passedTest() } }))).toBe(true)
  })

  it('тесты всех уровней A1–C1: нужны все пять', () => {
    const four = testsPassed(['a1', 'a2', 'b1', 'b2'])
    const all = testsPassed(LEVEL_IDS)
    expect(achievement('allTests').check(blankState({ tests: four }))).toBe(false)
    expect(achievement('allTests').check(blankState({ tests: { ...four, c1: failedTest(50) } }))).toBe(false)
    expect(achievement('allTests').check(blankState({ tests: all }))).toBe(true)
    expect(meterOf('allTests', blankState({ tests: testsPassed(['a1', 'a2']) }))).toEqual({ value: 2, target: LEVEL_IDS.length })
  })

  it('все игры: нужна хотя бы одна партия в каждой игре', () => {
    const missing = gamesWith(1)
    missing[GAMES[0].id] = gameState(0)
    expect(achievement('allGames').check(blankState({ games: missing }))).toBe(false)
    expect(achievement('allGames').check(blankState({ games: gamesWith(1) }))).toBe(true)
    expect(achievement('allGames').check(blankState({ games: { [GAMES[0].id]: gameState(5) } }))).toBe(false)
    expect(meterOf('allGames', blankState({ games: { [GAMES[0].id]: gameState(1), [GAMES[1].id]: gameState(2) } }))).toEqual({
      value: 2,
      target: GAMES.length,
    })
  })

  it('1000 ответов: верные плюс ошибочные, ровно на границе', () => {
    expect(achievement('answers1000').check(blankState({ c: 999, w: 0 }))).toBe(false)
    expect(achievement('answers1000').check(blankState({ c: 800, w: 199 }))).toBe(false)
    expect(achievement('answers1000').check(blankState({ c: 800, w: 200 }))).toBe(true)
    expect(meterOf('answers1000', blankState({ c: 400, w: 50 }))).toEqual({ value: 450, target: 1000 })
  })

  it('прогресс теста в процентах: не сданный тест не превышает порог', () => {
    expect(meterOf('testA1', blankState())).toEqual({ value: 0, target: 70 })
    expect(meterOf('testA1', blankState({ tests: { a1: failedTest(55) } }))).toEqual({ value: 55, target: 70 })
    expect(meterOf('testA1', blankState({ tests: { a1: passedTest() } }))).toEqual({ value: 70, target: 70 })
  })
})

describe('уровни опыта', () => {
  it('пороги идут по возрастанию, первый начинается с нуля, номера и ключи по порядку', () => {
    expect(XP_LEVELS.length).toBe(XP_THRESHOLDS.length)
    expect(XP_LEVELS.length).toBe(10)
    expect(XP_LEVELS[0].min).toBe(0)
    expect(XP_LEVELS[0].number).toBe(1)
    for (let i = 1; i < XP_LEVELS.length; i += 1) {
      expect(XP_LEVELS[i].min).toBeGreaterThan(XP_LEVELS[i - 1].min)
      expect(XP_LEVELS[i].number).toBe(i + 1)
    }
    for (const level of XP_LEVELS) {
      expect(level.titleKey).toBe(`achievements.xp.level.${level.number}`)
    }
  })

  it('на каждом пороге уровень растёт ровно на шаг, а до него остаётся 1 XP', () => {
    for (const level of XP_LEVELS) {
      const at = xpProgress(level.min)
      expect(at.level).toEqual(level)
      expect(at.into).toBe(0)
      if (level.number === XP_LEVELS.length) {
        expect(at.next).toBeNull()
        expect(at.remaining).toBe(0)
        expect(at.span).toBe(0)
        expect(at.fraction).toBe(1)
        continue
      }
      const next = at.next as XpLevel
      expect(next.number).toBe(level.number + 1)
      expect(at.span).toBe(next.min - level.min)
      expect(at.remaining).toBe(next.min - level.min)
      expect(at.fraction).toBe(0)
      if (level.number > 1) {
        const before = xpProgress(level.min - 1)
        expect(before.level.number).toBe(level.number - 1)
        expect(before.remaining).toBe(1)
        expect(before.fraction).toBeLessThan(1)
        expect(before.fraction).toBeGreaterThanOrEqual(0.99)
      }
    }
  })

  it('середина уровня даёт верные остаток и долю', () => {
    expect(xpProgress(99)).toMatchObject({ remaining: 1, into: 99, span: 100 })
    expect(xpProgress(99).fraction).toBeCloseTo(0.99, 10)
    const mid = xpProgress(200)
    expect(mid.level.number).toBe(2)
    expect(mid.next?.number).toBe(3)
    expect(mid.into).toBe(100)
    expect(mid.span).toBe(200)
    expect(mid.remaining).toBe(100)
    expect(mid.fraction).toBe(0.5)
    const last = xpProgress(17999)
    expect(last.level.number).toBe(9)
    expect(last.next?.number).toBe(10)
    expect(last.remaining).toBe(1)
  })

  it('выше последнего порога — последний уровень с полной полосой', () => {
    for (const xp of [18000, 18001, 50000, 1_000_000]) {
      const p = xpProgress(xp)
      expect(p.level.number).toBe(XP_LEVELS.length)
      expect(p.next).toBeNull()
      expect(p.remaining).toBe(0)
      expect(p.span).toBe(0)
      expect(p.fraction).toBe(1)
    }
  })

  it('отрицательный, дробный и нечисловой опыт не ломают расчёт', () => {
    for (const xp of [-500, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const p = xpProgress(xp)
      expect(p.level.number).toBe(1)
      expect(p.into).toBe(0)
      expect(p.remaining).toBe(100)
      expect(p.fraction).toBe(0)
    }
    expect(xpProgress(100.9).level.number).toBe(2)
    expect(xpProgress(100.9).into).toBe(0)
  })
})

describe('чистота функций', () => {
  const sample = deepFreeze(
    blankState({
      xp: 2250,
      goal: 20,
      streak: 8,
      days: { ...withDays(8, 25), '2026-02-01': 25 },
      words: { 'a:1': word(3), 'a:2': word(6), 'a:3': word(2) },
      lessons: { 'a-1': { done: true, best: 100 }, 'a-2': { done: true, best: 70 } },
      tests: { a1: passedTest(), c1: failedTest(50) },
      games: { [GAMES[0].id]: gameState(3), [GAMES[1].id]: gameState(1) },
      c: 900,
      w: 100,
    }),
  )

  it('расчёты и счётчики не меняют замороженное состояние', () => {
    const snapshot = JSON.stringify(sample)
    const mem = memoryStorage({
      [ACHIEVEMENTS_KEY]: JSON.stringify({ v: ANNOUNCED_VERSION, ids: [], answers: 0 }),
    })
    expect(() => {
      expect(unlockedAchievements(sample).size).toBeGreaterThan(0)
      for (const item of ACHIEVEMENTS) {
        item.check(sample)
        item.meter(sample)
      }
      learnedWords(sample)
      goalDays(sample)
      longestStreak(sample)
      xpProgress(sample.xp)
      announcedAchievements(mem)
      openedAchievements(sample, mem)
      collectNewAchievements(sample, mem)
    }).not.toThrow()
    expect(JSON.stringify(sample)).toBe(snapshot)
  })

  it('unlockedAchievements каждый раз возвращает новый набор', () => {
    const first = unlockedAchievements(sample)
    const second = unlockedAchievements(sample)
    expect(first).not.toBe(second)
    expect(new Set(first)).toEqual(new Set(second))
    first.clear()
    expect(second.size).toBeGreaterThan(0)
  })
})

describe('объявленные достижения и плашка', () => {
  const firstLesson = blankState({ lessons: { 'a-1': { done: true, best: 80 } } })

  function record(ids: AchievementId[], answers: number): string {
    return JSON.stringify({ v: ANNOUNCED_VERSION, ids, answers })
  }

  function saved(mem: { data: Map<string, string> }): AnnouncedRecord | null {
    const raw = mem.data.get(ACHIEVEMENTS_KEY)
    return raw === undefined ? null : (JSON.parse(raw) as AnnouncedRecord)
  }

  it('первый запуск записывает текущий набор без уведомлений и не трогает kazakh-trainer-v1', () => {
    const mem = memoryStorage({ [STORE_KEY]: '{"v":1}' })
    const state = blankState({ lessons: { 'a-1': { done: true, best: 80 } }, c: 1600 })
    expect(collectNewAchievements(state, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson', 'answers1000'], answers: 1600 })
    expect(mem.data.get(STORE_KEY)).toBe('{"v":1}')
    expect(collectNewAchievements(state, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson', 'answers1000'], answers: 1600 })
    expect(mem.data.get(STORE_KEY)).toBe('{"v":1}')
  })

  it('новое достижение объявляется один раз и дописывается к прежним без замены', () => {
    const mem = memoryStorage()
    expect(collectNewAchievements(firstLesson, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson'], answers: 0 })

    const withStreak = blankState({
      lessons: { 'a-1': { done: true, best: 80 } },
      days: withDays(7, 3),
      streak: 7,
      c: 10,
      w: 2,
    })
    expect(collectNewAchievements(withStreak, mem)).toEqual(['streak7'])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson', 'streak7'], answers: 12 })
    expect(collectNewAchievements(withStreak, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson', 'streak7'], answers: 12 })

    const hundredWords = blankState({
      lessons: { 'a-1': { done: true, best: 80 } },
      days: withDays(7, 3),
      streak: 7,
      words: withWords(100).words,
      c: 10,
      w: 2,
    })
    expect(collectNewAchievements(hundredWords, mem)).toEqual(['words100'])
    expect(collectNewAchievements(hundredWords, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson', 'streak7', 'words100'], answers: 12 })
  })

  it('если открылось несколько достижений сразу, объявляются все по порядку списка', () => {
    const mem = memoryStorage({ [ACHIEVEMENTS_KEY]: record([], 0) })
    const state = blankState({ lessons: { 'a-1': { done: true, best: 100 } }, c: 1000 })
    expect(collectNewAchievements(state, mem)).toEqual(['firstLesson', 'perfectLesson', 'answers1000'])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson', 'perfectLesson', 'answers1000'], answers: 1000 })
  })

  it('ошибка на выученном слове закрывает words100, но не объявляет его повторно', () => {
    const mem = memoryStorage({ [ACHIEVEMENTS_KEY]: record([], 0) })
    const hundred = blankState({ words: withWords(100).words, c: 400, w: 0 })
    expect(learnedWords(hundred)).toBe(100)
    expect(collectNewAchievements(hundred, mem)).toEqual(['words100'])
    expect(saved(mem)).toEqual({ v: 1, ids: ['words100'], answers: 400 })

    // Ошибка на слове уровня 3 опускает его до уровня 1: выученных слов 99.
    const closed = blankState({ words: withWords(99, { 'w:99': word(1) }).words, c: 401, w: 1 })
    expect(learnedWords(closed)).toBe(99)
    expect(unlockedAchievements(closed).has('words100')).toBe(false)
    expect(collectNewAchievements(closed, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['words100'], answers: 400 })
    expect(openedAchievements(closed, mem).has('words100')).toBe(true)

    // Верный ответ возвращает слово на уровень 3: сто выученных слов снова.
    const reopened = blankState({ words: withWords(100).words, c: 402, w: 1 })
    expect(unlockedAchievements(reopened).has('words100')).toBe(true)
    expect(collectNewAchievements(reopened, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['words100'], answers: 400 })
  })

  it('смена дневной цели закрывает goalDays30, но не объявляет его повторно', () => {
    const mem = memoryStorage({ [ACHIEVEMENTS_KEY]: record([], 0) })
    const days = withDays(30, 10, 2)
    const met = blankState({ goal: 10, days, c: 200, w: 0 })
    expect(goalDays(met)).toBe(30)
    expect(collectNewAchievements(met, mem)).toEqual(['goalDays30'])
    expect(saved(mem)).toEqual({ v: 1, ids: ['goalDays30'], answers: 200 })

    // Цель выросла с 10 до 20: выполненных дней по текущей цели ноль.
    const harder = blankState({ goal: 20, days, c: 205, w: 0 })
    expect(goalDays(harder)).toBe(0)
    expect(unlockedAchievements(harder).has('goalDays30')).toBe(false)
    expect(collectNewAchievements(harder, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['goalDays30'], answers: 200 })
    expect(openedAchievements(harder, mem).has('goalDays30')).toBe(true)

    // Возврат цели к прежней не даёт новой плашки.
    const back = blankState({ goal: 10, days, c: 210, w: 0 })
    expect(unlockedAchievements(back).has('goalDays30')).toBe(true)
    expect(collectNewAchievements(back, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['goalDays30'], answers: 200 })
  })

  it('страница считает открытыми объявленные и текущие, но не устаревшую запись', () => {
    const closed = blankState({ words: withWords(99, { 'w:99': word(1) }).words, c: 401, w: 1 })
    const announced = memoryStorage({ [ACHIEVEMENTS_KEY]: record(['words100'], 400) })
    expect(unlockedAchievements(closed).has('words100')).toBe(false)
    expect(openedAchievements(closed, announced).has('words100')).toBe(true)

    // Текущее достижение открыто и без записи в ключе.
    const fresh = blankState({ lessons: { 'a-1': { done: true, best: 80 } }, c: 10 })
    expect(openedAchievements(fresh, memoryStorage()).has('firstLesson')).toBe(true)
    expect(openedAchievements(blankState(), memoryStorage()).size).toBe(0)

    // В записи больше ответов, чем сейчас: это сброс, объявленные не учитываются.
    const stale = memoryStorage({ [ACHIEVEMENTS_KEY]: record(['firstLesson', 'words100'], 500) })
    const after = openedAchievements(fresh, stale)
    expect(after.has('firstLesson')).toBe(true)
    expect(after.has('words100')).toBe(false)
    expect(openedAchievements(blankState(), stale).size).toBe(0)

    // Старый формат и ошибки хранилища не добавляют объявленных.
    expect(openedAchievements(closed, memoryStorage({ [ACHIEVEMENTS_KEY]: JSON.stringify(['words100']) })).size).toBe(0)
    const readFails = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
      setItem: (): void => {},
    }
    expect(openedAchievements(closed, readFails).size).toBe(0)
    expect(openedAchievements(closed, null).size).toBe(0)
  })

  it('announcedAchievements только читает ключ и терпит любое содержимое', () => {
    const empty = memoryStorage()
    expect(announcedAchievements(empty).size).toBe(0)
    expect(empty.data.size).toBe(0)

    const raw = record(['words100', 'goalDays30'], 300)
    const mem = memoryStorage({ [ACHIEVEMENTS_KEY]: raw })
    expect(announcedAchievements(mem)).toEqual(new Set(['words100', 'goalDays30']))
    expect(mem.data.get(ACHIEVEMENTS_KEY)).toBe(raw)

    for (const junk of [
      '',
      '{битый',
      'null',
      '42',
      '[]',
      JSON.stringify(['words100']),
      '{"a":1}',
      JSON.stringify({ v: 2, ids: ['words100'], answers: 5 }),
      JSON.stringify({ v: 1, ids: 'words100', answers: 5 }),
      JSON.stringify({ v: 1, ids: ['words100'] }),
      JSON.stringify({ v: 1, ids: ['words100'], answers: '5' }),
      JSON.stringify({ v: 1, ids: ['words100'], answers: -1 }),
    ]) {
      expect(announcedAchievements(memoryStorage({ [ACHIEVEMENTS_KEY]: junk })), `сырьё ${junk}`).toEqual(new Set())
    }

    // Неизвестные id, дубли и нестроковые элементы отбрасываются.
    const dirty = JSON.stringify({ v: 1, ids: ['ghost', 'words100', 'words100', 7, null], answers: 300 })
    expect(announcedAchievements(memoryStorage({ [ACHIEVEMENTS_KEY]: dirty }))).toEqual(new Set(['words100']))

    // Нет хранилища или getItem бросает — пустой набор без исключений.
    expect(announcedAchievements(null)).toEqual(new Set())
    const readFails = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
      setItem: (): void => {},
    }
    expect(announcedAchievements(readFails)).toEqual(new Set())
  })

  it('сброс прогресса очищает объявленные без уведомлений, повторное получение объявляется плашкой', () => {
    const mem = memoryStorage({ [ACHIEVEMENTS_KEY]: record(['firstLesson', 'words100'], 500) })
    expect(collectNewAchievements(blankState(), mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: [], answers: 0 })
    expect(openedAchievements(blankState(), mem).size).toBe(0)

    const again = blankState({ lessons: { 'a-1': { done: true, best: 80 } }, c: 10 })
    expect(collectNewAchievements(again, mem)).toEqual(['firstLesson'])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson'], answers: 10 })
    expect(openedAchievements(again, mem).has('firstLesson')).toBe(true)
    expect(collectNewAchievements(again, mem)).toEqual([])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson'], answers: 10 })
  })

  it('импорт более старой копии очищает объявленные, более новой — сохраняет объединение и объявляет новое', () => {
    const older = memoryStorage({ [ACHIEVEMENTS_KEY]: record(['firstLesson', 'words100', 'streak30'], 500) })
    const oldCopy = blankState({ lessons: { 'a-1': { done: true, best: 80 } }, c: 100 })
    expect(collectNewAchievements(oldCopy, older)).toEqual([])
    expect(saved(older)).toEqual({ v: 1, ids: ['firstLesson'], answers: 100 })

    const newer = memoryStorage({ [ACHIEVEMENTS_KEY]: record(['firstLesson', 'streak30'], 100) })
    const newCopy = blankState({
      lessons: { 'a-1': { done: true, best: 80 } },
      words: withWords(100).words,
      c: 700,
      w: 0,
    })
    expect(collectNewAchievements(newCopy, newer)).toEqual(['words100'])
    expect(saved(newer)).toEqual({ v: 1, ids: ['firstLesson', 'streak30', 'words100'], answers: 700 })
    // Прежние объявленные, которых нет в текущем состоянии, остаются открытыми.
    expect(openedAchievements(newCopy, newer).has('streak30')).toBe(true)
    expect(openedAchievements(newCopy, newer).has('words100')).toBe(true)
  })

  it('старый формат (массив id) и битый JSON считаются первым запуском', () => {
    const state = blankState({ lessons: { 'a-1': { done: true, best: 80 } }, c: 10 })
    for (const raw of [
      '',
      '{битый',
      'null',
      '42',
      '{"a":1}',
      JSON.stringify(['firstLesson', 'words100']),
      JSON.stringify({ v: 2, ids: ['firstLesson'], answers: 10 }),
      JSON.stringify({ v: 1, ids: ['firstLesson'], answers: -1 }),
    ]) {
      const mem = memoryStorage({ [ACHIEVEMENTS_KEY]: raw })
      expect(collectNewAchievements(state, mem), `сырьё ${raw}`).toEqual([])
      expect(saved(mem), `сырьё ${raw}`).toEqual({ v: 1, ids: ['firstLesson'], answers: 10 })
    }
  })

  it('неизвестные id и дубли в сохранённом наборе игнорируются', () => {
    const mem = memoryStorage({
      [ACHIEVEMENTS_KEY]: JSON.stringify({ v: 1, ids: ['ghost', 'firstLesson', 'firstLesson'], answers: 0 }),
    })
    const state = blankState({ lessons: { 'a-1': { done: true, best: 80 } }, c: 1000 })
    expect(collectNewAchievements(state, mem)).toEqual(['answers1000'])
    expect(saved(mem)).toEqual({ v: 1, ids: ['firstLesson', 'answers1000'], answers: 1000 })
  })

  it('ошибки хранилища и отсутствие localStorage не дают плашек и не бросают исключений', () => {
    const state = blankState({ lessons: { 'a-1': { done: true, best: 80 } }, c: 10 })
    const readFails = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
      setItem: (): void => {
        throw new Error('denied')
      },
    }
    expect(collectNewAchievements(state, readFails)).toEqual([])
    expect(collectNewAchievements(state, null)).toEqual([])
    // В node-окружении тестов localStorage недоступен: путь по умолчанию безопасен.
    expect(collectNewAchievements(state)).toEqual([])

    let writes = 0
    const writeFails = {
      getItem: (): string | null => record([], 0),
      setItem: (): void => {
        writes += 1
        throw new Error('quota')
      },
    }
    // Запись не удалась — достижение не объявляется, чтобы плашка не повторялась.
    expect(collectNewAchievements(state, writeFails)).toEqual([])
    expect(writes).toBe(1)

    // Сбой записи при первом запуске и при сбросе тоже не всплывает наружу.
    const launch = { getItem: (): string | null => null, setItem: writeFails.setItem }
    expect(collectNewAchievements(state, launch)).toEqual([])
    const reset = { getItem: (): string | null => record(['firstLesson'], 500), setItem: writeFails.setItem }
    expect(collectNewAchievements(state, reset)).toEqual([])
    expect(writes).toBe(3)
  })

  it('входное состояние не мутируется', () => {
    const state = deepFreeze(
      blankState({ lessons: { 'a-1': { done: true, best: 80 } }, words: withWords(100).words, c: 400 }),
    )
    const before = JSON.stringify(state)
    const mem = memoryStorage({ [ACHIEVEMENTS_KEY]: record([], 0) })
    expect(collectNewAchievements(state, mem)).toEqual(['firstLesson', 'words100'])
    expect(announcedAchievements(mem).has('words100')).toBe(true)
    expect(openedAchievements(state, mem).has('words100')).toBe(true)
    expect(JSON.stringify(state)).toBe(before)
  })
})
