import type { Lang } from '@/lib/types'

/** Страница «Грамматика». */
export const grammar = {
  'grammar.title': { ru: 'Грамматика', en: 'Grammar' },
  'grammar.lead.one': {
    ru: 'Справочник по грамматике курса: {n} раздел с примерами и таблицами.',
    en: 'Course grammar reference: {n} section with examples and tables.',
  },
  'grammar.lead.few': {
    ru: 'Справочник по грамматике курса: {n} раздела с примерами и таблицами.',
    en: 'Course grammar reference: {n} sections with examples and tables.',
  },
  'grammar.lead.many': {
    ru: 'Справочник по грамматике курса: {n} разделов с примерами и таблицами.',
    en: 'Course grammar reference: {n} sections with examples and tables.',
  },
  'grammar.level': { ru: 'Уровень разделов', en: 'Section level' },
  'grammar.listLabel': { ru: 'Разделы грамматики', en: 'Grammar sections' },
  'grammar.articleLabel': { ru: 'Текст раздела', en: 'Section text' },
  'grammar.filterLabel': { ru: 'Найти раздел', en: 'Find a section' },
  'grammar.filterPlaceholder': { ru: 'Название раздела', en: 'Section title' },
  'grammar.resetFilter': { ru: 'Сбросить фильтр', en: 'Reset filter' },
  'grammar.empty': { ru: 'Разделов не найдено', en: 'No sections found' },
  'grammar.topics': { ru: 'Темы курса', en: 'Course topics' },
  'grammar.noTopics': {
    ru: 'Отдельный раздел, не привязанный к теме курса',
    en: 'Standalone section, not tied to a course topic',
  },
  'grammar.toLesson': { ru: 'Урок: {cat}', en: 'Lesson: {cat}' },
  'grammar.dictLink': { ru: 'Словарь', en: 'Dictionary' },
  'grammar.dictLinkAria': { ru: 'Словарь темы: {cat}', en: 'Topic dictionary: {cat}' },
  'grammar.backToList': { ru: 'Назад к списку', en: 'Back to the list' },
  'grammar.choose': { ru: 'Выберите раздел грамматики', en: 'Choose a grammar section' },
  'grammar.chooseHint': {
    ru: 'Слева — все разделы курса. Текст выбранного раздела откроется здесь.',
    en: 'All course sections are on the left. The selected section will open here.',
  },
} satisfies Record<string, Record<Lang, string>>
