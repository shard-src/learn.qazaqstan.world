// Состояние ученика и интервальное повторение. Чистые функции без DOM:
// хранилище и текущее время передаются параметрами.

import { roundsConfig } from './game-config'
import { isLevelId, levelIndex } from './levels'
import type {
  AppState,
  Course,
  GameState,
  Lang,
  LessonState,
  LevelId,
  LevelTestState,
  StreakFreeze,
  ThemeMode,
  WordState,
} from './types'

export const STORE_KEY = 'kazakh-trainer-v1'
/** Резервная копия: прогресс перед импортом и сбросом. */
export const BACKUP_KEY = 'kazakh-trainer-v1-backup'
/** Когда сделана резервная копия (мс эпохи); у старых копий ключа нет. */
export const BACKUP_AT_KEY = 'kazakh-trainer-v1-backup-at'
/**
 * Прогресс, который был заменён последним восстановлением из резервной копии:
 * ключ хранит состояние только перед последним восстановлением и перезаписывается.
 */
export const PRE_RESTORE_KEY = 'kazakh-trainer-v1-before-restore'
/** Сырая строка нераспознанного сохранения: отдельный ключ, бэкап его не затирает. */
export const UNRECOGNIZED_KEY = 'kazakh-trainer-v1-unrecognized'
/** Объявленные достижения: очищаются при сбросе, импорте и «начать заново». */
export const ACHIEVEMENTS_KEY = 'kazakh-trainer-achievements-v1'
export const DAY = 86_400_000
/** Сколько суток проходит между использованиями заморозки серии (скользящее окно). */
export const FREEZE_PERIOD = 7 * DAY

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
export const GOAL_MIN = 1
export const GOAL_MAX = 200
/** Максимальная метка времени, которую принимает Date: |ms| > 8.64e15 даёт Invalid Date и RangeError. */
export const MAX_TIME = 8_640_000_000_000_000
/** Верхняя граница опыта и счётчиков: огромные числа из файла не должны ломать арифметику. */
export const MAX_COUNT = 1_000_000_000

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
  return n !== null && n >= 0 ? Math.min(MAX_COUNT, n) : fallback
}

/** Целый неотрицательный счётчик в пределах разумного максимума. */
function count(value: unknown, fallback = 0): number {
  const n = finite(value)
  if (n === null || n < 0) return fallback
  return Math.min(MAX_COUNT, Math.trunc(n))
}

/** Метка времени, которую безопасно передать в new Date(): [0, MAX_TIME]. */
function validTime(value: unknown): number | null {
  const n = finite(value)
  return n !== null && n >= 0 && n <= MAX_TIME ? n : null
}

function readDays(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isDict(value)) return out
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(value, key) || !isSafeKey(key) || !isDayKey(key)) continue
    const n = finite(value[key])
    if (n !== null && n >= 0) out[key] = Math.min(MAX_COUNT, Math.trunc(n))
  }
  return out
}

function readWordState(value: unknown): WordState | null {
  if (!isDict(value)) return null
  const l = finite(value.l)
  const n = finite(value.n)
  const c = finite(value.c)
  const w = finite(value.w)
  const due = validTime(value.due)
  const t = validTime(value.t)
  if (l === null || n === null || c === null || w === null || due === null || t === null) return null
  return {
    l: Math.min(STEPS.length - 1, Math.max(0, Math.trunc(l))),
    n: count(n),
    c: count(c),
    w: count(w),
    due,
    t,
  }
}

/**
 * Приводит ключи слов к нижнему регистру: id слова не зависит от регистра kk.
 * Проверка isSafeKey идёт и для исходного, и для приведённого ключа: «__PROTO__»
 * после приведения стал бы «__proto__». Если две формы одного ключа совпали,
 * записи сливаются детерминированно: берётся запись с более поздним t, при равенстве —
 * с большим l; счётчики n, c, w складываются с ограничением MAX_COUNT, l и due — от выбранной записи.
 */
function readWords(value: unknown): Record<string, WordState> {
  const out: Record<string, WordState> = {}
  if (!isDict(value)) return out
  for (const id of Object.keys(value)) {
    if (!Object.hasOwn(value, id) || !isSafeKey(id)) continue
    const key = id.toLowerCase()
    if (!isSafeKey(key)) continue
    const ws = readWordState(value[id])
    if (!ws) continue
    const prev = out[key]
    if (!prev) {
      out[key] = ws
      continue
    }
    const win = ws.t > prev.t || (ws.t === prev.t && ws.l > prev.l) ? ws : prev
    out[key] = {
      l: win.l,
      n: Math.min(MAX_COUNT, prev.n + ws.n),
      c: Math.min(MAX_COUNT, prev.c + ws.c),
      w: Math.min(MAX_COUNT, prev.w + ws.w),
      due: win.due,
      t: win.t,
    }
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
    // Дата попытки идёт в new Date() на «Прогрессе»: вне диапазона Date — запись не принимаем.
    const at = validTime(item.at)
    if (best === null || last === null || attempts === null || at === null) continue
    // id вопросов и слов в нижнем регистре: старые сохранения хранили kk с заглавной.
    const seen = Array.isArray(item.seen)
      ? item.seen.filter((s): s is string => typeof s === 'string').map((s) => s.toLowerCase())
      : []
    out[id] = {
      best: Math.min(100, Math.max(0, Math.round(best))),
      last: Math.min(100, Math.max(0, Math.round(last))),
      attempts: count(attempts),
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
      if (n !== null && n >= 0) out[key] = Math.min(MAX_COUNT, Math.round(n))
    }
    return out
  }
  const n = finite(value)
  if (n !== null && n >= 0) out[String(roundsConfig(id)?.defaultRounds ?? 0)] = Math.min(MAX_COUNT, Math.round(n))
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
      plays: count(plays),
      endless: Math.min(MAX_COUNT, Math.round(nonNegative(item.endless))),
    }
  }
  return out
}

/** Выбранное число раундов: только известные игры и только допустимые значения. */
function readGameRounds(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isDict(value)) return out
  for (const [id, item] of Object.entries(value)) {
    if (!isSafeKey(id)) continue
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

/** День в формате YYYY-MM-DD, который существует в календаре. */
function isDayKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

/** Поле заморозки из сохранения: отсутствующее, битое или чужое значение — «не использована». */
function readFreeze(value: unknown): StreakFreeze | null {
  if (!isDict(value)) return null
  const at = validTime(value.at)
  if (!isDayKey(value.day) || at === null) return null
  return { day: value.day, at }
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
    lastDay: isDayKey(raw.lastDay) ? raw.lastDay : '',
    days: readDays(raw.days),
    freeze: readFreeze(raw.freeze),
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
type BackupStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>
/** Хранилище для записи копии: removeItem необязателен — не везде он есть в заглушках. */
type BackupWriteStorage = WriteStorage & Partial<Pick<Storage, 'removeItem'>>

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

/** Сырая строка сохранения → статус и состояние. */
function snapshotFromRaw(text: string | null): LoadResult {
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
  return snapshotFromRaw(text)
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

export interface BackupInfo {
  /** Резервная копия есть в хранилище. */
  exists: boolean
  /** Когда сделана копия (мс эпохи); null — дату определить не удалось. */
  at: number | null
}

/**
 * Дата резервной копии: сохранённая метка времени, а для старых копий без метки —
 * последняя активность из самой копии (ответ по слову, тест уровня, заморозка).
 */
export function backupCreatedAt(raw: string, savedAt?: string | null): number | null {
  const mark = savedAt === null || savedAt === undefined || savedAt === '' ? NaN : Number(savedAt)
  if (Number.isFinite(mark) && mark > 0 && mark <= MAX_TIME) return mark
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return null
  }
  const state = normalizeState(parsed)
  if (!state) return null
  let latest = 0
  for (const word of Object.values(state.words)) if (word.t > latest) latest = word.t
  for (const test of Object.values(state.tests)) if (test.at > latest) latest = test.at
  if (state.freeze && state.freeze.at > latest) latest = state.freeze.at
  return latest > 0 ? latest : null
}

/** Сведения о резервной копии для интерфейса восстановления. */
export function readBackupInfo(storage?: ReadStorage): BackupInfo {
  const raw = readBackup(storage)
  if (raw === null || raw === '') return { exists: false, at: null }
  const store = storage ?? defaultStorage()
  let savedAt: string | null = null
  try {
    savedAt = store ? store.getItem(BACKUP_AT_KEY) : null
  } catch {
    savedAt = null
  }
  return { exists: true, at: backupCreatedAt(raw, savedAt) }
}

/** Сырая строка нераспознанного сохранения из отдельного ключа или null. */
export function readUnrecognized(storage?: ReadStorage): string | null {
  const store = storage ?? defaultStorage()
  if (!store) return null
  try {
    return store.getItem(UNRECOGNIZED_KEY)
  } catch {
    return null
  }
}

/**
 * Копирует сырое нераспознанное сохранение в отдельный ключ. Занятую другим сырьём
 * копию не затирает: true — копия на месте (уже была или записана сейчас).
 */
export function preserveUnrecognized(raw: string, storage?: BackupStorage): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    const existing = store.getItem(UNRECOGNIZED_KEY)
    if (existing === raw) return true
    if (existing !== null) return false
    store.setItem(UNRECOGNIZED_KEY, raw)
    return true
  } catch {
    return false
  }
}

/**
 * Гарантирует копию сырья в отдельном ключе перед явным действием пользователя
 * (startOver, импорт, сброс): прежнюю чужую копию в ключе заменяет текущим сырьём.
 */
export function ensureUnrecognized(raw: string, storage?: BackupStorage): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    if (store.getItem(UNRECOGNIZED_KEY) === raw) return true
    store.setItem(UNRECOGNIZED_KEY, raw)
    return true
  } catch {
    return false
  }
}

/** Кладёт текущее состояние в резервный ключ перед импортом или сбросом. */
export function backupState(state: AppState, storage?: BackupWriteStorage, now: number = Date.now()): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    store.setItem(BACKUP_KEY, exportState(state))
  } catch {
    return false
  }
  // Метка времени необязательна: без неё дата копии будет выведена из её содержимого.
  try {
    store.setItem(BACKUP_AT_KEY, String(now))
  } catch {
    // Метку записать не удалось — убираем старую, чтобы дата копии не осталась от прошлой копии.
    try {
      store.removeItem?.(BACKUP_AT_KEY)
    } catch {
      // хранилище не принимает и удаление — копия всё равно на месте
    }
  }
  return true
}

/**
 * Удаляет объявленные достижения из отдельного ключа: сброс, импорт и «начать заново»
 * начинают историю плашек заново. Хранилище без removeItem и ошибки хранилища не бросают.
 */
export function clearAnnounced(storage?: BackupStorage): void {
  const store = storage ?? defaultStorage()
  if (!store || typeof store.removeItem !== 'function') return
  try {
    store.removeItem(ACHIEVEMENTS_KEY)
  } catch {
    // Ошибка хранилища не должна ломать сброс: достижения просто останутся объявленными.
  }
}

export interface BootResult extends LoadResult {
  /** Для нераспознанного сохранения: копия сырья лежит в отдельном ключе. */
  rawSaved: boolean
}

/**
 * Загрузка при старте приложения: нераспознанное сохранение не перезаписывается,
 * а его сырая строка копируется в отдельный ключ (занятая копия не затирается).
 */
export function loadForBoot(storage?: BackupStorage): BootResult {
  const snapshot = loadSnapshot(storage)
  const rawSaved =
    snapshot.status === 'unrecognized' && snapshot.raw !== null ? preserveUnrecognized(snapshot.raw, storage) : false
  return { ...snapshot, rawSaved }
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

/** Пишет сырую строку в произвольный ключ; ошибку хранилища не бросает. */
function writeKey(key: string, raw: string, storage?: WriteStorage): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    store.setItem(key, raw)
    return true
  } catch {
    return false
  }
}

/** Пишет сырую строку в STORE_KEY; ошибку хранилища не бросает. */
function writeRaw(raw: string, storage?: WriteStorage): boolean {
  return writeKey(STORE_KEY, raw, storage)
}

/** Сохраняет состояние; true — запись удалась. Ошибку хранилища не бросает. */
export function saveState(state: AppState, storage?: WriteStorage): boolean {
  return writeRaw(exportState(state), storage)
}

/** Вид действия пользователя над прогрессом. */
export type ChangeKind = 'edit' | 'reset' | 'import' | 'startOver'

/** Итог действия для интерфейса: записано, сохранено только в памяти или отменено. */
export type ActionStatus = 'ok' | 'backup-failed' | 'save-failed'

export interface ChangeInput {
  kind: ChangeKind
  /** Состояние в памяти этой вкладки. */
  current: AppState
  /** Сырая строка STORE_KEY, которую вкладка читала или писала последней (null — ключа не было). */
  lastRaw: string | null
  /** На экране нераспознанное сохранение: до startOver в STORE_KEY не пишем. */
  unrecognized: boolean
  /** Сырая строка нераспознанного сохранения (когда unrecognized). */
  raw: string | null
  /** Копия сырья уже лежит в отдельном ключе. */
  rawSaved?: boolean
  /** Преобразование состояния для edit. */
  edit?: (base: AppState) => AppState
  /** Разобранное состояние из файла для import. */
  imported?: AppState
  /** Хранилище; по умолчанию localStorage. */
  storage?: BackupStorage
}

export interface ChangeOutcome {
  state: AppState
  lastRaw: string | null
  unrecognized: boolean
  raw: string | null
  rawSaved: boolean
  /** Состояние изменено (записано или только в памяти). */
  changed: boolean
  /** Запись в STORE_KEY удалась. */
  saved: boolean
  /** Запись в STORE_KEY не удалась. */
  saveFailed: boolean
  /** Итог резервной копии: null — не требовалась, false — создана, true — не создана. */
  backupFailed: boolean | null
  /** База взята из свежей ревизии STORE_KEY, записанной другой вкладкой. */
  rebased: boolean
}

interface FreshBase {
  state: AppState
  raw: string | null
  rebased: boolean
  /** Свежая ревизия STORE_KEY оказалась нераспознанной. */
  corrupted: string | null
}

/**
 * Сверка ревизии перед записью: если STORE_KEY изменился с последнего чтения или записи
 * этой вкладки, свежее значение становится базой (гонка двух вкладок не теряет правки).
 */
function freshBase(current: AppState, lastRaw: string | null, storage?: ReadStorage): FreshBase {
  const store = storage ?? defaultStorage()
  if (!store) return { state: current, raw: lastRaw, rebased: false, corrupted: null }
  let raw: string | null
  try {
    raw = store.getItem(STORE_KEY)
  } catch {
    return { state: current, raw: lastRaw, rebased: false, corrupted: null }
  }
  if (raw === lastRaw) return { state: current, raw, rebased: false, corrupted: null }
  const snapshot = snapshotFromRaw(raw)
  if (snapshot.status === 'ok') return { state: snapshot.state, raw, rebased: true, corrupted: null }
  if (snapshot.status === 'empty') {
    return { state: { ...blankState(), lang: current.lang, theme: current.theme }, raw, rebased: true, corrupted: null }
  }
  return { state: current, raw, rebased: false, corrupted: raw }
}

/** Сырая ревизия STORE_KEY для CAS-сверки; undefined — хранилища нет или чтение не удалось. */
function readStoredRaw(storage?: ReadStorage): string | null | undefined {
  const store = storage ?? defaultStorage()
  if (!store) return undefined
  try {
    return store.getItem(STORE_KEY)
  } catch {
    return undefined
  }
}

/** Сколько раз повторяем оптимистичную запись при конфликте с другой вкладкой. */
const MAX_WRITE_ATTEMPTS = 4

/**
 * Чистое решение «писать или не писать» и сверка ревизии для действия пользователя.
 * Пока сохранение не распознано, edit меняет только состояние в памяти (STORE_KEY не трогаем).
 * Деструктивные действия (reset, import, startOver) сначала сохраняют сырьё нераспознанного
 * сохранения и резервную копию; при ошибке копии действие отменяется и данные не меняются.
 */
export function applyChange(input: ChangeInput): ChangeOutcome {
  const { kind, current, lastRaw, edit, imported, storage } = input
  const rawSaved = input.rawSaved === true
  const base: ChangeOutcome = {
    state: current,
    lastRaw,
    unrecognized: input.unrecognized,
    raw: input.raw,
    rawSaved,
    changed: false,
    saved: false,
    saveFailed: false,
    backupFailed: null,
    rebased: false,
  }

  if (kind === 'edit') {
    if (input.unrecognized) {
      // B1: нераспознанное сохранение не перезаписываем до явного startOver.
      return { ...base, state: edit ? edit(current) : current, changed: true }
    }
    // Оптимистичный CAS по ревизии с повтором: если другая вкладка записала STORE_KEY
    // между чтением базы и нашей записью, конфликт ловится сверкой ревизии до и после
    // записи, и правка применяется заново к свежей базе — правки вкладок не теряются.
    let baseState = current
    let baseRaw = lastRaw
    let rebased = false
    let lastNext: AppState = current
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
      const fresh = freshBase(baseState, baseRaw, storage)
      if (fresh.corrupted !== null) {
        // Другая вкладка записала нечитаемые данные: показываем их как нераспознанные и не пишем.
        const saved = preserveUnrecognized(fresh.corrupted, storage)
        return {
          ...base,
          state: edit ? edit(baseState) : baseState,
          lastRaw: fresh.raw,
          unrecognized: true,
          raw: fresh.corrupted,
          rawSaved: saved,
          changed: true,
          rebased,
        }
      }
      rebased = rebased || fresh.rebased
      const next = edit ? edit(fresh.state) : fresh.state
      const nextRaw = exportState(next)
      lastNext = next
      // CAS до записи: ревизия в хранилище не должна смениться с момента чтения базы.
      const beforeWrite = readStoredRaw(storage)
      if (beforeWrite !== undefined && beforeWrite !== fresh.raw) {
        baseState = fresh.state
        baseRaw = fresh.raw
        continue
      }
      if (!writeRaw(nextRaw, storage)) {
        return {
          ...base,
          state: next,
          lastRaw,
          changed: true,
          saved: false,
          saveFailed: true,
          rebased,
        }
      }
      // CAS после записи: никто не перезаписал нашу ревизию между проверкой и setItem.
      const afterWrite = readStoredRaw(storage)
      if (afterWrite === undefined || afterWrite === nextRaw) {
        return {
          ...base,
          state: next,
          lastRaw: nextRaw,
          changed: true,
          saved: true,
          saveFailed: false,
          rebased,
        }
      }
      // Нашу запись перезаписали: повторяем правку на свежей ревизии из хранилища.
      baseState = fresh.state
      baseRaw = fresh.raw
    }
    return {
      ...base,
      state: lastNext,
      lastRaw: readStoredRaw(storage) ?? lastRaw,
      changed: true,
      saved: false,
      saveFailed: true,
      rebased,
    }
  }

  // Деструктивные действия: startOver, reset, import.
  let workUnrecognized = input.unrecognized
  let workRaw = input.raw
  let workRawSaved = rawSaved

  // Сырьё нераспознанного сохранения гарантированно сохраняем до перезаписи STORE_KEY.
  if (workUnrecognized && workRaw !== null) {
    if (!ensureUnrecognized(workRaw, storage)) {
      return { ...base, backupFailed: true }
    }
    workRawSaved = true
  }

  const fresh = workUnrecognized
    ? { state: current, raw: workRaw, rebased: false, corrupted: null }
    : freshBase(current, lastRaw, storage)
  if (fresh.corrupted !== null) {
    // Другая вкладка успела записать нечитаемые данные — их сырьё тоже сохраняем.
    if (!ensureUnrecognized(fresh.corrupted, storage)) {
      return { ...base, backupFailed: true }
    }
    workUnrecognized = true
    workRaw = fresh.corrupted
    workRawSaved = true
  }
  const from = fresh.state

  // S2: бэкап нужен только вне режима нераспознанного сохранения. Там текущее состояние
  // в памяти — заглушка, а сырьё уже лежит в UNRECOGNIZED_KEY; бэкап лишь затёр бы прошлую копию.
  const needBackup = !input.unrecognized
  if (needBackup && !backupState(from, storage)) {
    return { ...base, unrecognized: workUnrecognized, raw: workRaw, rawSaved: workRawSaved, backupFailed: true }
  }

  const next: AppState =
    kind === 'import'
      ? { ...(imported ?? blankState()), lang: from.lang, theme: from.theme }
      : { ...blankState(), lang: from.lang, theme: from.theme }

  // Прогресс заменён: объявленные достижения очищаем и при успешной записи, и при saveFailed.
  clearAnnounced(storage)
  const nextRaw = exportState(next)
  const ok = writeRaw(nextRaw, storage)
  if (!ok) {
    // Запись не удалась: состояние остаётся в памяти, баннер предупредит; STORE_KEY не тронут.
    return {
      ...base,
      state: next,
      unrecognized: workUnrecognized,
      raw: workRaw,
      rawSaved: workRawSaved,
      changed: true,
      saveFailed: true,
      backupFailed: needBackup ? false : null,
    }
  }
  return {
    ...base,
    state: next,
    lastRaw: nextRaw,
    unrecognized: false,
    raw: null,
    rawSaved: workRawSaved,
    changed: true,
    saved: true,
    backupFailed: needBackup ? false : null,
    rebased: fresh.rebased,
  }
}

/**
 * Аварийный сброс для ErrorBoundary: валидное состояние уходит в бэкап, сырьё
 * нераспознанного сохранения — в отдельный ключ; затем STORE_KEY становится пустым.
 */
export function resetStoredProgress(storage?: BackupStorage): boolean {
  const snapshot = loadSnapshot(storage)
  if (snapshot.status === 'unrecognized') {
    if (snapshot.raw !== null && !ensureUnrecognized(snapshot.raw, storage)) return false
    const saved = saveState(blankState(), storage)
    if (saved) clearAnnounced(storage)
    return saved
  }
  if (snapshot.status === 'ok' && !backupState(snapshot.state, storage)) return false
  const { lang, theme } = snapshot.state
  const saved = saveState({ ...blankState(), lang, theme }, storage)
  if (saved) clearAnnounced(storage)
  return saved
}

/** Итог восстановления прогресса из резервной копии. */
export type RestoreStatus = 'ok' | 'empty' | 'invalid' | 'save-failed' | 'backup-failed'

export interface RestoreResult {
  status: RestoreStatus
  /** Восстановленное состояние (при 'ok' уже записано в STORE_KEY); null, если восстановить нечего. */
  state: AppState | null
}

/**
 * Восстанавливает прогресс из резервной копии (BACKUP_KEY), созданной перед импортом
 * или сбросом. Резервная копия не удаляется — восстановление можно повторить.
 * Текущее нераспознанное сохранение перед перезаписью копируется в UNRECOGNIZED_KEY,
 * а распознанный текущий прогресс — в PRE_RESTORE_KEY: восстановление не теряет его
 * безвозвратно. Если сохранить текущее состояние не удалось, восстановление отменяется
 * ('backup-failed'). При ошибке записи STORE_KEY не тронут ('save-failed'), объявленные
 * достижения тоже не трогаются: они очищаются только вместе с успешной заменой прогресса.
 * Битый или чужой формат — 'invalid'.
 */
export function restoreBackup(storage?: BackupStorage): RestoreResult {
  const store = storage ?? defaultStorage()
  if (!store) return { status: 'empty', state: null }
  let raw: string | null
  try {
    raw = store.getItem(BACKUP_KEY)
  } catch {
    return { status: 'empty', state: null }
  }
  if (raw === null || raw === '') return { status: 'empty', state: null }
  let restored: AppState
  try {
    restored = parseImport(raw)
  } catch {
    return { status: 'invalid', state: null }
  }
  const snapshot = loadSnapshot(store)
  if (snapshot.status === 'unrecognized' && snapshot.raw !== null) {
    if (!ensureUnrecognized(snapshot.raw, store)) return { status: 'backup-failed', state: null }
  }
  // Текущий распознанный прогресс не теряем: перед перезаписью сохраняем его в отдельный ключ.
  if (snapshot.status === 'ok' && snapshot.raw !== null) {
    if (!writeKey(PRE_RESTORE_KEY, snapshot.raw, store)) return { status: 'backup-failed', state: null }
  }
  if (!writeRaw(exportState(restored), store)) return { status: 'save-failed', state: restored }
  // Достижения очищаем только после успешной записи: при save-failed прогресс старый.
  clearAnnounced(store)
  return { status: 'ok', state: restored }
}

function formatDay(d: Date): string {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/** Локальная дата в виде YYYY-MM-DD. */
function dayKey(ms: number): string {
  return formatDay(new Date(ms))
}

/**
 * Ключ дня со сдвигом по локальному календарю: `days` = -1 — вчера, -2 — позавчера.
 * Считаем через дату, а не вычитанием миллисекунд: в сутки перевода часов 23 или 25 часов,
 * и «now минус сутки» может дать сегодняшнюю или позавчерашнюю дату вместо вчерашней.
 * Полдень выбран, чтобы не попасть в перевод часов, который в некоторых зонах идёт в полночь.
 */
function dayKeyShift(ms: number, days: number): string {
  const d = new Date(ms)
  return formatDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12))
}

export function todayKey(now: number = Date.now()): string {
  return dayKey(now)
}

export function todayCount(state: AppState, now: number = Date.now()): number {
  return state.days[todayKey(now)] ?? 0
}

/**
 * Через сколько суток заморозка серии снова доступна: 0 — уже доступна,
 * иначе число суток до конца окна в 7 суток (минимум 1, не больше 7).
 */
export function freezeDaysLeft(state: AppState, now: number = Date.now()): number {
  const freeze = state.freeze
  if (!freeze) return 0
  // Заморозка с моментом в будущем (битое сохранение, сбитые часы) ещё не сработала:
  // не блокируем серию на весь срок, считаем её неиспользованной.
  if (freeze.at > now) return 0
  const left = freeze.at + FREEZE_PERIOD - now
  return left > 0 ? Math.min(7, Math.ceil(left / DAY)) : 0
}

/** Доступна ли заморозка серии: ещё не использовалась или прошло не меньше 7 суток. */
export function freezeAvailable(state: AppState, now: number = Date.now()): boolean {
  return freezeDaysLeft(state, now) === 0
}

/**
 * Заморозка сработала сегодня: вчерашний пропуск закрыт ею, серия сохранена.
 * Строка показывается в день возвращения после пропуска и дальше не повторяется.
 */
export function freezeFiredToday(state: AppState, now: number = Date.now()): boolean {
  // Момент в будущем — заморозка ещё не срабатывала, объявлять нечего.
  return state.freeze !== null && state.freeze.at <= now && state.freeze.day === dayKeyShift(now, -1)
}

/** Серия жива: последний ответ сегодня, вчера или позавчера при доступной заморозке. */
export function currentStreak(state: AppState, now: number = Date.now()): number {
  if (!state.lastDay) return 0
  if (state.lastDay === dayKey(now)) return state.streak
  if (state.lastDay === dayKeyShift(now, -1)) return state.streak
  // Один пропущенный день закрывает доступная заморозка: серия не сгорает до первого ответа.
  if (state.streak > 0 && state.lastDay === dayKeyShift(now, -2) && freezeAvailable(state, now)) return state.streak
  return 0
}

export function accuracy(state: AppState): number {
  const total = state.c + state.w
  return total ? Math.round((state.c / total) * 100) : 0
}

/** Учитывает ответ за сегодня и обновляет серию дней; возвращает новое состояние. */
function stamped(state: AppState, now: number): AppState {
  const today = dayKey(now)
  const yesterday = dayKeyShift(now, -1)
  const days = { ...state.days, [today]: (state.days[today] ?? 0) + 1 }
  if (state.lastDay === today) return { ...state, days }
  if (state.lastDay === yesterday) {
    return { ...state, days, streak: state.streak + 1, lastDay: today }
  }
  // Один пропущенный день закрывает доступная заморозка: серия растёт на 1, заморозка тратится.
  if (state.streak > 0 && state.lastDay === dayKeyShift(now, -2) && freezeAvailable(state, now)) {
    return {
      ...state,
      days,
      streak: state.streak + 1,
      lastDay: today,
      freeze: { day: yesterday, at: now },
    }
  }
  return { ...state, days, streak: 1, lastDay: today }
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
        seen: [...(prev?.seen ?? []), ...seen.map((s) => s.toLowerCase())].slice(-SEEN_LIMIT),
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
