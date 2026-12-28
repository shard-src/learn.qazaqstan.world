import type { Lang } from '@/lib/types'
import { registerMessages } from './registry'

/** Страница «Тренажёр»: режимы и выбор темы. */
export const practice = {
  'practice.lead': {
    ru: 'Выберите тему и режим — задания соберутся из слов и правил.',
    en: 'Pick a topic and a mode — tasks are built from the words and rules.',
  },
  'practice.mode.quick': { ru: 'Тренировка дня', en: 'Workout of the day' },
  'practice.mode.quick.desc': {
    ru: '~ {n} мин: слова к повторению, слабые и несколько новых из следующего урока.',
    en: '~ {n} min: words to review, weak ones and a few new ones from the next lesson.',
  },
  'practice.mode.cards': { ru: 'Карточки', en: 'Flashcards' },
  'practice.mode.cards.desc': {
    ru: 'Интервальное повторение: сначала то, что пора повторить, потом новые слова.',
    en: 'Spaced repetition: words that are due first, then new ones.',
  },
  'practice.mode.choice': { ru: 'Выбор ответа', en: 'Multiple choice' },
  'practice.mode.choice.desc': {
    ru: 'Слово и четыре варианта перевода.',
    en: 'A word and four possible translations.',
  },
  'practice.mode.type': { ru: 'Ввод слова', en: 'Typing' },
  'practice.mode.type.desc': {
    ru: 'Напишите казахское слово по переводу.',
    en: 'Type the Kazakh word for the translation.',
  },
  'practice.mode.sentence': { ru: 'Предложения', en: 'Sentences' },
  'practice.mode.sentence.desc': {
    ru: 'Соберите предложение из блоков-слов.',
    en: 'Build a sentence from word blocks.',
  },
  'practice.mode.morph': { ru: 'Морфемы', en: 'Morphemes' },
  'practice.mode.morph.desc': {
    ru: 'Расставьте основы и окончания: падежи, притяжательность, времена.',
    en: 'Arrange stems and endings: cases, possession, tenses.',
  },
  'practice.mode.quiz': { ru: 'Грамматика', en: 'Grammar quiz' },
  'practice.mode.quiz.desc': {
    ru: 'Короткие вопросы на правила.',
    en: 'Short questions on the rules.',
  },
  'practice.mode.context': { ru: 'Слова в контексте', en: 'Words in context' },
  'practice.mode.context.desc': {
    ru: 'Пропуски в предложениях, переводы, аудирование и пары.',
    en: 'Gaps in sentences, translations, listening and matching.',
  },
  'practice.mode.mix': { ru: 'Микс', en: 'Mix' },
  'practice.mode.mix.desc': {
    ru: 'Все типы заданий понемногу.',
    en: 'A little of every task type.',
  },
  'practice.mode.weak': { ru: 'Слабые слова', en: 'Weak words' },
  'practice.mode.weak.desc': {
    ru: 'Короткая тренировка по словам, в которых вы ошибались.',
    en: 'A short workout on the words you got wrong.',
  },
  'practice.topic': { ru: 'Тема', en: 'Topic' },
  'practice.allTopics': { ru: 'Все темы', en: 'All topics' },
  'practice.filter': { ru: 'Фильтр по теме', en: 'Topic filter' },
  'practice.modes': { ru: 'Режимы тренировки', en: 'Practice modes' },
  'practice.mode.label': { ru: 'Режим', en: 'Mode' },
  'practice.start': { ru: 'Начать тренировку', en: 'Start practice' },
  'practice.summary': { ru: 'Режим: {mode} · Тема: {topic}', en: 'Mode: {mode} · Topic: {topic}' },
  'practice.filterHint': {
    ru: 'Тема задаёт, из каких слов и правил соберутся задания.',
    en: 'The topic decides which words and rules the tasks are built from.',
  },
  'practice.levelNote': {
    ru: 'Тренировка дня и микс берут слова уровня {level}.',
    en: 'Workout of the day and mix use words of level {level}.',
  },
  'practice.loading': { ru: 'Готовим задания…', en: 'Preparing tasks…' },
  'practice.empty': { ru: 'Для выбранной темы нет заданий', en: 'No tasks for this topic' },
  'practice.weak.empty': { ru: 'Слабых слов пока нет', en: 'No weak words yet' },
  'practice.weak.emptyHint': {
    ru: 'Сюда попадают слова, в которых вы ошибались. Пока ошибок не было — начните с тренировки дня: ~ {n} мин в день.',
    en: 'Words you get wrong appear here. You have no mistakes yet — start with the workout of the day: ~ {n} min a day.',
  },
  'practice.weak.start': { ru: 'Тренировать слабые слова', en: 'Practise weak words' },
  'practice.weak.tryQuick': { ru: 'Тренировка дня', en: 'Workout of the day' },
  'practice.quick.empty': { ru: 'Тренировка дня не собралась', en: 'Could not build the workout of the day' },
  'practice.quick.emptyHint': {
    ru: 'Не нашлось подходящих слов: выберите тему в тренажёре или начните урок.',
    en: 'No suitable words were found: pick a topic in practice or start a lesson.',
  },
  'practice.due.empty': { ru: 'Слов к повторению пока нет', en: 'No words to review yet' },
  'practice.due.emptyHint': {
    ru: 'Слова появятся здесь, когда придёт время их повторить. Можно продолжить урок или тренировку дня.',
    en: "Words will appear here when it's time to review them. You can continue a lesson or the workout of the day.",
  },
  'practice.loadError': { ru: 'Не удалось загрузить тему', en: 'Could not load the topic' },
} satisfies Record<string, Record<Lang, string>>

registerMessages(practice)
