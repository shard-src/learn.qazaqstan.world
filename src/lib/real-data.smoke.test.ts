// Smoke-тесты на реальных данных из data/: без сети, предварительной сборки и записи в репозиторий.
// Проверяют загрузку данных, генерацию всех заданий приложения, корректность ответов,
// словарь окончаний и известные отклонения примеров.

import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkAnswer } from './answer-check'
import { createDataClient, type DataClient } from './data'
import { LEVEL_IDS } from './levels'
import { blankState, DAY } from './store'
import {
  checkMorph,
  checkSentence,
  clozeGap,
  estimateMinutes,
  isSentenceOk,
  lessonTasks,
  normalizeAnswer,
  practiceTasks,
  quizOptions,
  type PracticeMode,
  type Task,
} from './tasks'
import type { AppState, CategoryData, Course, Endings, LevelTest, Pool, Stems, Word } from './types'

const DATA_ROOT = fileURLToPath(new URL('../../data/', import.meta.url))
const TASKS_SRC = fileURLToPath(new URL('./tasks.ts', import.meta.url))
const ANSWER_CHECK_SRC = fileURLToPath(new URL('./answer-check.ts', import.meta.url))
const BASE = 'https://trainer.test/data/'

// Фактические числа текущих данных. Меняются только сознательно вместе с данными или генератором.
const EXPECTED_WORDS = 2700
const EXPECTED_CATEGORIES = 27
const EXPECTED_STEMS = 400
const EXPECTED_QUIZ_FILES = 28
const EXPECTED_QUIZ_ITEMS = 112
const EXPECTED_LEVELTEST_ITEMS = 224
const EXPECTED_CLOZE_GAP_NULL = 721
const EXPECTED_BAD_SENTENCE_IDS = ['words:та']
// Сейчас на реальных данных генерируется 19 605 заданий (уроки и все режимы практики, listen и без).
const EXPECTED_TOTAL_TASKS_MIN = 15000

/** Подставной fetch, читающий реальные файлы из data/ через node:fs. */
function createStub(): typeof fetch {
  return async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.startsWith(BASE)) return new Response('bad base', { status: 400, headers: { 'content-type': 'text/plain' } })
    const rel = decodeURIComponent(url.slice(BASE.length))
    try {
      const body = await readFile(path.join(DATA_ROOT, rel), 'utf8')
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
    } catch {
      return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } })
    }
  }
}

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

/** Нормализация текста варианта, как в answer-check/leveltest: регистр, ё → е, пробелы. */
function normOption(text: string): string {
  return text.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
}

/** Варианты выбора: непустые, уникальные после нормализации, верный индекс указывает на верный вариант. */
function expectOptions(label: string, options: readonly string[], correct: number): void {
  expect(options.length, label + ': слишком мало вариантов').toBeGreaterThanOrEqual(2)
  expect(correct, label + ': индекс верного варианта').toBeGreaterThanOrEqual(0)
  expect(correct, label + ': индекс верного варианта').toBeLessThan(options.length)
  for (const option of options) expect(option.trim(), label + ': пустой вариант').not.toBe('')
  const keys = options.map(normOption)
  expect(new Set(keys).size, label + ': повтор вариантов ' + JSON.stringify(options)).toBe(options.length)
}

/** Проверяет одно задание: правильный ответ непустой, варианты корректны. */
function validateTask(task: Task): void {
  const label = task.kind + ' ' + task.key
  expect(task.key.length, 'пустой key').toBeGreaterThan(0)
  if ('word' in task) {
    expect(task.word.kk.trim(), label + ': пустое слово').not.toBe('')
    expect(task.word.ex.trim(), label + ': пустой пример').not.toBe('')
  }
  switch (task.kind) {
    case 'card':
      break
    case 'type': {
      const kk = task.word.kk
      expect(normalizeAnswer(kk), label + ': normalizeAnswer слова').not.toBe('')
      expect(checkAnswer(kk, kk).ok, label + ': checkAnswer не принимает «' + kk + '»').toBe(true)
      expect(checkAnswer(kk, kk.toUpperCase()).ok, label + ': checkAnswer не принимает верхний регистр').toBe(true)
      break
    }
    case 'choice': {
      expect(task.options[task.correct], label + ': верный вариант').toBe(task.word)
      expectOptions(label, task.options.map((w) => w.kk), task.correct)
      for (const w of task.options) expect(w.kk.trim(), label + ': пустое kk варианта').not.toBe('')
      if (task.dir === 'fromKk') {
        expectOptions(label + ' ru', task.options.map((w) => w.ru.w), task.correct)
        expectOptions(label + ' en', task.options.map((w) => w.en.w), task.correct)
      }
      break
    }
    case 'cloze': {
      expect(task.before.trim() + task.form.trim() + task.after.trim(), label + ': пустой пропуск').not.toBe('')
      expect(task.form.trim(), label + ': пустая форма').not.toBe('')
      expect(task.options[task.correct], label + ': верный вариант').toBe(task.word)
      expectOptions(label, task.options.map((w) => w.kk), task.correct)
      break
    }
    case 'translate': {
      expect(task.options[task.correct], label + ': верный вариант').toBe(task.word)
      expectOptions(label + ' ru', task.options.map((w) => w.ru.ex), task.correct)
      expectOptions(label + ' en', task.options.map((w) => w.en.ex), task.correct)
      break
    }
    case 'listen': {
      expect(task.options[task.correct], label + ': верный вариант').toBe(task.word)
      expectOptions(label + ' ru', task.options.map((w) => w.ru.w), task.correct)
      expectOptions(label + ' en', task.options.map((w) => w.en.w), task.correct)
      break
    }
    case 'sentence': {
      expect(task.parts.length, label + ': нет блоков предложения').toBeGreaterThan(0)
      for (const part of task.parts) expect(part.text.trim(), label + ': пустой блок').not.toBe('')
      expect(task.bank).toHaveLength(task.parts.length)
      expect(task.bank.map((p) => p.text).sort()).toEqual(task.parts.map((p) => p.text).sort())
      expect(checkSentence(task, task.parts.map((p) => p.text)), label + ': checkSentence').toBe(true)
      break
    }
    case 'morph': {
      expect(task.item.blocks.length, label + ': нет правильных блоков').toBeGreaterThan(0)
      for (const block of task.item.blocks) {
        expect(block.trim(), label + ': пустой правильный блок').not.toBe('')
        expect(task.bank, label + ': блока нет в банке').toContain(block)
      }
      expect(task.item.ru.prompt.trim(), label + ': пустой вопрос ru').not.toBe('')
      expect(task.item.en.prompt.trim(), label + ': пустой вопрос en').not.toBe('')
      expect(checkMorph(task, task.item.blocks), label + ': checkMorph').toBe(true)
      break
    }
    case 'quiz': {
      expect(task.item.ru.q.trim(), label + ': пустой вопрос ru').not.toBe('')
      expect(task.item.en.q.trim(), label + ': пустой вопрос en').not.toBe('')
      const optionLangs: ('ru' | 'en')[] = 'kk' in task.item.options ? ['ru'] : ['ru', 'en']
      for (const lang of optionLangs) {
        const options = quizOptions(task.item, lang)
        expectOptions(label + ' ' + lang, options, task.item.correct)
        expect(task.item.correct, label + ': индекс верного ответа quiz').toBeGreaterThanOrEqual(0)
        expect(task.item.correct, label + ': индекс верного ответа quiz').toBeLessThan(options.length)
        expect(options[task.item.correct]?.trim(), label + ': пустой верный ответ quiz').not.toBe('')
      }
      break
    }
    case 'match': {
      expect(task.words.length, label + ': пустые пары').toBeGreaterThan(0)
      const ids = task.words.map((w) => w.id)
      expect(new Set(ids).size, label + ': повтор слов в парах').toBe(ids.length)
      break
    }
  }
}

/** Окончания из исходника карты: строковые литералы в заданном фрагменте. */
function stringLiterals(fragment: string): string[] {
  return [...fragment.matchAll(/'([^']*)'/g)].map((match) => match[1] ?? '')
}

/** Карта окончаний FORM_ENDINGS из tasks.ts (не экспортируется модулем). */
function formEndingsOf(tasksSource: string): string[] {
  const start = tasksSource.indexOf('const FORM_ENDINGS')
  const end = tasksSource.indexOf('const POSSESSIVE_ENDING', start)
  expect(start, 'FORM_ENDINGS не найдена в tasks.ts').toBeGreaterThanOrEqual(0)
  expect(end, 'конец FORM_ENDINGS не найден').toBeGreaterThan(start)
  return stringLiterals(tasksSource.slice(start, end))
}

/** Встроенная карта окончаний BUILTIN_ENDING_GRAMMAR из answer-check.ts (не экспортируется модулем). */
function builtinEndingsOf(answerCheckSource: string): string[] {
  const start = answerCheckSource.indexOf('const BUILTIN_ENDING_GRAMMAR')
  const end = answerCheckSource.indexOf('function endingGrammarMap', start)
  expect(start, 'BUILTIN_ENDING_GRAMMAR не найдена в answer-check.ts').toBeGreaterThanOrEqual(0)
  expect(end, 'конец BUILTIN_ENDING_GRAMMAR не найден').toBeGreaterThan(start)
  const block = answerCheckSource.slice(start, end)
  return [...block.matchAll(/^\s*\[\[([^\]]+)\],\s*'[a-z]+'\],?\s*$/gm)].flatMap((match) => stringLiterals(match[1] ?? ''))
}

describe('smoke: реальные данные', () => {
  let client: DataClient
  let course: Course
  let categories: CategoryData[]
  let words: Word[]
  let levels: LevelTest[]
  let stems: Stems
  let endings: Endings
  let quizFiles: { id: string; items: unknown[] }[]
  let tasksSource: string
  let answerCheckSource: string

  beforeAll(async () => {
    client = createDataClient({ base: BASE, fetch: createStub(), timeoutMs: 0 })
    course = await client.course()
    categories = await client.allCategories()
    words = categories.flatMap((cat) => cat.words)
    const dictionaries = await client.explainDictionaries()
    stems = dictionaries.stems
    endings = dictionaries.endings
    levels = await Promise.all(LEVEL_IDS.map((id) => client.levelTest(id)))
    const quizDir = path.join(DATA_ROOT, 'quiz')
    quizFiles = await Promise.all(
      (await readdir(quizDir))
        .filter((name) => name.endsWith('.json'))
        .map(async (name) => JSON.parse(await readFile(path.join(quizDir, name), 'utf8')) as { id: string; items: unknown[] }),
    )
    tasksSource = await readFile(TASKS_SRC, 'utf8')
    answerCheckSource = await readFile(ANSWER_CHECK_SRC, 'utf8')
  })

  it('загружаются course.json, 27 категорий, 2700 слов, endings/stems, банки тестов и data/quiz/**', () => {
    expect(course.categories).toHaveLength(EXPECTED_CATEGORIES)
    expect(course.lessonSize).toBe(25)
    expect(course.lessonsPerCategory).toBe(4)
    expect(categories).toHaveLength(EXPECTED_CATEGORIES)
    expect(categories.map((cat) => cat.id)).toEqual(course.categories.map((cat) => cat.id))
    expect(words).toHaveLength(EXPECTED_WORDS)
    expect(new Set(words.map((w) => w.id)).size).toBe(EXPECTED_WORDS)
    for (const cat of categories) {
      expect(cat.words.length, cat.id + ': пустая тема').toBeGreaterThan(0)
      for (const w of cat.words) {
        expect(w.catId).toBe(cat.id)
        expect(w.id, cat.id + ': id не в нижнем регистре').toBe(w.id.toLowerCase())
        expect(w.kk.trim(), cat.id + ': пустое слово').not.toBe('')
        expect(w.ex.trim(), cat.id + ': пустой пример').not.toBe('')
      }
      expect(cat.morph.length, cat.id + ': нет морфем').toBeGreaterThan(0)
      expect(cat.quiz.length, cat.id + ': нет викторин').toBeGreaterThan(0)
    }

    expect(endings.groups).toHaveLength(45)
    expect(stems.stems).toHaveLength(EXPECTED_STEMS)
    for (const stem of stems.stems) {
      expect(stem.kk.trim(), 'stems.json: пустое kk').not.toBe('')
      expect(stem.ru.trim(), 'stems.json: пустое ru').not.toBe('')
      expect(stem.en.trim(), 'stems.json: пустое en').not.toBe('')
    }

    expect(levels).toHaveLength(LEVEL_IDS.length)
    expect(levels.reduce((sum, test) => sum + test.items.length, 0)).toBe(EXPECTED_LEVELTEST_ITEMS)
    for (const test of levels) {
      expect(test.size, test.id + ': размер банка').toBeGreaterThan(0)
      expect(test.items.length, test.id + ': пустой банк').toBeGreaterThanOrEqual(test.size)
      expect(new Set(test.items.map((item) => item.id)).size, test.id + ': id вопросов банка').toBe(test.items.length)
    }

    expect(quizFiles).toHaveLength(EXPECTED_QUIZ_FILES)
    let quizItems = 0
    for (const file of quizFiles) {
      expect(Array.isArray(file.items), file.id + ': quiz.items не массив').toBe(true)
      for (const item of file.items as { options: Record<string, string[]>; correct: number; ru: { q: string }; en: { q: string } }[]) {
        quizItems += 1
        const options = 'kk' in item.options ? item.options.kk : item.options.ru
        expect(options.length, file.id + ': варианты quiz').toBeGreaterThanOrEqual(2)
        expect(item.correct, file.id + ': correct quiz').toBeGreaterThanOrEqual(0)
        expect(item.correct, file.id + ': correct quiz').toBeLessThan(options.length)
        expect(item.ru.q.trim() && item.en.q.trim(), file.id + ': пустой вопрос quiz').toBeTruthy()
      }
    }
    expect(quizItems).toBe(EXPECTED_QUIZ_ITEMS)
  })

  it('генерация заданий для всех тем, уроков и режимов не бросает исключений и даёт достаточно заданий', () => {
    const modes: PracticeMode[] = ['cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix']
    let total = 0
    let seed = 1
    for (const cat of categories) {
      const pool: Pool = { words: cat.words, morph: cat.morph, quiz: cat.quiz }
      for (let lessonIndex = 0; lessonIndex < course.lessonsPerCategory; lessonIndex++) {
        for (const listen of [false, true]) {
          const tasks = lessonTasks(course, cat, lessonIndex, mulberry32(seed++), { listen })
          expect(tasks.length, cat.id + ': пустой урок ' + lessonIndex).toBeGreaterThan(0)
          for (const task of tasks) validateTask(task)
          total += tasks.length
        }
      }
      for (const mode of modes) {
        for (const listen of [false, true]) {
          const tasks = practiceTasks(mode, pool, blankState(), mulberry32(seed++), { listen })
          expect(tasks.length, cat.id + ' / ' + mode + ': пустая практика').toBeGreaterThan(0)
          for (const task of tasks) validateTask(task)
          total += tasks.length
        }
      }
    }
    console.log('SMOKE: всего заданий', total)
    expect(total).toBeGreaterThan(EXPECTED_TOTAL_TASKS_MIN)
  })


  it('режим weak на реальных данных: задания собраны из слов с ошибками разных тем', () => {
    // Несколько слов с ошибками из разных тем; id в нижнем регистре, как в состоянии после PR #14.
    const picks = [categories[0].words[0], categories[5].words[3], categories[12].words[7], categories[20].words[1]]
    const stateWords: AppState['words'] = {}
    picks.forEach((w, i) => {
      stateWords[w.id] = { l: 1, n: 4, c: 1, w: 2 + i, due: 0, t: 0 }
    })
    const state = blankState({ words: stateWords })
    const pool: Pool = { words, morph: categories.flatMap((c) => c.morph), quiz: categories.flatMap((c) => c.quiz) }
    const ids = new Set(picks.map((w) => w.id))
    for (const listen of [false, true]) {
      const tasks = practiceTasks('weak', pool, state, mulberry32(7), { listen })
      expect(tasks.length, 'weak: пустая тренировка').toBeGreaterThan(0)
      expect(tasks.length).toBeLessThanOrEqual(18)
      const keys = new Set(tasks.map((t) => t.key))
      expect(keys.size, 'weak: ключи заданий не уникальны').toBe(tasks.length)
      for (const task of tasks) {
        validateTask(task)
        if (!('word' in task)) continue
        expect(ids.has(task.word.id), 'weak: слово не из слабых ' + task.word.id).toBe(true)
        if (task.kind === 'choice' || task.kind === 'cloze' || task.kind === 'translate' || task.kind === 'listen') {
          expect(task.options[task.correct].id, 'weak: correct не указывает на слово').toBe(task.word.id)
        }
      }
      for (const id of ids) {
        expect(tasks.some((t) => 'word' in t && t.word.id === id), 'weak: слово пропущено ' + id).toBe(true)
      }
    }
    expect(practiceTasks('weak', pool, blankState(), mulberry32(7))).toEqual([])
  })

  it('режим quick на реальных данных: 12–15 заданий из слов к повторению, слабых и новых', () => {
    const pool: Pool = { words, morph: categories.flatMap((c) => c.morph), quiz: categories.flatMap((c) => c.quiz) }
    const NOW = 1_000_000_000
    // Новый пользователь: повторять нечего — тренировка из первых слов ближайшего урока.
    const lessonWords = categories[0].words.slice(0, 25)
    const firstNew = lessonWords.slice(0, 8).map((w) => w.id)
    for (const seed of [1, 2, 3, 7]) {
      const tasks = practiceTasks('quick', pool, blankState(), mulberry32(seed), { nextLessonWords: lessonWords })
      expect(tasks.length, 'quick: длина тренировки').toBeGreaterThanOrEqual(12)
      expect(tasks.length, 'quick: длина тренировки').toBeLessThanOrEqual(15)
      expect(new Set(tasks.map((t) => t.key)).size, 'quick: ключи заданий').toBe(tasks.length)
      expect(tasks.some((t) => t.kind === 'listen'), 'quick: без аудирования').toBe(false)
      for (const task of tasks) {
        validateTask(task)
        if ('word' in task) expect(firstNew, 'quick: лишнее слово ' + task.word.id).toContain(task.word.id)
        if (task.kind === 'choice' || task.kind === 'cloze' || task.kind === 'translate' || task.kind === 'listen') {
          expect(task.options[task.correct].id, 'quick: correct не указывает на слово').toBe(task.word.id)
        }
      }
    }
    // Опытный ученик: просроченное слово, слабое слово и новые слова из следующего урока.
    const dueWord = categories[3].words[2]
    const weakWord = categories[8].words[5]
    const nextLesson = categories[5].words.slice(0, 25)
    const state = blankState({
      words: {
        [dueWord.id]: { l: 2, n: 4, c: 4, w: 0, due: NOW - 1000, t: 1 },
        [weakWord.id]: { l: 1, n: 5, c: 1, w: 4, due: NOW + DAY, t: 1 },
      },
    })
    const allowed = new Set<string>([dueWord.id, weakWord.id, ...nextLesson.slice(0, 8).map((w) => w.id)])
    const tasks = practiceTasks('quick', pool, state, mulberry32(9), { nextLessonWords: nextLesson, now: NOW })
    expect(tasks.length, 'quick: длина тренировки').toBeGreaterThanOrEqual(12)
    expect(tasks.length, 'quick: длина тренировки').toBeLessThanOrEqual(15)
    const ids = new Set(tasks.flatMap((t) => ('word' in t ? [t.word.id] : [])))
    expect(ids.has(dueWord.id), 'quick: просроченное слово пропущено').toBe(true)
    expect(ids.has(weakWord.id), 'quick: слабое слово пропущено').toBe(true)
    for (const id of ids) expect(allowed.has(id), 'quick: лишнее слово ' + id).toBe(true)
    expect(tasks.some((t) => t.kind === 'listen'), 'quick: без аудирования').toBe(false)
    for (const task of tasks) validateTask(task)
  })

  it('урок на реальных данных — 59–68 заданий, оценка времени 10–15 минут', () => {
    for (const cat of categories) {
      const tasks = lessonTasks(course, cat, 0, mulberry32(1))
      expect(tasks.length, cat.id + ': заданий в уроке').toBeGreaterThanOrEqual(59)
      expect(tasks.length, cat.id + ': заданий в уроке').toBeLessThanOrEqual(68)
      expect(estimateMinutes(tasks.length), cat.id + ': минут на урок').toBeGreaterThanOrEqual(10)
      expect(estimateMinutes(tasks.length), cat.id + ': минут на урок').toBeLessThanOrEqual(15)
    }
  })

  it('окончания непустые и валидны; гласные в начале входят в VOWEL_START', () => {
    const VOWEL_START = /^[аәеёиоөұүыіэюя]/
    const ANY_VOWEL = /^[аәеёиоөұүыіэюяу]/
    const KAZAKH_WORD = /^[а-яәғқңөұүһіё]+$/i
    // Явные исключения:
    // -у (verbal noun, data/endings.json и BUILTIN_ENDING_GRAMMAR): буква у не входит в VOWEL_START;
    // -м, -ң, -п, -р — односогласные окончания после основы на гласную, гласной в них нет вовсе.
    const VOWEL_START_EXCEPTIONS = new Set(['у'])
    const NO_VOWEL_EXCEPTIONS = new Set(['м', 'ң', 'п', 'р'])

    // data/stems.json — словарь основ {kk, ru, en} (400 записей), окончаний в нём нет;
    // окончания лежат в data/endings.json (ниже) и во встроенных картах tasks.ts/answer-check.ts.
    const checkForms = (label: string, forms: readonly string[]): string[] => {
      expect(forms.length, label + ': пустой список окончаний').toBeGreaterThan(0)
      const unique = new Set<string>()
      for (const raw of forms) {
        const form = raw.replace(/^-/, '').toLowerCase()
        expect(form, label + ': пустое окончание').not.toBe('')
        expect(form, label + ': недопустимые символы в «' + raw + '»').toMatch(KAZAKH_WORD)
        unique.add(form)
        if (ANY_VOWEL.test(form)) {
          expect(
            VOWEL_START.test(form) || VOWEL_START_EXCEPTIONS.has(form),
            label + ': окончание «' + raw + '» начинается с гласной вне VOWEL_START',
          ).toBe(true)
        } else if (!/[аәеёиоөұүыіэюяу]/.test(form)) {
          expect(NO_VOWEL_EXCEPTIONS.has(form), label + ': окончание «' + raw + '» без гласной').toBe(true)
        }
      }
      return [...unique].sort()
    }

    const endingsForms = endings.groups.flatMap((group) => group.forms)
    const fromEndings = checkForms('data/endings.json', endingsForms)
    const fromTasks = checkForms('FORM_ENDINGS (tasks.ts)', formEndingsOf(tasksSource))
    const fromAnswerCheck = checkForms('BUILTIN_ENDING_GRAMMAR (answer-check.ts)', builtinEndingsOf(answerCheckSource))

    // Исключения действительно встречаются в данных — список не устарел.
    for (const exception of VOWEL_START_EXCEPTIONS) expect(fromEndings, 'исключение VOWEL_START').toContain(exception)
    for (const exception of NO_VOWEL_EXCEPTIONS) expect(fromTasks, 'исключение без гласной (tasks.ts)').toContain(exception)
    console.log('SMOKE: окончаний', fromEndings.length, fromTasks.length, fromAnswerCheck.length)
    expect(fromEndings.length).toBeGreaterThan(100)
    expect(fromTasks.length).toBeGreaterThan(100)
    expect(fromAnswerCheck.length).toBeGreaterThan(100)
  })

  it('известные отклонения примеров: isSentenceOk === false у одного слова, clozeGap === null у 721 слова', () => {
    const badSentence = words.filter((w) => !isSentenceOk(w))
    expect(badSentence.map((w) => w.id)).toEqual(EXPECTED_BAD_SENTENCE_IDS)
    expect(badSentence[0]?.kk).toBe('та')

    const noGap = words.filter((w) => clozeGap(w) === null)
    console.log('SMOKE: clozeGap === null', noGap.length, 'из', words.length)
    expect(noGap).toHaveLength(EXPECTED_CLOZE_GAP_NULL)
    expect(noGap.length).toBeLessThan(words.length)
  })
})
