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

  'progress.activity.title': { ru: 'Активность за 14 дней', en: 'Activity over 14 days' },
  'progress.activity.lead': {
    ru: 'Сколько ответов вы дали за последние две недели.',
    en: 'How many answers you gave over the last two weeks.',
  },
  'progress.activity.chart': {
    ru: 'Ответов по дням за последние 14 дней',
    en: 'Answers per day over the last 14 days',
  },
  'progress.day.title': { ru: '{date}: {answers}', en: '{date}: {answers}' },

  'progress.words.title': { ru: 'Слова', en: 'Words' },
  'progress.words.lead': {
    ru: 'Статусы слов из вашей истории ответов.',
    en: 'Word statuses from your answer history.',
  },
  'progress.words.new': { ru: 'Новые', en: 'New' },
  'progress.words.learning': { ru: 'Изучаются', en: 'In progress' },
  'progress.words.learned': { ru: 'Выучено', en: 'Learned' },
  'progress.words.due': { ru: 'Ждут повторения', en: 'Due for review' },
  'progress.words.byTopic': { ru: 'Выучено по темам', en: 'Learned by topic' },
  'progress.words.barsLabel': { ru: 'Выученные слова по темам', en: 'Learned words by topic' },

  'progress.lessons.title': { ru: 'Уроки по темам', en: 'Lessons by topic' },
  'progress.lessons.lead': {
    ru: 'Пройденные уроки и лучший результат в каждой теме.',
    en: 'Completed lessons and the best score in each topic.',
  },
  'progress.lessons.done.one': { ru: '{n} урок из {total}', en: '{n} of {total} lessons' },
  'progress.lessons.done.few': { ru: '{n} урока из {total}', en: '{n} of {total} lessons' },
  'progress.lessons.done.many': { ru: '{n} уроков из {total}', en: '{n} of {total} lessons' },
  'progress.lessons.best': { ru: 'лучший результат: {pct}%', en: 'best score: {pct}%' },
  'progress.lessons.noBest': { ru: 'ещё не проходили', en: 'not taken yet' },
  'progress.lessons.open': { ru: 'Открыть урок {n}', en: 'Open lesson {n}' },
  'progress.lessons.openAria': { ru: '{cat}: открыть урок {n}', en: '{cat}: open lesson {n}' },
  'progress.lessons.allDone': { ru: 'Все уроки пройдены', en: 'All lessons complete' },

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

  'progress.reset.title': { ru: 'Сбросить весь прогресс?', en: 'Reset all progress?' },
  'progress.reset.description': {
    ru: 'Исчезнут опыт, серия дней, история ответов, изученные слова и результаты уроков. Язык и тема оформления останутся прежними. Отменить это действие нельзя.',
    en: 'XP, day streak, answer history, learned words and lesson results will be removed. Language and appearance will stay as they are. This cannot be undone.',
  },
  'progress.reset.cancel': { ru: 'Оставить прогресс', en: 'Keep progress' },
} satisfies Record<string, Record<Lang, string>>
