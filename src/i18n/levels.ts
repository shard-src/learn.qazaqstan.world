import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

/** Страница «Уровни». */
export const levels = {
  'levels.lead': {
    ru: 'Пять уровней КАЗТЕСТ и шкала CEFR: что умеет ученик на каждом уровне, сколько слов нужно и как к нему идти.',
    en: 'Five KAZTEST levels and the CEFR scale: what a learner can do at each level, how many words it takes and how to get there.',
  },
  'levels.list': { ru: 'Список уровней', en: 'Level list' },
  'levels.goCourse': { ru: 'Перейти к курсу', en: 'Go to course' },
  'levels.currentNone': {
    ru: 'Уровень пока не выбран — пройдите тест или выберите его сами.',
    en: 'No level chosen yet — take a test or pick one yourself.',
  },
  'levels.set': { ru: 'Сделать своим уровнем', en: 'Set as my level' },
  'levels.unset': { ru: 'Сбросить уровень', en: 'Clear level' },
  'levels.cefr': { ru: 'Шкала CEFR', en: 'CEFR scale' },
  'levels.vocab': { ru: 'Словарь', en: 'Vocabulary' },
  'levels.vocabRange': { ru: '{min}–{max} слов', en: '{min}–{max} words' },
  'levels.vocabUnknown': { ru: 'не указан', en: 'not specified' },
  'levels.content': { ru: 'Материал курса', en: 'Course material' },
  'levels.topicsCount.one': { ru: '{n} тема', en: '{n} topic' },
  'levels.topicsCount.few': { ru: '{n} темы', en: '{n} topics' },
  'levels.topicsCount.many': { ru: '{n} тем', en: '{n} topics' },
  'levels.rulesCount.one': { ru: '{n} правило', en: '{n} rule' },
  'levels.rulesCount.few': { ru: '{n} правила', en: '{n} rules' },
  'levels.rulesCount.many': { ru: '{n} правил', en: '{n} rules' },
  'levels.spheres': { ru: 'Сферы общения', en: 'Spheres of use' },
  'levels.official': { ru: 'Официальное описание', en: 'Official description' },
  'levels.can': { ru: 'Что умеет ученик', en: 'What the learner can do' },
  'levels.cefrCan': { ru: 'По шкале CEFR', en: 'On the CEFR scale' },
  'levels.study': { ru: 'Как изучать', en: 'How to study' },
  'levels.focus': { ru: 'Фокус уровня', en: 'Focus of the level' },
  'levels.topics': { ru: 'Темы курса', en: 'Course topics' },
  'levels.grammar': { ru: 'Грамматика', en: 'Grammar' },
  'levels.none': { ru: 'В курсе пока нет', en: 'Not in the course yet' },
  'levels.startTest': { ru: 'Пройти тест уровня', en: 'Take the level test' },
  'levels.testBest': { ru: 'Лучший результат', en: 'Best score' },
  'levels.testPassed': { ru: 'Сдан', en: 'Passed' },
  'levels.testNotPassed': { ru: 'Не сдан', en: 'Not passed' },
  'levels.testAttempts': { ru: 'Попыток: {n}', en: 'Attempts: {n}' },
  'levels.testNever': { ru: 'Тест ещё не пройден', en: 'Test not taken yet' },
  'levels.noTest': {
    ru: 'Этот уровень не оценивается в КАЗТЕСТ — он приведён для полноты шкалы CEFR.',
    en: 'This level is not assessed by KAZTEST; it is listed to complete the CEFR scale.',
  },
  'levels.kaztest': { ru: 'Как устроен КАЗТЕСТ', en: 'How KAZTEST works' },
  'levels.note': { ru: 'О разметке курса', en: 'About the course mapping' },
  'levels.sources': { ru: 'Источники', en: 'Sources' },

} satisfies Record<string, Record<Lang, string>>

registerMessages(levels)
