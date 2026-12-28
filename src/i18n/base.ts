import type { Lang } from '@/lib/types'

/**
 * Ключи словарей ленивых маршрутов, которые нужны модулям главного чанка:
 * пропуск вступления урока (Onboarding), баннеры сохранения и сброса (ErrorBoundary,
 * SaveStatusBanner), достижения и уровни опыта (AchievementsToast и src/lib/achievements.ts).
 */
export const base = {
  'lesson.intro.skip': {
    ru: 'Не показывать вступление перед уроками',
    en: "Don't show the overview before lessons",
  },
  'progress.data.export': { ru: 'Скачать прогресс', en: 'Download progress' },
  'progress.data.reset': { ru: 'Сбросить прогресс', en: 'Reset progress' },

  // Баннеры о сохранении и сбросе: ErrorBoundary и SaveStatusBanner в главном чанке.
  'progress.save.unrecognizedTitle': {
    ru: 'Сохранение не распознано, прогресс не перезаписан',
    en: 'Saved data could not be read, progress was not overwritten',
  },
  'progress.save.unrecognizedSavedHint': {
    ru: 'В браузере осталось сохранение неизвестного формата. Мы сохранили его копию и не перезаписываем сохранение: до «Начать заново» прогресс живёт только в памяти. Скачайте резервную копию или начните заново.',
    en: 'Browser storage holds a save in an unknown format. We kept a copy and are not overwriting the save: until you start over, progress lives only in memory. Download the backup or start over.',
  },
  'progress.save.unrecognizedNotSavedHint': {
    ru: 'В браузере осталось сохранение неизвестного формата, но сохранить его копию в браузере не удалось. Скачайте резервную копию файлом. Сохранение не перезаписывается до «Начать заново».',
    en: 'Browser storage holds a save in an unknown format, but its copy could not be kept in the browser. Download the backup as a file. The save is not overwritten until you start over.',
  },
  'progress.save.downloadBackup': { ru: 'Скачать резервную копию', en: 'Download backup' },
  'progress.save.startOver': { ru: 'Начать заново', en: 'Start over' },
  'progress.save.startOverTitle': { ru: 'Начать заново?', en: 'Start over?' },
  'progress.save.startOverDescription': {
    ru: 'Нечитаемое сохранение будет заменено пустым прогрессом, а сохранение в браузере — перезаписано. Копия нечитаемого сохранения останется в отдельном резервном ключе.',
    en: 'The unreadable save will be replaced with empty progress and the browser save will be overwritten. A copy of the unreadable save stays in a separate backup key.',
  },
  'progress.save.startOverCancel': { ru: 'Отмена', en: 'Cancel' },
  'progress.save.backupFailedTitle': {
    ru: 'Резервная копия не создана — данные не изменены',
    en: 'Backup was not created — your data is unchanged',
  },
  'progress.save.backupFailedHint': {
    ru: 'Браузер не дал сохранить резервную копию перед этим действием, поэтому мы его отменили. Скачайте прогресс файлом, чтобы не потерять его.',
    en: 'The browser could not save a backup before this action, so we cancelled it. Download your progress as a file so you do not lose it.',
  },
  'progress.save.failedTitle': { ru: 'Прогресс не сохраняется', en: 'Progress is not being saved' },
  'progress.save.failedHint': {
    ru: 'Браузер не даёт записать прогресс: хранилище переполнено или недоступно. Скачайте прогресс файлом, чтобы не потерять его.',
    en: 'The browser cannot write your progress: storage is full or unavailable. Download your progress as a file so you do not lose it.',
  },

  'progress.reset.title': { ru: 'Сбросить весь прогресс?', en: 'Reset all progress?' },
  'progress.reset.description': {
    ru: 'Сбросятся опыт, серия дней с заморозкой, история ответов, слова, результаты уроков, тестов и игр, выбранный уровень и достижения. Цель дня вернётся к значению по умолчанию — 20 ответов в день, а знаки препинания в сборке предложений снова будут скрыты. Язык, тема оформления, напоминания и звук останутся прежними; вступление повторно не покажется, а незаконченные занятия (черновики) сохранятся. Текущий прогресс перед сбросом сохраняется в резервной копии — его можно восстановить в настройках.',
    en: 'XP, day streak with freeze, answer history, words, lesson, level test and game results, your selected level and achievements will be reset. The daily goal will return to the default 20 answers a day, and punctuation in sentence building will be hidden again. Language, appearance, reminders and sound will stay as they are; the welcome tour will not show again, and unfinished sessions (drafts) will be kept. Your current progress is saved to a backup before the reset — you can restore it in settings.',
  },
  'progress.reset.cancel': { ru: 'Оставить прогресс', en: 'Keep progress' },

  // Достижения и уровни опыта: тост AchievementsToast и ключи из src/lib/achievements.ts.
  'achievements.xp.level.1': { ru: 'Бастаушы (новичок)', en: 'Бастаушы (beginner)' },
  'achievements.xp.level.2': { ru: 'Оқушы (ученик)', en: 'Оқушы (student)' },
  'achievements.xp.level.3': { ru: 'Тәжірибеші (практик)', en: 'Тәжірибеші (practitioner)' },
  'achievements.xp.level.4': { ru: 'Әңгімелесуші (собеседник)', en: 'Әңгімелесуші (conversationalist)' },
  'achievements.xp.level.5': { ru: 'Оқырман (читатель)', en: 'Оқырман (reader)' },
  'achievements.xp.level.6': { ru: 'Шешен (оратор)', en: 'Шешен (orator)' },
  'achievements.xp.level.7': { ru: 'Жазушы (писатель)', en: 'Жазушы (writer)' },
  'achievements.xp.level.8': { ru: 'Білгір (знаток)', en: 'Білгір (expert)' },
  'achievements.xp.level.9': { ru: 'Ұстаз (мастер)', en: 'Ұстаз (master)' },
  'achievements.xp.level.10': { ru: 'Абыз (мудрец)', en: 'Абыз (sage)' },

  // Формы для фразы «{value} из {goal}»: родительный падеж («из 1 урока», «из 5 уровней»).
  'achievements.unit.lesson.one': { ru: '{n} урока', en: '{n} lesson' },
  'achievements.unit.lesson.few': { ru: '{n} уроков', en: '{n} lessons' },
  'achievements.unit.lesson.many': { ru: '{n} уроков', en: '{n} lessons' },
  'achievements.unit.level.one': { ru: '{n} уровня', en: '{n} level' },
  'achievements.unit.level.few': { ru: '{n} уровней', en: '{n} levels' },
  'achievements.unit.level.many': { ru: '{n} уровней', en: '{n} levels' },
  'achievements.unit.game.one': { ru: '{n} игры', en: '{n} game' },
  'achievements.unit.game.few': { ru: '{n} игр', en: '{n} games' },
  'achievements.unit.game.many': { ru: '{n} игр', en: '{n} games' },
  'achievements.unit.goalDay.one': { ru: '{n} дня с целью', en: '{n} day with goal' },
  'achievements.unit.goalDay.few': { ru: '{n} дней с целью', en: '{n} days with goal' },
  'achievements.unit.goalDay.many': { ru: '{n} дней с целью', en: '{n} days with goal' },

  'achievements.firstLesson.title': { ru: 'Первый шаг', en: 'First step' },
  'achievements.firstLesson.text': {
    ru: 'Завершите первый урок курса.',
    en: 'Complete your first course lesson.',
  },
  'achievements.streak7.title': { ru: '7 дней подряд', en: '7-day streak' },
  'achievements.streak7.text': { ru: 'Занимайтесь 7 дней подряд.', en: 'Practise 7 days in a row.' },
  'achievements.streak30.title': { ru: '30 дней подряд', en: '30-day streak' },
  'achievements.streak30.text': { ru: 'Занимайтесь 30 дней подряд.', en: 'Practise 30 days in a row.' },
  'achievements.words100.title': { ru: '100 слов', en: '100 words' },
  'achievements.words100.text': { ru: 'Выучите 100 слов.', en: 'Learn 100 words.' },
  'achievements.words1000.title': { ru: '1000 слов', en: '1000 words' },
  'achievements.words1000.text': { ru: 'Выучите 1000 слов.', en: 'Learn 1000 words.' },
  'achievements.goalDays30.title': { ru: 'Цель дня × 30', en: 'Daily goal × 30' },
  'achievements.goalDays30.text': {
    ru: 'Выполните дневную цель в 30 разных дней.',
    en: 'Meet your daily goal on 30 different days.',
  },
  'achievements.perfectLesson.title': { ru: 'Урок без ошибок', en: 'Perfect lesson' },
  'achievements.perfectLesson.text': {
    ru: 'Завершите урок с результатом 100%.',
    en: 'Finish a lesson with a score of 100%.',
  },
  'achievements.testA1.title': { ru: 'Тест A1 сдан', en: 'A1 test passed' },
  'achievements.testA1.text': { ru: 'Сдайте тест уровня A1.', en: 'Pass the A1 level test.' },
  'achievements.testC1.title': { ru: 'Тест C1 сдан', en: 'C1 test passed' },
  'achievements.testC1.text': { ru: 'Сдайте тест уровня C1.', en: 'Pass the C1 level test.' },
  'achievements.allTests.title': { ru: 'Все тесты A1–C1', en: 'All tests A1–C1' },
  'achievements.allTests.text': {
    ru: 'Сдайте тесты всех уровней от A1 до C1.',
    en: 'Pass the tests for every level from A1 to C1.',
  },
  'achievements.allGames.title': { ru: 'Все игры', en: 'Every game' },
  'achievements.allGames.text': {
    ru: 'Сыграйте хотя бы одну партию в каждую игру.',
    en: 'Play at least one round in every game.',
  },
  'achievements.answers1000.title': { ru: '1000 ответов', en: '1000 answers' },
  'achievements.answers1000.text': {
    ru: 'Дайте 1000 ответов в уроках и тренировках.',
    en: 'Give 1000 answers in lessons and practice.',
  },

  'achievements.toast.title': { ru: 'Достижение открыто', en: 'Achievement unlocked' },
  'achievements.toast.more': { ru: 'и ещё {n}', en: 'and {n} more' },
} satisfies Record<string, Record<Lang, string>>
