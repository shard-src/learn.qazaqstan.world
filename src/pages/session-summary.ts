// Следующий шаг на экране итога занятия: чистый выбор главного действия по виду занятия и курсу.
// Модуль не использует React и DOM — поведение проверяется тестами отдельно от страницы.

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
