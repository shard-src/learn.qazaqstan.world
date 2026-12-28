import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

/** Страница «Тест уровня». */
export const test = {
  'test.intro': {
    ru: 'Проверьте, готовы ли вы к уровню {level}. Вопросы и варианты перемешиваются, а при следующей попытке показываются новые.',
    en: 'Check whether you are ready for level {level}. Questions and options are shuffled, and the next attempt shows new ones.',
  },
  'test.ruleSize': { ru: '{n} вопросов', en: '{n} questions' },
  'test.rulePass': { ru: 'Порог: {pct}%', en: 'Pass mark: {pct}%' },
  'test.ruleMix': { ru: 'Грамматика, речь, чтение и словарь уровня', en: 'Grammar, usage, reading and level vocabulary' },
  'test.ruleTime': { ru: 'Без ограничения по времени', en: 'No time limit' },
  'test.previous': { ru: 'Прошлый результат: {pct}%', en: 'Previous score: {pct}%' },
  'test.start': { ru: 'Начать тест', en: 'Start the test' },
  'test.exit': { ru: 'Выйти', en: 'Exit' },
  'test.next': { ru: 'Дальше', en: 'Next' },
  'test.finish': { ru: 'Завершить тест', en: 'Finish the test' },
  'test.progress': { ru: 'Ход теста', en: 'Test progress' },
  'test.stage': { ru: 'Вопрос теста', en: 'Test question' },
  'test.kind.grammar': { ru: 'Грамматика', en: 'Grammar' },
  'test.kind.usage': { ru: 'Речь', en: 'Usage' },
  'test.kind.reading': { ru: 'Чтение', en: 'Reading' },
  'test.kind.vocab': { ru: 'Словарь', en: 'Vocabulary' },
  'test.why': { ru: 'Почему так', en: 'Why' },
  'test.correct': { ru: 'Верно', en: 'Correct' },
  'test.wrong': { ru: 'Неверно', en: 'Wrong' },
  'test.notFound': { ru: 'Тест для этого уровня не найден', en: 'No test for this level' },
  'test.loadError': { ru: 'Не удалось загрузить тест', en: 'Could not load the test' },
  'test.result.passed': { ru: 'Уровень {level} сдан', en: 'Level {level} passed' },
  'test.result.failed': { ru: 'Порог пока не взят', en: 'Pass mark not reached yet' },
  'test.result.passedHint': {
    ru: 'Уровень {level} отмечен как ваш текущий. Можно идти дальше или закрепить слабые места.',
    en: 'Level {level} is now your current level. Move on or strengthen the weak spots.',
  },
  'test.result.failedHint': {
    ru: 'Не хватило {gap}% до порога {pass}%. Посмотрите слабые места и попробуйте снова — вопросы будут другими.',
    en: 'You were {gap}% short of the {pass}% pass mark. Review the weak spots and try again — the questions will differ.',
  },
  'test.result.accuracy': { ru: 'Результат', en: 'Score' },
  'test.result.correct': { ru: 'Верных ответов', en: 'Correct answers' },
  'test.result.time': { ru: 'Время', en: 'Time' },
  'test.result.xp': { ru: 'Опыт', en: 'Experience' },
  'test.result.topics': { ru: 'Результат по темам', en: 'Score by topic' },
  'test.result.topicsAll': { ru: 'Показать все темы ({n})', en: 'Show all topics ({n})' },
  'test.result.topicsLess': { ru: 'Свернуть список тем', en: 'Collapse topics' },
  'test.result.again': { ru: 'Пройти ещё раз', en: 'Take it again' },
  'test.result.next': { ru: 'Тест уровня {level}', en: 'Level {level} test' },
  'test.result.levels': { ru: 'К уровням', en: 'Back to levels' },
  'test.topic.text': { ru: 'Текст и речевые ситуации', en: 'Texts and real-life situations' },
} satisfies Record<string, Record<Lang, string>>

registerMessages(test)
