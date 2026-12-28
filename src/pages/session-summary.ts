// Следующий шаг на экране итога занятия и «Слова для повторения»: чистые функции без React и DOM.
// Поведение проверяется тестами отдельно от страницы.

import type { Task } from '@/lib/tasks'
import type { Lang } from '@/lib/types'

/** Что предлагает главная кнопка итога. */
export type SummaryStepAction = 'nextLesson' | 'nextTopic' | 'again' | 'exit'

export interface SummaryStep {
  action: SummaryStepAction
  /** Адрес перехода для действий-переходов; у 'again' пустой — повтор запускает сама страница. */
  to: string
  /** Ключ подписи кнопки в i18n. */
  labelKey: string
}

export interface SummarySpec {
  kind: 'lesson' | 'practice'
  catId: string
  /** Номер урока в теме, с единицы. */
  number: number
}

export interface SummaryCourse {
  lessonsPerCategory: number
  categories: readonly { id: string }[]
}

export interface SummaryOptions {
  /** В пуле не осталось новых заданий для повтора. */
  noNewTasks?: boolean
}

/**
 * Главное действие итога — следующий шаг, а не повтор пройденного:
 * - урок: следующий урок темы; после последнего урока темы — первый урок следующей темы;
 *   после последнего урока курса — возврат в курс;
 * - тренировка: ещё один заход по новым заданиям, а когда новых заданий нет — возврат в тренажёр.
 */
export function summaryNextStep(
  spec: SummarySpec,
  course: SummaryCourse,
  options: SummaryOptions = {},
): SummaryStep {
  if (spec.kind === 'lesson') {
    if (spec.number < course.lessonsPerCategory) {
      return {
        action: 'nextLesson',
        to: `/lesson/${spec.catId}/${spec.number + 1}`,
        labelKey: 'lesson.summary.nextLesson',
      }
    }
    const index = course.categories.findIndex((category) => category.id === spec.catId)
    const nextCategory = index >= 0 ? course.categories[index + 1] : undefined
    if (nextCategory) {
      return {
        action: 'nextTopic',
        to: `/lesson/${nextCategory.id}/1`,
        labelKey: 'lesson.summary.nextTopic',
      }
    }
    return { action: 'exit', to: '/', labelKey: 'lesson.summary.toCourse' }
  }
  if (!options.noNewTasks) {
    return { action: 'again', to: '', labelKey: 'lesson.summary.again' }
  }
  return { action: 'exit', to: '/practice', labelKey: 'lesson.summary.toPractice' }
}

/** Набор действий итога: главное действие и какие вторичные кнопки показывать рядом. */
export interface SummaryActions {
  primary: SummaryStep
  /** Вторичная «Пройти ещё раз»: у тренировки повтор сам главный шаг, когда есть новые задания. */
  again: boolean
  /** Вторичный возврат: не дублирует главную кнопку, когда возврат — сам следующий шаг. */
  exit: boolean
  /** Вместо кнопки повтора — сообщение, что новых заданий в пуле не осталось. */
  noNewTasks: boolean
}

/** Действия экрана итога: одно главное и только те вторичные, что его не повторяют. */
export function summaryActions(
  spec: SummarySpec,
  course: SummaryCourse,
  options: SummaryOptions = {},
): SummaryActions {
  const primary = summaryNextStep(spec, course, options)
  const noNewTasks = options.noNewTasks === true
  return {
    primary,
    again: !noNewTasks && primary.action !== 'again',
    exit: primary.action !== 'exit',
    noNewTasks,
  }
}

/** Строка «Слов для повторения»: казахский текст и перевод. */
export interface ReviewLine {
  kk: string
  text: string
}

/** Что ошибочное задание показывает в «Словах для повторения»; quiz строки не даёт. */
function mistakeLine(task: Task, lang: Lang): ReviewLine | null {
  switch (task.kind) {
    case 'card':
    case 'choice':
    case 'type':
    case 'cloze':
    case 'translate':
    case 'listen':
      return { kk: task.word.kk, text: task.word[lang].w }
    case 'sentence':
      return { kk: task.word.ex, text: task.word[lang].ex }
    case 'morph':
      return { kk: task.item.blocks.join(' '), text: task.item[lang].prompt }
    case 'match':
      return { kk: task.words.map((w) => w.kk).join(', '), text: task.words.map((w) => w[lang].w).join(', ') }
    case 'quiz':
      return null
  }
}

/**
 * «Слова для повторения» без дублей: одна строка на уникальную пару «каз. текст + перевод»,
 * порядок — по первому появлению ошибки. Одно слово из разных заданий (карточка и выбор)
 * даёт одну строку; разные строки одного слова (слово и его пример) остаются обе.
 */
export function reviewLines(mistakes: readonly Task[], lang: Lang): ReviewLine[] {
  const lines: ReviewLine[] = []
  const seen = new Set<string>()
  for (const task of mistakes) {
    const line = mistakeLine(task, lang)
    if (!line) continue
    const key = JSON.stringify([line.kk, line.text])
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(line)
  }
  return lines
}

/** Сколько уникальных строк всего, сколько из них показано и сколько скрыто за «и ещё N». */
export function reviewCounts(lines: readonly ReviewLine[], limit: number): { total: number; shown: number; hidden: number } {
  const shown = Math.min(lines.length, Math.max(0, limit))
  return { total: lines.length, shown, hidden: lines.length - shown }
}
