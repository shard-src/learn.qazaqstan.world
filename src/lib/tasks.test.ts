import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { splitSentence } from './explain.js'
import { DAY, blankState } from './store'
import {
  CATEGORY_LEVELS,
  checkMorph,
  checkSentence,
  clozeGap,
  DEFAULT_LEVEL,
  estimateMinutes,
  isSentenceOk,
  lessonTasks,
  normalizeAnswer,
  planOf,
  practiceTasks,
  QUICK_MAX_TASKS,
  QUICK_MIN_TASKS,
  quizOptions,
  REVIEW_MAX_TASKS,
  searchWords,
  SECONDS_PER_TASK,
  sentenceItem,
  sentenceKeys,
  shuffle,
  uniquelyTranslated,
  wordKeys,
  wordsForLevel,
} from './tasks'
import type { ChoiceTask, MorphTask, PracticeMode, SentenceTask, Task } from './tasks'
import type { CategoryData, Course, MorphItem, Pool, QuizItem, Word, WordEntry, WordState } from './types'

/** Детерминированный генератор случайных чисел для тестов. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// --- Синтетический курс -----------------------------------------------------
// Слова 0..29 в теме: примеры из 2, 4, 5 и 8 слов; у слов 1/2 и 5/6 совпадают переводы.
function buildWords(catId: string): Word[] {
  const out: Word[] = []
  for (let i = 0; i < 30; i++) {
    const kk = 'сөз' + i
    const mark = i % 4 === 0 ? '?' : i % 4 === 1 ? '!' : i % 4 === 2 ? '.' : ''
    let ex: string
    if (i % 7 === 0) ex = 'Мен ' + kk // 2 слова — не подходит
    else if (i % 11 === 0) ex = 'Бір екі үш төрт бес алты жеті ' + kk // 8 слов — не подходит
    else if (i % 3 === 0) ex = 'Мен ' + kk + ' жақсы көрдім' // 4 слова
    else ex = 'Бұл ' + kk + ' өте жақсы сөз' // 5 слов
    const ruW = i === 2 ? 'слово1' : i === 6 ? 'слово5' : 'слово' + i
    const enW = i === 6 ? 'word5' : 'word' + i
    out.push({
      id: catId + ':' + kk,
      catId,
      kk,
      ex: ex + mark,
      ru: { w: ruW, ex: 'Перевод примера ' + i + ' ' + kk },
      en: { w: enW, ex: 'Example translation ' + i + ' ' + kk },
    })
  }
  return out
}

function makeMorph(tag: string, n: number): MorphItem[] {
  return Array.from({ length: n }, (_, i) => ({
    blocks: ['Мен', tag + 'сөз' + i, '-ды', tag + 'айт' + i],
    wrong: ['-ді', '-ды', '-лар', tag + 'басқа' + i],
    ru: { prompt: 'Перевод ' + i, hint: 'Подсказка ' + i },
    en: { prompt: 'Translation ' + i, hint: 'Hint ' + i },
  }))
}

function makeQuiz(tag: string, n: number): QuizItem[] {
  return Array.from({ length: n }, (_, i) =>
    i % 2 === 0
      ? {
          options: { kk: ['жауап' + tag + i, 'қате' + tag + i, 'басқа' + tag + i, 'тағы' + tag + i] },
          correct: 0,
          ru: { q: 'Вопрос ' + i, why: 'Почему ' + i },
          en: { q: 'Question ' + i, why: 'Why ' + i },
        }
      : {
          options: {
            ru: ['Ответ ' + tag + i, 'Ошибка ' + tag + i, 'Другое ' + tag + i, 'Ещё ' + tag + i],
            en: ['Answer ' + tag + i, 'Mistake ' + tag + i, 'Other ' + tag + i, 'More ' + tag + i],
          },
          correct: 2,
          ru: { q: 'Вопрос ' + i, why: 'Почему ' + i },
          en: { q: 'Question ' + i, why: 'Why ' + i },
        },
  )
}

const COURSE: Course = {
  version: 1,
  lessonSize: 25,
  lessonsPerCategory: 4,
  categories: [
    { id: 'a', icon: 'A', grammar: 'ga', kk: 'А', name: { ru: 'Тема А', en: 'Topic A' }, level: 'a1' },
    { id: 'b', icon: 'B', grammar: 'gb', kk: 'Б', name: { ru: 'Тема Б', en: 'Topic B' }, level: 'a1' },
  ],
  grammar: [{ id: 'ga', kk: 'Га', title: { ru: 'Грамматика А', en: 'Grammar A' }, level: 'a1' }],
}

const wordsA = buildWords('a')
const wordsB = buildWords('b')
const dataA: CategoryData = { id: 'a', words: wordsA, morph: makeMorph('a', 12), quiz: makeQuiz('a', 12) }
const dataB: CategoryData = { id: 'b', words: wordsB, morph: makeMorph('b', 12), quiz: makeQuiz('b', 12) }
const poolA: Pool = { words: wordsA, morph: dataA.morph, quiz: dataA.quiz }
const poolAll: Pool = {
  words: [...wordsA, ...wordsB],
  morph: [...dataA.morph, ...dataB.morph],
  quiz: [...dataA.quiz, ...dataB.quiz],
}

function poolOf(words: Word[]): Pool {
  return { words, morph: dataA.morph, quiz: dataA.quiz }
}

// --- Проверки инвариантов заданий ------------------------------------------

function expectChoiceValid(task: ChoiceTask): void {
  expect(task.kind).toBe('choice')
  // Вариантов минимум три; четыре — когда в пуле хватает подходящих слов.
  expect(task.options.length).toBeGreaterThanOrEqual(3)
  expect(task.options.length).toBeLessThanOrEqual(4)
  expect(task.correct).toBeGreaterThanOrEqual(0)
  expect(task.correct).toBeLessThan(task.options.length)
  expect(task.options[task.correct].id).toBe(task.word.id)
  const ids = task.options.map((o) => o.id)
  expect(new Set(ids).size).toBe(task.options.length)
  expect(ids).toContain(task.word.id)
  // Ни один вариант не повторяет другой по казахскому слову или переводу: иначе было бы два верных ответа.
  const keys = new Set<string>()
  for (const opt of task.options) {
    for (const key of wordKeys(opt)) {
      expect(keys.has(key)).toBe(false)
      keys.add(key)
    }
  }
}

function sortedParts(parts: { text: string; punct: string }[]): string {
  return parts
    .map((p) => p.text + '|' + p.punct)
    .sort()
    .join(' ')
}

function expectSentenceValid(task: SentenceTask): void {
  expect(task.kind).toBe('sentence')
  expect(isSentenceOk(task.word)).toBe(true)
  expect(task.parts.length).toBeGreaterThanOrEqual(3)
  expect(task.parts.length).toBeLessThanOrEqual(7)
  expect(sortedParts(task.bank)).toBe(sortedParts(task.parts))
  expect(task.parts.map((p) => p.text).join(' ')).toBe(splitSentence(task.word.ex).map((p) => p.text).join(' '))
  expect(task.parts.map((p) => p.text + p.punct).join(' ')).toBe(task.word.ex)
}

function expectMorphValid(task: MorphTask): void {
  expect(task.kind).toBe('morph')
  const extra = [...new Set(task.item.wrong)].filter((b) => !task.item.blocks.includes(b))
  const expected = [...task.item.blocks, ...extra].sort().join('|')
  expect([...task.bank].sort().join('|')).toBe(expected)
  expect(task.bank).toHaveLength(task.item.blocks.length + extra.length)
  for (const b of task.item.blocks) {
    expect(task.bank.filter((x) => x === b).length).toBe(task.item.blocks.filter((x) => x === b).length)
  }
}

const CONTEXT_KINDS: readonly string[] = ['cloze', 'translate', 'listen', 'match']

/** Задания в контексте: слова из выборки, уникальные варианты, предложение собирается обратно. */
function expectContextValid(tasks: readonly Task[], pool: readonly Word[]): void {
  const used = new Set<string>()
  const unique = (options: readonly Word[], keysOf: (w: Word) => string[]): void => {
    const keys = new Set<string>()
    for (const option of options) {
      for (const key of keysOf(option)) {
        expect(keys.has(key)).toBe(false)
        keys.add(key)
      }
    }
  }
  for (const t of tasks) {
    expect(CONTEXT_KINDS).toContain(t.kind)
    expect(t.stage).toBe('context')
    if (t.kind === 'cloze' || t.kind === 'translate' || t.kind === 'listen') {
      expect(pool).toContain(t.word)
      expect(used.has(t.word.id)).toBe(false)
      used.add(t.word.id)
      expect(t.options[t.correct].id).toBe(t.word.id)
      expect(t.options.length).toBeGreaterThanOrEqual(3)
      expect(t.options.length).toBeLessThanOrEqual(4)
    }
    if (t.kind === 'cloze') {
      expect([t.before, t.form, t.after].filter(Boolean).join(' ')).toBe(t.word.ex)
      unique(t.options, wordKeys)
    } else if (t.kind === 'translate') {
      expect(isSentenceOk(t.word)).toBe(true)
      unique(t.options, sentenceKeys)
    } else if (t.kind === 'listen') {
      unique(t.options, wordKeys)
    } else if (t.kind === 'match') {
      expect(t.words).toHaveLength(4)
      unique(t.words, wordKeys)
    }
  }
}

describe('shuffle и normalizeAnswer', () => {
  it('shuffle возвращает перемешанную копию и зависит от rng', () => {
    const src = [1, 2, 3, 4, 5]
    const out = shuffle(src, mulberry32(1))
    expect(out).not.toBe(src)
    expect([...out].sort()).toEqual([...src].sort())
    expect(src).toEqual([1, 2, 3, 4, 5])
    expect(shuffle(src, mulberry32(1))).toEqual(out)
    expect(shuffle([], mulberry32(1))).toEqual([])
    expect(shuffle([7], mulberry32(1))).toEqual([7])
    // при rng = 0.999 перестановок нет
    expect(shuffle(src, () => 0.999)).toEqual(src)
  })

  it('normalizeAnswer: регистр, ё → е, только казахские буквы; дефис и тире → пробел, пробелы значимы', () => {
    expect(normalizeAnswer('  Сәлем, Әлем!  ')).toBe('сәлем әлем')
    expect(normalizeAnswer('  Сәлем   әлем  ')).toBe('сәлем әлем')
    expect(normalizeAnswer('Сәлем\tәлем\n')).toBe('сәлем әлем')
    expect(normalizeAnswer('Сә-лем')).toBe('сә лем')
    expect(normalizeAnswer('аты-жөні')).toBe('аты жөні')
    expect(normalizeAnswer('аты жөні')).toBe('аты жөні')
    expect(normalizeAnswer('Сәлем — Әлем')).toBe('сәлем әлем')
    expect(normalizeAnswer('ёлка')).toBe('елка')
    expect(normalizeAnswer('ҚАЗАҚ')).toBe('қазақ')
    expect(normalizeAnswer('Әғқңөұүһі')).toBe('әғқңөұүһі')
    expect(normalizeAnswer('Hello 123')).toBe('')
    expect(normalizeAnswer('')).toBe('')
  })

  it('normalizeAnswer: «сәлем әлем» и «сәлемәлем» — разные ответы; дефис и пробел равноправны', () => {
    expect(normalizeAnswer('сәлем әлем')).not.toBe(normalizeAnswer('сәлемәлем'))
    expect(normalizeAnswer('сәлемәлем')).toBe('сәлемәлем')
    expect(normalizeAnswer('аты-жөні')).toBe(normalizeAnswer('аты жөні'))
  })
})

describe('isSentenceOk', () => {
  const entry = (ex: string): WordEntry => ({ kk: 'сөз', ex, ru: { w: 'слово', ex: '' }, en: { w: 'word', ex: '' } })

  it('пример из 3–7 слов подходит, из 2 и 8 — нет', () => {
    expect(isSentenceOk(entry('Мен барамын'))).toBe(false)
    expect(isSentenceOk(entry('Мен үйге барамын'))).toBe(true)
    expect(isSentenceOk(entry('Бір екі үш төрт бес алты жеті'))).toBe(true)
    expect(isSentenceOk(entry('Бір екі үш төрт бес алты жеті сегіз'))).toBe(false)
    expect(isSentenceOk(entry(''))).toBe(false)
    expect(isSentenceOk(entry('Мен сөз?'))).toBe(false)
  })

  it('одинаковые слова с разными знаками не подходят', () => {
    expect(isSentenceOk(entry('Кітап та бар, дәптер де бар.'))).toBe(false)
    expect(isSentenceOk(entry('Сәлем, сәлем, сәлем!'))).toBe(false)
    expect(isSentenceOk(entry('Мен менің сөзімді айттым.'))).toBe(true)
    expect(isSentenceOk(entry('Бұл сөз сөз болып табылады.'))).toBe(true)
  })
})

describe('quizOptions', () => {
  const kkQuiz: QuizItem = {
    options: { kk: ['бір', 'екі', 'үш', 'төрт'] },
    correct: 1,
    ru: { q: 'В', why: 'П' },
    en: { q: 'Q', why: 'W' },
  }
  const trQuiz: QuizItem = {
    options: { ru: ['один', 'два', 'три', 'четыре'], en: ['one', 'two', 'three', 'four'] },
    correct: 2,
    ru: { q: 'В', why: 'П' },
    en: { q: 'Q', why: 'W' },
  }

  it('возвращает варианты на нужном языке копией', () => {
    expect(quizOptions(kkQuiz, 'ru')).toEqual(['бір', 'екі', 'үш', 'төрт'])
    expect(quizOptions(kkQuiz, 'en')).toEqual(['бір', 'екі', 'үш', 'төрт'])
    expect(quizOptions(trQuiz, 'ru')).toEqual(['один', 'два', 'три', 'четыре'])
    expect(quizOptions(trQuiz, 'en')).toEqual(['one', 'two', 'three', 'four'])
    const copy = quizOptions(kkQuiz, 'ru')
    copy.pop()
    expect(quizOptions(kkQuiz, 'ru')).toHaveLength(4)
  })
})

describe('searchWords', () => {
  it('ищет по казахскому слову, переводу и примеру без учёта регистра', () => {
    expect(searchWords(wordsA, 'сөз9', 'ru')).toEqual([wordsA[9]])
    expect(searchWords(wordsA, 'СӨЗ9', 'ru')).toEqual([wordsA[9]])
    expect(searchWords(wordsA, '  сөз9  ', 'ru')).toEqual([wordsA[9]])
    expect(searchWords(wordsA, 'слово9', 'ru')).toEqual([wordsA[9]])
    expect(searchWords(wordsA, 'СЛОВО9', 'ru')).toEqual([wordsA[9]])
    expect(searchWords(wordsA, 'перевод примера 9', 'ru')).toEqual([wordsA[9]])
    expect(searchWords(wordsA, 'word9', 'en')).toEqual([wordsA[9]])
    expect(searchWords(wordsA, 'example translation 9', 'en')).toEqual([wordsA[9]])
  })

  it('видит казахский пример и перевод только выбранного языка', () => {
    const expected = wordsA.filter((w) => w.ex.includes('өте жақсы')).map((w) => w.id)
    expect(expected.length).toBeGreaterThan(5)
    expect(searchWords(wordsA, 'өте жақсы', 'ru').map((w) => w.id)).toEqual(expected)
    expect(searchWords(wordsA, 'word9', 'ru')).toEqual([])
    expect(searchWords(wordsA, 'слово9', 'en')).toEqual([])
  })

  it('пустой запрос возвращает копию списка, без совпадений — пустой массив', () => {
    const all = searchWords(wordsA, '   ', 'ru')
    expect(all).toHaveLength(30)
    expect(all).not.toBe(wordsA)
    expect(searchWords(wordsA, 'нет такого', 'ru')).toEqual([])
  })
})

describe('clozeGap', () => {
  const entry = (kk: string, ex: string): WordEntry => ({ kk, ex, ru: { w: 'слово', ex: '' }, en: { w: 'word', ex: '' } })

  it('находит слово в примере и сохраняет знаки препинания', () => {
    expect(clozeGap(entry('кітап', 'Мен кітап оқыдым.'))).toEqual({ before: 'Мен', form: 'кітап', after: 'оқыдым.' })
    expect(clozeGap(entry('кітап', 'Кітап — жақсы.'))).toEqual({ before: '', form: 'Кітап', after: '— жақсы.' })
    expect(clozeGap(entry('сөз', 'Бұл сөз, сөз емес.'))).toEqual({ before: 'Бұл', form: 'сөз,', after: 'сөз емес.' })
  })

  it('находит форму, начинающуюся с основы, только для длинных слов', () => {
    expect(clozeGap(entry('кітап', 'Мен кітапты оқыдым.'))).toEqual({ before: 'Мен', form: 'кітапты', after: 'оқыдым.' })
    expect(clozeGap(entry('бал', 'Балтаны алдым.'))).toBeNull()
  })

  it('возвращает null, если слова нет в примере', () => {
    expect(clozeGap(entry('кітап', 'Мен дәптер оқыдым.'))).toBeNull()
    expect(clozeGap(entry('а', 'а'))).toBeNull()
  })

  it('не принимает другое слово, даже если оно начинается с основы', () => {
    // қақпа → қақпашы и жаттықтыру → жаттықтырушы — другие слова (суффикс -шы), а не формы.
    expect(clozeGap(entry('қақпа', 'Қақпашы есікті ашты.'))).toBeNull()
    expect(clozeGap(entry('жаттықтыру', 'Жаттықтырушы балаларды жаттықтырады.'))).toBeNull()
    expect(clozeGap(entry('қақпа', 'Қақпа ашық.'))).toEqual({ before: '', form: 'Қақпа', after: 'ашық.' })
  })

  it('принимает формы того же слова: падежи, притяжание, множественное число, озвончение', () => {
    expect(clozeGap(entry('кітап', 'Мен кітапты оқыдым.'))?.form).toBe('кітапты')
    expect(clozeGap(entry('кітап', 'Бұл менің кітабым.'))?.form).toBe('кітабым.')
    expect(clozeGap(entry('мектеп', 'Мектебі үлкен.'))?.form).toBe('Мектебі')
    expect(clozeGap(entry('бала', 'Балаларға кітап бердім.'))?.form).toBe('Балаларға')
    expect(clozeGap(entry('көлеңке', 'Көлеңкесінде суық.'))?.form).toBe('Көлеңкесінде')
    expect(clozeGap(entry('үйірме', 'Үйірмесіне жазылдым.'))?.form).toBe('Үйірмесіне')
    expect(clozeGap(entry('бөлім', 'Бөлімінде қате бар.'))?.form).toBe('Бөлімінде')
    expect(clozeGap(entry('факультет', 'Факультетінде оқимын.'))?.form).toBe('Факультетінде')
    expect(clozeGap(entry('жазу', 'Жазуында қате бар.'))?.form).toBe('Жазуында')
    expect(clozeGap(entry('Аты-жөні', 'Аты-жөніңізді айтып беріңіз.'))?.form).toBe('Аты-жөніңізді')
    expect(clozeGap(entry('аты-жөні', 'Аты-жөнімді жазып беріңіз.'))?.form).toBe('Аты-жөнімді')
  })
})

describe('lessonTasks', () => {
  it('урок 0: карточки всех 25 слов, контекст, 8 предложений, 6 морфем, 4 вопроса, 6+2 выбора, 2 ввода', () => {
    const tasks = lessonTasks(COURSE, dataA, 0, mulberry32(42))
    const kinds = tasks.map((t) => t.kind)
    const lesson = wordsA.slice(0, 25)

    expect(kinds.slice(0, 25)).toEqual(Array(25).fill('card'))
    tasks.slice(0, 25).forEach((t, i) => {
      expect(t.kind).toBe('card')
      if (t.kind === 'card') expect(t.word).toBe(lesson[i])
    })

    // Задания в контексте идут сразу после карточек; их число зависит от выборки слов.
    const start = kinds.indexOf('sentence')
    expect(start).toBeGreaterThan(25)
    expectContextValid(tasks.slice(25, start), lesson)
    expect(kinds.slice(start, start + 8)).toEqual(Array(8).fill('sentence'))
    expect(kinds.slice(start + 8, start + 14)).toEqual(Array(6).fill('morph'))
    expect(kinds.slice(start + 14, start + 18)).toEqual(Array(4).fill('quiz'))
    expect(kinds.slice(start + 18, start + 24)).toEqual(Array(6).fill('choice'))
    expect(kinds.slice(start + 24, start + 26)).toEqual(Array(2).fill('choice'))
    expect(kinds.slice(start + 26, start + 28)).toEqual(Array(2).fill('type'))
    expect(tasks).toHaveLength(start + 28)

    const sentences = tasks.slice(start, start + 8)
    expect(new Set(sentences.map((t) => (t.kind === 'sentence' ? t.word.id : ''))).size).toBe(8)
    for (const t of sentences) {
      expect(t.kind).toBe('sentence')
      if (t.kind !== 'sentence') continue
      expect(lesson).toContain(t.word)
      expectSentenceValid(t)
    }

    const morphs = tasks.slice(start + 8, start + 14)
    expect(new Set(morphs.map((t) => (t.kind === 'morph' ? t.item : null))).size).toBe(6)
    for (const t of morphs) {
      expect(t.kind).toBe('morph')
      if (t.kind !== 'morph') continue
      expect(dataA.morph).toContain(t.item)
      expectMorphValid(t)
    }

    const quizzes = tasks.slice(start + 14, start + 18)
    expect(new Set(quizzes.map((t) => (t.kind === 'quiz' ? t.item : null))).size).toBe(4)
    for (const t of quizzes) {
      expect(t.kind).toBe('quiz')
      if (t.kind === 'quiz') expect(dataA.quiz).toContain(t.item)
    }

    const toKk = tasks.slice(start + 18, start + 24)
    const fromKk = tasks.slice(start + 24, start + 26)
    for (const t of toKk) {
      expect(t.kind).toBe('choice')
      if (t.kind !== 'choice') continue
      expect(t.dir).toBe('toKk')
      expect(lesson).toContain(t.word)
      expectChoiceValid(t)
    }
    for (const t of fromKk) {
      expect(t.kind).toBe('choice')
      if (t.kind !== 'choice') continue
      expect(t.dir).toBe('fromKk')
      expect(lesson).toContain(t.word)
      expectChoiceValid(t)
    }
    expect(new Set(toKk.map((t) => (t.kind === 'choice' ? t.word.id : ''))).size).toBe(6)
    expect(new Set(fromKk.map((t) => (t.kind === 'choice' ? t.word.id : ''))).size).toBe(2)

    const types = tasks.slice(start + 26, start + 28)
    for (const t of types) {
      expect(t.kind).toBe('type')
      if (t.kind === 'type') expect(lesson).toContain(t.word)
    }
    expect(new Set(types.map((t) => (t.kind === 'type' ? t.word.id : ''))).size).toBe(2)
  })

  it('урок 1: 5 слов — 5 карточек, 5 пропусков, 4 предложения, 6 морфем, 4 вопроса, выбор не больше числа слов', () => {
    const tasks = lessonTasks(COURSE, dataA, 1, mulberry32(7))
    const kinds = tasks.map((t) => t.kind)
    const lesson = wordsA.slice(25, 30)

    expect(kinds).toEqual([
      ...Array(5).fill('card'),
      ...Array(5).fill('cloze'),
      ...Array(4).fill('sentence'),
      ...Array(6).fill('morph'),
      ...Array(4).fill('quiz'),
      ...Array(5).fill('choice'),
      ...Array(2).fill('choice'),
      ...Array(2).fill('type'),
    ])

    tasks.slice(0, 5).forEach((t, i) => {
      expect(t.kind).toBe('card')
      if (t.kind === 'card') expect(t.word).toBe(lesson[i])
    })
    expectContextValid(tasks.slice(5, 10), lesson)
    for (const t of tasks.slice(10, 14)) {
      expect(t.kind).toBe('sentence')
      if (t.kind === 'sentence') {
        expect(lesson).toContain(t.word)
        expectSentenceValid(t)
      }
    }
    for (const t of tasks.slice(24, 29)) {
      expect(t.kind).toBe('choice')
      if (t.kind === 'choice') {
        expect(t.dir).toBe('toKk')
        expectChoiceValid(t)
      }
    }
    for (const t of tasks.slice(29, 31)) {
      expect(t.kind).toBe('choice')
      if (t.kind === 'choice') {
        expect(t.dir).toBe('fromKk')
        expectChoiceValid(t)
      }
    }
  })

  it('аудирование появляется только при наличии казахского голоса', () => {
    const silent = lessonTasks(COURSE, dataA, 0, mulberry32(42))
    expect(silent.some((t) => t.kind === 'listen')).toBe(false)

    const voiced = lessonTasks(COURSE, dataA, 0, mulberry32(42), { listen: true })
    expect(voiced.filter((t) => t.kind === 'listen')).toHaveLength(3)
    expect(voiced.filter((t) => t.kind === 'cloze')).toHaveLength(6)
    expectContextValid(voiced.slice(25, voiced.map((t) => t.kind).indexOf('sentence')), wordsA.slice(0, 25))
  })
})

describe('planOf', () => {
  it('считает задания по этапам и пропускает пустые', () => {
    const tasks = lessonTasks(COURSE, dataA, 0, mulberry32(42))
    const plan = planOf(tasks)
    expect(plan.map((p) => p.stage)).toEqual(['words', 'context', 'sentences', 'morph', 'grammar', 'check'])
    expect(plan.reduce((sum, p) => sum + p.count, 0)).toBe(tasks.length)
    for (const item of plan) expect(tasks.filter((t) => t.stage === item.stage)).toHaveLength(item.count)
    expect(planOf([])).toEqual([])
    expect(planOf(practiceTasks('cards', poolA, blankState(), mulberry32(1)))).toEqual([{ stage: 'words', count: 20 }])
  })
})

describe('practiceTasks', () => {
  it('cards: 20 новых слов в порядке пула при пустом состоянии', () => {
    const tasks = practiceTasks('cards', poolA, blankState(), mulberry32(1))
    expect(tasks).toHaveLength(20)
    tasks.forEach((t, i) => {
      expect(t.kind).toBe('card')
      if (t.kind === 'card') expect(t.word).toBe(wordsA[i])
    })
  })

  it('cards: сначала просроченные по due, потом новые', () => {
    const state = blankState({
      words: {
        [wordsA[0].id]: { l: 2, n: 3, c: 2, w: 1, due: 500, t: 1 },
        [wordsA[1].id]: { l: 2, n: 3, c: 2, w: 1, due: 100, t: 1 },
        [wordsA[2].id]: { l: 4, n: 5, c: 5, w: 0, due: Date.now() + 10 * DAY, t: 1 },
      },
    })
    const tasks = practiceTasks('cards', poolA, state, mulberry32(1))
    expect(tasks).toHaveLength(20)
    const ids = tasks.map((t) => (t.kind === 'card' ? t.word.id : ''))
    expect(ids.slice(0, 3)).toEqual([wordsA[1].id, wordsA[0].id, wordsA[3].id])
    expect(ids[19]).toBe(wordsA[20].id)
    expect(ids).not.toContain(wordsA[2].id)
    expect(new Set(ids).size).toBe(20)
  })

  it('cards с признаком «только к повторению»: N ≤ 20 — ровно N карточек, новые не добираются', () => {
    const NOW = 1_000_000
    const picked = [wordsA[5], wordsA[1], wordsA[9], wordsA[3], wordsA[7]]
    const words: Record<string, WordState> = {}
    picked.forEach((w, i) => {
      words[w.id] = { l: 2, n: 3, c: 2, w: 1, due: NOW - 1000 + i * 10, t: 1 }
    })
    const state = blankState({ words })
    const tasks = practiceTasks('cards', poolA, state, mulberry32(1), { due: true, now: NOW })
    expect(tasks).toHaveLength(5)
    expect(tasks.every((t) => t.kind === 'card')).toBe(true)
    // Порядок — по возрастанию due, как в dueIds.
    expect(tasks.map((t) => (t.kind === 'card' ? t.word.id : ''))).toEqual(picked.map((w) => w.id))
    // Новые слова не добавились: в сессии только слова к повторению.
    expect(tasks.map((t) => (t.kind === 'card' ? t.word.id : ''))).not.toContain(wordsA[0].id)
  })

  it('cards с признаком «только к повторению»: N > 20 — 20 самых срочных', () => {
    const NOW = 5_000_000
    const picked = wordsA.slice(0, 25)
    const words: Record<string, WordState> = {}
    picked.forEach((w, i) => {
      words[w.id] = { l: 1, n: 2, c: 1, w: 1, due: NOW - (25 - i) * 1000, t: 1 }
    })
    const state = blankState({ words })
    const tasks = practiceTasks('cards', poolA, state, mulberry32(2), { due: true, now: NOW })
    expect(tasks).toHaveLength(REVIEW_MAX_TASKS)
    const ids = tasks.map((t) => (t.kind === 'card' ? t.word.id : ''))
    // Первые 20 по сроку (самые ранние due), остальные 5 — не попали.
    expect(ids).toEqual(picked.slice(0, 20).map((w) => w.id))
    for (const missed of picked.slice(20)) expect(ids).not.toContain(missed.id)
  })

  it('cards с признаком «только к повторению»: без просроченных слов сессия пустая, новых не берёт', () => {
    expect(practiceTasks('cards', poolA, blankState(), mulberry32(3), { due: true, now: 1000 })).toEqual([])
    const future = blankState({
      words: { [wordsA[0].id]: { l: 2, n: 3, c: 2, w: 1, due: 2000, t: 1 } },
    })
    expect(practiceTasks('cards', poolA, future, mulberry32(3), { due: true, now: 1000 })).toEqual([])
  })

  it('cards с признаком «только к повторению»: слова без ответов (n = 0) не берёт, даже если due в прошлом', () => {
    const NOW = 3_000_000
    const zeroOnly = blankState({
      words: {
        [wordsA[0].id]: { l: 0, n: 0, c: 0, w: 0, due: NOW - 5000, t: 1 },
        [wordsA[1].id]: { l: 3, n: 0, c: 0, w: 0, due: NOW - 1000, t: 1 },
      },
    })
    expect(practiceTasks('cards', poolA, zeroOnly, mulberry32(4), { due: true, now: NOW })).toEqual([])
    const mixed = blankState({
      words: {
        [wordsA[0].id]: { l: 0, n: 0, c: 0, w: 0, due: NOW - 5000, t: 1 },
        [wordsA[2].id]: { l: 1, n: 2, c: 1, w: 1, due: NOW - 1000, t: 1 },
      },
    })
    const tasks = practiceTasks('cards', poolA, mixed, mulberry32(4), { due: true, now: NOW })
    expect(tasks).toHaveLength(1)
    expect(tasks[0]?.kind).toBe('card')
    expect(tasks[0]?.kind === 'card' ? tasks[0].word.id : '').toBe(wordsA[2].id)
  })

  it('обычный режим «Карточки» без признака не изменился: 20 заданий с добором новых', () => {
    const NOW = 1_000_000
    const state = blankState({
      words: {
        [wordsA[5].id]: { l: 2, n: 3, c: 2, w: 1, due: NOW - 1000, t: 1 },
        [wordsA[1].id]: { l: 2, n: 3, c: 2, w: 1, due: NOW - 2000, t: 1 },
      },
    })
    const normal = practiceTasks('cards', poolA, state, mulberry32(1), { now: NOW })
    expect(normal).toHaveLength(20)
    const ids = normal.map((t) => (t.kind === 'card' ? t.word.id : ''))
    expect(ids.slice(0, 2)).toEqual([wordsA[1].id, wordsA[5].id])
    expect(new Set(ids).size).toBe(20)
  })

  it('choice: 15 заданий, 4 варианта, правильный индекс, отвлекающие той же темы', () => {
    const tasks = practiceTasks('choice', poolAll, blankState(), mulberry32(11))
    expect(tasks).toHaveLength(15)
    const ids = tasks.map((t) => (t.kind === 'choice' ? t.word.id : ''))
    expect(new Set(ids).size).toBe(15)
    for (const t of tasks) {
      expect(t.kind).toBe('choice')
      if (t.kind !== 'choice') continue
      expect(['toKk', 'fromKk']).toContain(t.dir)
      expectChoiceValid(t)
    }
  })

  it('choice: не берёт в отвлекающие слово с тем же переводом (ru или en)', () => {
    // wordsA[1] и wordsA[2] делят ru-перевод; wordsA[5] и wordsA[6] — ru и en
    const small = poolOf([wordsA[1], wordsA[2], wordsA[5], wordsA[6], wordsA[8], wordsA[9]])
    const tasks = practiceTasks('choice', small, blankState(), mulberry32(5))
    expect(tasks).toHaveLength(6)
    for (const t of tasks) {
      expect(t.kind).toBe('choice')
      if (t.kind !== 'choice') continue
      expectChoiceValid(t)
      const ids = t.options.map((o) => o.id)
      if (t.word.id === wordsA[1].id) expect(ids).not.toContain(wordsA[2].id)
      if (t.word.id === wordsA[2].id) expect(ids).not.toContain(wordsA[1].id)
      if (t.word.id === wordsA[5].id) expect(ids).not.toContain(wordsA[6].id)
      if (t.word.id === wordsA[6].id) expect(ids).not.toContain(wordsA[5].id)
    }
  })

  it('choice: если на три варианта слов не хватает, задание не создаётся', () => {
    const target = wordsA[1]
    const twinRu = wordsA[2] // тот же ru-перевод
    const twinEn: Word = {
      id: 'a:близнец',
      catId: 'a',
      kk: 'близнец',
      ex: target.ex,
      ru: { w: 'другое', ex: 'пример' },
      en: { ...target.en }, // тот же en-перевод
    }
    const tiny = poolOf([target, twinRu, twinEn, wordsA[8]])
    const tasks = practiceTasks('choice', tiny, blankState(), mulberry32(3))
    for (const t of tasks) {
      expect(t.kind).toBe('choice')
      if (t.kind === 'choice') {
        expectChoiceValid(t)
        expect(t.options.length).toBeGreaterThanOrEqual(3)
      }
    }
    // У target и wordsA[8] остаётся только один отвлекающий — такие задания пропускаются.
    const ids = tasks.map((t) => (t.kind === 'choice' ? t.word.id : ''))
    expect(ids).not.toContain(target.id)
    expect(ids).not.toContain(wordsA[8].id)
    expect(tasks.length).toBeGreaterThan(0)
    expect(tasks.length).toBeLessThan(4)
  })

  it('choice: ровно 3 варианта, когда в пуле только три различимых слова', () => {
    const three = [wordsA[0], wordsA[3], wordsA[4]]
    const tasks = practiceTasks('choice', poolOf(three), blankState(), mulberry32(12))
    expect(tasks).toHaveLength(3)
    for (const t of tasks) {
      expect(t.kind).toBe('choice')
      if (t.kind !== 'choice') continue
      expectChoiceValid(t)
      expect(t.options).toHaveLength(3)
    }
  })

  it('choice: из двух слов задание с выбором не создаётся', () => {
    expect(practiceTasks('choice', poolOf([wordsA[0], wordsA[3]]), blankState(), mulberry32(13))).toEqual([])
  })

  it('choice: не берёт в отвлекающие омоним с тем же казахским словом', () => {
    const moon: Word = { id: 'a:ай', catId: 'a', kk: 'ай', ex: 'Ай жарық.', ru: { w: 'луна', ex: '' }, en: { w: 'moon', ex: '' } }
    const month: Word = { id: 'b:ай', catId: 'b', kk: 'ай', ex: 'Ай өтті.', ru: { w: 'месяц', ex: '' }, en: { w: 'month', ex: '' } }
    const tasks = practiceTasks('choice', poolOf([moon, month, wordsA[8], wordsA[9]]), blankState(), mulberry32(9))
    expect(tasks).toHaveLength(4)
    for (const t of tasks) {
      expect(t.kind).toBe('choice')
      if (t.kind !== 'choice') continue
      expectChoiceValid(t)
      expect(t.options.filter((o) => o.kk === 'ай')).toHaveLength(1)
    }
  })

  it('type: 10 заданий, слова с уникальным переводом в пуле', () => {
    const tasks = practiceTasks('type', poolA, blankState(), mulberry32(21))
    expect(tasks).toHaveLength(10)
    const ids = tasks.map((t) => (t.kind === 'type' ? t.word.id : ''))
    expect(new Set(ids).size).toBe(10)
    for (const t of tasks) {
      expect(t.kind).toBe('type')
      if (t.kind !== 'type') continue
      expect(poolA.words).toContain(t.word)
      expect(poolA.words.filter((w) => w.ru.w === t.word.ru.w)).toHaveLength(1)
      expect(poolA.words.filter((w) => w.en.w === t.word.en.w)).toHaveLength(1)
    }
    // слова с повторяющимся переводом в задания не попадают
    for (const id of [wordsA[1].id, wordsA[2].id, wordsA[5].id, wordsA[6].id]) expect(ids).not.toContain(id)
  })

  it('type: без слов с уникальным переводом заданий нет', () => {
    // В poolAll у каждого слова есть «близнец» с тем же переводом из другой темы.
    expect(uniquelyTranslated(poolAll.words).size).toBe(0)
    expect(practiceTasks('type', poolAll, blankState(), mulberry32(21))).toEqual([])
  })

  it('sentence: 10 подходящих предложений, parts по порядку, bank — перемешанная копия', () => {
    const tasks = practiceTasks('sentence', poolA, blankState(), mulberry32(31))
    expect(tasks).toHaveLength(10)
    const ids = tasks.map((t) => (t.kind === 'sentence' ? t.word.id : ''))
    expect(new Set(ids).size).toBe(10)
    let shuffledCount = 0
    for (const t of tasks) {
      expect(t.kind).toBe('sentence')
      if (t.kind !== 'sentence') continue
      expectSentenceValid(t)
      if (t.bank.map((p) => p.text).join('|') !== t.parts.map((p) => p.text).join('|')) shuffledCount++
      const item = sentenceItem(t)
      expect(item.blocks).toEqual(t.parts.map((p) => p.text))
      expect(item.solution).toBe(t.word.ex)
      expect(item.ru.prompt).toBe(t.word.ru.ex)
      expect(item.en.prompt).toBe(t.word.en.ex)
    }
    expect(shuffledCount).toBeGreaterThan(0)
  })

  it('morph: 10 заданий; банк — правильные блоки плюс отвлекающие без повторов', () => {
    const tasks = practiceTasks('morph', poolA, blankState(), mulberry32(41))
    expect(tasks).toHaveLength(10)
    const items = tasks.map((t) => (t.kind === 'morph' ? t.item : null))
    expect(new Set(items).size).toBe(10)
    for (const t of tasks) {
      expect(t.kind).toBe('morph')
      if (t.kind === 'morph') expectMorphValid(t)
    }

    // Отвлекающий блок, совпавший с правильным, и повторы отбрасываются.
    const messy: MorphItem = {
      blocks: ['Мен', 'сөз', '-ым'],
      wrong: ['-ың', '-ым', '-ы', '-ың'],
      ru: { prompt: 'Перевод', hint: 'Подсказка' },
      en: { prompt: 'Translation', hint: 'Hint' },
    }
    const tiny: Pool = { words: [wordsA[0]], morph: [messy], quiz: [] }
    const one = practiceTasks('morph', tiny, blankState(), mulberry32(1))
    expect(one).toHaveLength(1)
    const first = one[0]
    expect(first.kind).toBe('morph')
    if (first.kind === 'morph') {
      expect([...first.bank].sort()).toEqual(['Мен', 'сөз', '-ым', '-ың', '-ы'].sort())
      expectMorphValid(first)
    }
  })

  it('quiz: 10 вопросов из пула темы', () => {
    const tasks = practiceTasks('quiz', poolA, blankState(), mulberry32(51))
    expect(tasks).toHaveLength(10)
    const items = tasks.map((t) => (t.kind === 'quiz' ? t.item : null))
    expect(new Set(items).size).toBe(10)
    for (const t of tasks) {
      expect(t.kind).toBe('quiz')
      if (t.kind !== 'quiz') continue
      expect(poolA.quiz).toContain(t.item)
      expect(quizOptions(t.item, 'ru').length).toBeGreaterThanOrEqual(2)
    }
  })

  it('context: пропуски, переводы и пары из 14 слов; аудирование только при наличии голоса', () => {
    const tasks = practiceTasks('context', poolA, blankState(), mulberry32(61))
    expect(tasks.some((t) => t.kind === 'listen')).toBe(false)
    expect(tasks.filter((t) => t.kind === 'cloze')).toHaveLength(6)
    expect(tasks.filter((t) => t.kind === 'translate')).toHaveLength(4)
    expectContextValid(tasks, poolA.words)

    const voiced = practiceTasks('context', poolA, blankState(), mulberry32(61), { listen: true })
    expect(voiced.filter((t) => t.kind === 'listen')).toHaveLength(3)
    expectContextValid(voiced, poolA.words)
  })

  it('mix: 4 карточки, 3 выбора toKk, до 2 ввода, подходящие предложения, 3 морфемы, 2 квиза и до 2 заданий в контексте', () => {
    const typable = uniquelyTranslated(poolA.words)
    const expected = (seed: number) => {
      // pick(12) — первый потребитель rng, поэтому выборку можно восстановить
      const picked = shuffle(poolA.words, mulberry32(seed)).slice(0, 12)
      return {
        picked,
        types: picked.slice(7, 9).filter((w) => typable.has(w.id)).map((w) => w.id),
        sentences: picked.slice(9, 12).filter(isSentenceOk).map((w) => w.id),
      }
    }
    // Зерно, при котором оба фильтра отсеивают по одному слову.
    let seed = 1
    while (seed < 500) {
      const e = expected(seed)
      if (e.types.length === 1 && e.sentences.length === 2) break
      seed += 1
    }
    expect(seed).toBeLessThan(500)
    const { picked, types: expectedTypes, sentences: expectedSentences } = expected(seed)
    const tasks = practiceTasks('mix', poolA, blankState(), mulberry32(seed))

    const cards = tasks.filter((t) => t.kind === 'card')
    const choices = tasks.filter((t) => t.kind === 'choice')
    const types = tasks.filter((t) => t.kind === 'type')
    const sentences = tasks.filter((t) => t.kind === 'sentence')
    const morphs = tasks.filter((t) => t.kind === 'morph')
    const quizzes = tasks.filter((t) => t.kind === 'quiz')
    const context = tasks.filter((t) => CONTEXT_KINDS.includes(t.kind))

    expect(cards).toHaveLength(4)
    expect(choices).toHaveLength(3)
    expect(types.map((t) => (t.kind === 'type' ? t.word.id : '')).sort()).toEqual([...expectedTypes].sort())
    expect(morphs).toHaveLength(3)
    expect(quizzes).toHaveLength(2)
    expect(sentences.map((t) => (t.kind === 'sentence' ? t.word.id : '')).sort()).toEqual([...expectedSentences].sort())
    expect(context.length).toBeGreaterThan(0)
    expect(context.length).toBeLessThanOrEqual(2)
    for (const t of context) expect(t.stage).toBe('context')
    expect(tasks).toHaveLength(4 + 3 + expectedTypes.length + expectedSentences.length + 3 + 2 + context.length)

    const cardIds = cards.map((t) => (t.kind === 'card' ? t.word.id : ''))
    expect(new Set(cardIds)).toEqual(new Set(picked.slice(0, 4).map((w) => w.id)))
    for (const t of choices) {
      expect(t.kind).toBe('choice')
      if (t.kind !== 'choice') continue
      expect(t.dir).toBe('toKk')
      expect(picked.slice(4, 7).map((w) => w.id)).toContain(t.word.id)
      expectChoiceValid(t)
    }
    for (const t of types) {
      expect(t.kind).toBe('type')
      if (t.kind === 'type') expect(picked.slice(7, 9).map((w) => w.id)).toContain(t.word.id)
    }
    for (const t of sentences) {
      expect(t.kind).toBe('sentence')
      if (t.kind === 'sentence') {
        expect(expectedSentences).toContain(t.word.id)
        expectSentenceValid(t)
      }
    }
    for (const t of morphs) {
      expect(t.kind).toBe('morph')
      if (t.kind === 'morph') expectMorphValid(t)
    }
    for (const t of quizzes) {
      expect(t.kind).toBe('quiz')
      if (t.kind === 'quiz') expect(poolA.quiz).toContain(t.item)
    }
  })
})

describe('practiceTasks: weak', () => {
  /** Состояние с ошибочными словами: у каждого n ответов, c верных, w ошибок. */
  function failedWords(entries: Array<[Word, number, number, number]>) {
    const words: Record<string, { l: number; n: number; c: number; w: number; due: number; t: number }> = {}
    for (const [word, n, c, w] of entries) words[word.id] = { l: 1, n, c, w, due: 0, t: 0 }
    return blankState({ words })
  }

  const taskWordIds = (tasks: readonly Task[]): string[] =>
    tasks.flatMap((t) => ('word' in t ? [t.word.id] : []))

  it('без ошибок заданий нет: пустое состояние, только верные ответы, ошибки без ответов', () => {
    expect(practiceTasks('weak', poolA, blankState(), mulberry32(1))).toEqual([])
    const state = failedWords([
      [wordsA[0], 3, 3, 0],
      [wordsA[1], 0, 0, 2],
    ])
    expect(practiceTasks('weak', poolA, state, mulberry32(1))).toEqual([])
  })

  it('слабые слова выбираются по ошибкам: ошибки → точность → ответы → id, не больше 12', () => {
    // 14 слов с ошибками; в лимит 12 проходят только лучшие по порядку weakWords.
    const entries: Array<[Word, number, number, number]> = [
      [wordsA[20], 10, 8, 2], // 2 ошибки при точности 80% — первое место
      [wordsA[11], 5, 0, 1], // 1 ошибка, 0%, 5 ответов
      [wordsA[10], 2, 0, 1], // 1 ошибка, 0%, 2 ответа
    ]
    for (let i = 0; i <= 9; i++) entries.push([wordsA[i], 2, 1, 1]) // 1 ошибка, 50%, 2 ответа
    entries.push([wordsA[12], 5, 4, 1]) // 1 ошибка, 80% — хуже всех
    const state = failedWords(entries)
    const tasks = practiceTasks('weak', poolA, state, mulberry32(3))
    const ids = new Set(taskWordIds(tasks))
    // Больше ошибок важнее точности: слово с 2 ошибками и 80% впереди слов с 50%.
    expect(ids.has(wordsA[20].id)).toBe(true)
    // Хуже точность, затем больше ответов.
    expect(ids.has(wordsA[11].id)).toBe(true)
    expect(ids.has(wordsA[10].id)).toBe(true)
    for (let i = 0; i <= 8; i++) expect(ids.has(wordsA[i].id)).toBe(true)
    // Двенадцатое место: при равных ошибках и точности отсечено слово с большим id.
    expect(ids.has(wordsA[9].id)).toBe(false)
    // Худшая точность при одной ошибке — тоже вне лимита.
    expect(ids.has(wordsA[12].id)).toBe(false)
    expect(tasks.length).toBeLessThanOrEqual(18)
  })

  it('слово вне пула не попадает: чужая тема и неизвестный id игнорируются', () => {
    const state = failedWords([
      [wordsA[2], 3, 1, 2],
      [wordsB[0], 5, 0, 5],
    ])
    state.words['zzz:нет-в-пуле'] = { l: 1, n: 4, c: 0, w: 4, due: 0, t: 0 }
    const tasks = practiceTasks('weak', poolA, state, mulberry32(3))
    expect(tasks.length).toBeGreaterThan(0)
    expect(new Set(taskWordIds(tasks))).toEqual(new Set([wordsA[2].id]))
    const other = practiceTasks('weak', poolA, failedWords([[wordsB[0], 5, 0, 5]]), mulberry32(3))
    expect(other).toEqual([])
  })

  it('состав: 1–2 задания на слово, карточек не больше двух, типы заданий согласованы', () => {
    const weak = [wordsA[0], wordsA[3], wordsA[4], wordsA[7], wordsA[14], wordsA[9]]
    const state = failedWords(weak.map((w) => [w, 4, 1, 2] as [Word, number, number, number]))
    const typable = uniquelyTranslated(wordsA)
    const weakIds = weak.map((w) => w.id)
    const allowed = ['card', 'choice', 'type', 'sentence', 'cloze', 'translate', 'listen', 'match']
    for (const seed of [1, 2, 3, 4, 5]) {
      const tasks = practiceTasks('weak', poolA, state, mulberry32(seed))
      expect(tasks.length).toBeGreaterThanOrEqual(weak.length)
      expect(tasks.length).toBeLessThanOrEqual(18)
      expect(new Set(tasks.map((t) => t.key)).size).toBe(tasks.length)
      const perWord = new Map<string, number>()
      let cards = 0
      for (const t of tasks) {
        expect(allowed).toContain(t.kind)
        if (!('word' in t)) continue
        expect(weakIds).toContain(t.word.id)
        perWord.set(t.word.id, (perWord.get(t.word.id) ?? 0) + 1)
        if (t.kind === 'card') cards += 1
        if (t.kind === 'choice') expectChoiceValid(t)
        if (t.kind === 'type') expect(typable.has(t.word.id)).toBe(true)
        if (t.kind === 'sentence') expectSentenceValid(t)
        if (t.kind === 'cloze' || t.kind === 'translate' || t.kind === 'listen') expectContextValid([t], wordsA)
      }
      expect(cards).toBeLessThanOrEqual(2)
      for (const id of weakIds) {
        expect(perWord.get(id) ?? 0).toBeGreaterThanOrEqual(1)
        expect(perWord.get(id) ?? 0).toBeLessThanOrEqual(2)
      }
    }
  })

  it('детерминированность при фиксированном rng', () => {
    const state = failedWords([
      [wordsA[0], 4, 1, 2],
      [wordsA[4], 3, 0, 2],
      [wordsA[7], 2, 1, 1],
      [wordsA[12], 2, 0, 1],
    ])
    const shape = (tasks: readonly Task[]) =>
      tasks.map((t) => ({
        kind: t.kind,
        word: 'word' in t ? t.word.id : '',
        options: 'options' in t ? t.options.map((o) => o.id) : [],
        correct: 'correct' in t ? t.correct : -1,
        dir: t.kind === 'choice' ? t.dir : '',
      }))
    const a = shape(practiceTasks('weak', poolAll, state, mulberry32(21)))
    const b = shape(practiceTasks('weak', poolAll, state, mulberry32(21)))
    expect(a.length).toBeGreaterThan(0)
    expect(a).toEqual(b)
  })
})

describe('проверка ответов', () => {
  it('checkSentence сравнивает последовательность текстов блоков', () => {
    const all = practiceTasks('sentence', poolA, blankState(), mulberry32(31)).filter(
      (t): t is SentenceTask => t.kind === 'sentence',
    )
    expect(all.some((t) => t.parts.some((p) => p.punct))).toBe(true)
    const task = all.find((t) => t.parts.some((p) => p.punct))
    expect(task).toBeDefined()
    if (!task) return
    const right = task.parts.map((p) => p.text)
    expect(checkSentence(task, right)).toBe(true)
    expect(checkSentence(task, right.slice(0, -1))).toBe(false)
    expect(checkSentence(task, [...right, 'лишнее'])).toBe(false)
    expect(checkSentence(task, [])).toBe(false)
    const swapped = right.slice()
    ;[swapped[0], swapped[1]] = [swapped[1], swapped[0]]
    expect(checkSentence(task, swapped)).toBe(false)
    // знаки препинания не входят в сравнение
    expect(checkSentence(task, task.parts.map((p) => p.text + p.punct))).toBe(false)
  })

  it('checkMorph сравнивает последовательность блоков', () => {
    const all = practiceTasks('morph', poolA, blankState(), mulberry32(41)).filter(
      (t): t is MorphTask => t.kind === 'morph',
    )
    const task = all[0]
    expect(task).toBeDefined()
    if (!task) return
    const right = task.item.blocks.slice()
    expect(checkMorph(task, right)).toBe(true)
    expect(checkMorph(task, right.slice(0, -1))).toBe(false)
    expect(checkMorph(task, [task.bank.find((b) => !right.includes(b)) ?? 'лишнее', ...right])).toBe(false)
    const swapped = right.slice()
    ;[swapped[0], swapped[1]] = [swapped[1], swapped[0]]
    expect(checkMorph(task, swapped)).toBe(false)
  })
})


describe('estimateMinutes', () => {
  it('оценивает длительность урока по числу заданий', () => {
    expect(SECONDS_PER_TASK).toBe(12)
    expect(estimateMinutes(0)).toBe(0)
    expect(estimateMinutes(-5)).toBe(0)
    expect(estimateMinutes(Number.NaN)).toBe(0)
    expect(estimateMinutes(1)).toBe(1)
    expect(estimateMinutes(5)).toBe(1)
    expect(estimateMinutes(25)).toBe(5)
    // Урок — 59–68 заданий: ожидание 10–15 минут совпадает с оценкой.
    expect(estimateMinutes(59)).toBe(12)
    expect(estimateMinutes(64)).toBe(13)
    expect(estimateMinutes(68)).toBe(14)
    for (const n of [59, 60, 64, 68]) {
      expect(estimateMinutes(n)).toBeGreaterThanOrEqual(10)
      expect(estimateMinutes(n)).toBeLessThanOrEqual(15)
    }
  })
})

describe('practiceTasks: quick', () => {
  const taskWordIds = (tasks: readonly Task[]): string[] => tasks.flatMap((t) => ('word' in t ? [t.word.id] : []))
  const NOW = 1_000_000_000
  const sameShape = (tasks: readonly Task[]) =>
    tasks.map((t) => ({
      kind: t.kind,
      word: 'word' in t ? t.word.id : '',
      options: 'options' in t ? t.options.map((o) => o.id) : [],
      correct: 'correct' in t ? t.correct : -1,
      dir: t.kind === 'choice' ? t.dir : '',
    }))

  /** Инварианты любого задания тренировки дня: ключи уникальны, верный вариант указывает на слово. */
  function expectQuickValid(tasks: readonly Task[], pool: readonly Word[]): void {
    expect(new Set(tasks.map((t) => t.key)).size).toBe(tasks.length)
    const allowed = ['card', 'choice', 'type', 'sentence', 'cloze', 'translate', 'listen', 'match']
    for (const t of tasks) {
      expect(allowed).toContain(t.kind)
      if ('word' in t) expect(pool).toContain(t.word)
      if (t.kind === 'choice') {
        expectChoiceValid(t)
      } else if (t.kind === 'sentence') {
        expectSentenceValid(t)
      } else if (t.kind === 'cloze' || t.kind === 'translate' || t.kind === 'listen') {
        expectContextValid([t], pool)
      } else if (t.kind === 'match') {
        expect(t.words.length).toBe(4)
        expect(new Set(t.words.map((w) => w.id)).size).toBe(4)
      }
    }
  }

  it('пустой пул даёт пустую тренировку', () => {
    const empty: Pool = { words: [], morph: [], quiz: [] }
    expect(practiceTasks('quick', empty, blankState(), mulberry32(1))).toEqual([])
  })

  it('новому пользователю: 12–15 заданий из первых слов ближайшего урока', () => {
    const lesson = wordsA.slice(0, 10)
    const firstNew = new Set(lesson.slice(0, 8).map((w) => w.id))
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const tasks = practiceTasks('quick', poolOf(wordsA), blankState(), mulberry32(seed), { nextLessonWords: lesson })
      expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
      expect(tasks.length).toBeLessThanOrEqual(QUICK_MAX_TASKS)
      expectQuickValid(tasks, wordsA)
      const ids = new Set(taskWordIds(tasks))
      for (const id of ids) expect(firstNew.has(id), 'лишнее слово ' + id).toBe(true)
      expect(ids).toEqual(firstNew)
    }
  })

  it('без списка урока новые слова берутся из начала пула', () => {
    const tasks = practiceTasks('quick', poolOf(wordsA), blankState(), mulberry32(2))
    expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
    expect(tasks.length).toBeLessThanOrEqual(QUICK_MAX_TASKS)
    expectQuickValid(tasks, wordsA)
    const firstNew = new Set(wordsA.slice(0, 8).map((w) => w.id))
    for (const id of new Set(taskWordIds(tasks))) expect(firstNew.has(id)).toBe(true)
  })

  it('берёт слова к повторению, слабые и новые из следующего урока', () => {
    const state = blankState({
      words: {
        // Просрочены давно и недавно — оба к повторению, хотя ошибок у них нет.
        [wordsA[3].id]: { l: 2, n: 3, c: 3, w: 0, due: NOW - 1000, t: 1 },
        [wordsA[4].id]: { l: 2, n: 2, c: 2, w: 0, due: NOW - 5000, t: 1 },
        // Слабое слово: ошибки есть, но срок повторения ещё не подошёл.
        [wordsA[7].id]: { l: 1, n: 4, c: 1, w: 3, due: NOW + DAY, t: 1 },
        // Выучено и не просрочено — в тренировку не попадает (и не считается новым).
        [wordsA[9].id]: { l: 4, n: 6, c: 6, w: 0, due: NOW + 3 * DAY, t: 1 },
      },
    })
    const lesson = wordsB.slice(0, 10)
    const due = [wordsA[3].id, wordsA[4].id]
    const weak = wordsA[7].id
    const fresh = new Set(lesson.slice(0, 8).map((w) => w.id))
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const tasks = practiceTasks('quick', poolAll, state, mulberry32(seed), { nextLessonWords: lesson, now: NOW })
      expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
      expect(tasks.length).toBeLessThanOrEqual(QUICK_MAX_TASKS)
      expectQuickValid(tasks, poolAll.words)
      const ids = new Set(taskWordIds(tasks))
      for (const id of ids) {
        expect(due.includes(id) || id === weak || fresh.has(id), 'лишнее слово ' + id).toBe(true)
      }
      // Каждое слово, которое пора повторить, и слабое слово получают задание.
      for (const id of [...due, weak]) expect(ids.has(id), 'слово пропущено ' + id).toBe(true)
      // Новые слова — только из следующего урока.
      expect([...fresh].some((id) => ids.has(id))).toBe(true)
      expect(ids.has(wordsA[9].id)).toBe(false)
    }
  })

  it('слабые слова без просроченных и новых тоже дают тренировку 12–15 заданий', () => {
    const words: Record<string, { l: number; n: number; c: number; w: number; due: number; t: number }> = {}
    for (const w of wordsA) words[w.id] = { l: 3, n: 3, c: 3, w: 0, due: NOW + DAY, t: 1 }
    // Два слабых слова: у них ошибки.
    words[wordsA[1].id] = { l: 1, n: 4, c: 2, w: 2, due: NOW + DAY, t: 1 }
    words[wordsA[6].id] = { l: 1, n: 4, c: 2, w: 2, due: NOW + DAY, t: 1 }
    const state = blankState({ words })
    const tasks = practiceTasks('quick', poolOf(wordsA), state, mulberry32(4), { now: NOW })
    expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
    expect(tasks.length).toBeLessThanOrEqual(QUICK_MAX_TASKS)
    expectQuickValid(tasks, wordsA)
    const ids = new Set(taskWordIds(tasks))
    expect(ids.has(wordsA[1].id)).toBe(true)
    expect(ids.has(wordsA[6].id)).toBe(true)
  })

  it('когда всё выучено и не просрочено — первые слова урока, а не пусто', () => {
    const words: Record<string, { l: number; n: number; c: number; w: number; due: number; t: number }> = {}
    for (const w of wordsA) words[w.id] = { l: 4, n: 5, c: 5, w: 0, due: NOW + DAY, t: 1 }
    const state = blankState({ words })
    const lesson = wordsA.slice(10, 15)
    const tasks = practiceTasks('quick', poolOf(wordsA), state, mulberry32(6), { nextLessonWords: lesson, now: NOW })
    expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
    expect(tasks.length).toBeLessThanOrEqual(QUICK_MAX_TASKS)
    expectQuickValid(tasks, wordsA)
    for (const id of new Set(taskWordIds(tasks))) {
      expect(lesson.map((w) => w.id)).toContain(id)
    }
  })

  it('детерминированность при фиксированном rng', () => {
    const state = blankState({
      words: {
        [wordsA[3].id]: { l: 2, n: 3, c: 2, w: 1, due: NOW - 1000, t: 1 },
        [wordsA[7].id]: { l: 1, n: 4, c: 1, w: 3, due: NOW + DAY, t: 1 },
      },
    })
    const a = sameShape(practiceTasks('quick', poolAll, state, mulberry32(21), { nextLessonWords: wordsB.slice(0, 8), now: NOW }))
    const b = sameShape(practiceTasks('quick', poolAll, state, mulberry32(21), { nextLessonWords: wordsB.slice(0, 8), now: NOW }))
    expect(a.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
    expect(a).toEqual(b)
  })
  it('в «Тренировке дня» нет аудирования, даже если listen передан', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const tasks = practiceTasks('quick', poolAll, blankState(), mulberry32(seed), {
        listen: true,
        nextLessonWords: wordsA.slice(0, 10),
      })
      expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
      expect(tasks.length).toBeLessThanOrEqual(QUICK_MAX_TASKS)
      expect(tasks.some((task) => task.kind === 'listen')).toBe(false)
    }
  })

  it('слабых слов в «Тренировке дня» не больше четырёх', () => {
    const words: Record<string, { l: number; n: number; c: number; w: number; due: number; t: number }> = {}
    for (let i = 0; i < 12; i++) words[wordsA[i].id] = { l: 1, n: 4, c: 1, w: 3, due: NOW + DAY, t: 1 }
    const state = blankState({ words })
    const lesson = wordsA.slice(12, 20)
    const weakIds = wordsA.slice(0, 12).map((w) => w.id)
    const freshIds = lesson.map((w) => w.id)
    for (const seed of [1, 2, 3, 4, 5]) {
      const tasks = practiceTasks('quick', poolOf(wordsA), state, mulberry32(seed), { nextLessonWords: lesson, now: NOW })
      expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
      expect(tasks.length).toBeLessThanOrEqual(QUICK_MAX_TASKS)
      expectQuickValid(tasks, wordsA)
      const ids = new Set(taskWordIds(tasks))
      expect(weakIds.filter((id) => ids.has(id))).toHaveLength(4)
      for (const id of freshIds) expect(ids.has(id)).toBe(true)
    }
  })
})

describe('уникальность key', () => {
  it('задания разных сессий имеют разные key', () => {
    const modes: PracticeMode[] = ['cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix']
    const tasks: Task[] = [
      ...lessonTasks(COURSE, dataA, 0, mulberry32(1)),
      ...lessonTasks(COURSE, dataA, 1, mulberry32(2)),
      ...lessonTasks(COURSE, dataB, 0, mulberry32(3)),
      ...modes.flatMap((mode, i) => practiceTasks(mode, poolAll, blankState(), mulberry32(100 + i))),
    ]
    expect(tasks.length).toBeGreaterThan(100)
    const keys = tasks.map((t) => t.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const k of keys) expect(k.length).toBeGreaterThan(0)
  })
})


// --- Уровни в «Тренировке дня» и «Миксе» ------------------------------------

/** Слова темы с уникальными казахскими словами и переводами: темы не конфликтуют между собой. */
function themeWords(catId: string, n: number): Word[] {
  const out: Word[] = []
  for (let i = 0; i < n; i++) {
    const kk = catId + 'сөз' + i
    out.push({
      id: catId + ':' + kk,
      catId,
      kk,
      ex: 'Мен ' + kk + ' жақсы көрдім',
      ru: { w: catId + ' слово ' + i, ex: 'Перевод ' + catId + ' ' + i + ' ' + kk },
      en: { w: catId + ' word ' + i, ex: 'Example ' + catId + ' ' + i + ' ' + kk },
    })
  }
  return out
}

/** id всех слов, использованных в заданиях: само слово, варианты ответа и пары. */
function usedWordIds(tasks: readonly Task[]): string[] {
  const ids: string[] = []
  for (const t of tasks) {
    if (t.kind === 'choice' || t.kind === 'cloze' || t.kind === 'translate' || t.kind === 'listen') {
      ids.push(t.word.id, ...t.options.map((o) => o.id))
    } else if (t.kind === 'card' || t.kind === 'type' || t.kind === 'sentence') {
      ids.push(t.word.id)
    } else if (t.kind === 'match') {
      ids.push(...t.words.map((w) => w.id))
    }
  }
  return ids
}

describe('уровни: «Тренировка дня» и «Микс» берут слова только выбранного уровня', () => {
  it('карта уровней тем в tasks.ts совпадает с data/course.json, уровень по умолчанию — A1', () => {
    const data = JSON.parse(
      readFileSync(fileURLToPath(new URL('../../data/course.json', import.meta.url)), 'utf8'),
    ) as { categories: { id: string; level: string }[] }
    const expected = Object.fromEntries(data.categories.map((cat) => [cat.id, cat.level]))
    expect(CATEGORY_LEVELS).toEqual(expected)
    expect(Object.keys(CATEGORY_LEVELS)).toHaveLength(27)
    expect(DEFAULT_LEVEL).toBe('a1')
  })

  it('пустой профиль: quick и mix используют только слова A1', () => {
    const pool: Pool = {
      words: [...themeWords('greetings', 12), ...themeWords('city', 8), ...themeWords('culture', 8)],
      morph: [],
      quiz: [],
    }
    for (const seed of [1, 2, 3, 5]) {
      const quick = practiceTasks('quick', pool, blankState(), mulberry32(seed))
      expect(quick.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
      const quickIds = usedWordIds(quick)
      expect(quickIds.length).toBeGreaterThan(0)
      for (const id of quickIds) expect(id.startsWith('greetings:'), 'quick: слово не из A1 ' + id).toBe(true)

      const mix = practiceTasks('mix', pool, blankState(), mulberry32(seed))
      expect(mix.length).toBeGreaterThan(0)
      const mixIds = usedWordIds(mix)
      expect(mixIds.length).toBeGreaterThan(0)
      for (const id of mixIds) expect(id.startsWith('greetings:'), 'mix: слово не из A1 ' + id).toBe(true)
    }
  })

  it('выбран уровень B1: quick и mix берут только слова B1', () => {
    const state = blankState({ level: 'b1' })
    const pool: Pool = {
      words: [...themeWords('greetings', 12), ...themeWords('city', 12), ...themeWords('culture', 12)],
      morph: [],
      quiz: [],
    }
    for (const seed of [1, 2, 4]) {
      for (const mode of ['quick', 'mix'] as const) {
        const tasks = practiceTasks(mode, pool, state, mulberry32(seed))
        expect(tasks.length, mode + ': пустая тренировка').toBeGreaterThan(0)
        const ids = usedWordIds(tasks)
        expect(ids.length).toBeGreaterThan(0)
        for (const id of ids) expect(id.startsWith('culture:'), mode + ': слово не из B1 ' + id).toBe(true)
      }
    }
  })

  it('слов B1 не хватает: добираем с ближайшего нижнего уровня A2 и никогда не берём выше', () => {
    const state = blankState({ level: 'b1' })
    const words = [
      ...themeWords('politics', 12),
      ...themeWords('economy', 12),
      ...themeWords('greetings', 12),
      ...themeWords('city', 12),
      ...themeWords('culture', 3),
    ]
    const filtered = wordsForLevel(words, state, 8)
    expect(filtered.map((w) => w.id)).toEqual(
      [...themeWords('culture', 3), ...themeWords('city', 12)].map((w) => w.id),
    )
    const pool: Pool = { words, morph: [], quiz: [] }
    const allowed = new Set(filtered.map((w) => w.id))
    for (const seed of [1, 2, 3]) {
      for (const mode of ['quick', 'mix'] as const) {
        const tasks = practiceTasks(mode, pool, state, mulberry32(seed))
        expect(tasks.length, mode + ': пустая тренировка').toBeGreaterThan(0)
        const ids = usedWordIds(tasks)
        for (const id of ids) expect(allowed.has(id), mode + ': лишнее слово ' + id).toBe(true)
        expect(ids.some((id) => id.startsWith('city:')), mode + ': нет добора из A2').toBe(true)
      }
    }
  })

  it('уровень A1 — самый нижний: выше него слова не берутся, даже если их мало', () => {
    const words = [...themeWords('city', 12), ...themeWords('greetings', 3)]
    const filtered = wordsForLevel(words, blankState(), 8)
    expect(filtered).toHaveLength(3)
    expect(filtered.every((w) => w.catId === 'greetings')).toBe(true)
    const pool: Pool = { words, morph: [], quiz: [] }
    for (const mode of ['quick', 'mix'] as const) {
      const tasks = practiceTasks(mode, pool, blankState(), mulberry32(2))
      expect(tasks.length, mode + ': пустая тренировка').toBeGreaterThan(0)
      for (const id of usedWordIds(tasks)) expect(id.startsWith('greetings:'), mode + ': слово выше A1 ' + id).toBe(true)
    }
  })

  it('если не хватает и A2, добираем с A1, но не выше выбранного уровня', () => {
    const words = [
      ...themeWords('economy', 12),
      ...themeWords('greetings', 4),
      ...themeWords('city', 2),
      ...themeWords('culture', 3),
    ]
    const filtered = wordsForLevel(words, blankState({ level: 'b1' }), 8)
    const levels = new Set(filtered.map((w) => w.catId))
    expect(levels).toEqual(new Set(['culture', 'city', 'greetings']))
    expect(levels.has('economy')).toBe(false)
    expect(filtered.length).toBeGreaterThanOrEqual(8)
  })

  it('слова следующего урока с другого уровня не подмешиваются в тренировку выбранного уровня', () => {
    const state = blankState({ level: 'b1' })
    const pool: Pool = {
      words: [...themeWords('greetings', 12), ...themeWords('city', 12), ...themeWords('culture', 12)],
      morph: [],
      quiz: [],
    }
    const nextLessonWords = themeWords('greetings', 10)
    const tasks = practiceTasks('quick', pool, state, mulberry32(3), { nextLessonWords })
    expect(tasks.length).toBeGreaterThanOrEqual(QUICK_MIN_TASKS)
    const ids = usedWordIds(tasks)
    expect(ids.length).toBeGreaterThan(0)
    for (const id of ids) expect(id.startsWith('culture:'), 'quick: лишнее слово ' + id).toBe(true)
  })

  it('выбранная тема (одна категория) не фильтруется по уровню профиля', () => {
    const pool: Pool = { words: themeWords('city', 12), morph: [], quiz: [] }
    for (const mode of ['quick', 'mix'] as const) {
      const tasks = practiceTasks(mode, pool, blankState({ level: 'c1' }), mulberry32(2))
      expect(tasks.length, mode + ': пустая тренировка').toBeGreaterThan(0)
      for (const id of usedWordIds(tasks)) expect(id.startsWith('city:'), mode + ': лишнее слово ' + id).toBe(true)
    }
  })
})
