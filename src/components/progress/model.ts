// Чистые расчёты для страницы «Прогресс»: их можно проверять без DOM.

import { plural, translate } from '@/app/i18n'
import type { DayPoint } from '@/components/Bars'
import { isLearned, lessonId, todayKey, wordStatus } from '@/lib/store'
import type { AppState, Course, Lang } from '@/lib/types'

/** Готовые варианты дневной цели. normalizeState принимает любое положительное число. */
export const GOAL_OPTIONS = [10, 20, 40, 80] as const

/** Варианты цели дня; текущее значение из файла добавляется, если его нет среди готовых. */
export function goalChoices(current: number): number[] {
  const list: number[] = [...GOAL_OPTIONS]
  if (Number.isFinite(current) && current > 0 && !list.includes(current)) list.push(current)
  return list.sort((a, b) => a - b)
}

/** Имя файла экспорта с локальной датой. */
export function exportFileName(now: number = Date.now()): string {
  return `kazakh-progress-${todayKey(now)}.json`
}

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
