// Достижения и уровни опыта: чистые вычисления по состоянию ученика.
// Модуль не использует React, не меняет входное состояние и не обращается к DOM.

import { GAMES } from './games'
import { LEVEL_IDS } from './levels'
import { DAY, TEST_PASS, isLearned } from './store'
import type { AppState, LevelId } from './types'

// --- Уровни опыта ---

export interface XpLevel {
  /** Номер уровня с единицы. */
  number: number
  /** Ключ названия уровня в словаре сообщений. */
  titleKey: string
  /** Сколько всего опыта нужно, чтобы достичь уровня. */
  min: number
}

/** Пороги уровней опыта по возрастанию; первый уровень начинается с нуля. */
export const XP_THRESHOLDS: readonly number[] = [0, 100, 300, 700, 1500, 3000, 5000, 8000, 12000, 18000]

export const XP_LEVELS: readonly XpLevel[] = XP_THRESHOLDS.map((min, index) => ({
  number: index + 1,
  titleKey: `achievements.xp.level.${index + 1}`,
  min,
}))

export interface XpProgress {
  /** Текущий уровень. */
  level: XpLevel
  /** Следующий уровень; null — достигнут последний. */
  next: XpLevel | null
  /** Сколько опыта набрано внутри текущего уровня. */
  into: number
  /** Сколько опыта занимает текущий уровень; на последнем — 0. */
  span: number
  /** Сколько опыта осталось до следующего уровня; на последнем — 0. */
  remaining: number
  /** Доля пройденного пути до следующего уровня 0..1; на последнем — 1. */
  fraction: number
}

/** Уровень опыта по сумме xp; отрицательный и нечисловой опыт считается нулём. */
export function xpProgress(xp: number): XpProgress {
  const value = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0
  let index = 0
  for (let i = 1; i < XP_LEVELS.length; i += 1) {
    if (value >= XP_LEVELS[i].min) index = i
    else break
  }
  const level = XP_LEVELS[index]
  const next = index + 1 < XP_LEVELS.length ? XP_LEVELS[index + 1] : null
  const into = value - level.min
  if (!next) return { level, next: null, into, span: 0, remaining: 0, fraction: 1 }
  const span = next.min - level.min
  return {
    level,
    next,
    into,
    span,
    remaining: next.min - value,
    fraction: Math.min(1, Math.max(0, into / span)),
  }
}

// --- Счётчики состояния ---

const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Номер календарного дня по ключу YYYY-MM-DD; null — ключ не является корректной датой. */
function dayNumber(key: string): number | null {
  const match = DAY_KEY_RE.exec(key)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const time = Date.UTC(year, month - 1, day)
  const date = new Date(time)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return Math.round(time / DAY)
}

/**
 * Самая длинная серия дней подряд с ответами за всю историю state.days и текущая серия
 * из state.streak. Серия из истории не сгорает при пропуске дня: достижение остаётся открытым.
 */
export function longestStreak(state: AppState): number {
  const list: number[] = []
  for (const key of Object.keys(state.days)) {
    if (!(state.days[key] > 0)) continue
    const n = dayNumber(key)
    if (n !== null) list.push(n)
  }
  list.sort((a, b) => a - b)
  let best = 0
  let run = 0
  let prev: number | null = null
  for (const n of list) {
    if (n === prev) continue
    run = prev !== null && n === prev + 1 ? run + 1 : 1
    if (run > best) best = run
    prev = n
  }
  const current = Number.isFinite(state.streak) && state.streak > 0 ? Math.floor(state.streak) : 0
  return Math.max(best, current)
}

/** Выученные слова: записи state.words с уровнем не ниже LEARNED_LEVEL (isLearned). */
export function learnedWords(state: AppState): number {
  let n = 0
  for (const id of Object.keys(state.words)) if (isLearned(state, id)) n += 1
  return n
}

/** Завершённые уроки: записи lessons с done = true. */
export function completedLessons(state: AppState): number {
  let n = 0
  for (const id of Object.keys(state.lessons)) if (state.lessons[id].done) n += 1
  return n
}

/** Уроки без ошибок: завершённые уроки с лучшим результатом 100%. */
export function perfectLessons(state: AppState): number {
  let n = 0
  for (const id of Object.keys(state.lessons)) {
    const lesson = state.lessons[id]
    if (lesson.done && lesson.best >= 100) n += 1
  }
  return n
}

/** Лучший результат среди завершённых уроков в процентах; 0 — завершённых уроков нет. */
export function bestLessonScore(state: AppState): number {
  let best = 0
  for (const id of Object.keys(state.lessons)) {
    const lesson = state.lessons[id]
    if (lesson.done) best = Math.max(best, Math.min(100, Math.max(0, lesson.best)))
  }
  return best
}

/** Дней, в которые выполнена дневная цель: ответов за день не меньше state.goal. */
export function goalDays(state: AppState): number {
  const goal = state.goal
  if (!(goal > 0)) return 0
  let n = 0
  for (const key of Object.keys(state.days)) {
    if (dayNumber(key) === null) continue
    if (state.days[key] >= goal) n += 1
  }
  return n
}

/** Всего ответов за всю историю: верные плюс ошибочные. */
export function totalAnswers(state: AppState): number {
  return Math.max(0, state.c) + Math.max(0, state.w)
}

/** Сданные тесты уровней A1–C1 по флагу passed. */
export function passedTests(state: AppState): number {
  let n = 0
  for (const level of LEVEL_IDS) if (state.tests[level]?.passed === true) n += 1
  return n
}

/** Игры, в которые сыграна хотя бы одна партия. */
export function playedGames(state: AppState): number {
  let n = 0
  for (const game of GAMES) if ((state.games[game.id]?.plays ?? 0) > 0) n += 1
  return n
}

// --- Достижения ---

export type AchievementId =
  | 'firstLesson'
  | 'streak7'
  | 'streak30'
  | 'words100'
  | 'words1000'
  | 'goalDays30'
  | 'perfectLesson'
  | 'testA1'
  | 'testC1'
  | 'allTests'
  | 'allGames'
  | 'answers1000'

/** Имена иконок lucide-react; на странице сопоставляются с компонентами. */
export type AchievementIcon =
  | 'BookOpen'
  | 'Flame'
  | 'CalendarCheck'
  | 'BookOpenCheck'
  | 'Library'
  | 'Target'
  | 'Sparkles'
  | 'GraduationCap'
  | 'Crown'
  | 'Trophy'
  | 'Gamepad2'
  | 'Zap'

/** Единица подписи прогресса: ключ числа в словаре (родительный падеж для «из {goal}») или «percent». */
export type AchievementUnit =
  | 'common.words'
  | 'common.days'
  | 'common.answers'
  | 'achievements.unit.lesson'
  | 'achievements.unit.level'
  | 'achievements.unit.game'
  | 'achievements.unit.goalDay'
  | 'percent'

export interface AchievementMeter {
  /** Текущее значение счётчика, от 0 до target. */
  value: number
  /** Порог, при котором достижение открыто. */
  target: number
}

export interface Achievement {
  id: AchievementId
  icon: AchievementIcon
  titleKey: string
  textKey: string
  unit: AchievementUnit
  /** Открыто ли достижение в этом состоянии. */
  check: (state: AppState) => boolean
  /** Счётчик для полосы прогресса закрытого достижения; value не больше target. */
  meter: (state: AppState) => AchievementMeter
}

function capped(value: number, target: number): AchievementMeter {
  const safe = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  return { value: Math.min(safe, target), target }
}

/** Прогресс теста уровня: сдан — полный порог, не сдан — лучший результат ниже порога. */
function testMeter(state: AppState, level: LevelId): AchievementMeter {
  const test = state.tests[level]
  if (!test) return { value: 0, target: TEST_PASS }
  if (test.passed) return { value: TEST_PASS, target: TEST_PASS }
  const best = Number.isFinite(test.best) ? Math.round(test.best) : 0
  return { value: Math.min(TEST_PASS - 1, Math.max(0, best)), target: TEST_PASS }
}

export const ACHIEVEMENTS: readonly Achievement[] = [
  {
    id: 'firstLesson',
    icon: 'BookOpen',
    titleKey: 'achievements.firstLesson.title',
    textKey: 'achievements.firstLesson.text',
    unit: 'achievements.unit.lesson',
    check: (state) => completedLessons(state) >= 1,
    meter: (state) => capped(completedLessons(state), 1),
  },
  {
    id: 'streak7',
    icon: 'Flame',
    titleKey: 'achievements.streak7.title',
    textKey: 'achievements.streak7.text',
    unit: 'common.days',
    check: (state) => longestStreak(state) >= 7,
    meter: (state) => capped(longestStreak(state), 7),
  },
  {
    id: 'streak30',
    icon: 'CalendarCheck',
    titleKey: 'achievements.streak30.title',
    textKey: 'achievements.streak30.text',
    unit: 'common.days',
    check: (state) => longestStreak(state) >= 30,
    meter: (state) => capped(longestStreak(state), 30),
  },
  {
    id: 'words100',
    icon: 'BookOpenCheck',
    titleKey: 'achievements.words100.title',
    textKey: 'achievements.words100.text',
    unit: 'common.words',
    check: (state) => learnedWords(state) >= 100,
    meter: (state) => capped(learnedWords(state), 100),
  },
  {
    id: 'words1000',
    icon: 'Library',
    titleKey: 'achievements.words1000.title',
    textKey: 'achievements.words1000.text',
    unit: 'common.words',
    check: (state) => learnedWords(state) >= 1000,
    meter: (state) => capped(learnedWords(state), 1000),
  },
  {
    id: 'goalDays30',
    icon: 'Target',
    titleKey: 'achievements.goalDays30.title',
    textKey: 'achievements.goalDays30.text',
    unit: 'achievements.unit.goalDay',
    check: (state) => goalDays(state) >= 30,
    meter: (state) => capped(goalDays(state), 30),
  },
  {
    id: 'perfectLesson',
    icon: 'Sparkles',
    titleKey: 'achievements.perfectLesson.title',
    textKey: 'achievements.perfectLesson.text',
    unit: 'percent',
    check: (state) => perfectLessons(state) >= 1,
    meter: (state) => ({ value: Math.min(100, bestLessonScore(state)), target: 100 }),
  },
  {
    id: 'testA1',
    icon: 'GraduationCap',
    titleKey: 'achievements.testA1.title',
    textKey: 'achievements.testA1.text',
    unit: 'percent',
    check: (state) => state.tests.a1?.passed === true,
    meter: (state) => testMeter(state, 'a1'),
  },
  {
    id: 'testC1',
    icon: 'Crown',
    titleKey: 'achievements.testC1.title',
    textKey: 'achievements.testC1.text',
    unit: 'percent',
    check: (state) => state.tests.c1?.passed === true,
    meter: (state) => testMeter(state, 'c1'),
  },
  {
    id: 'allTests',
    icon: 'Trophy',
    titleKey: 'achievements.allTests.title',
    textKey: 'achievements.allTests.text',
    unit: 'achievements.unit.level',
    check: (state) => passedTests(state) >= LEVEL_IDS.length,
    meter: (state) => capped(passedTests(state), LEVEL_IDS.length),
  },
  {
    id: 'allGames',
    icon: 'Gamepad2',
    titleKey: 'achievements.allGames.title',
    textKey: 'achievements.allGames.text',
    unit: 'achievements.unit.game',
    check: (state) => playedGames(state) >= GAMES.length,
    meter: (state) => capped(playedGames(state), GAMES.length),
  },
  {
    id: 'answers1000',
    icon: 'Zap',
    titleKey: 'achievements.answers1000.title',
    textKey: 'achievements.answers1000.text',
    unit: 'common.answers',
    check: (state) => totalAnswers(state) >= 1000,
    meter: (state) => capped(totalAnswers(state), 1000),
  },
]

/** Множество id достижений, открытых в этом состоянии; входное состояние не меняется. */
export function unlockedAchievements(state: AppState): Set<AchievementId> {
  const out = new Set<AchievementId>()
  for (const item of ACHIEVEMENTS) if (item.check(state)) out.add(item.id)
  return out
}

// --- Объявленные достижения (для плашки и страницы) ---

/**
 * Отдельный ключ localStorage: объявленные достижения и метка объёма прогресса.
 * Основное сохранение kazakh-trainer-v1 не трогается.
 */
export const ACHIEVEMENTS_KEY = 'kazakh-trainer-achievements-v1'

/** Версия записи в ACHIEVEMENTS_KEY. */
export const ANNOUNCED_VERSION = 1

/**
 * Запись объявленных достижений. ids — объединение всех объявленных id; answers —
 * totalAnswers(state) (c + w) на момент последней записи. Если текущий c + w меньше
 * записанного, прогресс заменён: сброс, импорт более старой копии или аварийный сброс.
 */
export interface AnnouncedRecord {
  v: 1
  ids: AchievementId[]
  answers: number
}

export interface AchievementStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): AchievementStorage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
  } catch {
    return null
  }
}

/** undefined — взять localStorage по умолчанию; null — хранилища нет. */
type StorageArg = AchievementStorage | null | undefined

function resolveStorage(storage: StorageArg): AchievementStorage | null {
  return storage === undefined ? defaultStorage() : storage
}

const ACHIEVEMENT_IDS = new Set<string>(ACHIEVEMENTS.map((item) => item.id))

export function isAchievementId(value: unknown): value is AchievementId {
  return typeof value === 'string' && ACHIEVEMENT_IDS.has(value)
}

/**
 * Разбор записи объявленных достижений. null — ключа нет, значение нечитаемо,
 * это не объект с v: 1 (в том числе старый формат — голый массив id) или поле
 * answers не число: такие случаи считаются первым запуском. Неизвестные id
 * отбрасываются, дубли схлопываются.
 */
function parseAnnounced(raw: string | null): AnnouncedRecord | null {
  if (raw === null || raw === '') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  if (record.v !== ANNOUNCED_VERSION) return null
  if (!Array.isArray(record.ids)) return null
  const answers = record.answers
  if (typeof answers !== 'number' || !Number.isFinite(answers) || answers < 0) return null
  const ids: AchievementId[] = []
  const seen = new Set<AchievementId>()
  for (const item of record.ids) {
    if (isAchievementId(item) && !seen.has(item)) {
      seen.add(item)
      ids.push(item)
    }
  }
  return { v: 1, ids, answers: Math.floor(answers) }
}

function readAnnouncedRecord(store: AchievementStorage | null): { record: AnnouncedRecord | null; failed: boolean } {
  if (!store) return { record: null, failed: false }
  let raw: string | null
  try {
    raw = store.getItem(ACHIEVEMENTS_KEY)
  } catch {
    return { record: null, failed: true }
  }
  return { record: parseAnnounced(raw), failed: false }
}

/**
 * Объявленные достижения из отдельного ключа: только чтение, без записи.
 * Терпит любое содержимое ключа и ошибки хранилища: отсутствие ключа, битый JSON,
 * старый формат массива, неизвестные id и исключения дают пустое множество.
 */
export function announcedAchievements(storage?: StorageArg): Set<AchievementId> {
  const { record } = readAnnouncedRecord(resolveStorage(storage))
  return new Set(record ? record.ids : [])
}

/**
 * Открытые достижения для страницы: объявленные ранее (даже если сейчас условие
 * не выполняется) плюс выполняющиеся в текущем состоянии. Если запись устарела
 * (записано больше ответов, чем сейчас), прогресс заменён и объявленные не
 * учитываются — так же, как их очистит collectNewAchievements.
 */
export function openedAchievements(state: AppState, storage?: StorageArg): Set<AchievementId> {
  const out = unlockedAchievements(state)
  const { record } = readAnnouncedRecord(resolveStorage(storage))
  if (record && record.answers <= totalAnswers(state)) {
    for (const id of record.ids) out.add(id)
  }
  return out
}

/**
 * Новые достижения для плашки; объявленные id хранятся в ACHIEVEMENTS_KEY.
 *
 * - Ключа нет, значение нечитаемо, это не запись v: 1 или старый формат (массив id) —
 *   первый запуск: записываем текущий набор без уведомлений.
 * - record.answers > totalAnswers(state) — прогресс заменён (сброс, импорт более старой
 *   копии, аварийный сброс): записываем текущий набор без уведомлений.
 * - Иначе объявленные — объединение прежних и текущих; записываем, только когда набор
 *   вырос (вместе с меткой answers на момент записи), и возвращаем только новые id.
 *   «Закрытие» достижения из-за ошибки на слове или смены дневной цели не убирает его
 *   из объявленных и не даёт повторной плашки.
 *
 * Ограничение метки: c + w растёт с каждым ответом и уменьшается только при сбросе,
 * импорте или «начать заново»; достижение, полученное при c + w = 0 (например, только
 * игры), после сброса по этой метке не отличить. Если вторая вкладка отстала от первой,
 * она может принять чужую запись за сброс — случай редкий, вкладки синхронизирует
 * событие storage. Ошибки хранилища не дают уведомлений и не бросают исключений.
 */
export function collectNewAchievements(state: AppState, storage?: StorageArg): AchievementId[] {
  const store = resolveStorage(storage)
  if (!store) return []
  const { record, failed } = readAnnouncedRecord(store)
  if (failed) return []
  const answers = totalAnswers(state)
  const current = Array.from(unlockedAchievements(state))

  const write = (next: AnnouncedRecord): boolean => {
    try {
      store.setItem(ACHIEVEMENTS_KEY, JSON.stringify(next))
      return true
    } catch {
      return false
    }
  }

  // Первый запуск или заменённый прогресс: текущий набор записывается без плашек.
  if (record === null || record.answers > answers) {
    write({ v: 1, ids: current, answers })
    return []
  }

  const known = new Set<AchievementId>(record.ids)
  const fresh = current.filter((id) => !known.has(id))
  if (fresh.length === 0) return []

  const ids = record.ids.slice()
  for (const id of fresh) ids.push(id)
  // Не удалось сохранить — не объявляем: иначе плашка повторялась бы на каждом запуске.
  if (!write({ v: 1, ids, answers })) return []
  return fresh
}
