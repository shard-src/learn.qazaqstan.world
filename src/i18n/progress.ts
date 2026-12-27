import type { Lang } from '@/lib/types'

/** Страница «Прогресс»: сводка, активность, слова, уроки, настройки и сохранение. */
export const progress = {
  'progress.lead': {
    ru: 'Статистика, настройки и сохранение прогресса в одном месте.',
    en: 'Statistics, settings and progress backup in one place.',
  },

  'progress.summary.title': { ru: 'Сводка', en: 'Summary' },
  'progress.summary.learned': { ru: 'Изучено слов', en: 'Words learned' },
  'progress.summary.of': { ru: 'изучено из {words}', en: 'learned of {words}' },
  'progress.accuracy': { ru: 'Точность', en: 'Accuracy' },

  'progress.next.title': { ru: 'Следующий шаг', en: 'Next step' },
  'progress.next.lead': {
    ru: 'Что сделать сейчас, чтобы не терять темп.',
    en: 'What to do now to keep your pace.',
  },
  'progress.next.review.title': { ru: 'Слова', en: 'Words' },
  'progress.next.review.due': { ru: 'Ждут повторения: {words}.', en: 'Due for review: {words}.' },
  'progress.next.review.fresh': {
    ru: 'Слов к повторению нет. Осталось выучить: {words}.',
    en: 'Nothing is due. Left to learn: {words}.',
  },
  'progress.next.review.all': {
    ru: 'Слов к повторению нет, новых не осталось.',
    en: 'Nothing is due and no new words are left.',
  },
  'progress.next.review.go': { ru: 'Повторить', en: 'Review' },
  'progress.next.review.learn': { ru: 'Учить новые', en: 'Learn new' },
  'progress.next.lesson.title': { ru: 'Урок', en: 'Lesson' },
  'progress.next.lesson.text': { ru: '{cat}: урок {n}.', en: '{cat}: lesson {n}.' },
  'progress.next.lesson.go': { ru: 'Открыть', en: 'Open' },
  'progress.next.lesson.done': { ru: 'Все уроки курса пройдены.', en: 'Every lesson in the course is complete.' },
  'progress.next.level.title': { ru: 'Уровень', en: 'Level' },
  'progress.next.level.none': {
    ru: 'Уровень не выбран: пройдите тест или выберите его сами.',
    en: 'No level chosen: take a test or pick one yourself.',
  },
  'progress.next.level.set': { ru: '{id} · {name} · {how}', en: '{id} · {name} · {how}' },
  'progress.next.level.passed': { ru: 'подтверждён тестом', en: 'confirmed by the test' },
  'progress.next.level.manual': { ru: 'выбран вручную', en: 'chosen manually' },
  'progress.next.level.go': { ru: 'К уровням', en: 'To levels' },

  'progress.activity.title': { ru: 'Активность', en: 'Activity' },
  'progress.activity.lead': {
    ru: 'Сколько ответов вы дали за последние 12 недель.',
    en: 'How many answers you gave over the last 12 weeks.',
  },
  'progress.activity.calendar': { ru: 'Календарь за 12 недель', en: 'Calendar for 12 weeks' },
  'progress.activity.calendarLead': {
    ru: 'Каждый квадрат — один день. Чем темнее, тем больше ответов.',
    en: 'Each square is one day. The darker it is, the more answers.',
  },
  'progress.activity.calendarLabel': {
    ru: 'Ответов по дням за последние 12 недель',
    en: 'Answers per day over the last 12 weeks',
  },
  'progress.activity.activeDays': { ru: 'Дней с ответами', en: 'Active days' },
  'progress.activity.bestStreak': { ru: 'Лучшая серия', en: 'Best streak' },
  'progress.activity.legendLess': { ru: 'Меньше', en: 'Less' },
  'progress.activity.legendMore': { ru: 'Больше', en: 'More' },
  'progress.activity.legendGoal': { ru: 'Цель достигнута', en: 'Goal reached' },
  'progress.activity.recent': { ru: 'Последние 14 дней', en: 'Last 14 days' },
  'progress.activity.chart': {
    ru: 'Ответов по дням за последние 14 дней',
    en: 'Answers per day over the last 14 days',
  },
  'progress.day.title': { ru: '{date}: {answers}', en: '{date}: {answers}' },
  'progress.activity.total': { ru: 'Ответов за 14 дней', en: 'Answers in 14 days' },
  'progress.activity.goalDays': { ru: 'Дней с целью', en: 'Days with goal' },
  'progress.activity.best': { ru: 'Лучший день', en: 'Best day' },
  'progress.activity.bestOn': { ru: 'Лучший день, {date}', en: 'Best day, {date}' },
  'progress.activity.average': { ru: 'Среднее в день', en: 'Average per day' },
  'progress.activity.goalLine': { ru: 'Цель дня: {answers}', en: 'Daily goal: {answers}' },
  'progress.activity.goalMet': { ru: 'цель достигнута', en: 'goal reached' },
  'progress.activity.goalMissed': { ru: 'цель не достигнута', en: 'goal not reached' },

  'progress.words.title': { ru: 'Слова', en: 'Words' },
  'progress.words.lead': {
    ru: 'Слова курса по статусам, темам и интервалам повторения.',
    en: 'Course words by status, topic and review interval.',
  },
  'progress.words.statuses': { ru: 'Из чего состоит словарь', en: 'What the vocabulary is made of' },
  'progress.words.statusesLead': {
    ru: 'Все слова курса по статусам изучения.',
    en: 'Every word in the course by study status.',
  },
  'progress.words.seen': { ru: 'слов с ответами', en: 'words answered' },
  'progress.words.new': { ru: 'Новые', en: 'New' },
  'progress.words.learning': { ru: 'Изучаются', en: 'In progress' },
  'progress.words.learned': { ru: 'Выучено', en: 'Learned' },
  'progress.words.due': { ru: 'Ждут повторения', en: 'Due for review' },
  'progress.words.memory': { ru: 'Прочность памяти', en: 'Memory strength' },
  'progress.words.memoryLead': {
    ru: 'Через сколько времени слова снова придут на повторение.',
    en: 'How soon the words come up for review again.',
  },
  'progress.words.memoryLabel': { ru: 'Слова по интервалам повторения', en: 'Words by review interval' },
  'progress.words.memoryNow': { ru: 'сразу', en: 'now' },
  'progress.words.memoryTitle': { ru: 'Интервал {interval}: {words}', en: 'Interval {interval}: {words}' },
  'progress.words.memoryLearning': { ru: 'Ещё изучаются', en: 'Still learning' },
  'progress.words.memoryLearned': { ru: 'Считаются выученными', en: 'Count as learned' },
  'progress.words.byTopic': { ru: 'Выучено по темам', en: 'Learned by topic' },
  'progress.words.byTopicLead': {
    ru: 'Плитка показывает долю выученных слов темы. Нажмите на неё, чтобы открыть тему в словаре.',
    en: 'A tile shows the share of learned words in a topic. Click it to open the topic in the dictionary.',
  },
  'progress.words.tileTitle': { ru: '{cat}: выучено {known} из {total}', en: '{cat}: {known} of {total} learned' },
  'progress.words.byLevel': { ru: 'Выучено по уровням', en: 'Learned by level' },
  'progress.words.levelOf': { ru: 'из {total}', en: 'of {total}' },
  'progress.words.byLevelLabel': { ru: 'Выученные слова по уровням', en: 'Learned words by level' },
  'progress.words.forecast': { ru: 'Повторения на неделю', en: 'Reviews for the week' },
  'progress.words.forecastLead': {
    ru: 'Сколько слов придёт на повторение в ближайшие 7 дней.',
    en: 'How many words will come up for review in the next 7 days.',
  },
  'progress.words.forecastLabel': {
    ru: 'Слов к повторению по дням на ближайшие 7 дней',
    en: 'Words due per day for the next 7 days',
  },
  'progress.words.forecastToday': { ru: 'Сегодня: {words}', en: 'Today: {words}' },
  'progress.words.forecastWeek': { ru: 'За неделю: {words}', en: 'Over the week: {words}' },
  'progress.review.day.title': { ru: '{date}: {words}', en: '{date}: {words}' },
  'progress.words.accuracyByTopic': { ru: 'Точность по темам', en: 'Accuracy by topic' },
  'progress.words.accuracyLead': {
    ru: 'Темы с самой низкой точностью ответов — с них стоит начать повторение.',
    en: 'The topics with the lowest answer accuracy — a good place to start reviewing.',
  },
  'progress.words.accuracyLabel': { ru: 'Точность ответов по темам', en: 'Answer accuracy by topic' },
  'progress.words.accuracyEmpty': {
    ru: 'Ответов пока нет — точность появится после первых занятий.',
    en: 'No answers yet — accuracy appears after your first practice.',
  },
  'progress.words.weak': { ru: 'Слова с ошибками', en: 'Words with mistakes' },
  'progress.words.weakLead': {
    ru: 'Слова, в которых вы ошибались чаще всего. Откройте слово в словаре, чтобы посмотреть перевод и примеры.',
    en: 'The words you got wrong most often. Open a word in the dictionary to see its translation and examples.',
  },
  'progress.words.weakEmpty': { ru: 'Ошибок пока нет.', en: 'No mistakes yet.' },
  'progress.words.weakWrong': { ru: 'ошибок: {n}', en: 'mistakes: {n}' },

  'progress.lessons.title': { ru: 'Уроки по темам', en: 'Lessons by topic' },
  'progress.lessons.lead': {
    ru: 'Пройденные уроки и лучший результат в каждой теме.',
    en: 'Completed lessons and the best score in each topic.',
  },
  'progress.lessons.overall': { ru: 'Пройдено {done} из {total} уроков', en: '{done} of {total} lessons completed' },
  'progress.lessons.matrix': { ru: 'Карта уроков', en: 'Lesson map' },
  'progress.lessons.matrixLead': {
    ru: 'Каждая клетка — урок. Цвет показывает лучший результат; нажмите на клетку, чтобы открыть урок.',
    en: 'Each cell is a lesson. The colour shows your best score; click a cell to open the lesson.',
  },
  'progress.lessons.matrixLabel': { ru: 'Результаты уроков по темам', en: 'Lesson scores by topic' },
  'progress.lessons.cellTitle': { ru: '{cat} · урок {n}: {pct}%', en: '{cat} · lesson {n}: {pct}%' },
  'progress.lessons.cellNew': { ru: '{cat} · урок {n}: ещё не пройден', en: '{cat} · lesson {n}: not taken yet' },
  'progress.lessons.cellTried': {
    ru: '{cat} · урок {n}: попытка {pct}%, урок не завершён',
    en: '{cat} · lesson {n}: attempt {pct}%, lesson not finished',
  },
  'progress.lessons.bandExcellent': { ru: '90% и выше', en: '90% and above' },
  'progress.lessons.bandGood': { ru: '70–89%', en: '70–89%' },
  'progress.lessons.bandFair': { ru: '50–69%', en: '50–69%' },
  'progress.lessons.bandPoor': { ru: 'ниже 50%', en: 'below 50%' },
  'progress.lessons.bandNone': { ru: 'не пройден', en: 'not taken' },

  'progress.results.title': { ru: 'Тесты и игры', en: 'Tests and games' },
  'progress.results.lead': {
    ru: 'Результаты тестов уровня и рекорды в играх.',
    en: 'Level test results and game records.',
  },
  'progress.results.tests': { ru: 'Тесты уровня', en: 'Level tests' },
  'progress.results.games': { ru: 'Игры', en: 'Games' },
  'progress.results.testLast': { ru: 'последний: {pct}%', en: 'last: {pct}%' },
  'progress.results.testDate': { ru: 'от {date}', en: 'on {date}' },
  'progress.results.gameNone': { ru: 'Ещё не сыграно', en: 'Not played yet' },
  'progress.results.retake': { ru: 'Пройти ещё раз', en: 'Retake' },
  'progress.results.bulletLabel': {
    ru: '{id}: лучший результат {best}%, последний {last}%',
    en: '{id}: best score {best}%, last {last}%',
  },
  'progress.results.threshold': { ru: 'Порог сдачи: {pct}%', en: 'Pass mark: {pct}%' },
  'progress.results.lastMark': { ru: 'последний результат', en: 'last result' },
  'progress.results.bestMark': { ru: 'лучший результат', en: 'best result' },

  'progress.settings.title': { ru: 'Настройки', en: 'Settings' },
  'progress.settings.theme': { ru: 'Тема оформления', en: 'Appearance' },
  'progress.settings.goal': { ru: 'Цель дня', en: 'Daily goal' },
  'progress.settings.goalHint': {
    ru: 'Сколько ответов в день вы хотите давать.',
    en: 'How many answers per day you want to give.',
  },
  'progress.settings.punct': {
    ru: 'Скрывать знаки препинания в сборке предложений',
    en: 'Hide punctuation in sentence building',
  },
  'progress.settings.punctHint': {
    ru: 'В сборке предложений знаки препинания не показываются среди блоков и их не нужно выбирать. После проверки они появляются в собранном ответе.',
    en: 'When you build sentences, punctuation marks are hidden among the blocks and do not need to be picked. They appear in the built answer after checking.',
  },
  'progress.lang.ru': { ru: 'Русский', en: 'Russian' },
  'progress.lang.en': { ru: 'Английский', en: 'English' },

  'progress.data.title': { ru: 'Сохранение прогресса', en: 'Progress backup' },
  'progress.data.lead': {
    ru: 'Прогресс хранится в этом браузере. Скачайте файл, чтобы сохранить копию или перенести прогресс на другое устройство.',
    en: 'Your progress is stored in this browser. Download a file to keep a copy or move your progress to another device.',
  },
  'progress.data.export': { ru: 'Скачать прогресс', en: 'Download progress' },
  'progress.data.import': { ru: 'Загрузить прогресс', en: 'Upload progress' },
  'progress.data.reset': { ru: 'Сбросить прогресс', en: 'Reset progress' },
  'progress.data.exported': { ru: 'Файл прогресса скачан.', en: 'Progress file downloaded.' },
  'progress.data.imported': { ru: 'Прогресс загружен из файла.', en: 'Progress loaded from the file.' },
  'progress.data.importError': {
    ru: 'Файл не подходит: выберите JSON-файл прогресса, скачанный на этой странице.',
    en: 'This file does not fit: choose a progress JSON file downloaded from this page.',
  },
  'progress.data.resetDone': {
    ru: 'Прогресс сброшен — можно начинать заново.',
    en: 'Progress reset — you can start again.',
  },
  'progress.data.importTooLarge': {
    ru: 'Файл больше 5 МБ — выберите файл прогресса поменьше.',
    en: 'The file is larger than 5 MB — choose a smaller progress file.',
  },
  'progress.data.backupError': {
    ru: 'Не удалось сохранить резервную копию — прогресс не изменён. Скачайте прогресс файлом, чтобы не потерять его.',
    en: 'Could not save a backup — your progress was not changed. Download your progress as a file so you do not lose it.',
  },

  // Баннеры о сохранении: нераспознанное сохранение, провал бэкапа и ошибка записи в хранилище.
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
    ru: 'Исчезнут опыт, серия дней, история ответов, изученные слова и результаты уроков. Язык и тема оформления останутся прежними. Отменить это действие нельзя.',
    en: 'XP, day streak, answer history, learned words and lesson results will be removed. Language and appearance will stay as they are. This cannot be undone.',
  },
  'progress.reset.cancel': { ru: 'Оставить прогресс', en: 'Keep progress' },
} satisfies Record<string, Record<Lang, string>>
