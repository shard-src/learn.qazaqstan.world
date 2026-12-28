import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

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
  'grammar.filters': { ru: 'Фильтр разделов', en: 'Section filter' },
  'grammar.level': { ru: 'Уровень разделов', en: 'Section level' },
  'grammar.listLabel': { ru: 'Разделы грамматики', en: 'Grammar sections' },
  'grammar.articleLabel': { ru: 'Текст раздела', en: 'Section text' },
  'grammar.filterLabel': { ru: 'Найти раздел', en: 'Find a section' },
  'grammar.filterPlaceholder': { ru: 'Название раздела', en: 'Section title' },
  'grammar.resetFilter': { ru: 'Сбросить фильтры', en: 'Reset filters' },
  'grammar.found.one': { ru: 'Найдено: {n} раздел', en: '{n} section found' },
  'grammar.found.few': { ru: 'Найдено: {n} раздела', en: '{n} sections found' },
  'grammar.found.many': { ru: 'Найдено: {n} разделов', en: '{n} sections found' },
  'grammar.empty': { ru: 'Разделов не найдено', en: 'No sections found' },
  'grammar.emptyHint': {
    ru: 'Измените запрос или уровень — или сбросьте фильтры.',
    en: 'Try a different query or level, or reset the filters.',
  },
  'grammar.noTopics': {
    ru: 'Отдельный раздел, не привязанный к теме курса',
    en: 'Standalone section, not tied to a course topic',
  },
  'grammar.toLesson': { ru: 'Урок: {cat}', en: 'Lesson: {cat}' },
  'grammar.dictLink': { ru: 'Словарь', en: 'Dictionary' },
  'grammar.dictLinkAria': { ru: 'Словарь темы: {cat}', en: 'Topic dictionary: {cat}' },
  'grammar.backToList': { ru: 'Назад к списку', en: 'Back to the list' },
  'grammar.pagerLabel': { ru: 'Соседние разделы', en: 'Neighbouring sections' },
  'grammar.prevLabel': { ru: 'Предыдущий раздел', en: 'Previous section' },
  'grammar.nextLabel': { ru: 'Следующий раздел', en: 'Next section' },
} satisfies Record<string, Record<Lang, string>>

registerMessages(grammar)
