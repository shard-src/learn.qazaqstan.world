import type { Lang } from '@/lib/types'

/** Страница «Курс». */
export const course = {
  'course.title': { ru: 'Курс', en: 'Course' },
  'course.lead': {
    ru: 'Курс из {cats} тем · {lessons} уроков · {words} слов с примерами',
    en: '{cats} topics · {lessons} lessons · {words} words with examples',
  },
  'course.learned': { ru: 'Изучено слов', en: 'Words learned' },
  'course.learnedOf': { ru: 'изучено из {n} слов', en: 'learned of {n} words' },
  'course.accuracy': { ru: 'точность', en: 'accuracy' },
  'course.streakDays.one': { ru: '{n} день подряд', en: '{n} day in a row' },
  'course.streakDays.few': { ru: '{n} дня подряд', en: '{n} days in a row' },
  'course.streakDays.many': { ru: '{n} дней подряд', en: '{n} days in a row' },
  'course.goal': { ru: 'цель дня', en: 'daily goal' },
  'course.continue': { ru: 'Продолжить: урок {n} · {cat}', en: 'Continue: lesson {n} · {cat}' },
  'course.start': { ru: 'Начать: урок {n} · {cat}', en: 'Start: lesson {n} · {cat}' },
  'course.allDone': { ru: 'Все уроки пройдены — тренироваться', en: 'All lessons complete — practise' },
  'course.levelMore': { ru: 'Что входит в уровень', en: 'What the level includes' },
  'course.pickLevel': { ru: 'Выбрать уровень или пройти тест', en: 'Pick a level or take a test' },
  'course.lesson': { ru: 'Урок {n}', en: 'Lesson {n}' },
  'course.lessonAria': { ru: 'Урок {n}, {cat}', en: 'Lesson {n}, {cat}' },
  'course.lessonWords': { ru: 'слов: {n}', en: '{n} words' },
  'course.lessonDone': {
    ru: 'пройден, лучший результат {pct}%',
    en: 'complete, best score {pct}%',
  },
  'course.lessonNext': { ru: 'следующий', en: 'next' },
  'course.lessonNew': { ru: 'новый', en: 'new' },
  'course.learnedCount': { ru: 'изучено {n} из {total}', en: '{n} of {total} learned' },
  'course.grammar': { ru: 'Грамматика: {title}', en: 'Grammar: {title}' },
} satisfies Record<string, Record<Lang, string>>