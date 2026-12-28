// Черновик текущего занятия: отдельный ключ хранилища, версия схемы и срок жизни.
// Чистые функции без DOM: хранилище и текущее время передаются параметрами.

import type { ChoiceQuestion, TestQuestion } from './leveltest'
import { STAGES, type PracticeMode, type Task } from './tasks'
import type { MorphItem, QuizItem, Word } from './types'

/** Отдельный ключ: сохранение прогресса kazakh-trainer-v1 не затрагивается. */
export const DRAFT_KEY = 'kazakh-trainer-draft-v1'
/** Версия схемы черновика. */
export const DRAFT_VERSION = 1
/** Сколько живёт черновик — 7 дней. */
export const DRAFT_TTL = 7 * 24 * 60 * 60 * 1000
/** Разумный предел числа заданий в черновике. */
const MAX_TASKS = 300
/** Разумный предел числа подписей пройденных заданий в черновике. */
export const MAX_SEEN = 2000
/** Разумный предел длины одной подписи задания. */
export const MAX_SEEN_SIGNATURE = 500
/**
 * Отдельный ключ черновика теста уровня: тест не конфликтует с черновиком урока
 * или тренировки (у них свои DRAFT_KEY и QUICK_DRAFT_KEY).
 */
export const TEST_DRAFT_KEY = 'kazakh-trainer-test-draft-v1'
/** Версия схемы черновика теста. */
export const TEST_DRAFT_VERSION = 1
/**
 * Режимы тренировки: те же значения, что PracticeMode в tasks.ts, и режим 'quick'
 * («Тренировка дня» из ветки feat/quick-sessions): его черновик не должен теряться
 * при перезагрузке, пока 'quick' ещё не добавлен в PracticeMode.
 */
const PRACTICE_MODES: readonly (PracticeMode | 'quick')[] = ['cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix', 'weak', 'quick']

export type DraftKind = 'lesson' | 'practice'

/** К какому занятию относится черновик. */
export interface DraftSpec {
  kind: DraftKind
  catId: string
  /** Номер урока с нуля; у тренировки -1. */
  lessonIndex: number
  /** Режим тренировки; у урока null. */
  mode: string | null
  /** «Повторить» с главной: «Карточки» только из слов к повторению; у обычных занятий не задано. */
  due?: boolean
}

export interface SessionDraft {
  v: typeof DRAFT_VERSION
  spec: DraftSpec
  savedAt: number
  tasks: Task[]
  /** Номер следующего неотвеченного задания; tasks.length — все задания уже отвечены. */
  index: number
  ok: number
  bad: number
  /** Ключи ошибочных заданий: сами задания берутся из tasks. */
  mistakes: string[]
  results: Record<string, boolean>
  startedAt: number
  xp0: number
  retry: boolean
  /**
   * Подписи пройденных заданий сеанса страницы (taskSignature): по ним «Пройти ещё раз»
   * не возвращает задания, пройденные до перезагрузки. Поле необязательное: старые
   * черновики без него читаются как раньше.
   */
  seen?: string[]
}

type Dict = Record<string, unknown>

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Ключи, которые нельзя присваивать обычному объекту: они меняют его прототип. */
function isSafeKey(key: string): boolean {
  return key !== '__proto__' && key !== 'prototype' && key !== 'constructor'
}

function isStr(value: unknown): value is string {
  return typeof value === 'string'
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function integer(value: unknown, min = 0): number | null {
  const n = finite(value)
  return n !== null && Number.isInteger(n) && n >= min ? n : null
}

/** Номер задания в счётчике черновика: после последнего ответа не превышает числа заданий. */
export function draftPosition(index: number, total: number): number {
  if (total <= 0) return 0
  return Math.min(total, Math.max(0, index) + 1)
}

/** Одно и то же ли это занятие. */
export function sameSpec(a: DraftSpec, b: DraftSpec): boolean {
  return (
    a.kind === b.kind &&
    a.catId === b.catId &&
    a.lessonIndex === b.lessonIndex &&
    a.mode === b.mode &&
    (a.due === true) === (b.due === true)
  )
}

/**
 * Можно ли заменить сохранённый черновик.
 * Черновик другого занятия не затираем, пока в новом занятии не дан первый ответ.
 */
export function mayReplaceDraft(stored: SessionDraft | null, spec: DraftSpec, answered: number): boolean {
  return stored === null || sameSpec(stored.spec, spec) || answered > 0
}

function isLangText(value: unknown): boolean {
  return isDict(value) && isStr(value.w) && isStr(value.ex)
}

function isWord(value: unknown): value is Word {
  return (
    isDict(value) &&
    isStr(value.id) &&
    value.id !== '' &&
    isStr(value.catId) &&
    isStr(value.kk) &&
    isStr(value.ex) &&
    isLangText(value.ru) &&
    isLangText(value.en)
  )
}

function isStringList(value: unknown, min = 0): value is string[] {
  return Array.isArray(value) && value.length >= min && value.every(isStr)
}

function isPartList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.every((part) => isDict(part) && isStr(part.text) && isStr(part.punct))
  )
}

function isOptionList(value: unknown): value is Word[] {
  return Array.isArray(value) && value.length >= 1 && value.every(isWord)
}

function isPrompt(value: unknown): boolean {
  return isDict(value) && isStr(value.prompt) && isStr(value.hint)
}

function isMorphItem(value: unknown): value is MorphItem {
  return isDict(value) && isStringList(value.blocks, 1) && isStringList(value.wrong) && isPrompt(value.ru) && isPrompt(value.en)
}

function isQuizItem(value: unknown): value is QuizItem {
  if (!isDict(value)) return false
  if (!isDict(value.options)) return false
  const options = value.options
  let optionCount: number
  if ('kk' in options) {
    if (!Array.isArray(options.kk) || !isStringList(options.kk, 1)) return false
    optionCount = options.kk.length
  } else if (isStringList(options.ru, 1) && isStringList(options.en, 1)) {
    if (options.ru.length !== options.en.length) return false
    optionCount = options.ru.length
  } else {
    return false
  }
  const correct = integer(value.correct, 0)
  if (correct === null || correct >= optionCount) return false
  const langOk = (v: unknown): boolean => isDict(v) && isStr(v.q) && isStr(v.why)
  return langOk(value.ru) && langOk(value.en)
}

function isCorrectIndex(value: unknown, options: unknown): boolean {
  if (!Array.isArray(options) || options.length === 0) return false
  const n = integer(value, 0)
  return n !== null && n < options.length
}

function isTask(value: unknown): value is Task {
  if (!isDict(value)) return false
  if (!isStr(value.key) || value.key === '' || !isStr(value.kind) || !isStr(value.stage)) return false
  if (!(STAGES as readonly string[]).includes(value.stage)) return false
  switch (value.kind) {
    case 'card':
    case 'type':
      return isWord(value.word)
    case 'choice':
      return (
        isWord(value.word) &&
        (value.dir === 'toKk' || value.dir === 'fromKk') &&
        isOptionList(value.options) &&
        isCorrectIndex(value.correct, value.options)
      )
    case 'sentence':
      return (
        isWord(value.word) &&
        isPartList(value.parts) &&
        isPartList(value.bank) &&
        (value.bank as unknown[]).length === (value.parts as unknown[]).length
      )
    case 'morph':
      return isMorphItem(value.item) && isStringList(value.bank, 1)
    case 'quiz':
      return isQuizItem(value.item)
    case 'cloze':
      return (
        isWord(value.word) &&
        isStr(value.before) &&
        isStr(value.after) &&
        isStr(value.form) &&
        isOptionList(value.options) &&
        isCorrectIndex(value.correct, value.options)
      )
    case 'translate':
    case 'listen':
      return isWord(value.word) && isOptionList(value.options) && isCorrectIndex(value.correct, value.options)
    case 'match':
      return Array.isArray(value.words) && value.words.length >= 1 && value.words.every(isWord)
    default:
      return false
  }
}

/** Копия слова с id в нижнем регистре: id слова не зависит от регистра kk. */
function lowerWord(word: Word): Word {
  return { ...word, id: word.id.toLowerCase() }
}

/** Приводит id слов задания к нижнему регистру; ключи заданий и результаты не трогает. */
function normalizeTaskIds(task: Task): Task {
  switch (task.kind) {
    case 'card':
    case 'type':
    case 'sentence':
      return { ...task, word: lowerWord(task.word) }
    case 'choice':
    case 'cloze':
    case 'translate':
    case 'listen':
      return { ...task, word: lowerWord(task.word), options: task.options.map(lowerWord) }
    case 'match':
      return { ...task, words: task.words.map(lowerWord) }
    default:
      return task
  }
}

function readSpec(value: unknown): DraftSpec | null {
  if (!isDict(value)) return null
  if (!isStr(value.catId) || value.catId === '') return null
  const lessonIndex = integer(value.lessonIndex, -1)
  if (lessonIndex === null) return null
  if (value.kind === 'lesson') {
    if (value.mode !== null || lessonIndex < 0) return null
    return { kind: 'lesson', catId: value.catId, lessonIndex, mode: null }
  }
  if (value.kind === 'practice') {
    if (lessonIndex !== -1 || !isStr(value.mode) || !(PRACTICE_MODES as readonly string[]).includes(value.mode)) return null
    if (value.due !== undefined && typeof value.due !== 'boolean') return null
    return {
      kind: 'practice',
      catId: value.catId,
      lessonIndex: -1,
      mode: value.mode,
      ...(value.due === true ? { due: true } : {}),
    }
  }
  return null
}

/**
 * Проверяет распарсенный черновик и приводит его к SessionDraft.
 * Возвращает null для чужой версии, просроченных и повреждённых данных.
 */
export function normalizeDraft(raw: unknown, now: number = Date.now()): SessionDraft | null {
  if (!isDict(raw) || raw.v !== DRAFT_VERSION) return null
  const spec = readSpec(raw.spec)
  if (!spec) return null

  const savedAt = finite(raw.savedAt)
  const startedAt = finite(raw.startedAt)
  const xp0 = finite(raw.xp0)
  if (savedAt === null || startedAt === null || xp0 === null) return null
  if (savedAt <= 0 || startedAt <= 0 || startedAt > savedAt || xp0 < 0) return null
  const age = now - savedAt
  if (age < 0 || age > DRAFT_TTL) return null

  if (!Array.isArray(raw.tasks) || raw.tasks.length === 0 || raw.tasks.length > MAX_TASKS) return null
  if (!raw.tasks.every(isTask)) return null
  const tasks = (raw.tasks as Task[]).map(normalizeTaskIds)
  const keys = new Set<string>()
  for (const task of tasks) {
    if (keys.has(task.key)) return null
    keys.add(task.key)
  }

  const index = integer(raw.index, 0)
  const ok = integer(raw.ok, 0)
  const bad = integer(raw.bad, 0)
  if (index === null || index > tasks.length) return null
  if (ok === null || bad === null) return null
  // index — номер следующего неотвеченного задания: отвечено не больше, чем пройдено.
  if (ok + bad > index) return null
  // index === tasks.length значит, что отвечены все задания: счётчики должны совпасть.
  if (index === tasks.length && ok + bad !== tasks.length) return null

  if (!Array.isArray(raw.mistakes) || !raw.mistakes.every((key) => isStr(key) && keys.has(key))) return null
  if (!isDict(raw.results)) return null
  const results: Record<string, boolean> = {}
  for (const key of Object.keys(raw.results)) {
    if (!Object.hasOwn(raw.results, key) || !isSafeKey(key) || !keys.has(key)) return null
    const value = raw.results[key]
    if (typeof value !== 'boolean') return null
    results[key] = value
  }
  if (typeof raw.retry !== 'boolean') return null

  // Необязательное поле: старый черновик без seen читается как раньше.
  let seen: string[] | undefined
  if (raw.seen !== undefined) {
    if (!Array.isArray(raw.seen) || raw.seen.length > MAX_SEEN) return null
    const unique = new Set<string>()
    for (const item of raw.seen) {
      if (!isStr(item) || item === '' || item.length > MAX_SEEN_SIGNATURE || unique.has(item)) return null
      unique.add(item)
    }
    seen = raw.seen as string[]
  }

  return {
    v: DRAFT_VERSION,
    spec,
    savedAt,
    tasks,
    index,
    ok,
    bad,
    mistakes: raw.mistakes as string[],
    results,
    startedAt,
    xp0,
    retry: raw.retry,
    ...(seen !== undefined ? { seen } : {}),
  }
}

/**
 * Приводит подписи пройденных заданий к безопасному виду: только непустые строки
 * разумной длины, без дублей и не больше MAX_SEEN. Новые подписи идут в конце,
 * их и сохраняем при превышении предела.
 */
function cleanSeen(seen: readonly unknown[]): string[] {
  const unique = new Set<string>()
  for (const item of seen) {
    if (typeof item === 'string' && item !== '' && item.length <= MAX_SEEN_SIGNATURE) unique.add(item)
  }
  const list = Array.from(unique)
  return list.length > MAX_SEEN ? list.slice(-MAX_SEEN) : list
}

export interface AnsweredDraftInput {
  spec: DraftSpec
  tasks: Task[]
  /** Номер задания, на которое дан ответ. */
  index: number
  ok: number
  bad: number
  /** Ключи уже ошибочных заданий. */
  mistakes: string[]
  results: Record<string, boolean>
  taskKey: string
  good: boolean
  startedAt: number
  xp0: number
  retry: boolean
  /** Подписи пройденных заданий сеанса страницы. */
  seen?: string[]
  savedAt: number
}

/**
 * Черновик после ответа: позиция сразу сдвигается на следующее задание
 * (или на tasks.length после последнего), чтобы перезагрузка до «Дальше»
 * не открыла уже оплаченное задание заново.
 */
export function draftAfterAnswer(input: AnsweredDraftInput): SessionDraft {
  const hasMistake = input.mistakes.includes(input.taskKey)
  return {
    v: DRAFT_VERSION,
    spec: input.spec,
    savedAt: input.savedAt,
    tasks: input.tasks,
    index: input.index + 1,
    ok: input.ok + (input.good ? 1 : 0),
    bad: input.bad + (input.good ? 0 : 1),
    mistakes: input.good || hasMistake ? input.mistakes : [...input.mistakes, input.taskKey],
    results: { ...input.results, [input.taskKey]: input.good },
    startedAt: input.startedAt,
    xp0: input.xp0,
    retry: input.retry,
    ...(input.seen !== undefined ? { seen: cleanSeen(input.seen) } : {}),
  }
}

type FullStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** localStorage, если он доступен; в Node и при запрете хранилища — null. */
function defaultStorage(): FullStorage | null {
  try {
    const store = typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
    if (!store || typeof store.getItem !== 'function' || typeof store.setItem !== 'function') return null
    if (typeof store.removeItem !== 'function') return null
    return store
  } catch {
    return null
  }
}

function removeKey(store: Pick<FullStorage, 'removeItem'>, key: string): void {
  try {
    store.removeItem(key)
  } catch {
    // Хранилище недоступно или запрещено: чистить нечего.
  }
}

function remove(store: Pick<FullStorage, 'removeItem'>): void {
  removeKey(store, DRAFT_KEY)
}

/** Читает черновик; битые, просроченные и чужие данные дают null и удаляются. */
export function readDraft(now: number = Date.now(), storage?: FullStorage): SessionDraft | null {
  const store = storage ?? defaultStorage()
  if (!store) return null
  let text: string | null
  try {
    text = store.getItem(DRAFT_KEY)
  } catch {
    return null
  }
  if (text === null || text === '') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    remove(store)
    return null
  }
  const draft = normalizeDraft(parsed, now)
  if (!draft) remove(store)
  return draft
}

/**
 * Метка вкладки, которая последней записала черновик: хранится в сыром JSON рядом с полями
 * черновика (normalizeDraft её не возвращает, API черновика не меняется). Хранится в
 * sessionStorage, чтобы пережить перезагрузку вкладки и различать вкладки.
 */
const OWNER_STORAGE_KEY = 'kazakh-trainer-draft-tab-v1'
let memoryOwner: string | null = null

function newOwnerId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {
    // нет crypto.randomUUID — обойдёмся случайной строкой
  }
  return 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

function currentTabOwner(): string {
  if (memoryOwner) return memoryOwner
  try {
    const ss = typeof globalThis.sessionStorage === 'undefined' ? null : globalThis.sessionStorage
    if (ss) {
      const existing = ss.getItem(OWNER_STORAGE_KEY)
      if (existing) {
        memoryOwner = existing
        return existing
      }
      const created = newOwnerId()
      ss.setItem(OWNER_STORAGE_KEY, created)
      memoryOwner = created
      return created
    }
  } catch {
    // sessionStorage запрещён — метка живёт только в памяти вкладки
  }
  memoryOwner = newOwnerId()
  return memoryOwner
}

/** Момент, относительно которого проверяем срок жизни существующего черновика при слиянии. */
function mergeReferenceNow(parsed: unknown, incomingSavedAt: number): number {
  if (isDict(parsed)) {
    const savedAt = finite(parsed.savedAt)
    if (savedAt !== null) return Math.max(incomingSavedAt, savedAt)
  }
  return incomingSavedAt
}

/**
 * Слияние черновика с уже сохранённым черновиком того же занятия: черновик с большим
 * index (кто дальше прошёл) остаётся основой, результаты ответов объединяются, побеждает
 * более продвинутый; ключи заданий, которых нет в tasks основы, отбрасываются, чтобы
 * результат оставался валидным. Черновик другого занятия не сливается — берётся входящий.
 */
export function mergeDrafts(existing: SessionDraft | null, incoming: SessionDraft): SessionDraft {
  if (!existing || !sameSpec(existing.spec, incoming.spec)) return incoming
  const existingAhead =
    existing.index > incoming.index || (existing.index === incoming.index && existing.savedAt > incoming.savedAt)
  const winner = existingAhead ? existing : incoming
  const loser = existingAhead ? incoming : existing
  const keys = new Set(winner.tasks.map((task) => task.key))
  const results: Record<string, boolean> = {}
  for (const [key, value] of Object.entries(loser.results)) {
    if (keys.has(key)) results[key] = value
  }
  for (const [key, value] of Object.entries(winner.results)) {
    if (keys.has(key)) results[key] = value
  }
  // Побеждает более продвинутый черновик, но подписи пройденного из обоих сохраняются:
  // работа над ошибками, открытая в двух вкладках, не должна забывать задания другой вкладки.
  const seen = mergeSeen(winner.seen, loser.seen)
  return {
    ...winner,
    savedAt: Math.max(existing.savedAt, incoming.savedAt),
    results,
    mistakes: winner.mistakes.filter((key) => keys.has(key)),
    ...(seen !== undefined ? { seen } : {}),
  }
}

/** Объединение подписей пройденного двух ревизий одного занятия; нет ни в одной — поля нет. */
function mergeSeen(a?: readonly string[], b?: readonly string[]): string[] | undefined {
  if (a === undefined && b === undefined) return undefined
  return cleanSeen([...(a ?? []), ...(b ?? [])])
}

/**
 * Сохраняет черновик, дописывая его слиянием с уже сохранённым того же занятия:
 * устаревшая вкладка не затирает более поздний прогресс и собранные ответы.
 * false — хранилище недоступно или запись не удалась.
 */
export function saveDraft(
  draft: SessionDraft,
  storage?: Pick<FullStorage, 'setItem'> & Partial<Pick<FullStorage, 'getItem'>>,
): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  let merged = draft
  if (typeof store.getItem === 'function') {
    try {
      const raw = store.getItem(DRAFT_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        const existing = normalizeDraft(parsed, mergeReferenceNow(parsed, draft.savedAt))
        if (existing) merged = mergeDrafts(existing, draft)
      }
    } catch {
      // битый или чужой черновик в хранилище не мешает сохранить новый
    }
  }
  const payload = merged.seen !== undefined ? { ...merged, seen: cleanSeen(merged.seen) } : merged
  try {
    store.setItem(DRAFT_KEY, JSON.stringify({ ...payload, owner: currentTabOwner() }))
    return true
  } catch {
    return false
  }
}

/**
 * Удаляет черновик этой вкладки (например, при выборе «Начать заново»).
 * Черновик, который последней записала другая вкладка, не удаляется: иначе она потеряла
 * бы свой прогресс. Черновик без метки (старая версия) удаляется как раньше.
 * Для завершения занятия есть clearDraftForSpec: там черновик чужой вкладки удалять нужно.
 * Возвращает true, если ключ удалён.
 */
export function clearDraft(
  storage?: Pick<FullStorage, 'removeItem'> & Partial<Pick<FullStorage, 'getItem'>>,
): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  if (typeof store.getItem === 'function') {
    try {
      const raw = store.getItem(DRAFT_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        if (isDict(parsed) && isStr(parsed.owner) && parsed.owner !== currentTabOwner()) return false
      }
    } catch {
      // битый черновик можно удалять
    }
  }
  try {
    store.removeItem(DRAFT_KEY)
    return true
  } catch {
    return false
  }
}

/**
 * Удаляет черновик указанного занятия независимо от того, какая вкладка его записала:
 * нужно после завершения занятия, иначе в другой вкладке (и на главной) осталось бы
 * «Продолжить урок» с уже отвеченными заданиями. Черновик другого занятия не трогает.
 * Возвращает true, если черновика этого занятия больше нет.
 */
export function clearDraftForSpec(
  spec: DraftSpec,
  storage?: Pick<FullStorage, 'removeItem'> & Partial<Pick<FullStorage, 'getItem'>>,
): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  if (typeof store.getItem === 'function') {
    try {
      const raw = store.getItem(DRAFT_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        const storedSpec = isDict(parsed) ? readSpec(parsed.spec) : null
        if (storedSpec && !sameSpec(storedSpec, spec)) return false
      }
    } catch {
      // битый черновик можно удалять
    }
  }
  try {
    store.removeItem(DRAFT_KEY)
    return true
  } catch {
    return false
  }
}

// --- Черновик теста уровня ---------------------------------------------------------------
// Тест уровня хранит свои вопросы (они собираются случайно), номер текущего вопроса,
// результаты ответов и выбранный вариант. Ключ отдельный: черновик урока или тренировки
// не перезаписывается и не читается тестом.

const TEST_QUESTION_KINDS = ['grammar', 'usage', 'reading', 'vocab'] as const

/** Черновик незавершённого теста уровня. */
export interface TestDraft {
  v: typeof TEST_DRAFT_VERSION
  /** Уровень теста, например 'a1'. */
  level: string
  savedAt: number
  /** Начало теста: при продолжении время вне страницы не входит в длительность. */
  startedAt: number
  xp0: number
  /** Вопросы попытки: при продолжении показываются те же, что были до перезагрузки. */
  questions: TestQuestion[]
  /** Номер текущего вопроса; завершённый тест в черновике не хранится. */
  index: number
  /** Результаты отвеченных вопросов: index или index + 1, если текущий уже отвечен. */
  answers: boolean[]
  /** Выбранный вариант текущего вопроса или null, если ответ ещё не дан. */
  picked: number | null
  /** Введённое слово текущего вопроса с вводом или null, если ответ ещё не дан. */
  typed: string | null
}

/** Пропуск в предложении вопроса с вводом: части предложения, верное слово и переводы. */
function isTypedGap(value: unknown): boolean {
  return (
    isDict(value) &&
    isStr(value.before) &&
    isStr(value.form) &&
    value.form.trim() !== '' &&
    isStr(value.after) &&
    isStr(value.ru) &&
    isStr(value.en)
  )
}

/** Вопрос с вводом слова: пропуск в предложении есть, вариантов и индекса верного нет. */
function isTypedQuestion(value: unknown): boolean {
  if (!isDict(value) || !('typed' in value)) return false
  if (!isStr(value.wordId) || value.wordId === '') return false
  return isTypedGap(value.typed) && !('options' in value) && value.correct === undefined
}

function isTestQuestion(value: unknown): value is TestQuestion {
  if (!isDict(value)) return false
  if (!isStr(value.key) || value.key === '') return false
  if (!isStr(value.kind) || !(TEST_QUESTION_KINDS as readonly string[]).includes(value.kind)) return false
  if (!isStr(value.topic)) return false
  if (!isDict(value.q) || !isStr(value.q.ru) || !isStr(value.q.en)) return false
  if (!isDict(value.why) || !isStr(value.why.ru) || !isStr(value.why.en)) return false
  if (value.wordId !== undefined && !(isStr(value.wordId) && value.wordId !== '')) return false
  if ('typed' in value) return isTypedQuestion(value)
  if (!isDict(value.options)) return false
  const options = value.options
  let count: number
  if ('kk' in options) {
    if (!Array.isArray(options.kk) || !isStringList(options.kk, 1)) return false
    count = options.kk.length
  } else if (isStringList(options.ru, 1) && isStringList(options.en, 1)) {
    if (options.ru.length !== options.en.length) return false
    count = options.ru.length
  } else {
    return false
  }
  const correct = integer(value.correct, 0)
  return correct !== null && correct < count
}

function testOptionCount(q: ChoiceQuestion): number {
  return 'kk' in q.options ? q.options.kk.length : q.options.ru.length
}

/**
 * Проверяет распарсенный черновик теста и приводит его к TestDraft.
 * Возвращает null для чужой версии, просроченных и повреждённых данных.
 */
export function normalizeTestDraft(raw: unknown, now: number = Date.now()): TestDraft | null {
  if (!isDict(raw) || raw.v !== TEST_DRAFT_VERSION) return null
  if (!isStr(raw.level) || raw.level === '') return null

  const savedAt = finite(raw.savedAt)
  const startedAt = finite(raw.startedAt)
  const xp0 = finite(raw.xp0)
  if (savedAt === null || startedAt === null || xp0 === null) return null
  if (savedAt <= 0 || startedAt <= 0 || startedAt > savedAt || xp0 < 0) return null
  const age = now - savedAt
  if (age < 0 || age > DRAFT_TTL) return null

  if (!Array.isArray(raw.questions) || raw.questions.length === 0 || raw.questions.length > MAX_TASKS) return null
  if (!raw.questions.every(isTestQuestion)) return null
  const questions = raw.questions as TestQuestion[]
  const keys = new Set<string>()
  for (const q of questions) {
    if (keys.has(q.key)) return null
    keys.add(q.key)
  }

  const index = integer(raw.index, 0)
  if (index === null || index >= questions.length) return null
  if (!Array.isArray(raw.answers) || !raw.answers.every((value) => typeof value === 'boolean')) return null
  const answers = raw.answers as boolean[]

  // У вопроса с вводом хранится введённое слово, у вопроса с выбором — номер варианта.
  const current = questions[index] as TestQuestion
  let picked: number | null = null
  let typed: string | null = null
  if ('typed' in current) {
    if (raw.picked !== null && raw.picked !== undefined) return null
    if (raw.typed !== null && raw.typed !== undefined) {
      if (!isStr(raw.typed) || raw.typed.trim() === '') return null
      typed = raw.typed
    }
  } else {
    if (raw.typed !== null && raw.typed !== undefined) return null
    if (raw.picked !== null) {
      const option = integer(raw.picked, 0)
      if (option === null || option >= testOptionCount(current)) return null
      picked = option
    }
  }
  // Ответы идут строго по порядку: у текущего вопроса ответ есть только после ответа на него.
  if (answers.length !== index + (picked !== null || typed !== null ? 1 : 0)) return null

  return { v: TEST_DRAFT_VERSION, level: raw.level, savedAt, startedAt, xp0, questions, index, answers, picked, typed }
}

/** Читает черновик теста уровня; чужой уровень, битые и просроченные данные дают null. */
export function readTestDraft(
  level: string,
  now: number = Date.now(),
  storage?: FullStorage,
): TestDraft | null {
  const store = storage ?? defaultStorage()
  if (!store) return null
  let text: string | null
  try {
    text = store.getItem(TEST_DRAFT_KEY)
  } catch {
    return null
  }
  if (text === null || text === '') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch {
    removeKey(store, TEST_DRAFT_KEY)
    return null
  }
  const draft = normalizeTestDraft(parsed, now)
  if (!draft) {
    removeKey(store, TEST_DRAFT_KEY)
    return null
  }
  return draft.level === level ? draft : null
}

/** Сохраняет черновик теста в отдельный ключ; false — хранилище недоступно или запись не удалась. */
export function saveTestDraft(
  draft: TestDraft,
  storage?: Pick<FullStorage, 'setItem'>,
): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  try {
    store.setItem(TEST_DRAFT_KEY, JSON.stringify(draft))
    return true
  } catch {
    return false
  }
}

/**
 * Удаляет черновик теста: после завершения теста или «начать заново».
 * Если передан level, черновик другого уровня не трогается.
 * Возвращает true, если черновика этого уровня больше нет.
 */
export function clearTestDraft(
  level?: string,
  storage?: Pick<FullStorage, 'removeItem'> & Partial<Pick<FullStorage, 'getItem'>>,
): boolean {
  const store = storage ?? defaultStorage()
  if (!store) return false
  if (level !== undefined && typeof store.getItem === 'function') {
    try {
      const raw = store.getItem(TEST_DRAFT_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        if (isDict(parsed) && isStr(parsed.level) && parsed.level !== level) return false
      }
    } catch {
      // битый черновик можно удалять
    }
  }
  try {
    store.removeItem(TEST_DRAFT_KEY)
    return true
  } catch {
    return false
  }
}

