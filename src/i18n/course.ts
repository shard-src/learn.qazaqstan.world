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
  'course.inWork': { ru: 'В работе: {words}', en: 'In progress: {words}' },
  'course.learnedHint': {
    ru: 'Слово считается изученным с уровня 3: верный ответ поднимает уровень на 1, ошибка опускает на 2.',
    en: 'A word counts as learned from level 3: a correct answer raises its level by 1, a mistake lowers it by 2.',
  },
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
  'onboarding.takeTest': { ru: 'Пройти тест уровня', en: 'Take the level test' },
  'onboarding.pickTestLevel': { ru: 'Выберите уровень теста', en: 'Choose the test level' },
  'onboarding.skipAria': { ru: 'Пропустить онбординг', en: 'Skip onboarding' },
  // Живой пример карточки-перевёртыша на первом экране: «сәлем» ⇄ «Привет».
  'onboarding.demo.label': { ru: 'Пример карточки', en: 'Sample card' },
  'onboarding.demo.word': { ru: 'сәлем', en: 'сәлем' },
  'onboarding.demo.translation': { ru: 'Привет', en: 'Hello' },
  'onboarding.demo.flip': { ru: 'Перевернуть', en: 'Flip' },
  'onboarding.demo.tap': { ru: 'Нажмите, чтобы увидеть перевод', en: 'Tap to see the translation' },
  'onboarding.demo.meaning': { ru: 'Перевод', en: 'Translation' },

  // Догоняющая карточка на главной: урок уже начат, а онбординг не показывали.
  'catchup.title': { ru: 'Уровень и цель дня', en: 'Level and daily goal' },
  'catchup.lead': {
    ru: 'Вы уже начали урок. Проверьте уровень и цель дня — их можно изменить в любой момент.',
    en: 'You have already started a lesson. Check your level and daily goal — you can change them anytime.',
  },
  'catchup.levelAuto': {
    ru: 'Уровень поставлен по умолчанию по теме, с которой вы начали. Его можно уточнить тестом уровня.',
    en: 'The level is set by default from the topic you started. You can refine it with the level test.',
  },
  'catchup.ok': { ru: 'Понятно', en: 'Got it' },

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
  'course.today.quick': { ru: 'Тренировка дня · ~ {n} мин', en: 'Workout of the day · ~ {n} min' },
  'course.today.restart': { ru: 'Начать с тренировки · ~ {n} мин', en: 'Start with a workout · ~ {n} min' },
  'course.today.due': { ru: 'К повторению сегодня: {words}', en: 'To review today: {words}' },
  // N > 20: в сессию «Повторить» попадут только 20 самых срочных слов — подпись не обещает лишнего.
  // Формы нужны для родительного падежа: «20 из 21 слова» / «20 из 25 слов».
  'course.today.dueMore.one': {
    ru: 'К повторению сегодня: {shown} из {n} слова',
    en: 'To review today: {shown} of {n} word',
  },
  'course.today.dueMore.few': {
    ru: 'К повторению сегодня: {shown} из {n} слов',
    en: 'To review today: {shown} of {n} words',
  },
  'course.today.dueMore.many': {
    ru: 'К повторению сегодня: {shown} из {n} слов',
    en: 'To review today: {shown} of {n} words',
  },
  'course.today.review': { ru: 'Повторить', en: 'Review' },
  'course.lessonTime': { ru: '~ 10–15 мин', en: '~ 10–15 min' },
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
  // Возврат после паузы в 2+ дня: без упрёка, короткий путь «начать снова».
  'course.today.return': {
    ru: 'Вы вернулись после паузы — это хорошо. Серия начнётся заново с сегодняшнего дня: начните с короткой тренировки на ~ {n} мин.',
    en: 'You are back after a break — good to see you. Your streak starts over today: begin with a short ~ {n} min workout.',
  },
} satisfies Record<string, Record<Lang, string>>