import type { Lang } from '@/lib/types'

/** Страница «Словарь». */
export const dictionary = {
  'dict.title': { ru: 'Словарь', en: 'Dictionary' },
  'dict.lead': {
    ru: 'Все {n} слов курса с примерами: ищите по казахскому слову, переводу или примеру.',
    en: 'All {n} words of the course with examples: search by Kazakh word, translation, or example.',
  },
  'dict.filters': { ru: 'Фильтры словаря', en: 'Dictionary filters' },
  'dict.searchLabel': { ru: 'Поиск по словарю', en: 'Search the dictionary' },
  'dict.searchPlaceholder': { ru: 'Слово, перевод или пример', en: 'Word, translation, or example' },
  'dict.level': { ru: 'Уровень', en: 'Level' },
  'dict.allLevels': { ru: 'Все уровни', en: 'All levels' },
  'dict.topic': { ru: 'Тема', en: 'Topic' },
  'dict.allTopics': { ru: 'Все темы', en: 'All topics' },
  'dict.status': { ru: 'Статус', en: 'Status' },
  'dict.status.all': { ru: 'Все статусы', en: 'All statuses' },
  'dict.status.new': { ru: 'Новое', en: 'New' },
  'dict.status.learning': { ru: 'Изучаю', en: 'Learning' },
  'dict.status.learned': { ru: 'Выучено', en: 'Learned' },
  'dict.status.due': { ru: 'К повторению', en: 'Due for review' },
  'dict.reset': { ru: 'Сбросить фильтры', en: 'Reset filters' },
  'dict.found.one': { ru: 'Найдено: {n} слово', en: '{n} word found' },
  'dict.found.few': { ru: 'Найдено: {n} слова', en: '{n} words found' },
  'dict.found.many': { ru: 'Найдено: {n} слов', en: '{n} words found' },
  'dict.shown': { ru: 'Показано {shown} из {total}', en: 'Showing {shown} of {total}' },
  'dict.more': { ru: 'Показать ещё', en: 'Show more' },
  'dict.listLabel': { ru: 'Список слов', en: 'Word list' },
  'dict.empty': { ru: 'Ничего не найдено', en: 'Nothing found' },
  'dict.emptyHint': {
    ru: 'Попробуйте изменить запрос или сбросить фильтры.',
    en: 'Try a different query or reset the filters.',
  },
  'dict.seen.one': { ru: 'Встречалось {n} раз', en: 'Seen {n} time' },
  'dict.seen.few': { ru: 'Встречалось {n} раза', en: 'Seen {n} times' },
  'dict.seen.many': { ru: 'Встречалось {n} раз', en: 'Seen {n} times' },
  'dict.reviewAt': { ru: 'Повтор: {when}', en: 'Review: {when}' },
} satisfies Record<string, Record<Lang, string>>
