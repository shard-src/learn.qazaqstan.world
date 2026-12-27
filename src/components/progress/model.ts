// Чистые расчёты для страницы «Прогресс»: их можно проверять без DOM.

import { plural, pluralForm, translate } from '@/app/i18n'
import type { DayPoint } from '@/components/DayChart'
import { LEVEL_IDS } from '@/lib/levels'
import { DAY, LEARNED_LEVEL, STEPS, isLearned, lessonId, todayKey, wordStatus } from '@/lib/store'
import { WEAK_LIMIT } from '@/lib/tasks'
import type { AppState, Course, Lang, LevelId, Word } from '@/lib/types'

/** Готовые варианты дневной цели. normalizeState зажимает цель в диапазон 1–200. */
export const GOAL_OPTIONS = [10, 20, 40, 80] as const

/** Варианты цели дня; текущее значение из файла добавляется, если его нет среди готовых. */
export function goalChoices(current: number): number[] {
  const list: number[] = [...GOAL_OPTIONS]
  if (Number.isFinite(current) && current > 0 && !list.includes(current)) list.push(current)
  return list.sort((a, b) => a - b)
}

/** Имя файла экспорта с локальной датой. */
export { exportFileName } from '@/lib/export-name'

export interface WordSummary {
  /** Всего слов в курсе: темы × уроков в теме × слов в уроке. */
  total: number
  /** Слов в одной теме. */
  perCategory: number
  /** Ещё не встречались (wordStatus === 'new'). */
  fresh: number
  learning: number
  /** Статус 'learned' по wordStatus. */
  learned: number
  due: number
  /** Выученные по уровню (isLearned) — для кольца и полос по темам. */
  known: number
  knownByCat: Record<string, number>
}

/** Считает статусы слов по state.words; id вне тем курса пропускает. */
export function summarizeWords(state: AppState, course: Course, now: number = Date.now()): WordSummary {
  const perCategory = course.lessonSize * course.lessonsPerCategory
  const total = course.categories.length * perCategory
  const knownByCat: Record<string, number> = {}
  for (const cat of course.categories) knownByCat[cat.id] = 0

  let seen = 0
  let learning = 0
  let learned = 0
  let due = 0

  for (const id of Object.keys(state.words)) {
    const sep = id.indexOf(':')
    const catId = sep > 0 ? id.slice(0, sep) : ''
    if (!(catId in knownByCat)) continue

    if (isLearned(state, id)) knownByCat[catId] += 1

    const status = wordStatus(state, id, now)
    if (status === 'new') continue
    seen += 1
    if (status === 'due') due += 1
    else if (status === 'learning') learning += 1
    else learned += 1
  }

  const known = Object.values(knownByCat).reduce((sum, n) => sum + n, 0)
  return {
    total,
    perCategory,
    fresh: Math.max(0, total - seen),
    learning,
    learned,
    due,
    known,
    knownByCat,
  }
}

export interface CategoryLessons {
  catId: string
  done: number
  total: number
  /** Лучший процент среди записей уроков темы; null — уроков ещё не было. */
  best: number | null
  /** Индекс следующего непройденного урока; null — все уроки пройдены. */
  next: number | null
}

/** Пройденные уроки, лучший результат и следующий урок по каждой теме. */
export function summarizeLessons(state: AppState, course: Course): CategoryLessons[] {
  return course.categories.map((cat) => {
    let done = 0
    let best: number | null = null
    let next: number | null = null
    for (let i = 0; i < course.lessonsPerCategory; i++) {
      const rec = state.lessons[lessonId(cat.id, i)]
      if (rec) {
        if (rec.done) done += 1
        best = best === null ? rec.best : Math.max(best, rec.best)
      }
      if (next === null && !rec?.done) next = i
    }
    return { catId: cat.id, done, total: course.lessonsPerCategory, best, next }
  })
}

/** Сколько слов выучено в темах каждого уровня. */
export interface LevelWords {
  level: LevelId
  known: number
  total: number
}

/** Выученные слова по уровням тем; уровни без тем курса пропускаются. */
export function wordsByLevel(state: AppState, course: Course): LevelWords[] {
  const levelOf = new Map(course.categories.map((cat) => [cat.id, cat.level] as const))
  const known = new Map<LevelId, number>()
  for (const id of Object.keys(state.words)) {
    const sep = id.indexOf(':')
    const level = sep > 0 ? levelOf.get(id.slice(0, sep)) : undefined
    if (level !== undefined && isLearned(state, id)) known.set(level, (known.get(level) ?? 0) + 1)
  }

  const perCategory = course.lessonSize * course.lessonsPerCategory
  const out: LevelWords[] = []
  for (const level of LEVEL_IDS) {
    const topics = course.categories.filter((cat) => cat.level === level).length
    if (topics > 0) out.push({ level, known: known.get(level) ?? 0, total: topics * perCategory })
  }
  return out
}

/**
 * Слова к повторению на ближайшие 7 дней, начиная с сегодня.
 * Просроченные попадают в сегодня, срок дальше недели в расчёт не идёт.
 */
export function reviewForecast(state: AppState, course: Course, lang: Lang, now: number = Date.now()): DayPoint[] {
  const cats = new Set(course.categories.map((cat) => cat.id))
  const base = new Date(now)
  const year = base.getFullYear()
  const month = base.getMonth()
  const date = base.getDate()
  // Начало каждого из восьми дней: из-за перехода часов сутки не всегда длятся 24 часа.
  const bounds = Array.from({ length: 8 }, (_, i) => new Date(year, month, date + i).getTime())
  const counts = [0, 0, 0, 0, 0, 0, 0]

  for (const id of Object.keys(state.words)) {
    const sep = id.indexOf(':')
    if (sep <= 0 || !cats.has(id.slice(0, sep))) continue
    const word = state.words[id]
    if (!word.n || word.due >= bounds[7]) continue
    let index = 0
    while (word.due >= bounds[index + 1]) index += 1
    counts[index] += 1
  }

  const format = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short' })
  const weekday = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { weekday: 'short' })
  return counts.map((value, i) => {
    const day = new Date(year, month, date + i, 12)
    return {
      key: todayKey(day.getTime()),
      label: weekday.format(day),
      value,
      title: translate(lang, 'progress.review.day.title', {
        date: format.format(day),
        words: plural(lang, value, 'common.words'),
      }),
    }
  })
}

/** Слово, в котором ученик ошибался. */
export interface WeakWord {
  id: string
  catId: string
  /** Казахское слово из словаря курса; если слова нет — часть id после двоеточия. */
  kk: string
  /** Сколько раз ошиблись. */
  wrong: number
  /** Сколько раз отвечали. */
  answers: number
  /** Доля верных ответов в процентах. */
  pct: number
}

/** Категория курса может нести словарь слов темы с исходным написанием kk. */
type CategoryWithWords = Course['categories'][number] & { words?: readonly Word[] }

/**
 * Слова с ошибками: сначала с большим числом ошибок, при равенстве — с худшей точностью.
 * Слова без ошибок и слова из тем вне курса пропускаются.
 * Лимит по умолчанию общий с тренировкой «Слабые слова» — WEAK_LIMIT.
 */
export function weakWords(state: AppState, course: Course, limit = WEAK_LIMIT): WeakWord[] {
  const cats = new Set(course.categories.map((cat) => cat.id))
  // Исходное написание kk берём из словаря слов темы: в id слова оно хранится в нижнем регистре.
  // Слова вне словаря курса показываются как раньше — суффиксом id после двоеточия.
  const kkById = new Map<string, string>()
  for (const cat of course.categories as readonly CategoryWithWords[]) {
    for (const w of cat.words ?? []) kkById.set(w.id.toLowerCase(), w.kk)
  }
  const out: WeakWord[] = []
  for (const id of Object.keys(state.words)) {
    const sep = id.indexOf(':')
    const catId = sep > 0 ? id.slice(0, sep) : ''
    const word = state.words[id]
    if (!cats.has(catId) || word.w <= 0 || word.n <= 0) continue
    const pct = Math.min(100, Math.max(0, Math.round((word.c / word.n) * 100)))
    out.push({ id, catId, kk: kkById.get(id.toLowerCase()) ?? id.slice(sep + 1), wrong: word.w, answers: word.n, pct })
  }
  out.sort(
    (a, b) => b.wrong - a.wrong || a.pct - b.pct || b.answers - a.answers || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
  return out.slice(0, limit)
}

/** Итоги по дням графика активности. */
export interface ActivitySummary {
  /** Ответов за все дни. */
  total: number
  /** Дней, в которые цель достигнута. */
  goalDays: number
  /** Ответов в лучший день. */
  best: number
  /** Ключ лучшего дня; null — ответов не было. При равенстве берётся самый поздний день. */
  bestKey: string | null
  /** Среднее число ответов в день, округлённое до целого. */
  average: number
}

/** Считает итоги по точкам графика: сумму, дни с целью, лучший день и среднее. */
export function summarizeActivity(days: readonly DayPoint[], goal: number): ActivitySummary {
  let total = 0
  let goalDays = 0
  let best = 0
  let bestKey: string | null = null
  for (const day of days) {
    total += day.value
    if (goal > 0 && day.value >= goal) goalDays += 1
    if (day.value > 0 && day.value >= best) {
      best = day.value
      bestKey = day.key
    }
  }
  return { total, goalDays, best, bestKey, average: days.length > 0 ? Math.round(total / days.length) : 0 }
}

/** Сколько уроков пройдено во всех темах. */
export function lessonsTotal(items: readonly CategoryLessons[]): { done: number; total: number } {
  return items.reduce((sum, item) => ({ done: sum.done + item.done, total: sum.total + item.total }), {
    done: 0,
    total: 0,
  })
}

/** Последние 14 дней активности: ключи как в todayKey(), подписи на языке интерфейса. */
export function activityDays(state: AppState, lang: Lang, now: number = Date.now()): DayPoint[] {
  const format = new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'short' })
  const base = new Date(now)
  const out: DayPoint[] = []
  for (let i = 13; i >= 0; i--) {
    // Полдень местного времени: соседние дни не съезжают из-за перехода часов.
    const date = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i, 12)
    const key = todayKey(date.getTime())
    const value = state.days[key] ?? 0
    out.push({
      key,
      label: String(date.getDate()),
      value,
      title: translate(lang, 'progress.day.title', {
        date: format.format(date),
        answers: plural(lang, value, 'common.answers'),
      }),
    })
  }
  return out
}

/** Окраска дня в календаре: 0 — без ответов, 1 — меньше половины цели, 2 — половина цели, 3 — цель, 4 — двойная цель. */
export type CalendarLevel = 0 | 1 | 2 | 3 | 4

export function calendarLevel(value: number, goal: number): CalendarLevel {
  if (value <= 0) return 0
  const target = goal > 0 ? goal : 1
  if (value >= target * 2) return 4
  if (value >= target) return 3
  if (value * 2 >= target) return 2
  return 1
}

/** Один день календаря активности. */
export interface CalendarDay {
  key: string
  value: number
  level: CalendarLevel
  title: string
  /** День позже сегодняшнего: в календаре остаётся пустым местом. */
  future: boolean
}

/** Неделя календаря: семь дней с понедельника. */
export interface CalendarWeek {
  /** Ключ понедельника. */
  key: string
  /** Короткое название месяца над колонкой; null — подпись не нужна. */
  month: string | null
  days: CalendarDay[]
}

/**
 * Календарь активности за последние недели: недели с понедельника, последняя — текущая.
 * Дни позже сегодняшнего помечаются как будущие, числа из state.days для них не берутся.
 */
export function activityCalendar(state: AppState, lang: Lang, now: number = Date.now(), weeks = 12): CalendarWeek[] {
  const base = new Date(now)
  const today = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12)
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7), 12)
  const locale = lang === 'ru' ? 'ru-RU' : 'en-US'
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' })
  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short' })
  const count = Math.max(1, Math.trunc(weeks))
  const out: CalendarWeek[] = []
  let prevMonth = -1

  for (let w = 0; w < count; w++) {
    const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - (count - 1) * 7 + w * 7, 12)
    const days: CalendarDay[] = []
    for (let d = 0; d < 7; d++) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d, 12)
      const key = todayKey(date.getTime())
      const future = date.getTime() > today.getTime()
      const value = future ? 0 : (state.days[key] ?? 0)
      const goal =
        value <= 0
          ? ''
          : ` — ${translate(lang, value >= state.goal ? 'progress.activity.goalMet' : 'progress.activity.goalMissed')}`
      days.push({
        key,
        value,
        level: calendarLevel(value, state.goal),
        title:
          translate(lang, 'progress.day.title', {
            date: format.format(date),
            answers: plural(lang, value, 'common.answers'),
          }) + goal,
        future,
      })
    }
    const month = start.getMonth()
    out.push({ key: todayKey(start.getTime()), month: month !== prevMonth ? monthFormat.format(start) : null, days })
    prevMonth = month
  }
  return out
}

/** Итоги календаря активности: считаются только по прошедшим дням. */
export interface CalendarSummary {
  /** Дней с хотя бы одним ответом. */
  activeDays: number
  /** Дней, в которые цель достигнута. */
  goalDays: number
  /** Самая длинная серия дней с ответами подряд. */
  bestStreak: number
  /** Всего дней в периоде. */
  days: number
}

export function summarizeCalendar(weeks: readonly CalendarWeek[]): CalendarSummary {
  let activeDays = 0
  let goalDays = 0
  let bestStreak = 0
  let run = 0
  let days = 0
  for (const week of weeks) {
    for (const day of week.days) {
      if (day.future) continue
      days += 1
      if (day.value > 0) {
        activeDays += 1
        run += 1
        if (run > bestStreak) bestStreak = run
      } else {
        run = 0
      }
      if (day.level >= 3) goalDays += 1
    }
  }
  return { activeDays, goalDays, bestStreak, days }
}

/** Слова на одном уровне интервального повторения. */
export interface MemoryBucket {
  level: number
  /** Интервал до следующего повторения в миллисекундах. */
  interval: number
  /** Считается ли уровень выученным. */
  learned: boolean
  count: number
}

/** Сколько слов с ответами находится на каждом уровне повторения; уровни без слов остаются с нулём. */
export function memoryLevels(state: AppState, course: Course): MemoryBucket[] {
  const cats = new Set(course.categories.map((cat) => cat.id))
  const counts = new Array<number>(STEPS.length).fill(0)
  for (const id of Object.keys(state.words)) {
    const sep = id.indexOf(':')
    if (sep <= 0 || !cats.has(id.slice(0, sep))) continue
    const word = state.words[id]
    if (!word.n) continue
    const level = Math.min(STEPS.length - 1, Math.max(0, word.l))
    counts[level] += 1
  }
  return counts.map((count, level) => ({
    level,
    interval: STEPS[level],
    learned: level >= LEARNED_LEVEL,
    count,
  }))
}

/** Подпись интервала повторения: число, единица и полный текст. */
export interface IntervalLabel {
  n: string
  unit: string
  text: string
}

export function intervalLabel(lang: Lang, ms: number): IntervalLabel {
  if (ms <= 0) {
    const text = translate(lang, 'progress.words.memoryNow')
    return { n: text, unit: '', text }
  }
  const key = ms < 3_600_000 ? 'common.minutes' : ms < DAY ? 'common.hours' : 'common.days'
  const size = ms < 3_600_000 ? 60_000 : ms < DAY ? 3_600_000 : DAY
  const value = Math.round(ms / size)
  return { n: String(value), unit: translate(lang, `${key}.unit.${pluralForm(lang, value)}`), text: plural(lang, value, key) }
}

/** Сводка по одной теме: сколько слов выучено и с какой точностью. */
export interface TopicStat {
  catId: string
  total: number
  /** Слов с хотя бы одним ответом. */
  seen: number
  known: number
  due: number
  answers: number
  correct: number
  /** Точность в процентах; null — ответов не было. */
  accuracy: number | null
}

/** Сводка по каждой теме курса в порядке курса; слова чужих тем пропускаются. */
export function topicStats(state: AppState, course: Course, now: number = Date.now()): TopicStat[] {
  const perCategory = course.lessonSize * course.lessonsPerCategory
  const stats: TopicStat[] = course.categories.map((cat) => ({
    catId: cat.id,
    total: perCategory,
    seen: 0,
    known: 0,
    due: 0,
    answers: 0,
    correct: 0,
    accuracy: null,
  }))
  const byCat = new Map(stats.map((stat) => [stat.catId, stat] as const))

  for (const id of Object.keys(state.words)) {
    const sep = id.indexOf(':')
    const stat = sep > 0 ? byCat.get(id.slice(0, sep)) : undefined
    if (!stat) continue
    const word = state.words[id]
    if (word.n <= 0) continue
    stat.seen += 1
    if (word.l >= LEARNED_LEVEL) stat.known += 1
    if (word.due <= now) stat.due += 1
    stat.answers += word.n
    stat.correct += word.c
  }

  for (const stat of stats) {
    stat.accuracy = stat.answers > 0 ? Math.min(100, Math.max(0, Math.round((stat.correct / stat.answers) * 100))) : null
  }
  return stats
}

/** Темы с ответами, от худшей точности к лучшей; при равенстве — с большим числом ответов. */
export function weakestTopics(stats: readonly TopicStat[], limit = 8): TopicStat[] {
  return stats
    .filter((stat) => stat.accuracy !== null)
    .sort(
      (a, b) =>
        (a.accuracy ?? 0) - (b.accuracy ?? 0) ||
        b.answers - a.answers ||
        (a.catId < b.catId ? -1 : a.catId > b.catId ? 1 : 0),
    )
    .slice(0, limit)
}

/** Полоса качества урока: none — не пройден, poor — ниже 50%, fair — 50–69%, good — 70–89%, excellent — 90% и выше. */
export type ScoreBand = 'none' | 'poor' | 'fair' | 'good' | 'excellent'

export function scoreBand(done: boolean, best: number | null): ScoreBand {
  if (!done || best === null) return 'none'
  if (best >= 90) return 'excellent'
  if (best >= 70) return 'good'
  if (best >= 50) return 'fair'
  return 'poor'
}

/** Клетка карты уроков. */
export interface LessonCell {
  /** Номер урока в теме, начиная с нуля. */
  index: number
  done: boolean
  /** Лучший результат в процентах; null — урока ещё не было. */
  best: number | null
  band: ScoreBand
}

/** Карта уроков: строка на каждую тему курса, клетка на каждый урок. */
export function lessonMatrix(state: AppState, course: Course): { catId: string; cells: LessonCell[] }[] {
  return course.categories.map((cat) => ({
    catId: cat.id,
    cells: Array.from({ length: course.lessonsPerCategory }, (_, index) => {
      const record = state.lessons[lessonId(cat.id, index)]
      const done = record?.done === true
      const best = record ? record.best : null
      return { index, done, best, band: scoreBand(done, best) }
    }),
  }))
}

/** Какие разделы «Прогресса» с данными показывать: пустые скрыты, частично заполненные видны целиком. */
export interface ProgressSections {
  activity: boolean
  words: boolean
  lessons: boolean
  results: boolean
}

/** Активность есть, когда есть хотя бы один день с ответами. */
export function hasActivityData(state: AppState): boolean {
  return Object.values(state.days).some((answers) => answers > 0)
}

/** Слова есть, когда хотя бы одно слово курса получило хотя бы один ответ. */
export function hasWordsData(state: AppState, course: Course): boolean {
  const cats = new Set(course.categories.map((cat) => cat.id))
  for (const id of Object.keys(state.words)) {
    const sep = id.indexOf(':')
    if (sep <= 0 || !cats.has(id.slice(0, sep))) continue
    if (state.words[id].n > 0) return true
  }
  return false
}

/** Уроки есть, когда начат хотя бы один урок курса: пройден или была попытка. */
export function hasLessonsData(state: AppState, course: Course): boolean {
  return course.categories.some((cat) =>
    Array.from({ length: course.lessonsPerCategory }, (_, index) => lessonId(cat.id, index)).some(
      (id) => state.lessons[id] !== undefined,
    ),
  )
}

/** Результаты есть, когда есть результат теста уровня или сыгранная партия. */
export function hasResultsData(state: AppState): boolean {
  if (Object.values(state.tests).some((test) => test !== undefined)) return true
  return Object.values(state.games).some((game) => game !== undefined && game.plays > 0)
}

/** Видимость разделов с данными для страницы «Прогресс». */
export function progressSections(state: AppState, course: Course): ProgressSections {
  return {
    activity: hasActivityData(state),
    words: hasWordsData(state, course),
    lessons: hasLessonsData(state, course),
    results: hasResultsData(state),
  }
}

