// Состояние ученика и интервальное повторение. Чистые функции без DOM:
// хранилище и текущее время передаются параметрами.

import { roundsConfig } from './game-config'
import { isLevelId, levelIndex } from './levels'
import type { AppState, Course, GameState, Lang, LessonState, LevelId, LevelTestState, ThemeMode, WordState } from './types'

export const STORE_KEY = 'kazakh-trainer-v1'
/** Резервная копия: нераспознанное сохранение или прогресс перед импортом и сбросом. */
export const BACKUP_KEY = 'kazakh-trainer-v1-backup'
export const DAY = 86_400_000

/** Интервалы повторения по уровням знания: 0 .. 6. */
export const STEPS: readonly number[] = [0, 10 * 60_000, DAY, 3 * DAY, 7 * DAY, 21 * DAY, 60 * DAY]

/** Уровень, начиная с которого слово считается изученным. */
export const LEARNED_LEVEL = 3

/** Проходной порог теста уровня и бонус за первую сдачу. */
export const TEST_PASS = 70
export const TEST_BONUS = 100
/** Сколько id вопросов храним, чтобы следующая попытка не повторяла предыдущие. */
const SEEN_LIMIT = 40

const XP_OK = 10
const XP_BAD = 2
const LESSON_BONUS = 50
const DEFAULT_GOAL = 20
/** Разумный диапазон цели дня: значения из файла и старого сохранения зажимаются в него. */
export const GOAL_MIN = 5
export const GOAL_MAX = 200

/** Новое пустое состояние; поля из overrides заменяют значения по умолчанию. */
export function blankState(overrides: Partial<AppState> = {}): AppState {
  const base: AppState = {
    v: 1,
    theme: 'auto',
    goal: DEFAULT_GOAL,
    xp: 0,
    streak: 0,
    lastDay: '',
    days: {},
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
  }
  return { ...base, ...overrides }
}

type Dict = Record<string, unknown>

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Ключи, которые нельзя присваивать обычному объекту: они меняют его прототип. */
function isSafeKey(key: string): boolean {
  return key !== '__proto__' && key !== 'prototype' && key !== 'constructor'
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nonNegative(value: unknown, fallback = 0): number {
  const n = finite(value)
  return n !== null && n >= 0 ? n : fallback
}

function readDays(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isDict(value)) return out
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(value, key) || !isSafeKey(key)) continue
    const n = finite(value[key])
    if (n !== null && n >= 0) out[key] = n
  }
  return out
}

function readWordState(value: unknown): WordState | null {
  if (!isDict(value)) return null
  const l = finite(value.l)
  const n = finite(value.n)
  const c = finite(value.c)
  const w = finite(value.w)
  const due = finite(value.due)
  const t = finite(value.t)
  if (l === null || n === null || c === null || w === null || due === null || t === null) return null
  return {
    l: Math.min(STEPS.length - 1, Math.max(0, Math.trunc(l))),
    n: Math.max(0, Math.trunc(n)),
    c: Math.max(0, Math.trunc(c)),
    w: Math.max(0, Math.trunc(w)),
    due,
    t,
  }
}

function readWords(value: unknown): Record<string, WordState> {
  const out: Record<string, WordState> = {}
  if (!isDict(value)) return out
  for (const id of Object.keys(value)) {
    if (!Object.hasOwn(value, id) || !isSafeKey(id)) continue
    const ws = readWordState(value[id])
    if (ws) out[id] = ws
  }
  return out
}

function readLessons(value: unknown): Record<string, LessonState> {
  const out: Record<string, LessonState> = {}
  if (!isDict(value)) return out
  for (const id of Object.keys(value)) {
    if (!Object.hasOwn(value, id) || !isSafeKey(id)) continue
    const item = value[id]
    if (!isDict(item)) continue
    out[id] = { done: item.done === true, best: Math.min(100, Math.max(0, nonNegative(item.best))) }
  }
  return out
}

function readTests(value: unknown): Record<string, LevelTestState> {
  const out: Record<string, LevelTestState> = {}
  if (!isDict(value)) return out
  for (const [id, item] of Object.entries(value)) {
    if (!isLevelId(id) || !isDict(item)) continue
    const best = finite(item.best)
    const last = finite(item.last)
    const attempts = finite(item.attempts)
    const at = finite(item.at)
    if (best === null || last === null || attempts === null || at === null) continue
    const seen = Array.isArray(item.seen) ? item.seen.filter((s): s is string => typeof s === 'string') : []
    out[id] = {
      best: Math.min(100, Math.max(0, Math.round(best))),
      last: Math.min(100, Math.max(0, Math.round(last))),
      attempts: Math.max(0, Math.trunc(attempts)),
      passed: item.passed === true,
      at,
      seen: seen.slice(-SEEN_LIMIT),
    }
  }
  return out
}

/**
 * Рекорды игры по числу раундов. Старый формат хранил одно число без длины партии:
 * такой рекорд относим к партии по умолчанию (для неизвестной игры — к ключу 0).
 */
function readBest(value: unknown, id: string): Record<string, number> {
  const out: Record<string, number> = {}
  if (isDict(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (!/^\d+$/.test(key)) continue
      const n = finite(item)
      if (n !== null && n >= 0) out[key] = Math.round(n)
    }
    return out
  }
  const n = finite(value)
  if (n !== null && n >= 0) out[String(roundsConfig(id)?.defaultRounds ?? 0)] = Math.round(n)
  return out
}

function readGames(value: unknown): Record<string, GameState> {
  const out: Record<string, GameState> = {}
  if (!isDict(value)) return out
  for (const id of Object.keys(value)) {
    if (!Object.hasOwn(value, id) || !isSafeKey(id)) continue
    const item = value[id]
    if (!isDict(item)) continue
    const plays = finite(item.plays)
    if (plays === null) continue
    out[id] = {
      best: readBest(item.best, id),
      plays: Math.max(0, Math.trunc(plays)),
      endless: Math.round(nonNegative(item.endless)),
    }
  }
  return out
}

/** Выбранное число раундов: только известные игры и только допустимые значения. */
function readGameRounds(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isDict(value)) return out
  for (const [id, item] of Object.entries(value)) {
    const config = roundsConfig(id)
    const n = finite(item)
    if (config && n !== null && config.rounds.includes(n)) out[id] = n
  }
  return out
}

/** Цель дня: положительное число зажимается в диапазон, остальное даёт значение по умолчанию. */
function readGoal(value: unknown): number {
  const n = finite(value)
  if (n === null || n <= 0) return DEFAULT_GOAL
  return Math.min(GOAL_MAX, Math.max(GOAL_MIN, Math.round(n)))
}

/**
 * Приводит распарсенный объект к AppState. Возвращает null, если это не формат v1.
 * Старые сохранения без lang и hidePunct получают значения по умолчанию.
 */
export function normalizeState(raw: unknown): AppState | null {
  if (!isDict(raw) || raw.v !== 1) return null
  const theme: ThemeMode = raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'auto'
  const lang: Lang = raw.lang === 'en' ? 'en' : 'ru'
  return {
    v: 1,
    theme,
    goal: readGoal(raw.goal),
    xp: nonNegative(raw.xp),
    streak: nonNegative(raw.streak),
    lastDay: typeof raw.lastDay === 'string' ? raw.lastDay : '',
    days: readDays(raw.days),
    words: readWords(raw.words),
    lessons: readLessons(raw.lessons),
    c: nonNegative(raw.c),
    w: nonNegative(raw.w),
    lang,
    hidePunct: typeof raw.hidePunct === 'boolean' ? raw.hidePunct : true,
    level: isLevelId(raw.level) ? raw.level : null,
    tests: readTests(raw.tests),
    games: readGames(raw.games),
    gameRounds: readGameRounds(raw.gameRounds),
  }
}

type ReadStorage = Pick<Storage, 'getItem'>
type WriteStorage = Pick<Storage, 'setItem'>
type BackupStorage = Pick<Storage, 'getItem' | 'setItem'>

/** localStorage, если он доступен; в Node и при запрете хранилища — null. */
function defaultStorage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
  } catch {
    return null
  }
}

/** Статус загрузки: сохранения нет, оно распознано или не распознано. */
export type LoadStatus = 'empty' | 'ok' | 'unrecognized'

export interface LoadResult {
  status: LoadStatus
  state: AppState
  /** Сырая строка из хранилища; для нераспознанного сохранения — исходные данные. */
  raw: string | null
}

/**
 * Читает сохранение и сообщает его статус. Битый JSON и незнакомая версия дают
 * статус 'unrecognized' и blankState, а исходная строка возвращается в raw.
 */
export function loadSnapshot(storage?: ReadStorage): LoadResult {
  const store = storage ?? defaultStorage()
  if (!store) return { status: 'empty', state: blankState(), raw: null }
  let text: string | null
  try {
    text = store.getItem(STORE_KEY)
  } catch {
    return { status: 'empty', state: blankState(), raw: null }
  }
  if (text === null || text === '') return { status: 'empty', state: blankState(), raw: null }
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    return { status: 'unrecognized', state: blankState(), raw: text }
  }
  const state = normalizeState(parsed)
  if (!state) return { status: 'unrecognized', state: blankState(), raw: text }
  return { status: 'ok', state, raw: text }
}

export function loadState(storage?: ReadStorage): AppState {
  return loadSnapshot(storage).state
}

/** Сырая строка сохранения из хранилища или null. */
export function readRawState(storage?: ReadStorage): string | null {
  const store = storage ?? defaultStorage()
  if (!store) return null
  try {
    return store.getItem(STORE_KEY)
  } catch {
    return null
  }
}

/** Сырая строка резервной копии из хранилища или null. */
export function readBackup(storage?: ReadStorage): string | null {
  const store = storage ?? defaultStorage()
  if (!store) return null
  try {
    return store.getItem(BACKUP_KEY)
  } catch {
    return null
  }
}

/**
 * Копирует нераспознанное сохранение в резервный ключ. Занятую копию не затирает:
 * возвращает true, только если запись сделана сейчас.
 */
export function preserveRaw(raw: string, storage?: BackupStorage): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    if (store.getItem(BACKUP_KEY) !== null) return false
    store.setItem(BACKUP_KEY, raw)
    return true
  } catch {
    return false
  }
}

/** Кладёт текущее состояние в резервный ключ перед импортом или сбросом. */
export function backupState(state: AppState, storage?: WriteStorage): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    store.setItem(BACKUP_KEY, exportState(state))
    return true
  } catch {
    return false
  }
}

/**
 * Загрузка при старте приложения: нераспознанное сохранение не перезаписывается,
 * а копируется в резервный ключ (если он ещё пуст).
 */
export function loadForBoot(storage?: BackupStorage): LoadResult {
  const snapshot = loadSnapshot(storage)
  if (snapshot.status === 'unrecognized' && snapshot.raw !== null) preserveRaw(snapshot.raw, storage)
  return snapshot
}

/** Есть ли сохранение в хранилище. */
export function hasSavedState(storage?: ReadStorage): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    return store.getItem(STORE_KEY) !== null
  } catch {
    return false
  }
}

/** Сохраняет состояние; true — запись удалась. Ошибку хранилища не бросает. */
export function saveState(state: AppState, storage?: WriteStorage): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    store.setItem(STORE_KEY, JSON.stringify(state))
    return true
  } catch {
    return false
  }
}

/** Локальная дата в виде YYYY-MM-DD. */
function dayKey(ms: number): string {
  const d = new Date(ms)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

export function todayKey(now: number = Date.now()): string {
  return dayKey(now)
}

export function todayCount(state: AppState, now: number = Date.now()): number {
  return state.days[todayKey(now)] ?? 0
}

export function currentStreak(state: AppState, now: number = Date.now()): number {
  if (!state.lastDay) return 0
  if (state.lastDay === dayKey(now)) return state.streak
  return state.lastDay === dayKey(now - DAY) ? state.streak : 0
}

export function accuracy(state: AppState): number {
  const total = state.c + state.w
  return total ? Math.round((state.c / total) * 100) : 0
}

/** Учитывает ответ за сегодня и обновляет серию дней; возвращает новое состояние. */
function stamped(state: AppState, now: number): AppState {
  const today = dayKey(now)
  const days = { ...state.days, [today]: (state.days[today] ?? 0) + 1 }
  if (state.lastDay === today) return { ...state, days }
  const streak = state.lastDay === dayKey(now - DAY) ? state.streak + 1 : 1
  return { ...state, days, streak, lastDay: today }
}

export function gradeWord(state: AppState, id: string, ok: boolean, now: number = Date.now()): AppState {
  const prev: WordState = state.words[id] ?? { l: 0, n: 0, c: 0, w: 0, due: 0, t: 0 }
  // Верный ответ поднимает уровень на 1, ошибка опускает на 2.
  const l = ok ? Math.min(STEPS.length - 1, prev.l + 1) : Math.max(0, prev.l - 2)
  const word: WordState = {
    l,
    n: prev.n + 1,
    c: prev.c + (ok ? 1 : 0),
    w: prev.w + (ok ? 0 : 1),
    due: now + STEPS[l],
    t: now,
  }
  const next: AppState = {
    ...state,
    xp: state.xp + (ok ? XP_OK : XP_BAD),
    c: state.c + (ok ? 1 : 0),
    w: state.w + (ok ? 0 : 1),
    words: { ...state.words, [id]: word },
  }
  return stamped(next, now)
}

/** Ответ в задании без слова (морфемы, грамматика): XP и счётчики без записи слова. */
export function gradeNoWord(state: AppState, ok: boolean, now: number = Date.now()): AppState {
  const next: AppState = {
    ...state,
    xp: state.xp + (ok ? XP_OK : XP_BAD),
    c: state.c + (ok ? 1 : 0),
    w: state.w + (ok ? 0 : 1),
  }
  return stamped(next, now)
}

export function lessonId(catId: string, lessonIndex: number): string {
  return catId + '-' + (lessonIndex + 1)
}

/** Завершает урок: отмечает его пройденным, хранит лучший процент и разово даёт бонус. */
export function completeLesson(state: AppState, catId: string, lessonIndex: number, pct: number): AppState {
  const id = lessonId(catId, lessonIndex)
  const prev = state.lessons[id]
  const bonus = !prev || !prev.done ? LESSON_BONUS : 0
  const best = Math.max(prev ? prev.best : 0, pct)
  return {
    ...state,
    xp: state.xp + bonus,
    lessons: { ...state.lessons, [id]: { done: true, best } },
  }
}

export type WordStatus = 'new' | 'learning' | 'learned' | 'due'

/** Статус слова: новое, к повторению (срок подошёл), изученное или в процессе. */
export function wordStatus(state: AppState, id: string, now: number = Date.now()): WordStatus {
  const w = state.words[id]
  if (!w || !w.n) return 'new'
  if (w.due <= now) return 'due'
  return w.l >= LEARNED_LEVEL ? 'learned' : 'learning'
}

export function isLearned(state: AppState, id: string): boolean {
  const w = state.words[id]
  return !!w && w.l >= LEARNED_LEVEL
}

export function countLearned(state: AppState, ids: readonly string[]): number {
  let n = 0
  for (const id of ids) if (isLearned(state, id)) n++
  return n
}

function shuffleWith<T>(items: readonly T[], rng: () => number): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const t = out[i]
    out[i] = out[j]
    out[j] = t
  }
  return out
}

/**
 * Слова для повторения: сначала просроченные (по возрастанию due), затем новые.
 * Если таких нет — случайные слова пула.
 */
export function dueIds(
  state: AppState,
  pool: readonly string[],
  limit: number,
  now: number = Date.now(),
  rng: () => number = Math.random,
): string[] {
  const due: string[] = []
  const fresh: string[] = []
  for (const id of pool) {
    const w = state.words[id]
    if (!w || !w.n) fresh.push(id)
    else if (w.due <= now) due.push(id)
  }
  due.sort((a, b) => state.words[a].due - state.words[b].due)
  const out = due.concat(fresh).slice(0, limit)
  return out.length ? out : shuffleWith(pool, rng).slice(0, limit)
}

/** Первый урок курса, который ещё не проходили, или null. */
export function nextLesson(state: AppState, course: Course): { catId: string; lessonIndex: number; number: number } | null {
  const per = course.lessonsPerCategory
  for (let ci = 0; ci < course.categories.length; ci++) {
    const cat = course.categories[ci]
    for (let li = 0; li < per; li++) {
      if (!state.lessons[lessonId(cat.id, li)]?.done) {
        return { catId: cat.id, lessonIndex: li, number: ci * per + li + 1 }
      }
    }
  }
  return null
}

/** Сохранение в JSON-строку для экспорта. */
export function exportState(state: AppState): string {
  return JSON.stringify(state)
}

/** Предельный размер файла прогресса при импорте: 5 МБ (длина строки). */
export const IMPORT_LIMIT = 5 * 1024 * 1024

/** Разбор импортированной JSON-строки; при ошибке бросает Error с понятным текстом. */
export function parseImport(text: string): AppState {
  // Размер проверяем до JSON.parse, чтобы огромный файл не тратил память на разбор.
  if (text.length > IMPORT_LIMIT) {
    throw new Error('Файл слишком большой: допустимо не больше 5 МБ.')
  }
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch {
    throw new Error('Не удалось прочитать файл: это не JSON.')
  }
  const state = normalizeState(raw)
  if (!state) throw new Error('Неизвестный формат сохранения: ожидается файл версии 1.')
  return state
}

/**
 * Завершён тест уровня: хранит лучший и последний процент, число попыток и id показанных вопросов.
 * При сдаче уровень становится текущим; за первую сдачу даётся бонус.
 */
export function completeLevelTest(
  state: AppState,
  level: LevelId,
  pct: number,
  seen: readonly string[],
  now: number = Date.now(),
): AppState {
  const prev = state.tests[level]
  const passed = pct >= TEST_PASS
  const firstPass = passed && !prev?.passed
  // Сданный уровень не понижает текущий: более высокий мог быть подтверждён раньше.
  const keep = state.level !== null && levelIndex(state.level) > levelIndex(level)
  const next: AppState = {
    ...state,
    xp: state.xp + (firstPass ? TEST_BONUS : 0),
    level: passed && !keep ? level : state.level,
    tests: {
      ...state.tests,
      [level]: {
        best: Math.max(prev?.best ?? 0, pct),
        last: pct,
        attempts: (prev?.attempts ?? 0) + 1,
        passed: passed || prev?.passed === true,
        at: now,
        seen: [...(prev?.seen ?? []), ...seen].slice(-SEEN_LIMIT),
      },
    },
  }
  return stamped(next, now)
}

/** Ученик выбрал свой уровень вручную. */
export function setLevel(state: AppState, level: LevelId | null): AppState {
  return { ...state, level }
}

export interface GameFinish {
  /** Сколько раундов было в партии: рекорды разной длины не сравнимы. */
  rounds: number
  /** Меньше — лучше (ходы, секунды). */
  lowerIsBetter: boolean
}

/** Рекорд игры для указанного числа раундов; undefined — такого рекорда ещё нет. */
export function gameBest(state: AppState, id: string, rounds: number): number | undefined {
  return state.games[id]?.best[String(rounds)]
}

/**
 * Партия завершена: рекорд для этого числа раундов, число партий и опыт.
 */
export function finishGame(
  state: AppState,
  id: string,
  score: number,
  xp: number,
  now: number = Date.now(),
  opts: GameFinish,
): AppState {
  const prev = state.games[id]
  const key = String(opts.rounds)
  const old = prev?.best[key]
  const value = Math.max(0, Math.round(score))
  const best = old === undefined ? value : opts.lowerIsBetter ? Math.min(old, value) : Math.max(old, value)
  const next: AppState = {
    ...state,
    xp: state.xp + Math.max(0, Math.round(xp)),
    games: {
      ...state.games,
      [id]: { best: { ...prev?.best, [key]: best }, plays: (prev?.plays ?? 0) + 1, endless: prev?.endless ?? 0 },
    },
  }
  return stamped(next, now)
}

/**
 * Итог бесконечного режима: рекорд объёма. Опыт и счётчик партий не трогает —
 * они начисляются по каждой партии отдельно.
 */
export function saveEndless(state: AppState, id: string, score: number): AppState {
  const prev = state.games[id]
  const value = Math.max(0, Math.round(score))
  if (prev && prev.endless >= value) return state
  return {
    ...state,
    games: { ...state.games, [id]: { best: prev?.best ?? {}, plays: prev?.plays ?? 0, endless: value } },
  }
}

/** Выбранное число раундов для игры; недопустимое значение игнорируется. */
export function setGameRounds(state: AppState, id: string, rounds: number): AppState {
  const config = roundsConfig(id)
  if (!config || !config.rounds.includes(rounds) || state.gameRounds[id] === rounds) return state
  return { ...state, gameRounds: { ...state.gameRounds, [id]: rounds } }
}
