// Типы данных курса и состояния тренажёра. Только типы, без логики.

export type Lang = 'ru' | 'en'
export type ThemeMode = 'auto' | 'light' | 'dark'

/** Уровни владения казахским по КАЗТЕСТ. C2 есть только в шкале CEFR и теста не имеет. */
export type LevelId = 'a1' | 'a2' | 'b1' | 'b2' | 'c1'
export type LevelKey = LevelId | 'c2'

export interface Category {
  id: string
  icon: string
  /** Основной раздел грамматики темы. */
  grammar: string
  /** Дополнительные разделы грамматики темы; основной раздел уже указан в grammar. */
  grammarExtra?: string[]
  kk: string
  name: Record<Lang, string>
  level: LevelId
}

export interface GrammarRef {
  id: string
  kk: string
  title: Record<Lang, string>
  level: LevelId
}

export interface Course {
  version: number
  lessonSize: number
  lessonsPerCategory: number
  categories: Category[]
  grammar: GrammarRef[]
}

export interface WordEntry {
  kk: string
  ex: string
  ru: { w: string; ex: string }
  en: { w: string; ex: string }
}

/** Слово с идентификатором темы: id = catId + ':' + kk.toLowerCase(). */
export interface Word extends WordEntry {
  id: string
  catId: string
}

export interface MorphItem {
  blocks: string[]
  wrong: string[]
  ru: { prompt: string; hint: string }
  en: { prompt: string; hint: string }
}

export interface QuizItem {
  options: { kk: string[] } | { ru: string[]; en: string[] }
  correct: number
  ru: { q: string; why: string }
  en: { q: string; why: string }
}

export interface CategoryData {
  id: string
  words: Word[]
  morph: MorphItem[]
  quiz: QuizItem[]
}

export interface Pool {
  words: Word[]
  morph: MorphItem[]
  quiz: QuizItem[]
}

export interface WordState {
  l: number
  n: number
  c: number
  w: number
  due: number
  t: number
}

export interface LessonState {
  done: boolean
  best: number
}

/** Результат теста уровня. seen — id вопросов последних попыток, чтобы не повторять их. */
export interface LevelTestState {
  best: number
  last: number
  attempts: number
  passed: boolean
  at: number
  seen: string[]
}

export interface GameState {
  /** Рекорды по числу раундов в партии: ключ — количество раундов. */
  best: Record<string, number>
  plays: number
  /** Лучший счёт в бесконечном режиме; 0 — в таком режиме ещё не играли. */
  endless: number
}

/** Сработавшая заморозка серии: пропущенный день, который она закрыла, и момент срабатывания. */
export interface StreakFreeze {
  /** Пропущенный день в формате YYYY-MM-DD (локальная дата). */
  day: string
  /** Момент срабатывания заморозки в мс: от него отсчитываются 7 суток до следующей. */
  at: number
}

export interface AppState {
  v: 1
  theme: ThemeMode
  goal: number
  xp: number
  streak: number
  lastDay: string
  days: Record<string, number>
  /** Заморозка серии; null — ещё не использовалась (или сохранение старое, без поля). */
  freeze: StreakFreeze | null
  words: Record<string, WordState>
  lessons: Record<string, LessonState>
  c: number
  w: number
  lang: Lang
  hidePunct: boolean
  /** Уровень, который ученик выбрал сам или подтвердил тестом. */
  level: LevelId | null
  tests: Record<string, LevelTestState>
  games: Record<string, GameState>
  /** Выбранное число раундов для каждой игры. */
  gameRounds: Record<string, number>
}

export interface EndingGroup {
  id: string
  grammar?: string
  kind?: string
  ru: string
  en: string
  forms: string[]
  after?: Record<string, { ru: string; en: string }>
  note?: { ru: string; en: string }
}

export interface Endings {
  version?: number
  comment?: string
  groups: EndingGroup[]
  notes?: Record<string, { ru: string; en: string }>
}

export interface Stems {
  version?: number
  comment?: string
  stems: { kk: string; ru: string; en: string }[]
}

// --- Уровни ---

export interface LevelSource {
  id: string
  title: Record<Lang, string>
  url: string
}

export interface LevelInfo {
  id: LevelKey
  kk: string
  name: Record<Lang, string>
  cefr: string
  cefrName: Record<Lang, string>
  /** Оценивается ли уровень в КАЗТЕСТ. */
  kaztest: boolean
  /** Объём словаря по описанию КАЗТЕСТ; null — в описании не указан. */
  vocab: { min: number; max: number } | null
  spheres: { kk: string[]; ru: string[]; en: string[] }
  official: Record<Lang, string>
  can: Record<Lang, string[]>
  cefrCan: Record<Lang, string[]>
  study: Record<Lang, string[]>
  focus: Record<Lang, string>
}

export interface LevelsData {
  version: number
  note: Record<Lang, string>
  kaztest: Record<Lang, string>
  sources: LevelSource[]
  levels: LevelInfo[]
}

// --- Тест уровня ---

export type LevelTestKind = 'grammar' | 'usage' | 'reading'

export interface LevelTestItem {
  id: string
  kind: LevelTestKind
  /** Раздел грамматики или 'text'. */
  topic: string
  q: Record<Lang, string>
  options: { kk: string[] } | { ru: string[]; en: string[] }
  correct: number
  why: Record<Lang, string>
}

export interface LevelTest {
  id: LevelId
  size: number
  pass: number
  items: LevelTestItem[]
}

// --- Шпаргалки ---

export interface CheatCell {
  kk: string
  ru: string
  en: string
}

/** Ячейка таблицы: строка видна всегда, объект с переводом скрывается в режиме самопроверки. */
export type CheatTableCell = string | CheatCell

export interface CheatTable {
  type: 'table'
  caption?: Record<Lang, string>
  head: Record<Lang, string[]>
  rows: CheatTableCell[][]
}

export interface CheatList {
  type: 'list'
  items: CheatCell[]
}

export interface CheatNote {
  type: 'note'
  text: Record<Lang, string>
}

export type CheatBlock = CheatTable | CheatList | CheatNote

export interface CheatDrill {
  q: string
  a: string
  /** Дополнительные верные ответы (синонимы) — принимаются наравне с основным. */
  alt?: string[]
  ru: string
  en: string
}

export interface Cheatsheet {
  id: string
  level: LevelId
  icon?: string
  kk: string
  title: Record<Lang, string>
  summary: Record<Lang, string>
  blocks: CheatBlock[]
  drill: CheatDrill[]
}

export interface CheatsheetIndexItem {
  id: string
  level: LevelId
  icon?: string
  kk: string
  title: Record<Lang, string>
  summary: Record<Lang, string>
}

export interface CheatsheetIndex {
  version: number
  items: CheatsheetIndexItem[]
}

// --- Игра «Окончания» ---

export interface EndingItem {
  stem: string
  ending: string
  word: string
  rule: string
  wrong: string[]
  ru: string
  en: string
}

export interface EndingsDrill {
  id: 'endings'
  items: EndingItem[]
}
