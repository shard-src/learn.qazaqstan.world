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
  'course.levels.title': { ru: 'Уровни', en: 'Levels' },
  'course.levels.all': { ru: 'Все уровни', en: 'All levels' },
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

  // Онбординг первого запуска на главной.
  'onboarding.title': { ru: 'Добро пожаловать в тренажёр казахского языка', en: 'Welcome to the Kazakh trainer' },
  'onboarding.lead': {
    ru: 'Слова, грамматика, тесты и игры. Один урок — 10–15 минут.',
    en: 'Words, grammar, tests and games. One lesson takes 10–15 minutes.',
  },
  'onboarding.goalTitle': { ru: 'Выберите цель дня', en: 'Choose a daily goal' },
  'onboarding.goalHint': {
    ru: 'Сколько ответов в день вы хотите давать: от этого зависят прогресс дня и серия.',
    en: 'How many answers per day you want to give: daily progress and your streak follow it.',
  },
  'onboarding.startA1': { ru: 'Начать первый урок', en: 'Start the first lesson' },
  'onboarding.intro': { ru: 'Вступление к уроку', en: 'Lesson overview' },
  'onboarding.takeTest': { ru: 'Пройти тест уровня', en: 'Take the level test' },
  'onboarding.pickTestLevel': { ru: 'Выберите уровень теста', en: 'Choose the test level' },
  'onboarding.skip': { ru: 'Пропустить', en: 'Skip' },

  // Блок «Сегодня» на главной.
  'course.today.title': { ru: 'Сегодня', en: 'Today' },
  'course.today.goalAria': { ru: 'Цель дня: {today} из {goal}', en: 'Daily goal: {today} of {goal}' },
  'course.today.goalAriaOver': { ru: 'Цель дня выполнена: ответов {today}', en: 'Daily goal reached: {today} answers' },
  'course.today.progress': { ru: 'Ответов сегодня: {today} из {goal}', en: 'Answers today: {today} of {goal}' },
  'course.today.progressOver': { ru: 'Ответов сегодня: {today}', en: 'Answers today: {today}' },
  'course.today.left': { ru: 'До цели дня осталось: {answers}', en: 'Left to daily goal: {answers}' },
  'course.today.met': { ru: 'Цель дня выполнена', en: 'Daily goal reached' },
  'course.today.streak': { ru: 'Серия: {value}', en: 'Streak: {value}' },
  'course.today.continue': { ru: 'Продолжить', en: 'Continue' },
  'course.today.continueLesson': { ru: 'Продолжить: урок {n} · {cat}', en: 'Continue: lesson {n} · {cat}' },
  'course.today.continuePractice': { ru: 'Продолжить тренировку', en: 'Continue practice' },
  'course.today.quick': { ru: 'Тренировка дня · ≈ {n} мин', en: 'Workout of the day · ≈ {n} min' },
  'course.lessonTime': { ru: '≈ 10–15 мин', en: '≈ 10–15 min' },
  'course.today.draftProgress': { ru: 'Задание {i} из {n}', en: 'Task {i} of {n}' },
  'course.today.nothing': {
    ru: 'Все уроки курса пройдены — можно повторить слова в тренажёре.',
    en: 'Every lesson is complete — review words in practice.',
  },
  // Подсказка «серия под угрозой»: сегодня ещё нет ответов, а серия жива.
  'course.today.threat.one': {
    ru: 'Серия {n} день под угрозой — ответьте сегодня, иначе она сгорит.',
    en: '{n}-day streak at risk — answer today or it will burn out.',
  },
  'course.today.threat.few': {
    ru: 'Серия {n} дня под угрозой — ответьте сегодня, иначе она сгорит.',
    en: '{n}-day streak at risk — answer today or it will burn out.',
  },
  'course.today.threat.many': {
    ru: 'Серия {n} дней под угрозой — ответьте сегодня, иначе она сгорит.',
    en: '{n}-day streak at risk — answer today or it will burn out.',
  },
  'course.today.threatFreeze': {
    ru: 'Заморозка доступна: один пропущенный день её не сожжёт.',
    en: 'A streak freeze is available: one missed day will not break it.',
  },
  // Спокойное сообщение в день, когда заморозка закрыла пропущенный день.
  'course.today.freezeFired': {
    ru: 'Заморозка сработала: день пропущен, серия сохранена.',
    en: 'Streak freeze worked: a day was missed, and your streak is saved.',
  },
} satisfies Record<string, Record<Lang, string>>