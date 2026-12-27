import { describe, expect, it } from 'vitest'
import {
  ACHIEVEMENTS_KEY,
  BACKUP_AT_KEY,
  BACKUP_KEY,
  DAY,
  GOAL_MAX,
  GOAL_MIN,
  IMPORT_LIMIT,
  LEARNED_LEVEL,
  MAX_COUNT,
  MAX_TIME,
  STEPS,
  STORE_KEY,
  UNRECOGNIZED_KEY,
  accuracy,
  applyChange,
  backupCreatedAt,
  backupState,
  blankState,
  clearAnnounced,
  TEST_BONUS,
  completeLesson,
  completeLevelTest,
  countLearned,
  currentStreak,
  dueIds,
  ensureUnrecognized,
  exportState,
  finishGame,
  FREEZE_PERIOD,
  freezeAvailable,
  freezeDaysLeft,
  freezeFiredToday,
  gameBest,
  gradeNoWord,
  gradeWord,
  hasSavedState,
  isLearned,
  lessonId,
  loadForBoot,
  loadSnapshot,
  loadState,
  nextLesson,
  normalizeState,
  parseImport,
  PRE_RESTORE_KEY,
  preserveUnrecognized,
  readBackup,
  readBackupInfo,
  readRawState,
  readUnrecognized,
  resetStoredProgress,
  restoreBackup,
  saveEndless,
  saveState,
  setGameRounds,
  setLevel,
  todayCount,
  todayKey,
  wordStatus,
} from './store'
import { longestStreak, unlockedAchievements } from './achievements'
import { buildLevelTest } from './leveltest'
import type { AppState, Course, LevelTest, LevelTestItem, Word, WordState } from './types'

// Полдень локального времени: переход через DAY не зависит от часового пояса.
const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h, 0, 0, 0).getTime()
const T0 = at(2026, 1, 10)
const D1 = '2026-01-10'
const D2 = '2026-01-11'

function word(patch: Partial<WordState> = {}): WordState {
  return { l: 0, n: 0, c: 0, w: 0, due: 0, t: 0, ...patch }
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

const COURSE: Course = {
  version: 1,
  lessonSize: 25,
  lessonsPerCategory: 2,
  categories: [
    { id: 'a', icon: 'A', grammar: 'ga', kk: 'А', name: { ru: 'Тема А', en: 'Topic A' }, level: 'a1' },
    { id: 'b', icon: 'B', grammar: 'gb', kk: 'Б', name: { ru: 'Тема Б', en: 'Topic B' }, level: 'a2' },
  ],
  grammar: [],
}

describe('константы и blankState', () => {
  it('шаги повторения и порог изученности совпадают со старым тренажёром', () => {
    expect(DAY).toBe(86_400_000)
    expect(STORE_KEY).toBe('kazakh-trainer-v1')
    expect(LEARNED_LEVEL).toBe(3)
    expect(STEPS).toEqual([0, 600_000, DAY, 3 * DAY, 7 * DAY, 21 * DAY, 60 * DAY])
  })

  it('возвращает значения по умолчанию и применяет overrides', () => {
    const s = blankState()
    expect(s).toEqual({
      v: 1,
      theme: 'auto',
      goal: 20,
      xp: 0,
      streak: 0,
      lastDay: '',
      days: {},
      freeze: null,
      words: {},
      lessons: {},
      c: 0,
      w: 0,
      lang: 'ru',
      hidePunct: true,
      level: null,
      tests: {},
      games: {},
      gameRounds: {},
    })
    const empty = blankState()
    expect(s.days).not.toBe(empty.days)
    expect(s.words).not.toBe(empty.words)
    expect(s.lessons).not.toBe(empty.lessons)
    expect(blankState({ xp: 50, lang: 'en', hidePunct: false })).toMatchObject({ xp: 50, lang: 'en', hidePunct: false, v: 1 })
  })
})

describe('gradeWord', () => {
  it('верный ответ: +1 уровень, +10 XP, счётчик дня и серия; входное состояние не меняется', () => {
    const s = blankState()
    const next = gradeWord(s, 'greetings:Сәлем', true, T0)
    expect(next).not.toBe(s)
    expect(next.xp).toBe(10)
    expect(next.c).toBe(1)
    expect(next.w).toBe(0)
    expect(next.words['greetings:Сәлем']).toEqual({ l: 1, n: 1, c: 1, w: 0, due: T0 + STEPS[1], t: T0 })
    expect(next.days).toEqual({ [D1]: 1 })
    expect(next.streak).toBe(1)
    expect(next.lastDay).toBe(D1)
    // исходное состояние не изменено
    expect(s.xp).toBe(0)
    expect(s.words).toEqual({})
    expect(s.days).toEqual({})
    expect(s.streak).toBe(0)
    expect(s.lastDay).toBe('')
  })

  it('набирает уровни до максимума STEPS и не выше', () => {
    let s = blankState()
    const id = 'w'
    for (let i = 1; i <= STEPS.length + 2; i++) {
      const now = T0 + i * 1000
      s = gradeWord(s, id, true, now)
      const expectedLevel = Math.min(STEPS.length - 1, i)
      expect(s.words[id].l).toBe(expectedLevel)
      expect(s.words[id].due).toBe(now + STEPS[expectedLevel])
      expect(s.words[id].t).toBe(now)
      expect(s.words[id].n).toBe(i)
    }
    expect(s.words[id].l).toBe(STEPS.length - 1)
    expect(s.xp).toBe((STEPS.length + 2) * 10)
  })

  it('ошибка опускает уровень на 2, но не ниже нуля', () => {
    for (const [start, expected] of [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 1],
      [4, 2],
      [6, 4],
    ] as const) {
      const s = blankState({ words: { w: word({ l: start, n: 5, c: 4, w: 1, due: 1, t: 1 }) } })
      const next = gradeWord(s, 'w', false, T0)
      expect(next.words.w.l).toBe(expected)
      expect(next.words.w).toMatchObject({ n: 6, c: 4, w: 2, due: T0 + STEPS[expected], t: T0 })
      expect(next.xp).toBe(2)
      expect(next.c).toBe(0)
      expect(next.w).toBe(1)
      expect(s.words.w.l).toBe(start)
    }
  })

  it('ошибка по новому слову создаёт запись с нулевым уровнем и +2 XP', () => {
    const next = gradeWord(blankState(), 'new', false, T0)
    expect(next.words.new).toEqual({ l: 0, n: 1, c: 0, w: 1, due: T0 + STEPS[0], t: T0 })
    expect(next.xp).toBe(2)
    expect(next.w).toBe(1)
  })

  it('копит историю ответов по слову и общий XP', () => {
    let s = blankState()
    s = gradeWord(s, 'w', true, T0)
    s = gradeWord(s, 'w', true, T0 + 1)
    s = gradeWord(s, 'w', false, T0 + 2)
    expect(s.words.w).toMatchObject({ n: 3, c: 2, w: 1, l: 0 })
    expect(s.xp).toBe(22)
    expect(s.c).toBe(2)
    expect(s.w).toBe(1)
  })
})

describe('изученность и статусы слов', () => {
  it('слово изучено при l >= 3, ошибка снимает изученность', () => {
    let s = blankState()
    expect(isLearned(s, 'w')).toBe(false)
    s = gradeWord(s, 'w', true, T0)
    s = gradeWord(s, 'w', true, T0 + 1)
    expect(isLearned(s, 'w')).toBe(false)
    s = gradeWord(s, 'w', true, T0 + 2)
    expect(isLearned(s, 'w')).toBe(true)
    s = gradeWord(s, 'w', false, T0 + 3)
    expect(s.words.w.l).toBe(1)
    expect(isLearned(s, 'w')).toBe(false)
  })

  it('countLearned считает только изученные из списка', () => {
    const s = blankState({
      words: {
        a: word({ l: 3, n: 4 }),
        b: word({ l: 6, n: 9 }),
        c: word({ l: 2, n: 5 }),
      },
    })
    expect(countLearned(s, ['a', 'b', 'c', 'missing'])).toBe(2)
    expect(countLearned(s, [])).toBe(0)
  })

  it('wordStatus различает new, learning, learned и due', () => {
    let s = blankState()
    expect(wordStatus(s, 'w', T0)).toBe('new')
    s = gradeWord(s, 'w', true, T0)
    expect(wordStatus(s, 'w', T0)).toBe('learning')
    expect(wordStatus(s, 'w', T0 + STEPS[1] - 1)).toBe('learning')
    expect(wordStatus(s, 'w', T0 + STEPS[1])).toBe('due')

    let learned = blankState()
    for (let i = 0; i < 3; i++) learned = gradeWord(learned, 'w', true, T0 + i)
    expect(learned.words.w.l).toBe(3)
    expect(wordStatus(learned, 'w', T0 + 2)).toBe('learned')
    const dueAt = learned.words.w.due
    expect(wordStatus(learned, 'w', dueAt - 1)).toBe('learned')
    expect(wordStatus(learned, 'w', dueAt)).toBe('due')

    // запись без ответов считается новой
    const zero = blankState({ words: { x: word({ l: 0, n: 0 }) } })
    expect(wordStatus(zero, 'x', T0)).toBe('new')
  })

  it('accuracy возвращает 0..100 и 0 без ответов', () => {
    expect(accuracy(blankState())).toBe(0)
    expect(accuracy(blankState({ c: 3, w: 0 }))).toBe(100)
    expect(accuracy(blankState({ c: 1, w: 1 }))).toBe(50)
    expect(accuracy(blankState({ c: 2, w: 1 }))).toBe(67)
    expect(accuracy(blankState({ c: 0, w: 4 }))).toBe(0)
  })
})

describe('gradeNoWord', () => {
  it('начисляет XP, обновляет счётчики и день, не трогая слова', () => {
    const s = blankState({ words: { keep: word({ l: 2, n: 2, c: 2, w: 0, due: 500, t: 100 }) } })
    const ok = gradeNoWord(s, true, T0)
    expect(ok).not.toBe(s)
    expect(ok.xp).toBe(10)
    expect(ok.c).toBe(1)
    expect(ok.w).toBe(0)
    expect(ok.words).toBe(s.words)
    expect(ok.words.keep).toEqual({ l: 2, n: 2, c: 2, w: 0, due: 500, t: 100 })
    expect(ok.days).toEqual({ [D1]: 1 })
    expect(ok.streak).toBe(1)
    expect(ok.lastDay).toBe(D1)
    expect(s.xp).toBe(0)
    expect(s.days).toEqual({})

    const bad = gradeNoWord(ok, false, T0 + 1000)
    expect(bad.xp).toBe(12)
    expect(bad.c).toBe(1)
    expect(bad.w).toBe(1)
    expect(bad.days).toEqual({ [D1]: 2 })
    expect(bad.streak).toBe(1)
  })
})

describe('дни, счётчик за сегодня и серия', () => {
  it('todayKey форматирует локальную дату как YYYY-MM-DD', () => {
    expect(todayKey(T0)).toBe(D1)
    expect(todayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('несколько ответов за день увеличивают days, но не серию', () => {
    let s = gradeWord(blankState(), 'w', true, T0)
    s = gradeNoWord(s, true, T0 + 3_600_000)
    s = gradeWord(s, 'w2', false, T0 + 7_200_000)
    expect(s.days).toEqual({ [D1]: 3 })
    expect(todayCount(s, T0)).toBe(3)
    expect(todayCount(s, T0 + DAY)).toBe(0)
    expect(s.streak).toBe(1)
    expect(s.lastDay).toBe(D1)
    expect(currentStreak(s, T0)).toBe(1)
  })

  it('ответ на следующий день продлевает серию', () => {
    let s = gradeNoWord(blankState(), true, T0)
    expect(currentStreak(s, T0 + DAY)).toBe(1) // вчера занимались — серия ещё жива
    s = gradeWord(s, 'w', true, T0 + DAY)
    expect(s.streak).toBe(2)
    expect(s.lastDay).toBe(D2)
    expect(s.days).toEqual({ [D1]: 1, [D2]: 1 })
    expect(currentStreak(s, T0 + DAY)).toBe(2)
    expect(currentStreak(s, T0 + 2 * DAY)).toBe(2)
    // Один пропущенный день сохраняет доступная заморозка, второй пропуск подряд сжигает серию.
    expect(currentStreak(s, T0 + 3 * DAY)).toBe(2)
    expect(currentStreak(s, T0 + 4 * DAY)).toBe(0)
  })

  it('пропуск дня сбрасывает серию до единицы', () => {
    let s = gradeWord(blankState(), 'w', true, T0)
    s = gradeWord(s, 'w', true, T0 + 3 * DAY)
    expect(s.streak).toBe(1)
    expect(s.lastDay).toBe('2026-01-13')
    expect(currentStreak(s, T0 + 3 * DAY)).toBe(1)
    expect(currentStreak(s, T0 + 4 * DAY)).toBe(1)
    // Один следующий пропуск закрывает доступная заморозка, ещё один пропуск — сжигает серию.
    expect(currentStreak(s, T0 + 5 * DAY)).toBe(1)
    expect(currentStreak(s, T0 + 6 * DAY)).toBe(0)
    expect(currentStreak(blankState(), T0)).toBe(0)
  })
})

describe('заморозка серии', () => {
  const D = (offset: number): string => todayKey(T0 + offset * DAY)
  // Серия 5 дней с последним ответом 2 дня назад и доступной заморозкой.
  const missedOne = (patch: Partial<AppState> = {}): AppState =>
    blankState({ streak: 5, lastDay: D(-2), days: { [D(-2)]: 3, [D(-3)]: 2 }, ...patch })

  it('заморозка доступна, пока не использована: daysLeft = 0', () => {
    const s = missedOne()
    expect(freezeAvailable(s, T0)).toBe(true)
    expect(freezeDaysLeft(s, T0)).toBe(0)
    expect(freezeFiredToday(s, T0)).toBe(false)
  })

  it('пропуск одного дня при доступной заморозке сохраняет серию, ответ тратит заморозку', () => {
    const s = missedOne()
    expect(currentStreak(s, T0)).toBe(5)
    const next = gradeNoWord(s, true, T0)
    expect(next.streak).toBe(6)
    expect(next.lastDay).toBe(D(0))
    expect(next.days).toEqual({ [D(-3)]: 2, [D(-2)]: 3, [D(0)]: 1 })
    // Пропущенный вчера день не получил ни одного ответа.
    expect(next.days[D(-1)]).toBeUndefined()
    expect(next.freeze).toEqual({ day: D(-1), at: T0 })
    expect(freezeAvailable(next, T0)).toBe(false)
    expect(freezeDaysLeft(next, T0)).toBe(7)
    expect(freezeFiredToday(next, T0)).toBe(true)
    expect(currentStreak(next, T0)).toBe(6)
    // Сообщение «заморозка сработала» показывается только в день возвращения.
    expect(freezeFiredToday(next, T0 + DAY)).toBe(false)
  })

  it('ответ после пропуска через gradeWord не мутирует входное состояние', () => {
    const s = missedOne()
    const snapshot = JSON.stringify(s)
    const next = gradeWord(s, 'w', true, T0)
    expect(JSON.stringify(s)).toBe(snapshot)
    expect(s.freeze).toBeNull()
    expect(next.streak).toBe(6)
    expect(next.freeze).toEqual({ day: D(-1), at: T0 })
  })

  it('пропуск одного дня без доступной заморозки сжигает серию', () => {
    const used = { day: D(-4), at: T0 - 2 * DAY }
    const s = missedOne({ freeze: used })
    expect(freezeAvailable(s, T0)).toBe(false)
    expect(currentStreak(s, T0)).toBe(0)
    const next = gradeNoWord(s, true, T0)
    expect(next.streak).toBe(1)
    expect(next.lastDay).toBe(D(0))
    // Прежняя заморозка остаётся использованной: окно 7 суток продолжает идти.
    expect(next.freeze).toEqual(used)
    expect(next.days[D(-1)]).toBeUndefined()
  })

  it('пропуск двух дней подряд сжигает серию даже при доступной заморозке', () => {
    const s = blankState({ streak: 5, lastDay: D(-3), days: { [D(-3)]: 2 } })
    expect(currentStreak(s, T0)).toBe(0)
    const next = gradeNoWord(s, true, T0)
    expect(next.streak).toBe(1)
    expect(next.lastDay).toBe(D(0))
    // Заморозка не тратится: один пропуск она закрыть не смогла, запас остался.
    expect(next.freeze).toBeNull()
    expect(next.days[D(-2)]).toBeUndefined()
    expect(next.days[D(-1)]).toBeUndefined()
    expect(freezeAvailable(next, T0)).toBe(true)
  })

  it('сегодня и вчера: серия жива, заморозка не тратится', () => {
    const today = blankState({ streak: 5, lastDay: D(0), days: { [D(0)]: 1 } })
    expect(currentStreak(today, T0)).toBe(5)
    const afterToday = gradeNoWord(today, true, T0)
    expect(afterToday.streak).toBe(5)
    expect(afterToday.freeze).toBeNull()

    const yesterday = blankState({ streak: 5, lastDay: D(-1), days: { [D(-1)]: 3 } })
    expect(currentStreak(yesterday, T0)).toBe(5)
    const afterYesterday = gradeNoWord(yesterday, true, T0)
    expect(afterYesterday.streak).toBe(6)
    expect(afterYesterday.lastDay).toBe(D(0))
    expect(afterYesterday.freeze).toBeNull()
    expect(freezeAvailable(afterYesterday, T0)).toBe(true)
  })

  it('окно 7 суток: пока не прошло 7 суток — недоступна, ровно через 7 суток — доступна', () => {
    const s = blankState({ streak: 5, lastDay: D(-2), freeze: { day: D(-5), at: T0 }, days: {} })
    expect(freezeAvailable(s, T0)).toBe(false)
    expect(freezeDaysLeft(s, T0)).toBe(7)
    expect(freezeDaysLeft(s, T0 + 2 * DAY)).toBe(5)
    expect(freezeDaysLeft(s, T0 + 3 * DAY)).toBe(4)
    expect(freezeDaysLeft(s, T0 + 6 * DAY)).toBe(1)
    expect(freezeDaysLeft(s, T0 + 7 * DAY - 1)).toBe(1)
    expect(freezeAvailable(s, T0 + 7 * DAY - 1)).toBe(false)
    expect(freezeDaysLeft(s, T0 + 7 * DAY)).toBe(0)
    expect(freezeAvailable(s, T0 + 7 * DAY)).toBe(true)
    expect(freezeDaysLeft(s, T0 + 8 * DAY)).toBe(0)
  })

  it('заморозка с моментом в будущем не блокирует серию: daysLeft = 0, заморозка доступна', () => {
    // Битое сохранение или сбитые часы: freeze.at позже текущего момента.
    for (const at of [T0 + 1, T0 + 10 * DAY]) {
      const s = blankState({ streak: 5, lastDay: D(-2), freeze: { day: D(-1), at }, days: {} })
      expect(freezeDaysLeft(s, T0), String(at)).toBe(0)
      expect(freezeAvailable(s, T0), String(at)).toBe(true)
      // Серия жива: пропуск снова закрывается заморозкой, как и при неистёкшей заморозке.
      expect(currentStreak(s, T0), String(at)).toBe(5)
      // Заморозка «из будущего» ещё не срабатывала — строку о ней не объявляем.
      expect(freezeFiredToday(s, T0), String(at)).toBe(false)
      const next = gradeNoWord(s, true, T0)
      expect(next.streak, String(at)).toBe(6)
      expect(next.lastDay, String(at)).toBe(D(0))
      expect(next.freeze, String(at)).toEqual({ day: D(-1), at: T0 })
    }
  })

  it('граница at === now: заморозка только что сработала, дальше как раньше', () => {
    const s = blankState({ streak: 5, lastDay: D(-2), freeze: { day: D(-1), at: T0 }, days: {} })
    expect(freezeDaysLeft(s, T0)).toBe(7)
    expect(freezeAvailable(s, T0)).toBe(false)
    expect(freezeFiredToday(s, T0)).toBe(true)
    expect(currentStreak(s, T0)).toBe(0)
    // На миллисекунду позже at уже в прошлом: окно в 7 суток идёт как раньше.
    expect(freezeDaysLeft(s, T0 + 1)).toBe(7)
    expect(freezeAvailable(s, T0 + 1)).toBe(false)
    expect(freezeFiredToday(s, T0 + 1)).toBe(true)
    expect(freezeDaysLeft(s, T0 + 7 * DAY - 1)).toBe(1)
    expect(freezeDaysLeft(s, T0 + 7 * DAY)).toBe(0)
    expect(freezeAvailable(s, T0 + 7 * DAY)).toBe(true)
    expect(freezeFiredToday(s, T0 + DAY)).toBe(false)
  })

  it('normalizeState: запись заморозки с at в будущем не теряется, а статус корректен', () => {
    const raw = { ...blankState(), streak: 5, lastDay: D(-2), freeze: { day: D(-1), at: T0 + DAY } }
    const s = normalizeState(raw)
    expect(s?.freeze).toEqual({ day: D(-1), at: T0 + DAY })
    expect(freezeDaysLeft(s as AppState, T0)).toBe(0)
    expect(freezeAvailable(s as AppState, T0)).toBe(true)
  })

  it('граница ровно на 7-й день: пропуск снова закрывается, заморозка тратится повторно', () => {
    const now = T0 + FREEZE_PERIOD
    const s = blankState({
      streak: 5,
      lastDay: todayKey(now - 2 * DAY),
      freeze: { day: todayKey(T0 - DAY), at: T0 },
      days: {},
    })
    expect(currentStreak(s, now - 1)).toBe(0)
    expect(currentStreak(s, now)).toBe(5)
    const next = gradeNoWord(s, true, now)
    expect(next.streak).toBe(6)
    expect(next.freeze).toEqual({ day: todayKey(now - DAY), at: now })
    expect(freezeDaysLeft(next, now)).toBe(7)
  })

  it('использована 2 дня назад: серия 0, следующая доступна через 5 суток', () => {
    const now = T0
    const at = now - 2 * DAY
    const used = { day: todayKey(at - DAY), at }
    const s = blankState({ streak: 5, lastDay: todayKey(now - 2 * DAY), freeze: used, days: {} })
    expect(currentStreak(s, now)).toBe(0)
    expect(freezeAvailable(s, now)).toBe(false)
    expect(freezeDaysLeft(s, now)).toBe(5)
    expect(freezeFiredToday(s, now)).toBe(false)
    expect(gradeNoWord(s, true, now).freeze).toEqual(used)
  })

  it('currentStreak — чистая функция: состояние не меняется, результат детерминирован', () => {
    const s = missedOne()
    const snapshot = JSON.stringify(s)
    Object.freeze(s)
    Object.freeze(s.days)
    for (let i = 0; i < 3; i++) expect(currentStreak(s, T0)).toBe(5)
    // Если сегодня не ответить, на следующий день серия сгорает даже с доступной заморозкой.
    expect(currentStreak(s, T0 + DAY)).toBe(0)
    expect(currentStreak(s, T0)).toBe(5)
    expect(JSON.stringify(s)).toBe(snapshot)
    expect(s.freeze).toBeNull()
    expect(freezeAvailable(s, T0)).toBe(true)
    expect(freezeDaysLeft(s, T0)).toBe(0)
    expect(freezeFiredToday(s, T0)).toBe(false)
    expect(JSON.stringify(s)).toBe(snapshot)
  })

  it('заморозка не тратится и не срабатывает без живой серии (streak = 0)', () => {
    const s = blankState({ streak: 0, lastDay: D(-2), days: { [D(-2)]: 1 } })
    expect(currentStreak(s, T0)).toBe(0)
    const next = gradeNoWord(s, true, T0)
    expect(next.streak).toBe(1)
    expect(next.freeze).toBeNull()
  })

  it('достижения streak7/streak30: замороженный день доводит серию до порога и не откатывает её', () => {
    const s = blankState({ streak: 6, lastDay: D(-2), days: { [D(-3)]: 4, [D(-2)]: 4 } })
    const next = gradeNoWord(s, true, T0)
    expect(next.streak).toBe(7)
    expect(unlockedAchievements(next).has('streak7')).toBe(true)
    // Пропущенный день не попал в историю days, но state.streak вырос и достижение открыто.
    expect(next.days[D(-1)]).toBeUndefined()
    expect(longestStreak(next)).toBe(7)
  })

  it('normalizeState: старое сохранение без поля заморозки даёт «не использована»', () => {
    const old: Record<string, unknown> = { ...blankState() }
    delete old.freeze
    const s = normalizeState(old)
    expect(s?.freeze).toBeNull()
    expect(normalizeState(s)?.freeze).toBeNull()
  })

  it('normalizeState: валидное поле заморозки сохраняется, экспорт и импорт его не теряют', () => {
    const s = blankState({ freeze: { day: D(-1), at: T0 } })
    expect(normalizeState(s)?.freeze).toEqual({ day: D(-1), at: T0 })
    expect(normalizeState(JSON.parse(exportState(s)))).toEqual(s)
    expect(JSON.parse(exportState(s)).freeze).toEqual({ day: D(-1), at: T0 })
  })

  it('normalizeState: битое или чужое поле заморозки даёт «не использована»', () => {
    const bad: unknown[] = [
      '2026-01-09',
      42,
      true,
      [],
      {},
      null,
      { day: D(-1) },
      { day: D(-1), at: 'вчера' },
      { day: D(-1), at: NaN },
      { day: D(-1), at: Infinity },
      { day: D(-1), at: -1 },
      { day: '2026-13-01', at: T0 },
      { day: '2026-02-30', at: T0 },
      { day: '2026-1-9', at: T0 },
      { day: 42, at: T0 },
      { at: T0 },
    ]
    for (const freeze of bad) {
      const s = normalizeState({ ...blankState(), freeze })
      expect(s?.freeze, JSON.stringify(freeze)).toBeNull()
    }
    const ok = normalizeState({ ...blankState(), freeze: { day: D(-1), at: T0, extra: 'x' } })
    expect(ok?.freeze).toEqual({ day: D(-1), at: T0 })
  })

  it('старое сохранение в хранилище без поля заморозки читается как раньше', () => {
    const old: Record<string, unknown> = { ...blankState(), streak: 4, lastDay: D(-1) }
    delete old.freeze
    const mem = memoryStorage({ [STORE_KEY]: JSON.stringify(old) })
    const s = loadState(mem)
    expect(s.freeze).toBeNull()
    expect(s.streak).toBe(4)
    expect(currentStreak(s, T0)).toBe(4)
  })

  it('сброс и «начать заново» очищают заморозку', () => {
    const current = blankState({ lang: 'en', freeze: { day: D(-1), at: T0 }, streak: 5, lastDay: D(-2) })
    const resetMem = memoryStorage()
    saveState(current, resetMem)
    const reset = applyChange({
      kind: 'reset',
      current,
      lastRaw: resetMem.getItem(STORE_KEY),
      unrecognized: false,
      raw: null,
      storage: resetMem,
    })
    expect(reset.saved).toBe(true)
    expect(reset.state.freeze).toBeNull()
    expect(loadState(resetMem).freeze).toBeNull()

    const startMem = memoryStorage()
    saveState(current, startMem)
    const started = applyChange({
      kind: 'startOver',
      current,
      lastRaw: startMem.getItem(STORE_KEY),
      unrecognized: false,
      raw: null,
      storage: startMem,
    })
    expect(started.saved).toBe(true)
    expect(started.state.freeze).toBeNull()
    expect(loadState(startMem).freeze).toBeNull()
  })

  it('импорт старого файла без заморозки даёт «не использована», использованная уходит в бэкап', () => {
    const current = blankState({ lang: 'en', freeze: { day: D(-1), at: T0 }, streak: 5, lastDay: D(-2) })
    const mem = memoryStorage()
    saveState(current, mem)
    const oldRaw: Record<string, unknown> = { ...current }
    delete oldRaw.freeze
    const imported = parseImport(JSON.stringify(oldRaw))
    expect(imported.freeze).toBeNull()
    const outcome = applyChange({
      kind: 'import',
      current,
      lastRaw: mem.getItem(STORE_KEY),
      unrecognized: false,
      raw: null,
      imported,
      storage: mem,
    })
    expect(outcome.saved).toBe(true)
    expect(outcome.state.freeze).toBeNull()
    expect(outcome.state.streak).toBe(5)
    expect(JSON.parse(readBackup(mem) ?? '{}').freeze).toEqual({ day: D(-1), at: T0 })
  })

  it('импорт файла с заморозкой сохраняет её, бэкап и хранилище согласованы', () => {
    const current = blankState()
    const mem = memoryStorage()
    const file = blankState({ streak: 5, lastDay: D(-2), freeze: { day: D(-1), at: T0 - 2 * DAY } })
    saveState(current, mem)
    const parsed = parseImport(exportState(file))
    expect(parsed.freeze).toEqual({ day: D(-1), at: T0 - 2 * DAY })
    const outcome = applyChange({
      kind: 'import',
      current,
      lastRaw: mem.getItem(STORE_KEY),
      unrecognized: false,
      raw: null,
      imported: parsed,
      storage: mem,
    })
    expect(outcome.saved).toBe(true)
    expect(outcome.state.freeze).toEqual({ day: D(-1), at: T0 - 2 * DAY })
    expect(loadState(mem).freeze).toEqual({ day: D(-1), at: T0 - 2 * DAY })
    expect(JSON.parse(readBackup(mem) ?? '{}').freeze).toBeNull()
  })
})

describe('dueIds', () => {
  const seen = (due: number): WordState => word({ l: 2, n: 3, c: 2, w: 1, due, t: 1 })

  it('сначала просроченные по возрастанию due, потом новые', () => {
    const s = blankState({
      words: {
        a: seen(200),
        b: seen(100),
        c: seen(10_000),
        raw: word({ l: 0, n: 0, due: 0 }), // запись без ответов — новое слово
      },
    })
    const pool = ['a', 'b', 'c', 'raw', 'n1', 'n2']
    expect(dueIds(s, pool, 10, 1000)).toEqual(['b', 'a', 'raw', 'n1', 'n2'])
    expect(dueIds(s, pool, 2, 1000)).toEqual(['b', 'a'])
    expect(dueIds(s, pool, 3, 1000)).toEqual(['b', 'a', 'raw'])
    expect(dueIds(s, pool, 0, 1000)).toEqual([])
  })

  it('при равном due сохраняет порядок пула', () => {
    const s = blankState({ words: { a: seen(100), b: seen(100) } })
    expect(dueIds(s, ['b', 'a'], 5, 1000)).toEqual(['b', 'a'])
  })

  it('не добирает случайными словами, если есть просроченные или новые', () => {
    const s = blankState({ words: { due: seen(100), future: seen(10_000) } })
    expect(dueIds(s, ['due', 'fresh', 'future'], 5, 1000)).toEqual(['due', 'fresh'])
  })

  it('если просроченных и новых нет — отдаёт случайные слова пула через rng', () => {
    const s = blankState({ words: { p0: seen(5000), p1: seen(5000), p2: seen(5000), p3: seen(5000) } })
    const pool = ['p0', 'p1', 'p2', 'p3']
    const noSwap = dueIds(s, pool, 2, 1000, () => 0.999)
    expect(noSwap).toEqual(['p0', 'p1'])
    const swapped = dueIds(s, pool, 2, 1000, () => 0)
    expect(swapped).toEqual(['p1', 'p2'])
    expect(dueIds(s, pool, 3, 1000, () => 0)).toEqual(['p1', 'p2', 'p3'])
    expect(pool).toEqual(['p0', 'p1', 'p2', 'p3'])
  })
})

describe('уроки', () => {
  it('lessonId = catId + дефис + номер урока с единицы', () => {
    expect(lessonId('greetings', 0)).toBe('greetings-1')
    expect(lessonId('abc', 3)).toBe('abc-4')
  })

  it('completeLesson отмечает урок, хранит лучший процент и один раз даёт 50 XP', () => {
    const s = blankState()
    const first = completeLesson(s, 'greetings', 0, 80)
    expect(first).not.toBe(s)
    expect(first.xp).toBe(50)
    expect(first.lessons['greetings-1']).toEqual({ done: true, best: 80 })
    expect(s.lessons).toEqual({})
    expect(s.xp).toBe(0)

    const lower = completeLesson(first, 'greetings', 0, 60)
    expect(lower.xp).toBe(50)
    expect(lower.lessons['greetings-1']).toEqual({ done: true, best: 80 })

    const higher = completeLesson(lower, 'greetings', 0, 95)
    expect(higher.xp).toBe(50)
    expect(higher.lessons['greetings-1']).toEqual({ done: true, best: 95 })

    const another = completeLesson(higher, 'greetings', 1, 50)
    expect(another.xp).toBe(100)
    expect(another.lessons['greetings-2']).toEqual({ done: true, best: 50 })
    expect(another.lessons['greetings-1']).toEqual({ done: true, best: 95 })
    expect(first.lessons['greetings-2']).toBeUndefined()
  })

  it('nextLesson идёт по порядку тем и уроков и возвращает null, когда всё пройдено', () => {
    expect(nextLesson(blankState(), COURSE)).toEqual({ catId: 'a', lessonIndex: 0, number: 1 })
    const s1 = blankState({ lessons: { 'a-1': { done: true, best: 100 } } })
    expect(nextLesson(s1, COURSE)).toEqual({ catId: 'a', lessonIndex: 1, number: 2 })
    const s2 = blankState({ lessons: { 'a-1': { done: true, best: 100 }, 'a-2': { done: true, best: 70 } } })
    expect(nextLesson(s2, COURSE)).toEqual({ catId: 'b', lessonIndex: 0, number: 3 })
    const s3 = blankState({
      lessons: {
        'a-1': { done: true, best: 100 },
        'a-2': { done: true, best: 70 },
        'b-1': { done: true, best: 50 },
      },
    })
    expect(nextLesson(s3, COURSE)).toEqual({ catId: 'b', lessonIndex: 1, number: 4 })
    const s4 = blankState({
      lessons: {
        'a-1': { done: true, best: 100 },
        'a-2': { done: true, best: 70 },
        'b-1': { done: true, best: 50 },
        'b-2': { done: true, best: 10 },
      },
    })
    expect(nextLesson(s4, COURSE)).toBeNull()
    expect(nextLesson(s3, COURSE)).toEqual({ catId: 'b', lessonIndex: 1, number: 4 })
  })

  it('nextLesson: запись без done не считается пройденной', () => {
    const s = blankState({ lessons: { 'a-1': { done: false, best: 0 } } })
    expect(nextLesson(s, COURSE)).toEqual({ catId: 'a', lessonIndex: 0, number: 1 })
    const s2 = blankState({ lessons: { 'a-1': { done: false, best: 40 }, 'a-2': { done: true, best: 70 } } })
    expect(nextLesson(s2, COURSE)).toEqual({ catId: 'a', lessonIndex: 0, number: 1 })
  })
})

describe('normalizeState', () => {
  it('отклоняет мусор и чужой формат', () => {
    for (const raw of [null, undefined, 42, 'v1', true, [], [1, 2], {}, { version: 1 }, { v: 2 }, { v: '1' }, { v: null }]) {
      expect(normalizeState(raw)).toBeNull()
    }
  })

  it('принимает старый формат экспорта без lang и hidePunct и заполняет их', () => {
    const old = {
      v: 1 as const,
      theme: 'dark' as const,
      goal: 30,
      xp: 120,
      streak: 4,
      lastDay: D1,
      days: { [D1]: 5 },
      words: { 'greetings:Сәлем': { l: 3, n: 5, c: 4, w: 1, due: 1_768_000_000_000, t: 1_767_900_000_000 } },
      lessons: { 'greetings-1': { done: true, best: 80 } },
      c: 4,
      w: 1,
    }
    const snapshot = JSON.stringify(old)
    const s = normalizeState(old)
    expect(s).toEqual({
      ...old,
      words: { 'greetings:сәлем': old.words['greetings:Сәлем'] },
      lang: 'ru',
      hidePunct: true,
      freeze: null,
      level: null,
      tests: {},
      games: {},
      gameRounds: {},
    })
    expect(s).not.toBe(old)
    expect(s?.words).not.toBe(old.words)
    expect(s?.words['greetings:сәлем']).not.toBe(old.words['greetings:Сәлем'])
    expect(s?.lessons).not.toBe(old.lessons)
    expect(JSON.stringify(old)).toBe(snapshot)
  })

  it('приводит ключи слов к нижнему регистру и идемпотентен', () => {
    const raw = {
      ...blankState(),
      words: {
        'greetings:Сәлем': { l: 2, n: 3, c: 2, w: 1, due: 100, t: 50 },
        'Family:Ана': { l: 1, n: 1, c: 1, w: 0, due: 70, t: 60 },
      },
    }
    const s = normalizeState(raw)
    expect(s?.words).toEqual({
      'greetings:сәлем': { l: 2, n: 3, c: 2, w: 1, due: 100, t: 50 },
      'family:ана': { l: 1, n: 1, c: 1, w: 0, due: 70, t: 60 },
    })
    expect(normalizeState(s)).toEqual(s)
    expect(normalizeState(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })

  it('сливает две формы одного ключа: побеждает более поздний t, счётчики складываются', () => {
    const older = { l: 4, n: 5, c: 4, w: 1, due: 500, t: 100 }
    const newer = { l: 1, n: 2, c: 1, w: 1, due: 900, t: 200 }
    const merged = { 'greetings:сәлем': { l: 1, n: 7, c: 5, w: 2, due: 900, t: 200 } }
    const direct = normalizeState({
      ...blankState(),
      words: { 'greetings:Сәлем': older, 'greetings:сәлем': newer },
    })
    const reversed = normalizeState({
      ...blankState(),
      words: { 'greetings:сәлем': newer, 'greetings:Сәлем': older },
    })
    expect(direct?.words).toEqual(merged)
    expect(reversed?.words).toEqual(merged)
    expect(normalizeState(direct)?.words).toEqual(merged)
  })

  it('при слиянии дублей ключей счётчики n/c/w ограничиваются MAX_COUNT', () => {
    const big = { l: 4, n: MAX_COUNT, c: MAX_COUNT, w: MAX_COUNT, due: 500, t: 100 }
    const s = normalizeState({
      ...blankState(),
      words: { 'greetings:Сәлем': big, 'greetings:сәлем': { ...big, t: 200 } },
    })
    expect(s?.words).toEqual({ 'greetings:сәлем': { l: 4, n: MAX_COUNT, c: MAX_COUNT, w: MAX_COUNT, due: 500, t: 200 } })
  })

  it('при равном t в слиянии побеждает запись с большим уровнем l', () => {
    const s = normalizeState({
      ...blankState(),
      words: {
        'greetings:Сәлем': { l: 1, n: 2, c: 1, w: 1, due: 900, t: 200 },
        'greetings:сәлем': { l: 4, n: 5, c: 4, w: 1, due: 500, t: 200 },
      },
    })
    expect(s?.words).toEqual({ 'greetings:сәлем': { l: 4, n: 7, c: 5, w: 2, due: 500, t: 200 } })
  })

  it('отбрасывает небезопасные ключи слов и после приведения к нижнему регистру', () => {
    const s = normalizeState({
      ...blankState(),
      words: {
        __PROTO__: { l: 1, n: 1, c: 1, w: 0, due: 1, t: 1 },
        CONSTRUCTOR: { l: 1, n: 1, c: 1, w: 0, due: 1, t: 1 },
        Prototype: { l: 1, n: 1, c: 1, w: 0, due: 1, t: 1 },
        'ok:w': { l: 1, n: 1, c: 1, w: 0, due: 1, t: 1 },
      },
    })
    expect(Object.keys(s?.words ?? {})).toEqual(['ok:w'])
    expect(Object.getPrototypeOf(s?.words)).toBe(Object.prototype)
  })

  it('сохраняет lang и hidePunct нового формата', () => {
    const s = normalizeState({ ...blankState(), theme: 'light', lang: 'en', hidePunct: false, goal: 15 })
    expect(s).toMatchObject({ theme: 'light', lang: 'en', hidePunct: false, goal: 15 })
  })

  it('чистит некорректные поля и записи, не роняя остальное', () => {
    const dirty = {
      v: 1,
      theme: 'neon',
      goal: -5,
      xp: 'много',
      streak: -3,
      lastDay: 42,
      days: { [D1]: 3, bad: 'x', neg: -1 },
      words: {
        good: { l: 99, n: 2, c: 1, w: 1, due: 500, t: 400 },
        broken: { l: 'no', n: 1 },
        notObject: 'x',
      },
      lessons: { ok: { done: 1, best: 150 }, bad: 'x', less: { done: true, best: -4 } },
      c: 1,
      w: 2,
      lang: 'de',
      hidePunct: 'yes',
      level: 'c2',
      tests: {
        a1: { best: 80, last: 70, attempts: 2, passed: true, at: 5, seen: ['a1-01', 7, 'a1-02'] },
        b1: 'x',
        zz: { best: 50, last: 50, attempts: 1, passed: false, at: 6, seen: [] },
        b2: { best: 150, last: -5, attempts: 2.7, passed: 'yes', at: 7, seen: 'no' },
      },
      games: {
        pairs: { best: 12, plays: 3 },
        speed: { best: { '30': 5, '60': 9, bad: 3, '90': 'x' }, plays: 2, endless: 40 },
        legacy: { best: 7, plays: 1 },
        bad: { best: 'x', plays: 1 },
        noplay: { best: { '6': 3 } },
        zero: { best: -4, plays: 2.9 },
      },
      gameRounds: { pairs: 8, speed: 45, nope: 5 },
    }
    const snapshot = JSON.stringify(dirty)
    const s = normalizeState(dirty)
    expect(s).toEqual({
      v: 1,
      theme: 'auto',
      goal: 20,
      xp: 0,
      streak: 0,
      lastDay: '',
      days: { [D1]: 3 },
      freeze: null,
      words: { good: { l: STEPS.length - 1, n: 2, c: 1, w: 1, due: 500, t: 400 } },
      lessons: { ok: { done: false, best: 100 }, less: { done: true, best: 0 } },
      c: 1,
      w: 2,
      lang: 'ru',
      hidePunct: true,
      level: null,
      tests: {
        a1: { best: 80, last: 70, attempts: 2, passed: true, at: 5, seen: ['a1-01', 'a1-02'] },
        b2: { best: 100, last: 0, attempts: 2, passed: false, at: 7, seen: [] },
      },
      games: {
        pairs: { best: { '6': 12 }, plays: 3, endless: 0 },
        speed: { best: { '30': 5, '60': 9 }, plays: 2, endless: 40 },
        legacy: { best: { '0': 7 }, plays: 1, endless: 0 },
        bad: { best: {}, plays: 1, endless: 0 },
        zero: { best: {}, plays: 2, endless: 0 },
      },
      gameRounds: { pairs: 8 },
    })
    expect(JSON.stringify(dirty)).toBe(snapshot)
  })
})

describe('уровень, тесты и игры', () => {
  it('completeLevelTest: первая сдача даёт бонус и ставит уровень, провал уровень не меняет', () => {
    const s = blankState()
    const fail = completeLevelTest(s, 'a1', 60, ['a1-01', 'a1-02'], T0)
    expect(fail).not.toBe(s)
    expect(fail.xp).toBe(0)
    expect(fail.level).toBeNull()
    expect(fail.tests.a1).toEqual({ best: 60, last: 60, attempts: 1, passed: false, at: T0, seen: ['a1-01', 'a1-02'] })
    expect(fail.days).toEqual({ [D1]: 1 })
    expect(s.tests).toEqual({})

    const pass = completeLevelTest(fail, 'a1', 85, ['a1-03'], T0 + 1000)
    expect(pass.xp).toBe(TEST_BONUS)
    expect(pass.level).toBe('a1')
    expect(pass.tests.a1).toEqual({
      best: 85,
      last: 85,
      attempts: 2,
      passed: true,
      at: T0 + 1000,
      seen: ['a1-01', 'a1-02', 'a1-03'],
    })

    // повторная сдача бонуса не даёт, лучший результат не падает
    const again = completeLevelTest(pass, 'a1', 70, ['a1-04'], T0 + 2000)
    expect(again.xp).toBe(TEST_BONUS)
    expect(again.tests.a1).toMatchObject({ best: 85, last: 70, attempts: 3, passed: true })
    // сданный ранее уровень остаётся сданным
    const lower = completeLevelTest(again, 'a1', 40, [], T0 + 3000)
    expect(lower.tests.a1.passed).toBe(true)
    expect(lower.level).toBe('a1')
  })

  it('completeLevelTest хранит не больше 40 id вопросов', () => {
    const many = Array.from({ length: 60 }, (_, i) => 'a1-' + i)
    const s = completeLevelTest(blankState(), 'a1', 50, many, T0)
    expect(s.tests.a1.seen).toHaveLength(40)
    expect(s.tests.a1.seen[0]).toBe('a1-20')
    expect(s.tests.a1.seen[39]).toBe('a1-59')
  })

  it('completeLevelTest: сданный тест не понижает текущий уровень', () => {
    const b1 = blankState({ level: 'b1' })
    const lower = completeLevelTest(b1, 'a1', 90, [], T0)
    expect(lower.level).toBe('b1')
    expect(lower.tests.a1.passed).toBe(true)
    expect(lower.xp).toBe(TEST_BONUS)

    const higher = completeLevelTest(b1, 'b2', 80, [], T0)
    expect(higher.level).toBe('b2')

    const same = completeLevelTest(b1, 'b1', 75, [], T0)
    expect(same.level).toBe('b1')

    const manual = completeLevelTest(blankState({ level: 'c1' }), 'a2', 95, [], T0)
    expect(manual.level).toBe('c1')

    const failed = completeLevelTest(b1, 'a1', 40, [], T0)
    expect(failed.level).toBe('b1')
    expect(failed.tests.a1.passed).toBe(false)
  })

  it('setLevel меняет уровень вручную и не трогает остальное', () => {
    const s = blankState({ xp: 5 })
    expect(setLevel(s, 'b1')).toEqual({ ...s, level: 'b1' })
    expect(setLevel(s, null).level).toBeNull()
    expect(s.level).toBeNull()
  })

  it('finishGame: рекорд по числу раундов, число партий и опыт', () => {
    const s = blankState()
    const first = finishGame(s, 'pairs', 12, 40, T0, { rounds: 6, lowerIsBetter: false })
    expect(first.xp).toBe(40)
    expect(first.games.pairs).toEqual({ best: { '6': 12 }, plays: 1, endless: 0 })
    expect(first.days).toEqual({ [D1]: 1 })
    expect(s.games).toEqual({})

    const worse = finishGame(first, 'pairs', 9, 30, T0 + 1000, { rounds: 6, lowerIsBetter: false })
    expect(worse.games.pairs).toEqual({ best: { '6': 12 }, plays: 2, endless: 0 })
    const better = finishGame(worse, 'pairs', 15, 30, T0 + 2000, { rounds: 6, lowerIsBetter: false })
    expect(better.games.pairs).toEqual({ best: { '6': 15 }, plays: 3, endless: 0 })
    expect(better.xp).toBe(100)

    // Рекорд другой длины партии хранится отдельно и с прежним не сравнивается.
    const longer = finishGame(better, 'pairs', 20, 10, T0 + 3000, { rounds: 10, lowerIsBetter: false })
    expect(longer.games.pairs).toEqual({ best: { '6': 15, '10': 20 }, plays: 4, endless: 0 })
    expect(gameBest(longer, 'pairs', 6)).toBe(15)
    expect(gameBest(longer, 'pairs', 10)).toBe(20)
    expect(gameBest(longer, 'pairs', 8)).toBeUndefined()
    expect(gameBest(longer, 'missing', 6)).toBeUndefined()

    // для игр «меньше — лучше» лучший результат — минимальный
    const fast = finishGame(blankState(), 'find', 50, 20, T0, { rounds: 5, lowerIsBetter: true })
    const slower = finishGame(fast, 'find', 70, 20, T0 + 1000, { rounds: 5, lowerIsBetter: true })
    expect(slower.games.find).toEqual({ best: { '5': 50 }, plays: 2, endless: 0 })
    const quicker = finishGame(slower, 'find', 30, 20, T0 + 2000, { rounds: 5, lowerIsBetter: true })
    expect(quicker.games.find).toEqual({ best: { '5': 30 }, plays: 3, endless: 0 })

    // отрицательный опыт не начисляется, отрицательный счёт не хранится
    expect(finishGame(blankState(), 'x', 1, -5, T0, { rounds: 6, lowerIsBetter: false }).xp).toBe(0)
    expect(finishGame(blankState(), 'x', -4, 0, T0, { rounds: 6, lowerIsBetter: false }).games.x).toEqual({
      best: { '6': 0 },
      plays: 1,
      endless: 0,
    })
  })

  it('saveEndless: рекорд объёма без опыта и без счётчика партий', () => {
    const s = finishGame(blankState(), 'pairs', 12, 40, T0, { rounds: 6, lowerIsBetter: true })
    const first = saveEndless(s, 'pairs', 18)
    expect(first.games.pairs).toEqual({ best: { '6': 12 }, plays: 1, endless: 18 })
    expect(first.xp).toBe(s.xp)
    expect(first.days).toBe(s.days)

    // меньший счёт рекорд не затирает
    expect(saveEndless(first, 'pairs', 10)).toBe(first)
    const next = saveEndless(first, 'pairs', 25)
    expect(next.games.pairs).toEqual({ best: { '6': 12 }, plays: 1, endless: 25 })
    expect(next.xp).toBe(s.xp)

    // игра без партий: запись создаётся с нулевым числом партий
    expect(saveEndless(blankState(), 'speed', 30).games.speed).toEqual({ best: {}, plays: 0, endless: 30 })
    expect(saveEndless(blankState(), 'speed', -5).games.speed).toEqual({ best: {}, plays: 0, endless: 0 })
  })

  it('setGameRounds: только допустимые значения и без лишних записей', () => {
    const s = blankState()
    const next = setGameRounds(s, 'pairs', 8)
    expect(next).toEqual({ ...s, gameRounds: { pairs: 8 } })
    expect(setGameRounds(s, 'pairs', 7)).toBe(s)
    expect(setGameRounds(s, 'nope', 8)).toBe(s)
    expect(setGameRounds(next, 'pairs', 8)).toBe(next)
    expect(setGameRounds(next, 'speed', 30)).toEqual({ ...next, gameRounds: { pairs: 8, speed: 30 } })
    expect(s.gameRounds).toEqual({})
  })
})

describe('экспорт и импорт', () => {
  function sampleState(): AppState {
    let s = blankState()
    s = gradeWord(s, 'greetings:сәлем', true, T0)
    s = gradeWord(s, 'greetings:сәлем', false, T0 + 1000)
    s = gradeWord(s, 'family:ана', true, T0 + 2000)
    s = gradeNoWord(s, true, T0 + 3000)
    s = completeLesson(s, 'greetings', 0, 80)
    return s
  }

  it('экспорт → импорт без потерь и без общих ссылок', () => {
    const s = sampleState()
    const text = exportState(s)
    expect(typeof text).toBe('string')
    expect(JSON.parse(text)).toEqual(s)
    const back = parseImport(text)
    expect(back).toEqual(s)
    expect(back).not.toBe(s)
    expect(back.words).not.toBe(s.words)
    expect(back.words['greetings:сәлем']).not.toBe(s.words['greetings:сәлем'])
    expect(back.lessons).not.toBe(s.lessons)
    expect(back.days).not.toBe(s.days)
  })

  it('импорт старого экспорта даёт язык ru и скрытие пунктуации по умолчанию', () => {
    const legacy = {
      v: 1,
      theme: 'auto',
      goal: 20,
      xp: 10,
      streak: 1,
      lastDay: D1,
      days: { [D1]: 1 },
      words: { 'a:b': { l: 1, n: 1, c: 1, w: 0, due: T0 + 600_000, t: T0 } },
      lessons: {},
      c: 1,
      w: 0,
    }
    const back = parseImport(JSON.stringify(legacy))
    expect(back).toMatchObject({ ...legacy, lang: 'ru', hidePunct: true })
  })

  it('импорт старого файла с ключами слов в верхнем регистре приводит их к нижнему', () => {
    const legacy = {
      v: 1,
      theme: 'auto',
      goal: 20,
      xp: 10,
      streak: 1,
      lastDay: D1,
      days: { [D1]: 1 },
      words: {
        'greetings:Сәлем': { l: 3, n: 5, c: 4, w: 1, due: 1000, t: 500 },
        'family:Ана': { l: 1, n: 1, c: 1, w: 0, due: 2000, t: 600 },
      },
      lessons: {},
      c: 1,
      w: 0,
    }
    const back = parseImport(JSON.stringify(legacy))
    expect(Object.keys(back.words).sort()).toEqual(['family:ана', 'greetings:сәлем'])
    expect(back.words['greetings:сәлем']).toEqual({ l: 3, n: 5, c: 4, w: 1, due: 1000, t: 500 })
    expect(back.words['family:ана']).toEqual({ l: 1, n: 1, c: 1, w: 0, due: 2000, t: 600 })
    // ответ по id из новых данных попадает в ту же запись прогресса
    const next = gradeWord(back, 'greetings:сәлем', true, T0)
    expect(next.words['greetings:сәлем'].n).toBe(6)
    expect(Object.keys(next.words).sort()).toEqual(['family:ана', 'greetings:сәлем'])
  })

  it('parseImport бросает Error с понятным текстом', () => {
    expect(() => parseImport('не json')).toThrow(Error)
    expect(() => parseImport('')).toThrow(/JSON/)
    expect(() => parseImport('42')).toThrow(/формат/)
    expect(() => parseImport('[]')).toThrow(/формат/)
    expect(() => parseImport('{"v":2}')).toThrow(/формат/)
    try {
      parseImport('{"v":99}')
      expect.unreachable('должно было бросить')
    } catch (err) {
      expect(err).toBeInstanceOf(Error)
      expect((err as Error).message.length).toBeGreaterThan(5)
    }
  })
})

describe('loadState и saveState', () => {
  it('сохраняет и читает состояние через переданное хранилище', () => {
    const s = completeLesson(gradeWord(blankState(), 'a:b', true, T0), 'a', 0, 90)
    const mem = memoryStorage()
    saveState(s, mem)
    expect(mem.data.has(STORE_KEY)).toBe(true)
    expect(JSON.parse(mem.data.get(STORE_KEY) ?? '')).toEqual(s)
    expect(loadState(mem)).toEqual(s)
  })

  it('пустое, битое или чужое хранилище даёт blankState', () => {
    expect(loadState(memoryStorage())).toEqual(blankState())
    expect(loadState(memoryStorage({ [STORE_KEY]: '{битый json' }))).toEqual(blankState())
    expect(loadState(memoryStorage({ [STORE_KEY]: JSON.stringify({ v: 2 }) }))).toEqual(blankState())
  })

  it('читает старый формат из хранилища с дефолтами', () => {
    const legacy = {
      v: 1,
      theme: 'light',
      goal: 15,
      xp: 30,
      streak: 2,
      lastDay: D1,
      days: { [D1]: 3 },
      words: {},
      lessons: { 'a-1': { done: true, best: 60 } },
      c: 3,
      w: 0,
    }
    const loaded = loadState(memoryStorage({ [STORE_KEY]: JSON.stringify(legacy) }))
    expect(loaded).toMatchObject({ ...legacy, lang: 'ru', hidePunct: true })
  })

  it('ошибки хранилища не роняют приложение', () => {
    const brokenRead = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
    }
    expect(loadState(brokenRead)).toEqual(blankState())
    const brokenWrite = {
      setItem: (): void => {
        throw new Error('quota')
      },
    }
    expect(() => saveState(blankState(), brokenWrite)).not.toThrow()
    // без localStorage (Node) функции тоже работают
    expect(loadState().v).toBe(1)
    expect(() => saveState(blankState())).not.toThrow()
  })
})

describe('hasSavedState', () => {
  it('true, если в хранилище есть сохранение, иначе false', () => {
    expect(hasSavedState(memoryStorage())).toBe(false)
    expect(hasSavedState(memoryStorage({ other: 'x' }))).toBe(false)
    expect(hasSavedState(memoryStorage({ [STORE_KEY]: '{}' }))).toBe(true)
  })

  it('ошибка хранилища даёт false', () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
    }
    expect(hasSavedState(broken)).toBe(false)
  })
})

const WORD_JSON = '{"l":1,"n":1,"c":1,"w":0,"due":0,"t":0}'

describe('loadSnapshot: статус загрузки', () => {
  it('различает пустое, распознанное и нераспознанное сохранение', () => {
    expect(loadSnapshot(memoryStorage())).toEqual({ status: 'empty', state: blankState(), raw: null })

    const s = completeLesson(gradeWord(blankState(), 'a:b', true, T0), 'a', 0, 90)
    const text = JSON.stringify(s)
    const mem = memoryStorage({ [STORE_KEY]: text })
    const ok = loadSnapshot(mem)
    expect(ok.status).toBe('ok')
    expect(ok.state).toEqual(s)
    expect(ok.raw).toBe(text)
    expect(loadState(mem)).toEqual(s)
  })

  it('битый JSON и неизвестная версия дают unrecognized и возвращают исходную строку', () => {
    for (const raw of ['{битый json', '42', 'null', '[]', JSON.stringify({ v: 2, xp: 500 }), '{"version":1}']) {
      const mem = memoryStorage({ [STORE_KEY]: raw })
      const res = loadSnapshot(mem)
      expect(res.status).toBe('unrecognized')
      expect(res.state).toEqual(blankState())
      expect(res.raw).toBe(raw)
      // сама загрузка ничего не пишет в хранилище
      expect(mem.data.get(STORE_KEY)).toBe(raw)
      expect(mem.data.has(BACKUP_KEY)).toBe(false)
      expect(mem.data.has(UNRECOGNIZED_KEY)).toBe(false)
    }
  })

  it('ошибка чтения хранилища даёт пустой статус', () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error('denied')
      },
    }
    expect(loadSnapshot(broken)).toEqual({ status: 'empty', state: blankState(), raw: null })
  })
})

describe('защита нераспознанного сохранения: отдельный ключ сырья', () => {
  it('loadForBoot не затирает битый JSON и неизвестную версию, а копирует сырьё в отдельный ключ', () => {
    for (const raw of ['{битый json', JSON.stringify({ v: 2, xp: 500 }), JSON.stringify({ v: 99 }), 'не json']) {
      const mem = memoryStorage({ [STORE_KEY]: raw })
      const res = loadForBoot(mem)
      expect(res.status).toBe('unrecognized')
      expect(res.state).toEqual(blankState())
      expect(res.raw).toBe(raw)
      expect(res.rawSaved).toBe(true)
      // исходное сохранение на месте, копия — в отдельном ключе, бэкап не тронут
      expect(mem.data.get(STORE_KEY)).toBe(raw)
      expect(mem.data.get(UNRECOGNIZED_KEY)).toBe(raw)
      expect(readRawState(mem)).toBe(raw)
      expect(readUnrecognized(mem)).toBe(raw)
      expect(mem.data.has(BACKUP_KEY)).toBe(false)
    }
  })

  it('loadForBoot не создаёт копий для пустого и распознанного сохранения', () => {
    const empty = memoryStorage()
    expect(loadForBoot(empty)).toMatchObject({ status: 'empty', rawSaved: false })
    expect(empty.data.has(UNRECOGNIZED_KEY)).toBe(false)
    expect(empty.data.has(BACKUP_KEY)).toBe(false)

    const mem = memoryStorage({ [STORE_KEY]: JSON.stringify(blankState({ xp: 10 })) })
    const res = loadForBoot(mem)
    expect(res.status).toBe('ok')
    expect(res.rawSaved).toBe(false)
    expect(res.state.xp).toBe(10)
    expect(mem.data.has(UNRECOGNIZED_KEY)).toBe(false)
    expect(mem.data.has(BACKUP_KEY)).toBe(false)
  })

  it('занятый бэкап после прошлого импорта или сброса не мешает сохранить сырьё', () => {
    const oldBackup = JSON.stringify(blankState({ xp: 7 }))
    const mem = memoryStorage({ [STORE_KEY]: '{битый', [BACKUP_KEY]: oldBackup })
    const res = loadForBoot(mem)
    expect(res.status).toBe('unrecognized')
    expect(res.rawSaved).toBe(true)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{битый')
    expect(mem.data.get(BACKUP_KEY)).toBe(oldBackup)
    expect(mem.data.get(STORE_KEY)).toBe('{битый')
  })

  it('не затирает уже занятую копию сырья и честно сообщает rawSaved = false', () => {
    const mem = memoryStorage({ [STORE_KEY]: '{битый 1' })
    expect(loadForBoot(mem).rawSaved).toBe(true)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{битый 1')

    mem.data.set(STORE_KEY, '{битый 2')
    const second = loadForBoot(mem)
    expect(second.status).toBe('unrecognized')
    expect(second.raw).toBe('{битый 2')
    expect(second.rawSaved).toBe(false)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{битый 1')
    expect(mem.data.get(STORE_KEY)).toBe('{битый 2')

    expect(preserveUnrecognized('{битый 1', mem)).toBe(true)
    expect(preserveUnrecognized('{битый 3', mem)).toBe(false)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{битый 1')
  })

  it('preserveUnrecognized и ensureUnrecognized не бросают при ошибке записи', () => {
    const broken = {
      getItem: (): string | null => null,
      setItem: (): void => {
        throw new Error('quota')
      },
    }
    expect(preserveUnrecognized('x', broken)).toBe(false)
    expect(ensureUnrecognized('x', broken)).toBe(false)
    expect(readUnrecognized(broken)).toBeNull()
    expect(readBackup(broken)).toBeNull()
    expect(readRawState(memoryStorage())).toBeNull()
    expect(loadForBoot(broken)).toMatchObject({ status: 'empty', rawSaved: false })
  })

  it('ensureUnrecognized гарантирует копию перед явным действием, заменяя прежнее сырьё', () => {
    const mem = memoryStorage({ [UNRECOGNIZED_KEY]: '{старое' })
    expect(ensureUnrecognized('{новое', mem)).toBe(true)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{новое')
    expect(ensureUnrecognized('{новое', mem)).toBe(true)
  })

  it('backupState кладёт снимок состояния в резервный ключ, не трогая основное сохранение', () => {
    const mem = memoryStorage({ [STORE_KEY]: 'old', [UNRECOGNIZED_KEY]: 'raw' })
    const s = blankState({ xp: 42, goal: 40 })
    expect(backupState(s, mem)).toBe(true)
    expect(mem.data.get(BACKUP_KEY)).toBe(exportState(s))
    expect(mem.data.get(STORE_KEY)).toBe('old')
    // бэкап не пересекается с копией нераспознанного сырья
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('raw')

    const broken = {
      setItem: (): void => {
        throw new Error('quota')
      },
    }
    expect(backupState(s, broken)).toBe(false)
  })
})

describe('saveState: статус записи', () => {
  it('возвращает true при успешной записи и false при ошибке хранилища', () => {
    const mem = memoryStorage()
    const s = blankState({ xp: 10 })
    expect(saveState(s, mem)).toBe(true)
    expect(loadState(mem)).toEqual(s)
    expect(
      saveState(s, {
        setItem: (): void => {
          throw new Error('quota')
        },
      }),
    ).toBe(false)
  })
})

describe('applyChange: запись, запрет записи при unrecognized, бэкап и гонка вкладок', () => {
  it('обычный edit пишет в STORE_KEY, обновляет ревизию и не помечается rebased', () => {
    const s0 = blankState({ xp: 10 })
    const raw0 = exportState(s0)
    const mem = memoryStorage({ [STORE_KEY]: raw0 })
    const res = applyChange({
      kind: 'edit',
      current: s0,
      lastRaw: raw0,
      unrecognized: false,
      raw: null,
      edit: (s) => ({ ...s, xp: s.xp + 5 }),
      storage: mem,
    })
    expect(res.changed).toBe(true)
    expect(res.saved).toBe(true)
    expect(res.saveFailed).toBe(false)
    expect(res.rebased).toBe(false)
    expect(res.backupFailed).toBeNull()
    expect(res.state.xp).toBe(15)
    expect(res.lastRaw).toBe(exportState(res.state))
    expect(mem.data.get(STORE_KEY)).toBe(res.lastRaw)
    expect(loadState(mem).xp).toBe(15)
  })

  it('B1: пока сохранение не распознано, edit меняет только память и не пишет STORE_KEY', () => {
    const broken = '{битый json'
    const mem = memoryStorage({ [STORE_KEY]: broken, [UNRECOGNIZED_KEY]: broken })
    let storeWrites = 0
    let anyWrites = 0
    const tracking = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        anyWrites += 1
        if (key === STORE_KEY) storeWrites += 1
        mem.setItem(key, value)
      },
    }
    const current = blankState({ xp: 5 })
    const first = applyChange({
      kind: 'edit',
      current,
      lastRaw: broken,
      unrecognized: true,
      raw: broken,
      rawSaved: true,
      edit: (s) => ({ ...s, xp: s.xp + 10, lang: 'en', theme: 'dark' }),
      storage: tracking,
    })
    expect(first.changed).toBe(true)
    expect(first.saved).toBe(false)
    expect(first.saveFailed).toBe(false)
    expect(first.unrecognized).toBe(true)
    expect(first.raw).toBe(broken)
    expect(first.rawSaved).toBe(true)
    expect(first.lastRaw).toBe(broken)
    expect(first.state).toMatchObject({ xp: 15, lang: 'en', theme: 'dark' })
    expect(storeWrites).toBe(0)
    expect(anyWrites).toBe(0)
    expect(mem.data.get(STORE_KEY)).toBe(broken)

    // следующее действие поверх состояния в памяти тоже не пишет STORE_KEY
    const second = applyChange({
      kind: 'edit',
      current: first.state,
      lastRaw: first.lastRaw,
      unrecognized: first.unrecognized,
      raw: first.raw,
      rawSaved: first.rawSaved,
      edit: (s) => ({ ...s, xp: s.xp + 1 }),
      storage: tracking,
    })
    expect(second.state.xp).toBe(16)
    expect(second.unrecognized).toBe(true)
    expect(storeWrites).toBe(0)
    expect(anyWrites).toBe(0)
    expect(mem.data.get(STORE_KEY)).toBe(broken)
  })

  it('startOver сохраняет сырьё, перезаписывает STORE_KEY пустым состоянием и не удаляет копию', () => {
    const broken = '{битый'
    const oldBackup = 'old-backup'
    const mem = memoryStorage({ [STORE_KEY]: broken, [UNRECOGNIZED_KEY]: broken, [BACKUP_KEY]: oldBackup })
    const current = blankState({ lang: 'en', theme: 'dark' })
    const res = applyChange({
      kind: 'startOver',
      current,
      lastRaw: broken,
      unrecognized: true,
      raw: broken,
      rawSaved: true,
      storage: mem,
    })
    expect(res.changed).toBe(true)
    expect(res.saved).toBe(true)
    expect(res.saveFailed).toBe(false)
    expect(res.backupFailed).toBeNull()
    expect(res.unrecognized).toBe(false)
    expect(res.raw).toBeNull()
    expect(res.rawSaved).toBe(true)
    expect(loadState(mem)).toMatchObject({ v: 1, xp: 0, lang: 'en', theme: 'dark' })
    // сырьё и прежний бэкап не удалены
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe(broken)
    expect(mem.data.get(BACKUP_KEY)).toBe(oldBackup)
    expect(res.lastRaw).toBe(exportState(res.state))
    expect(mem.data.get(STORE_KEY)).toBe(res.lastRaw)
  })

  it('startOver гарантирует копию сырья, даже если в отдельном ключе лежало другое', () => {
    const mem = memoryStorage({ [STORE_KEY]: '{новое', [UNRECOGNIZED_KEY]: '{старое' })
    const res = applyChange({
      kind: 'startOver',
      current: blankState(),
      lastRaw: '{новое',
      unrecognized: true,
      raw: '{новое',
      rawSaved: false,
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(res.rawSaved).toBe(true)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{новое')
    expect(loadState(mem).v).toBe(1)
  })

  it('startOver отменяется, если сырьё не удалось сохранить: данные не тронуты', () => {
    const broken = '{битый'
    const mem = memoryStorage({ [STORE_KEY]: broken })
    let storeWrites = 0
    const failUnrecognized = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key === UNRECOGNIZED_KEY) throw new Error('quota')
        if (key === STORE_KEY) storeWrites += 1
        mem.setItem(key, value)
      },
    }
    const current = blankState({ xp: 3 })
    const res = applyChange({
      kind: 'startOver',
      current,
      lastRaw: broken,
      unrecognized: true,
      raw: broken,
      rawSaved: false,
      storage: failUnrecognized,
    })
    expect(res.changed).toBe(false)
    expect(res.saved).toBe(false)
    expect(res.backupFailed).toBe(true)
    expect(res.unrecognized).toBe(true)
    expect(res.raw).toBe(broken)
    expect(res.state).toBe(current)
    expect(storeWrites).toBe(0)
    expect(mem.data.get(STORE_KEY)).toBe(broken)
  })

  it('S2: reset без резервной копии не выполняется, текущие данные не тронуты', () => {
    const s = blankState({ xp: 50, lang: 'en', theme: 'dark' })
    const raw = exportState(s)
    const mem = memoryStorage({ [STORE_KEY]: raw })
    let storeWrites = 0
    const failBackup = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key === BACKUP_KEY) throw new Error('quota')
        if (key === STORE_KEY) storeWrites += 1
        mem.setItem(key, value)
      },
    }
    const res = applyChange({ kind: 'reset', current: s, lastRaw: raw, unrecognized: false, raw: null, storage: failBackup })
    expect(res.changed).toBe(false)
    expect(res.saved).toBe(false)
    expect(res.backupFailed).toBe(true)
    expect(res.saveFailed).toBe(false)
    expect(res.state).toBe(s)
    expect(res.lastRaw).toBe(raw)
    expect(storeWrites).toBe(0)
    expect(mem.data.get(STORE_KEY)).toBe(raw)
    expect(mem.data.has(BACKUP_KEY)).toBe(false)
    expect(loadState(mem)).toEqual(s)
  })

  it('reset с успешным бэкапом кладёт текущий прогресс в бэкап и сохраняет пустое состояние', () => {
    const s = blankState({ xp: 50, lang: 'en', theme: 'dark' })
    const raw = exportState(s)
    const mem = memoryStorage({ [STORE_KEY]: raw })
    const res = applyChange({ kind: 'reset', current: s, lastRaw: raw, unrecognized: false, raw: null, storage: mem })
    expect(res.saved).toBe(true)
    expect(res.backupFailed).toBe(false)
    expect(res.unrecognized).toBe(false)
    expect(mem.data.get(BACKUP_KEY)).toBe(raw)
    expect(loadState(mem)).toEqual({ ...blankState(), lang: 'en', theme: 'dark' })
    expect(res.lastRaw).toBe(mem.data.get(STORE_KEY))
  })

  it('S2: import без резервной копии не выполняется, данные не тронуты', () => {
    const s = blankState({ xp: 50, lang: 'ru', theme: 'light' })
    const raw = exportState(s)
    const imported = blankState({ xp: 999, goal: 40 })
    const mem = memoryStorage({ [STORE_KEY]: raw })
    let storeWrites = 0
    const failBackup = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key === BACKUP_KEY) throw new Error('quota')
        if (key === STORE_KEY) storeWrites += 1
        mem.setItem(key, value)
      },
    }
    const res = applyChange({
      kind: 'import',
      current: s,
      lastRaw: raw,
      unrecognized: false,
      raw: null,
      imported,
      storage: failBackup,
    })
    expect(res.changed).toBe(false)
    expect(res.saved).toBe(false)
    expect(res.backupFailed).toBe(true)
    expect(res.state).toBe(s)
    expect(storeWrites).toBe(0)
    expect(mem.data.get(STORE_KEY)).toBe(raw)
    expect(loadState(mem)).toEqual(s)
  })

  it('import с успешным бэкапом сохраняет импорт с языком и темой устройства', () => {
    const s = blankState({ xp: 50, lang: 'ru', theme: 'light' })
    const raw = exportState(s)
    const imported = blankState({ xp: 999, goal: 40, lang: 'en', theme: 'dark' })
    const mem = memoryStorage({ [STORE_KEY]: raw })
    const res = applyChange({
      kind: 'import',
      current: s,
      lastRaw: raw,
      unrecognized: false,
      raw: null,
      imported,
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(res.backupFailed).toBe(false)
    expect(mem.data.get(BACKUP_KEY)).toBe(raw)
    expect(loadState(mem)).toMatchObject({ xp: 999, goal: 40, lang: 'ru', theme: 'light' })
  })

  it('reset при нераспознанном сохранении не трогает BACKUP_KEY, сохраняет сырьё и перезаписывает STORE_KEY', () => {
    const broken = '{битый'
    const goodBackup = JSON.stringify(blankState({ xp: 777 }))
    const s = blankState({ xp: 30, lang: 'en' })
    const mem = memoryStorage({ [STORE_KEY]: broken, [UNRECOGNIZED_KEY]: broken, [BACKUP_KEY]: goodBackup })
    const res = applyChange({
      kind: 'reset',
      current: s,
      lastRaw: broken,
      unrecognized: true,
      raw: broken,
      rawSaved: true,
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(res.unrecognized).toBe(false)
    expect(res.backupFailed).toBeNull()
    // прежняя хорошая копия не затёрта пустым состоянием-заглушкой
    expect(mem.data.get(BACKUP_KEY)).toBe(goodBackup)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe(broken)
    expect(loadState(mem)).toMatchObject({ xp: 0, lang: 'en' })
    expect(res.lastRaw).toBe(mem.data.get(STORE_KEY))
  })

  it('import при нераспознанном сохранении не трогает BACKUP_KEY, сохраняет сырьё и применяет файл', () => {
    const broken = '{битый'
    const goodBackup = JSON.stringify(blankState({ xp: 555 }))
    const imported = blankState({ xp: 120, goal: 40, lang: 'en', theme: 'dark' })
    const mem = memoryStorage({ [STORE_KEY]: broken, [UNRECOGNIZED_KEY]: broken, [BACKUP_KEY]: goodBackup })
    const res = applyChange({
      kind: 'import',
      current: blankState({ xp: 5, lang: 'en', theme: 'dark' }),
      lastRaw: broken,
      unrecognized: true,
      raw: broken,
      rawSaved: true,
      imported,
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(res.unrecognized).toBe(false)
    expect(res.backupFailed).toBeNull()
    expect(mem.data.get(BACKUP_KEY)).toBe(goodBackup)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe(broken)
    // язык и тема — с устройства, прогресс — из файла
    expect(loadState(mem)).toMatchObject({ xp: 120, goal: 40, lang: 'en', theme: 'dark' })
    expect(res.lastRaw).toBe(mem.data.get(STORE_KEY))
  })

  it('reset при чужой битой записи (unrecognized: false) бэкапит состояние в памяти и сохраняет мусор в UNRECOGNIZED_KEY', () => {
    const corrupted = '{мусор от другой вкладки'
    const s = blankState({ xp: 50, lang: 'en' })
    const mem = memoryStorage({ [STORE_KEY]: corrupted })
    const res = applyChange({
      kind: 'reset',
      current: s,
      lastRaw: exportState(s),
      unrecognized: false,
      raw: null,
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(res.unrecognized).toBe(false)
    expect(res.backupFailed).toBe(false)
    expect(mem.data.get(BACKUP_KEY)).toBe(exportState(s))
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe(corrupted)
    expect(loadState(mem)).toMatchObject({ xp: 0, lang: 'en' })
    expect(res.lastRaw).toBe(mem.data.get(STORE_KEY))
  })

  it('import при чужой битой записи (unrecognized: false) бэкапит состояние в памяти и сохраняет мусор в UNRECOGNIZED_KEY', () => {
    const corrupted = '{мусор от другой вкладки'
    const s = blankState({ xp: 50, lang: 'ru', theme: 'light' })
    const imported = blankState({ xp: 300, goal: 40 })
    const mem = memoryStorage({ [STORE_KEY]: corrupted })
    const res = applyChange({
      kind: 'import',
      current: s,
      lastRaw: exportState(s),
      unrecognized: false,
      raw: null,
      imported,
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(res.unrecognized).toBe(false)
    expect(res.backupFailed).toBe(false)
    expect(mem.data.get(BACKUP_KEY)).toBe(exportState(s))
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe(corrupted)
    expect(loadState(mem)).toMatchObject({ xp: 300, goal: 40, lang: 'ru', theme: 'light' })
    expect(res.lastRaw).toBe(mem.data.get(STORE_KEY))
  })

  it('S3: гонка двух вкладок — перед записью берётся свежая ревизия, обе правки сохраняются', () => {
    const startState = blankState({ xp: 10 })
    const raw0 = exportState(startState)
    const mem = memoryStorage({ [STORE_KEY]: raw0 })

    // Обе вкладки прочитали одно и то же сохранение.
    const tabA = { current: loadSnapshot(mem).state, lastRaw: raw0 }
    const tabB = { current: loadSnapshot(mem).state, lastRaw: raw0 }

    // Вкладка A отвечает на слово и пишет своё состояние.
    const a = applyChange({
      kind: 'edit',
      current: tabA.current,
      lastRaw: tabA.lastRaw,
      unrecognized: false,
      raw: null,
      edit: (s) => gradeWord(s, 'a:1', true, T0),
      storage: mem,
    })
    expect(a.saved).toBe(true)
    expect(a.rebased).toBe(false)
    expect(a.state.xp).toBe(20)
    tabA.current = a.state
    tabA.lastRaw = a.lastRaw ?? tabA.lastRaw

    // Вкладка B ещё не получила storage-событие и работает со старым снимком.
    const b = applyChange({
      kind: 'edit',
      current: tabB.current,
      lastRaw: tabB.lastRaw,
      unrecognized: false,
      raw: null,
      edit: (s) => gradeWord(s, 'b:2', true, T0),
      storage: mem,
    })
    expect(b.saved).toBe(true)
    expect(b.rebased).toBe(true)
    expect(b.state.xp).toBe(30)
    expect(b.state.words['a:1']).toBeDefined()
    expect(b.state.words['b:2']).toBeDefined()
    expect(loadState(mem)).toEqual(b.state)

    // Вкладка A получает storage-событие: принимает свежую ревизию без записи обратно.
    const received = loadSnapshot(mem)
    expect(received.status).toBe('ok')
    expect(received.state).toEqual(b.state)
    expect(received.raw).toBe(b.lastRaw)
    const after = applyChange({
      kind: 'edit',
      current: received.state,
      lastRaw: received.raw,
      unrecognized: false,
      raw: null,
      edit: (s) => ({ ...s, xp: s.xp + 1 }),
      storage: mem,
    })
    expect(after.rebased).toBe(false)
    expect(after.state.xp).toBe(31)
  })

  it('S3: если другая вкладка очистила STORE_KEY, правка применяется к пустому состоянию с языком вкладки', () => {
    const oldRaw = exportState(blankState({ xp: 50 }))
    const mem = memoryStorage()
    const res = applyChange({
      kind: 'edit',
      current: blankState({ xp: 50, lang: 'en', theme: 'dark' }),
      lastRaw: oldRaw,
      unrecognized: false,
      raw: null,
      edit: (s) => ({ ...s, xp: s.xp + 1 }),
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(res.rebased).toBe(true)
    expect(res.state).toMatchObject({ xp: 1, lang: 'en', theme: 'dark' })
  })

  it('edit при ошибке записи оставляет прогресс в памяти и сообщает saveFailed', () => {
    const s = blankState({ xp: 10 })
    const raw = exportState(s)
    const brokenWrite = {
      getItem: (): string | null => raw,
      setItem: (): void => {
        throw new Error('quota')
      },
    }
    const res = applyChange({
      kind: 'edit',
      current: s,
      lastRaw: raw,
      unrecognized: false,
      raw: null,
      edit: (x) => ({ ...x, xp: 20 }),
      storage: brokenWrite,
    })
    expect(res.state.xp).toBe(20)
    expect(res.changed).toBe(true)
    expect(res.saved).toBe(false)
    expect(res.saveFailed).toBe(true)
    expect(res.lastRaw).toBe(raw)
  })

  it('edit переходит в режим unrecognized, если другая вкладка записала нечитаемые данные', () => {
    const corrupted = '{битый от другой вкладки'
    const mem = memoryStorage({ [STORE_KEY]: corrupted })
    const s = blankState({ xp: 10 })
    const res = applyChange({
      kind: 'edit',
      current: s,
      lastRaw: exportState(s),
      unrecognized: false,
      raw: null,
      edit: (x) => ({ ...x, xp: 15 }),
      storage: mem,
    })
    expect(res.unrecognized).toBe(true)
    expect(res.raw).toBe(corrupted)
    expect(res.rawSaved).toBe(true)
    expect(res.saved).toBe(false)
    expect(res.state.xp).toBe(15)
    expect(mem.data.get(STORE_KEY)).toBe(corrupted)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe(corrupted)
  })
})

describe('resetStoredProgress для ErrorBoundary', () => {
  it('кладёт валидный прогресс в бэкап и сохраняет пустое состояние с языком и темой', () => {
    const s = blankState({ xp: 70, lang: 'en', theme: 'dark' })
    const raw = exportState(s)
    const mem = memoryStorage({ [STORE_KEY]: raw })
    expect(resetStoredProgress(mem)).toBe(true)
    expect(mem.data.get(BACKUP_KEY)).toBe(raw)
    expect(loadState(mem)).toMatchObject({ xp: 0, lang: 'en', theme: 'dark' })
  })

  it('без резервной копии данные не трогает', () => {
    const s = blankState({ xp: 70 })
    const raw = exportState(s)
    const mem = memoryStorage({ [STORE_KEY]: raw })
    const failBackup = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key === BACKUP_KEY) throw new Error('quota')
        mem.setItem(key, value)
      },
    }
    expect(resetStoredProgress(failBackup)).toBe(false)
    expect(mem.data.get(STORE_KEY)).toBe(raw)
    expect(mem.data.has(BACKUP_KEY)).toBe(false)
  })

  it('сырьё нераспознанного сохранения сохраняет в отдельный ключ и не удаляет', () => {
    const mem = memoryStorage({ [STORE_KEY]: '{битый' })
    expect(resetStoredProgress(mem)).toBe(true)
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{битый')
    expect(loadState(mem).v).toBe(1)
  })
})

describe('импорт: размер, опасные ключи и цель дня', () => {
  it('отклоняет файл больше лимита до разбора JSON', () => {
    const huge = '{' + 'x'.repeat(IMPORT_LIMIT + 1)
    expect(() => parseImport(huge)).toThrow(/больш/)
    expect(() => parseImport('x'.repeat(IMPORT_LIMIT + 1))).toThrow(/больш/)
    // строка в пределах лимита доходит до разбора JSON
    expect(() => parseImport('x'.repeat(IMPORT_LIMIT))).toThrow(/JSON/)
  })

  it('игнорирует __proto__ и родственные ключи в словарях и не загрязняет прототип', () => {
    const json =
      '{"v":1,"goal":20,' +
      '"days":{"__proto__":5,"' + D1 + '":3,"constructor":7,"prototype":8},' +
      '"words":{"__proto__":' + WORD_JSON + ',"ok:w":' + WORD_JSON + ',"constructor":' + WORD_JSON + ',"prototype":' + WORD_JSON + '},' +
      '"lessons":{"__proto__":{"done":true,"best":80},"ok-1":{"done":true,"best":70},"constructor":{"done":true,"best":10},"prototype":{"done":true,"best":20}},' +
      '"games":{"__proto__":{"plays":1,"best":5},"pairs":{"plays":2,"best":{"6":10}},"constructor":{"plays":1}},' +
      '"tests":{"__proto__":{"best":80,"last":80,"attempts":1,"passed":true,"at":1,"seen":[]}}}'
    const s = parseImport(json)

    expect(Object.getPrototypeOf(s.days)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(s.words)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(s.lessons)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(s.games)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(s.tests)).toBe(Object.prototype)

    for (const dict of [s.days, s.words, s.lessons, s.games, s.tests] as Record<string, unknown>[]) {
      expect(Object.hasOwn(dict, '__proto__')).toBe(false)
      expect(Object.hasOwn(dict, 'constructor')).toBe(false)
      expect(Object.hasOwn(dict, 'prototype')).toBe(false)
    }

    expect(s.days).toEqual({ [D1]: 3 })
    expect(Object.keys(s.words)).toEqual(['ok:w'])
    expect(s.words['ok:w']).toEqual({ l: 1, n: 1, c: 1, w: 0, due: 0, t: 0 })
    expect(Object.keys(s.lessons)).toEqual(['ok-1'])
    expect(s.lessons['ok-1']).toEqual({ done: true, best: 70 })
    expect(Object.keys(s.games)).toEqual(['pairs'])
    expect(s.games.pairs).toEqual({ best: { '6': 10 }, plays: 2, endless: 0 })
    expect(s.tests).toEqual({})

    // глобальный прототип не тронут
    const probe = {} as Record<string, unknown>
    expect(probe.done).toBeUndefined()
    expect(probe.best).toBeUndefined()
    expect(probe.plays).toBeUndefined()
    expect(Object.getPrototypeOf(probe)).toBe(Object.prototype)
  })

  it('goal зажимается в диапазон 1–200, неверная цель заменяется значением по умолчанию', () => {
    const goalOf = (goal: unknown) => normalizeState({ ...blankState(), goal } as unknown)?.goal
    expect(GOAL_MIN).toBe(1)
    expect(goalOf(20)).toBe(20)
    expect(goalOf(GOAL_MIN)).toBe(GOAL_MIN)
    expect(goalOf(2)).toBe(2)
    expect(goalOf(4)).toBe(4)
    expect(goalOf(0.4)).toBe(GOAL_MIN)
    expect(goalOf(7.6)).toBe(8)
    expect(goalOf(GOAL_MAX)).toBe(GOAL_MAX)
    expect(goalOf(300)).toBe(GOAL_MAX)
    expect(goalOf(1_000_000)).toBe(GOAL_MAX)
    expect(goalOf(0)).toBe(20)
    expect(goalOf(-10)).toBe(20)
    expect(goalOf('много')).toBe(20)
    expect(goalOf(Number.NaN)).toBe(20)
    expect(goalOf(Number.POSITIVE_INFINITY)).toBe(20)

    expect(parseImport(JSON.stringify({ v: 1, goal: 9999 })).goal).toBe(GOAL_MAX)
    expect(parseImport(JSON.stringify({ v: 1, goal: 1 })).goal).toBe(1)
    expect(parseImport(JSON.stringify({ v: 1, goal: 2 })).goal).toBe(2)
    expect(parseImport(JSON.stringify({ v: 1, goal: -3 })).goal).toBe(20)
    expect(GOAL_MIN).toBeLessThan(GOAL_MAX)
  })
})

describe('seen теста уровня без учёта регистра', () => {
  const seenState = (seen: unknown) => ({
    ...blankState(),
    tests: {
      a1: { best: 80, last: 80, attempts: 1, passed: true, at: T0, seen },
    },
  })

  it('приводит id показанных вопросов к нижнему регистру и отбрасывает не-строки', () => {
    const raw = seenState(['greetings:Сәлем', 'a1-01', 7, null, 'Family:АНА', ''])
    const s = normalizeState(raw)
    expect(s?.tests.a1.seen).toEqual(['greetings:сәлем', 'a1-01', 'family:ана', ''])
    // повторная нормализация ничего не меняет — идемпотентность
    expect(normalizeState(s)).toEqual(s)
    expect(normalizeState(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })

  it('сохраняет порядок и ограничение SEEN_LIMIT = 40 после приведения регистра', () => {
    const many = Array.from({ length: 60 }, (_, i) => 'A1-' + i)
    const s = normalizeState(seenState(many))
    expect(s?.tests.a1.seen).toHaveLength(40)
    expect(s?.tests.a1.seen[0]).toBe('a1-20')
    expect(s?.tests.a1.seen[39]).toBe('a1-59')
  })

  it('нормализует seen на всех путях чтения: loadSnapshot, loadState, loadForBoot и импорт', () => {
    const raw = JSON.stringify(seenState(['greetings:Сәлем', 'a1-01']))
    const mem = memoryStorage({ [STORE_KEY]: raw })
    for (const state of [loadSnapshot(mem).state, loadState(mem), loadForBoot(mem).state, parseImport(raw)]) {
      expect(state.tests.a1.seen).toEqual(['greetings:сәлем', 'a1-01'])
    }
  })

  it('completeLevelTest записывает новые id в нижнем регистре', () => {
    const first = completeLevelTest(blankState(), 'a1', 60, ['greetings:Сәлем', 'A1-01'], T0)
    expect(first.tests.a1.seen).toEqual(['greetings:сәлем', 'a1-01'])
    const second = completeLevelTest(first, 'a1', 70, ['Greetings:Ана'], T0 + 1000)
    expect(second.tests.a1.seen).toEqual(['greetings:сәлем', 'a1-01', 'greetings:ана'])
  })

  it('после миграции buildLevelTest на первой попытке не включает показанные ранее слова', () => {
    // Курс из одной темы; слова — с исходным написанием kk, id — в нижнем регистре.
    const wordOf = (kk: string): Word => ({
      id: 'greetings:' + kk.toLowerCase(),
      catId: 'greetings',
      kk,
      ex: 'Бұл ' + kk + '.',
      ru: { w: 'слово ' + kk, ex: 'Это пример ' + kk + '.' },
      en: { w: 'word ' + kk, ex: 'This is example ' + kk + '.' },
    })
    const words = [wordOf('Сәлем'), wordOf('Қалам'), wordOf('Дәптер'), wordOf('Кітап'), wordOf('Үстел')]
    const bankItem = (i: number): LevelTestItem => ({
      id: 'a1-0' + i,
      kind: 'grammar',
      topic: 'plural',
      q: { ru: 'Вопрос ' + i, en: 'Question ' + i },
      options: { kk: ['бір' + i, 'екі' + i, 'үш' + i, 'төрт' + i] },
      correct: 0,
      why: { ru: 'Потому', en: 'Because' },
    })
    const bank: LevelTest = { id: 'a1', size: 10, pass: 70, items: [1, 2, 3, 4].map(bankItem) }
    // rng, сохраняющий порядок перемешивания: первым в новой выборке идёт слово «Сәлем».
    const rng = () => 0.999999

    const migrated = normalizeState(seenState(['greetings:Сәлем', 'a1-01']))
    expect(migrated?.tests.a1.seen).toEqual(['greetings:сәлем', 'a1-01'])
    const after = buildLevelTest(bank, words, migrated?.tests.a1.seen ?? [], rng)
    expect(after.some((q) => q.key === 'greetings:сәлем')).toBe(false)

    // Без миграции старый id со строчной и заглавной не совпал бы с новым, и слово попало бы в вопросы.
    const before = buildLevelTest(bank, words, ['greetings:Сәлем', 'a1-01'], rng)
    expect(before.some((q) => q.key === 'greetings:сәлем')).toBe(true)
  })
})

describe('очистка объявленных достижений при сбросе, импорте и «начать заново»', () => {
  const announced = JSON.stringify({ v: 1, ids: ['firstLesson', 'words100'] })

  function removableStorage(initial: Record<string, string> = {}) {
    const data = new Map<string, string>(Object.entries(initial))
    return {
      data,
      getItem: (key: string): string | null => data.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        data.set(key, value)
      },
      removeItem: (key: string): void => {
        data.delete(key)
      },
    }
  }

  it('reset, import и startOver удаляют ключ достижений', () => {
    const s = blankState({ xp: 50 })
    const raw = exportState(s)

    const memReset = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const resetRes = applyChange({ kind: 'reset', current: s, lastRaw: raw, unrecognized: false, raw: null, storage: memReset })
    expect(resetRes.saved).toBe(true)
    expect(memReset.data.has(ACHIEVEMENTS_KEY)).toBe(false)
    expect(memReset.data.has(BACKUP_KEY)).toBe(true)

    const memImport = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const importRes = applyChange({
      kind: 'import',
      current: s,
      lastRaw: raw,
      unrecognized: false,
      raw: null,
      imported: blankState({ xp: 900 }),
      storage: memImport,
    })
    expect(importRes.saved).toBe(true)
    expect(memImport.data.has(ACHIEVEMENTS_KEY)).toBe(false)
    expect(loadState(memImport).xp).toBe(900)

    const memStart = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const startRes = applyChange({ kind: 'startOver', current: s, lastRaw: raw, unrecognized: false, raw: null, storage: memStart })
    expect(startRes.saved).toBe(true)
    expect(memStart.data.has(ACHIEVEMENTS_KEY)).toBe(false)
    expect(loadState(memStart).xp).toBe(0)
  })

  it('при saveFailed состояние заменено в памяти, ключ достижений тоже очищен', () => {
    const s = blankState({ xp: 50 })
    const raw = exportState(s)
    const mem = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const failSave = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key === STORE_KEY) throw new Error('quota')
        mem.setItem(key, value)
      },
      removeItem: (key: string): void => mem.removeItem(key),
    }
    const res = applyChange({ kind: 'reset', current: s, lastRaw: raw, unrecognized: false, raw: null, storage: failSave })
    expect(res.saveFailed).toBe(true)
    expect(res.saved).toBe(false)
    expect(res.changed).toBe(true)
    expect(res.state.xp).toBe(0)
    expect(mem.data.has(ACHIEVEMENTS_KEY)).toBe(false)
    expect(mem.data.get(STORE_KEY)).toBe(raw)
  })

  it('при backupFailed действие отменено и ключ достижений остаётся на месте', () => {
    const s = blankState({ xp: 50 })
    const raw = exportState(s)
    for (const kind of ['reset', 'import', 'startOver'] as const) {
      const mem = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
      const failBackup = {
        getItem: (key: string): string | null => mem.getItem(key),
        setItem: (key: string, value: string): void => {
          if (key === BACKUP_KEY) throw new Error('quota')
          mem.setItem(key, value)
        },
        removeItem: (key: string): void => mem.removeItem(key),
      }
      const res = applyChange({
        kind,
        current: s,
        lastRaw: raw,
        unrecognized: false,
        raw: null,
        imported: blankState({ xp: 900 }),
        storage: failBackup,
      })
      expect(res.backupFailed, kind).toBe(true)
      expect(res.changed, kind).toBe(false)
      expect(mem.data.has(ACHIEVEMENTS_KEY), kind).toBe(true)
      expect(mem.data.get(ACHIEVEMENTS_KEY), kind).toBe(announced)
      expect(mem.data.get(STORE_KEY), kind).toBe(raw)
    }
  })

  it('edit не трогает ключ достижений', () => {
    const s = blankState({ xp: 10 })
    const raw = exportState(s)
    const mem = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const res = applyChange({
      kind: 'edit',
      current: s,
      lastRaw: raw,
      unrecognized: false,
      raw: null,
      edit: (x) => ({ ...x, xp: 20 }),
      storage: mem,
    })
    expect(res.saved).toBe(true)
    expect(mem.data.get(ACHIEVEMENTS_KEY)).toBe(announced)

    // при ошибке записи edit ключ достижений тоже не трогает
    const failWrite = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key !== BACKUP_KEY) throw new Error('quota')
        mem.setItem(key, value)
      },
      removeItem: (key: string): void => mem.removeItem(key),
    }
    const failed = applyChange({
      kind: 'edit',
      current: s,
      lastRaw: raw,
      unrecognized: false,
      raw: null,
      edit: (x) => ({ ...x, xp: 30 }),
      storage: failWrite,
    })
    expect(failed.saveFailed).toBe(true)
    expect(mem.data.get(ACHIEVEMENTS_KEY)).toBe(announced)
  })

  it('resetStoredProgress удаляет ключ достижений в обеих ветках успеха и не трогает при отказе', () => {
    const s = blankState({ xp: 70, lang: 'en' })
    const raw = exportState(s)

    const mem = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    expect(resetStoredProgress(mem)).toBe(true)
    expect(mem.data.has(ACHIEVEMENTS_KEY)).toBe(false)
    expect(mem.data.get(BACKUP_KEY)).toBe(raw)

    const memBad = removableStorage({ [STORE_KEY]: '{битый', [ACHIEVEMENTS_KEY]: announced })
    expect(resetStoredProgress(memBad)).toBe(true)
    expect(memBad.data.has(ACHIEVEMENTS_KEY)).toBe(false)
    expect(memBad.data.get(UNRECOGNIZED_KEY)).toBe('{битый')

    const memFail = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const failBackup = {
      getItem: (key: string): string | null => memFail.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key === BACKUP_KEY) throw new Error('quota')
        memFail.setItem(key, value)
      },
      removeItem: (key: string): void => memFail.removeItem(key),
    }
    expect(resetStoredProgress(failBackup)).toBe(false)
    expect(memFail.data.has(ACHIEVEMENTS_KEY)).toBe(true)
    expect(memFail.data.get(ACHIEVEMENTS_KEY)).toBe(announced)
    expect(memFail.data.get(STORE_KEY)).toBe(raw)
  })

  it('хранилище без removeItem не ломает сброс и оставляет ключ', () => {
    const s = blankState({ xp: 50 })
    const raw = exportState(s)
    const mem = memoryStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const res = applyChange({ kind: 'reset', current: s, lastRaw: raw, unrecognized: false, raw: null, storage: mem })
    expect(res.saved).toBe(true)
    expect(mem.data.get(ACHIEVEMENTS_KEY)).toBe(announced)
    expect(() => clearAnnounced(mem)).not.toThrow()
    expect(() => clearAnnounced(undefined)).not.toThrow()
  })

  it('хранилище с бросающим removeItem не даёт исключений', () => {
    const s = blankState({ xp: 50 })
    const raw = exportState(s)
    const mem = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const throwing = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => mem.setItem(key, value),
      removeItem: (): void => {
        throw new Error('denied')
      },
    }
    expect(() => clearAnnounced(throwing)).not.toThrow()
    const run = () => applyChange({ kind: 'reset', current: s, lastRaw: raw, unrecognized: false, raw: null, storage: throwing })
    expect(run).not.toThrow()
    expect(run().saved).toBe(true)
    expect(mem.data.get(ACHIEVEMENTS_KEY)).toBe(announced)

    const mem2 = removableStorage({ [STORE_KEY]: raw, [ACHIEVEMENTS_KEY]: announced })
    const throwingReset = {
      getItem: (key: string): string | null => mem2.getItem(key),
      setItem: (key: string, value: string): void => mem2.setItem(key, value),
      removeItem: (): void => {
        throw new Error('denied')
      },
    }
    expect(resetStoredProgress(throwingReset)).toBe(true)
    expect(mem2.data.get(ACHIEVEMENTS_KEY)).toBe(announced)
    expect(mem2.data.has(BACKUP_KEY)).toBe(true)
  })
})

describe('крайние значения импорта и сохранения: даты, числа, прототипы', () => {
  it('normalizeState отбрасывает даты вне диапазона Date и не даёт RangeError', () => {
    const raw = {
      ...blankState(),
      lastDay: '2026-02-30',
      days: { [D1]: 2, '2026-02-30': 1, '9999-99-99': 1, '2026-1-1': 1 },
      freeze: { day: '2026-01-09', at: MAX_TIME },
      words: {
        ok: { l: 1, n: 1, c: 1, w: 0, due: MAX_TIME, t: 0 },
        hugeDue: { l: 1, n: 1, c: 1, w: 0, due: MAX_TIME + 1, t: 100 },
        negT: { l: 1, n: 1, c: 1, w: 0, due: 100, t: -1 },
      },
      tests: {
        a1: { best: 50, last: 40, attempts: 1, passed: false, at: MAX_TIME, seen: [] },
        b1: { best: 50, last: 40, attempts: 1, passed: false, at: MAX_TIME + 1, seen: [] },
        b2: { best: 50, last: 40, attempts: 1, passed: false, at: -1, seen: [] },
      },
    }
    const s = normalizeState(raw)
    expect(s?.lastDay).toBe('')
    expect(s?.days).toEqual({ [D1]: 2 })
    expect(s?.freeze).toEqual({ day: '2026-01-09', at: MAX_TIME })
    expect(Object.keys(s?.words ?? {})).toEqual(['ok'])
    expect(Object.keys(s?.tests ?? {})).toEqual(['a1'])
    for (const t of Object.values(s?.tests ?? {})) {
      expect(() => new Date(t.at)).not.toThrow()
      expect(Number.isNaN(new Date(t.at).getTime())).toBe(false)
    }
  })

  it('заморозка с датой вне диапазона Date сбрасывается в «не использована»', () => {
    for (const at of [MAX_TIME + 1, 1e300, -1, Infinity, -Infinity, NaN]) {
      expect(normalizeState({ ...blankState(), freeze: { day: '2026-01-09', at } })?.freeze).toBeNull()
    }
  })

  it('огромные и отрицательные числа зажимаются, счётчики не переполняются', () => {
    const raw = {
      ...blankState(),
      goal: 1e308,
      xp: 1e308,
      streak: 1e308,
      c: 1e308,
      w: 1e308,
      days: { [D1]: 1e308 },
      words: { 'a:1': { l: 1, n: 1e308, c: 1e308, w: 1e308, due: 1, t: 1 } },
      lessons: { 'a-1': { done: true, best: 1e308 } },
      tests: { a1: { best: 1e308, last: 1e308, attempts: 1e308, passed: true, at: 1, seen: [] } },
      games: { pairs: { best: { '6': 1e308 }, plays: 1e308, endless: 1e308 } },
    }
    const s = normalizeState(raw)
    expect(s?.goal).toBe(GOAL_MAX)
    expect(s?.xp).toBe(MAX_COUNT)
    expect(s?.streak).toBe(MAX_COUNT)
    expect(s?.c).toBe(MAX_COUNT)
    expect(s?.w).toBe(MAX_COUNT)
    expect(s?.days[D1]).toBe(MAX_COUNT)
    expect(s?.words['a:1']).toEqual({ l: 1, n: MAX_COUNT, c: MAX_COUNT, w: MAX_COUNT, due: 1, t: 1 })
    expect(s?.lessons['a-1'].best).toBe(100)
    expect(s?.tests.a1).toMatchObject({ best: 100, last: 100, attempts: MAX_COUNT })
    expect(s?.games.pairs).toEqual({ best: { '6': MAX_COUNT }, plays: MAX_COUNT, endless: MAX_COUNT })
    expect(Number.isFinite((s?.xp ?? 0) + 10)).toBe(true)
    expect(normalizeState({ ...blankState(), goal: 1e308, xp: -1e308, c: Infinity })?.xp).toBe(0)
  })

  it('parseImport с битыми датами и числами нормализует файл и не роняет приложение', () => {
    const raw = {
      ...blankState(),
      xp: 'много',
      goal: -10,
      lastDay: 'не-дата',
      freeze: { day: '2026-13-01', at: 1e300 },
      tests: {
        a1: { best: 80, last: 70, attempts: 2, passed: true, at: 1e300, seen: [] },
        b1: { best: 80, last: 70, attempts: 2, passed: true, at: 1_700_000_000_000, seen: [] },
      },
      words: { 'a:1': { l: 1, n: 1, c: 1, w: 0, due: 1e300, t: 1 } },
    }
    const state = parseImport(JSON.stringify(raw))
    expect(state.xp).toBe(0)
    expect(state.goal).toBe(20)
    expect(state.lastDay).toBe('')
    expect(state.freeze).toBeNull()
    expect(Object.keys(state.tests)).toEqual(['b1'])
    expect(new Date(state.tests.b1.at).getTime()).toBe(1_700_000_000_000)
    expect(state.words).toEqual({})
  })

  it('__proto__ в данных не меняет прототип и игнорируется', () => {
    const text =
      '{"v":1,"xp":5,"__proto__":{"xp":999,"polluted":true},"days":{"__proto__":5,"' +
      D1 +
      '":2},"words":{"__proto__":{"l":1,"n":1,"c":1,"w":0,"due":1,"t":1},"__PROTO__":{"l":1,"n":1,"c":1,"w":0,"due":1,"t":1}},"tests":{"__proto__":{"best":80,"last":70,"attempts":1,"passed":true,"at":1,"seen":[]}},"games":{"__proto__":{"best":1,"plays":1}}}'
    const state = parseImport(text)
    expect(state.xp).toBe(5)
    expect(state.days).toEqual({ [D1]: 2 })
    expect(state.words).toEqual({})
    expect(state.tests).toEqual({})
    expect(state.games).toEqual({})
    expect(Object.getPrototypeOf(state)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('applyChange: межвкладочная гонка одной ревизии (CAS с повтором)', () => {
  it('обе вкладки прочитали одну ревизию: правка, пришедшая во время edit, не теряется', () => {
    const start = blankState({ xp: 10 })
    const raw0 = exportState(start)
    const mem = memoryStorage({ [STORE_KEY]: raw0 })
    let interleaved = false
    const a = applyChange({
      kind: 'edit',
      current: start,
      lastRaw: raw0,
      unrecognized: false,
      raw: null,
      edit: (s) => {
        if (!interleaved) {
          interleaved = true
          const b = applyChange({
            kind: 'edit',
            current: start,
            lastRaw: raw0,
            unrecognized: false,
            raw: null,
            edit: (x) => gradeWord(x, 'b:1', true, T0),
            storage: mem,
          })
          expect(b.saved).toBe(true)
          expect(b.rebased).toBe(false)
          expect(b.state.xp).toBe(20)
        }
        return gradeWord(s, 'a:1', true, T0)
      },
      storage: mem,
    })
    expect(interleaved).toBe(true)
    expect(a.saved).toBe(true)
    expect(a.rebased).toBe(true)
    expect(a.state.xp).toBe(30)
    expect(a.state.words['a:1']).toBeDefined()
    expect(a.state.words['b:1']).toBeDefined()
    expect(loadState(mem)).toEqual(a.state)
    expect(mem.data.get(STORE_KEY)).toBe(a.lastRaw)
  })

  it('нашу запись перезаписали между проверкой и setItem: правка повторяется на свежей ревизии', () => {
    const start = blankState({ xp: 10 })
    const raw0 = exportState(start)
    const otherRaw = exportState(gradeWord(start, 'b:1', true, T0))
    const mem = memoryStorage({ [STORE_KEY]: raw0 })
    let injected = false
    const racing = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        mem.setItem(key, value)
        if (!injected && key === STORE_KEY) {
          injected = true
          mem.setItem(STORE_KEY, otherRaw)
        }
      },
    }
    const a = applyChange({
      kind: 'edit',
      current: start,
      lastRaw: raw0,
      unrecognized: false,
      raw: null,
      edit: (s) => gradeWord(s, 'a:1', true, T0),
      storage: racing,
    })
    expect(injected).toBe(true)
    expect(a.saved).toBe(true)
    expect(a.rebased).toBe(true)
    expect(a.state.xp).toBe(30)
    expect(a.state.words['a:1']).toBeDefined()
    expect(a.state.words['b:1']).toBeDefined()
    expect(mem.data.get(STORE_KEY)).toBe(a.lastRaw)
  })

  it('постоянный конфликт ограничен числом попыток и не зацикливается', () => {
    const start = blankState({ xp: 10 })
    const raw0 = exportState(start)
    const foreignRaw = exportState(blankState({ xp: 100 }))
    const mem = memoryStorage({ [STORE_KEY]: raw0 })
    let sets = 0
    const stuck = {
      getItem: (key: string): string | null => mem.getItem(key),
      setItem: (key: string, value: string): void => {
        if (key !== STORE_KEY) {
          mem.setItem(key, value)
          return
        }
        sets += 1
        mem.setItem(key, foreignRaw)
      },
    }
    let calls = 0
    const res = applyChange({
      kind: 'edit',
      current: start,
      lastRaw: raw0,
      unrecognized: false,
      raw: null,
      edit: (s) => {
        calls += 1
        return { ...s, xp: s.xp + 1 }
      },
      storage: stuck,
    })
    expect(sets).toBe(4)
    expect(calls).toBe(4)
    expect(res.changed).toBe(true)
    expect(res.saved).toBe(false)
    expect(res.saveFailed).toBe(true)
    expect(mem.data.get(STORE_KEY)).toBe(foreignRaw)
  })
})

describe('restoreBackup: восстановление прогресса из резервной копии', () => {
  const saved = blankState({ xp: 777, goal: 40, streak: 5, lastDay: D1, days: { [D1]: 3 }, lang: 'en', theme: 'dark' })
  const savedRaw = exportState(saved)
  const withRemove = (initial: Record<string, string>) => {
    const data = new Map<string, string>(Object.entries(initial))
    return {
      data,
      getItem: (key: string): string | null => data.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        data.set(key, value)
      },
      removeItem: (key: string): void => {
        data.delete(key)
      },
    }
  }

  it('пустое хранилище и отсутствие копии — empty, ничего не пишется', () => {
    const mem = withRemove({})
    expect(restoreBackup(mem)).toEqual({ status: 'empty', state: null })
    expect(mem.data.has(STORE_KEY)).toBe(false)
  })

  it('успешное восстановление пишет прогресс, не удаляет копию и чистит достижения', () => {
    const current = blankState({ xp: 5, lang: 'ru' })
    const mem = withRemove({ [STORE_KEY]: exportState(current), [BACKUP_KEY]: savedRaw, [ACHIEVEMENTS_KEY]: '["a"]' })
    const res = restoreBackup(mem)
    expect(res.status).toBe('ok')
    expect(res.state).toEqual(saved)
    expect(loadState(mem)).toEqual(saved)
    expect(mem.data.get(STORE_KEY)).toBe(exportState(saved))
    expect(mem.data.get(BACKUP_KEY)).toBe(savedRaw)
    expect(mem.data.has(ACHIEVEMENTS_KEY)).toBe(false)
    // повторное восстановление из той же копии работает
    expect(restoreBackup(mem).status).toBe('ok')
  })

  it('битая или чужая копия — invalid, текущий прогресс не тронут', () => {
    for (const bad of ['{не json', JSON.stringify({ v: 2 }), '"строка"', 'null']) {
      const current = blankState({ xp: 5 })
      const mem = withRemove({ [STORE_KEY]: exportState(current), [BACKUP_KEY]: bad })
      expect(restoreBackup(mem)).toEqual({ status: 'invalid', state: null })
      expect(mem.data.get(STORE_KEY)).toBe(exportState(current))
    }
  })

  it('битые даты и числа в копии нормализуются, а не роняют восстановление', () => {
    const dirty = JSON.stringify({
      ...saved,
      tests: { a1: { best: 80, last: 70, attempts: 2, passed: true, at: 1e300, seen: [] } },
      words: { 'a:1': { l: 1, n: 1, c: 1, w: 0, due: -5, t: 1 } },
    })
    const mem = withRemove({ [BACKUP_KEY]: dirty })
    const res = restoreBackup(mem)
    expect(res.status).toBe('ok')
    expect(res.state?.tests).toEqual({})
    expect(res.state?.words).toEqual({})
    expect(loadState(mem).xp).toBe(777)
  })

  it('нераспознанное текущее сохранение перед восстановлением копируется в отдельный ключ', () => {
    const mem = withRemove({ [STORE_KEY]: '{битый', [BACKUP_KEY]: savedRaw })
    const res = restoreBackup(mem)
    expect(res.status).toBe('ok')
    expect(mem.data.get(UNRECOGNIZED_KEY)).toBe('{битый')
    expect(loadState(mem)).toEqual(saved)
  })

  it('если сырьё нераспознанного сохранения сохранить не удалось, восстановление отменяется', () => {
    const mem = withRemove({ [STORE_KEY]: '{битый', [BACKUP_KEY]: savedRaw })
    const failUnrecognized = {
      getItem: (key: string): string | null => mem.getItem(key),
      removeItem: (key: string): void => mem.removeItem(key),
      setItem: (key: string, value: string): void => {
        if (key === UNRECOGNIZED_KEY) throw new Error('quota')
        mem.setItem(key, value)
      },
    }
    expect(restoreBackup(failUnrecognized)).toEqual({ status: 'backup-failed', state: null })
    expect(mem.data.get(STORE_KEY)).toBe('{битый')
  })

  it('текущий распознанный прогресс перед восстановлением сохраняется в PRE_RESTORE_KEY', () => {
    const current = blankState({ xp: 5, lang: 'ru', goal: 40 })
    const currentRaw = exportState(current)
    const mem = withRemove({ [STORE_KEY]: currentRaw, [BACKUP_KEY]: savedRaw })
    const res = restoreBackup(mem)
    expect(res.status).toBe('ok')
    expect(mem.data.get(STORE_KEY)).toBe(exportState(saved))
    expect(mem.data.get(PRE_RESTORE_KEY)).toBe(currentRaw)
    // копия, из которой восстановили, остаётся на месте
    expect(mem.data.get(BACKUP_KEY)).toBe(savedRaw)
  })

  it('если текущий прогресс перед восстановлением сохранить не удалось — backup-failed, STORE_KEY не тронут', () => {
    const current = blankState({ xp: 5 })
    const mem = withRemove({ [STORE_KEY]: exportState(current), [BACKUP_KEY]: savedRaw })
    const failPreRestore = {
      getItem: (key: string): string | null => mem.getItem(key),
      removeItem: (key: string): void => mem.removeItem(key),
      setItem: (key: string, value: string): void => {
        if (key === PRE_RESTORE_KEY) throw new Error('quota')
        mem.setItem(key, value)
      },
    }
    expect(restoreBackup(failPreRestore)).toEqual({ status: 'backup-failed', state: null })
    expect(mem.data.get(STORE_KEY)).toBe(exportState(current))
    expect(mem.data.get(BACKUP_KEY)).toBe(savedRaw)
  })

  it('без текущего сохранения (пустое хранилище) PRE_RESTORE_KEY не создаётся', () => {
    const mem = withRemove({ [BACKUP_KEY]: savedRaw })
    expect(restoreBackup(mem).status).toBe('ok')
    expect(mem.data.has(PRE_RESTORE_KEY)).toBe(false)
    expect(loadState(mem)).toEqual(saved)
  })

  it('ошибка записи STORE_KEY — save-failed, ключ и объявленные достижения не тронуты', () => {
    const current = blankState({ xp: 5 })
    const mem = withRemove({
      [STORE_KEY]: exportState(current),
      [BACKUP_KEY]: savedRaw,
      [ACHIEVEMENTS_KEY]: '["a"]',
    })
    const failWrite = {
      getItem: (key: string): string | null => mem.getItem(key),
      removeItem: (key: string): void => mem.removeItem(key),
      setItem: (key: string, value: string): void => {
        if (key === STORE_KEY) throw new Error('quota')
        mem.setItem(key, value)
      },
    }
    const res = restoreBackup(failWrite)
    expect(res.status).toBe('save-failed')
    expect(res.state).toEqual(saved)
    expect(mem.data.get(STORE_KEY)).toBe(exportState(current))
    expect(mem.data.get(BACKUP_KEY)).toBe(savedRaw)
    // достижения очищаются только вместе с успешной записью прогресса
    expect(mem.data.get(ACHIEVEMENTS_KEY)).toBe('["a"]')
  })
})

describe('метка времени резервной копии', () => {
  function memWith(initial: Record<string, string> = {}) {
    const data = new Map<string, string>(Object.entries(initial))
    return {
      data,
      getItem: (key: string): string | null => data.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        data.set(key, value)
      },
    }
  }

  it('backupState запоминает время копии, readBackupInfo его возвращает', () => {
    const mem = memWith()
    const state = blankState({ xp: 12 })
    expect(backupState(state, mem, 1_700_000_000_000)).toBe(true)
    expect(mem.data.get(BACKUP_AT_KEY)).toBe('1700000000000')
    expect(readBackupInfo(mem)).toEqual({ exists: true, at: 1_700_000_000_000 })
  })

  it('если новую метку времени записать не удалось, старая метка удаляется', () => {
    const state = blankState({ xp: 12 })
    const data = new Map<string, string>([
      [BACKUP_KEY, 'старая копия'],
      [BACKUP_AT_KEY, '1600000000000'],
    ])
    const storage = {
      getItem: (key: string): string | null => data.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        if (key === BACKUP_AT_KEY) throw new Error('quota')
        data.set(key, value)
      },
      removeItem: (key: string): void => {
        data.delete(key)
      },
    }
    expect(backupState(state, storage, 1_700_000_000_000)).toBe(true)
    expect(data.get(BACKUP_KEY)).toBe(exportState(state))
    // дата не осталась от прошлой копии — она будет выведена из содержимого новой
    expect(data.has(BACKUP_AT_KEY)).toBe(false)
  })

  it('копия без метки получает дату последней активности из содержимого', () => {
    const state = blankState({
      xp: 3,
      words: { 'a:1': { l: 1, n: 2, c: 1, w: 1, due: 1_600_000_000_000, t: 1_650_000_000_000 } },
      tests: {
        a1: { best: 80, last: 80, attempts: 1, passed: true, at: 1_700_000_000_000, seen: [] },
      },
    })
    const mem = memWith({ [BACKUP_KEY]: exportState(state) })
    expect(readBackupInfo(mem)).toEqual({ exists: true, at: 1_700_000_000_000 })
  })

  it('битая метка и пустая копия не ломают сведения о копии', () => {
    expect(readBackupInfo(memWith())).toEqual({ exists: false, at: null })
    expect(backupCreatedAt(exportState(blankState()), 'не число')).toBeNull()
    expect(backupCreatedAt('не json', null)).toBeNull()
    expect(backupCreatedAt(exportState(blankState()), String(MAX_TIME + 1))).toBeNull()
    expect(backupCreatedAt(exportState(blankState()), '1700000000000')).toBe(1_700_000_000_000)
  })
})
