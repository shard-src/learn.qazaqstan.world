// Конструкторы заданий и проверка ответов. Чистые функции без DOM и React.

import type { AppState, CategoryData, Course, Lang, MorphItem, Pool, QuizItem, Word, WordEntry } from './types'
import { dueIds } from './store'
import { splitSentence } from './explain.js'

export interface TaskBase {
  key: string
}

export interface CardTask extends TaskBase {
  kind: 'card'
  word: Word
}

export interface ChoiceTask extends TaskBase {
  kind: 'choice'
  word: Word
  dir: 'toKk' | 'fromKk'
  options: Word[]
  correct: number
}

export interface TypeTask extends TaskBase {
  kind: 'type'
  word: Word
}

export interface SentenceTask extends TaskBase {
  kind: 'sentence'
  word: Word
  parts: { text: string; punct: string }[]
  bank: { text: string; punct: string }[]
}

export interface MorphTask extends TaskBase {
  kind: 'morph'
  item: MorphItem
  bank: string[]
}

export interface QuizTask extends TaskBase {
  kind: 'quiz'
  item: QuizItem
}

export type Task = CardTask | ChoiceTask | TypeTask | SentenceTask | MorphTask | QuizTask
export type PracticeMode = 'cards' | 'choice' | 'type' | 'sentence' | 'morph' | 'quiz' | 'mix'

const CHOICE_SIZE = 4

/** Сквозной счётчик: key уникален для каждого созданного задания. */
let keySequence = 0

function nextKey(kind: Task['kind']): string {
  keySequence += 1
  return kind + '-' + keySequence
}

/** Перемешивание Фишера — Йетса; исходный массив не меняется. */
export function shuffle<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = items.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const t = out[i]
    out[i] = out[j]
    out[j] = t
  }
  return out
}

/** Нормализация ответа для сравнения: нижний регистр, ё → е, только казахские буквы. */
export function normalizeAnswer(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е').replace(/[^а-яәғқңөұүһі]/g, '')
}

/**
 * Пример подходит для сборки предложения, если в нём от 3 до 7 слов и нет одинаковых слов
 * с разными знаками препинания: такие блоки неразличимы, и знак встал бы не на своё место.
 */
export function isSentenceOk(word: WordEntry): boolean {
  const n = word.ex.trim().split(/\s+/).filter(Boolean).length
  if (n < 3 || n > 7) return false
  const seen = new Map<string, string>()
  for (const part of splitSentence(word.ex)) {
    const punct = seen.get(part.text)
    if (punct !== undefined && punct !== part.punct) return false
    seen.set(part.text, part.punct)
  }
  return true
}

/** Варианты ответа викторины для текущего языка интерфейса. */
export function quizOptions(item: QuizItem, lang: Lang): string[] {
  const options = item.options
  if ('kk' in options) return options.kk.slice()
  return (lang === 'en' ? options.en : options.ru).slice()
}

/** Ответ на предложение верен, если тексты блоков совпали по порядку. */
export function checkSentence(task: SentenceTask, answer: readonly string[]): boolean {
  if (answer.length !== task.parts.length) return false
  return task.parts.every((part, i) => part.text === answer[i])
}

/** Ответ на морфемы верен, если блоки совпали с правильной последовательностью. */
export function checkMorph(task: MorphTask, answer: readonly string[]): boolean {
  if (answer.length !== task.item.blocks.length) return false
  return task.item.blocks.every((block, i) => block === answer[i])
}

/**
 * Элемент для explain(): правильные блоки предложения, переводы-подсказки и готовое решение
 * с настоящими знаками препинания.
 */
export function sentenceItem(task: SentenceTask): { blocks: string[]; solution: string; ru: { prompt: string }; en: { prompt: string } } {
  return {
    blocks: task.parts.map((part) => part.text),
    solution: task.word.ex,
    ru: { prompt: task.word.ru.ex },
    en: { prompt: task.word.en.ex },
  }
}

function taskCard(word: Word): CardTask {
  return { key: nextKey('card'), kind: 'card', word }
}

/** Ключи, по которым варианты ответа не должны совпадать: казахское слово и оба перевода. */
export function wordKeys(w: Word): string[] {
  return ['kk:' + w.kk.trim().toLowerCase(), 'ru:' + w.ru.w.trim().toLowerCase(), 'en:' + w.en.w.trim().toLowerCase()]
}

/**
 * id слов, чей перевод встречается в пуле ровно один раз. Для ввода с клавиатуры: если у двух слов
 * одинаковый перевод, по заданию не понять, какое из них имеется в виду.
 */
export function uniquelyTranslated(pool: readonly Word[]): Set<string> {
  const key = (text: string): string => text.trim().toLowerCase()
  const ru = new Map<string, number>()
  const en = new Map<string, number>()
  for (const w of pool) {
    ru.set(key(w.ru.w), (ru.get(key(w.ru.w)) ?? 0) + 1)
    en.set(key(w.en.w), (en.get(key(w.en.w)) ?? 0) + 1)
  }
  const out = new Set<string>()
  for (const w of pool) {
    if (ru.get(key(w.ru.w)) === 1 && en.get(key(w.en.w)) === 1) out.add(w.id)
  }
  return out
}

/**
 * Отвлекающие варианты: слова той же темы, затем остальной пул. Слово с тем же казахским словом
 * или тем же переводом не берётся: иначе у задания было бы два верных ответа. Если подходящих
 * слов не хватает, вариантов будет меньше четырёх.
 */
function pickDistractors(word: Word, topic: readonly Word[], all: readonly Word[], rng: () => number): Word[] {
  const chosen: Word[] = []
  const used = new Set<string>(wordKeys(word))
  const need = CHOICE_SIZE - 1
  const add = (w: Word): void => {
    const keys = wordKeys(w)
    if (keys.some((key) => used.has(key))) return
    keys.forEach((key) => used.add(key))
    chosen.push(w)
  }
  for (const w of shuffle(topic, rng)) {
    if (chosen.length >= need) break
    add(w)
  }
  if (chosen.length < need) {
    // В теме мало слов с другим переводом — добираем из остального пула.
    for (const w of shuffle(all, rng)) {
      if (chosen.length >= need) break
      add(w)
    }
  }
  return chosen
}

function taskChoice(word: Word, dir: 'toKk' | 'fromKk', topic: readonly Word[], all: readonly Word[], rng: () => number): ChoiceTask {
  const options = shuffle([word, ...pickDistractors(word, topic, all, rng)], rng)
  return { key: nextKey('choice'), kind: 'choice', word, dir, options, correct: options.indexOf(word) }
}

function taskType(word: Word): TypeTask {
  return { key: nextKey('type'), kind: 'type', word }
}

function taskSentence(word: Word, rng: () => number): SentenceTask {
  // Знаки препинания прячутся в punct и в блоки банка не попадают.
  const parts = splitSentence(word.ex)
  return { key: nextKey('sentence'), kind: 'sentence', word, parts, bank: shuffle(parts, rng) }
}

function taskMorph(item: MorphItem, rng: () => number): MorphTask {
  // Отвлекающие, совпавшие с правильными блоками или повторяющиеся, отбрасываем.
  const extra = item.wrong.filter((b, i) => !item.blocks.includes(b) && item.wrong.indexOf(b) === i)
  return { key: nextKey('morph'), kind: 'morph', item, bank: shuffle(item.blocks.concat(extra), rng) }
}

function taskQuiz(item: QuizItem): QuizTask {
  return { key: nextKey('quiz'), kind: 'quiz', item }
}

/** Урок: карточки всех слов, затем предложения, морфемы, выбор и ввод. */
export function lessonTasks(course: Course, data: CategoryData, lessonIndex: number, rng: () => number = Math.random): Task[] {
  const size = course.lessonSize
  const lessonWords = data.words.slice(lessonIndex * size, (lessonIndex + 1) * size)
  const typable = uniquelyTranslated(data.words)
  const tasks: Task[] = lessonWords.map((w) => taskCard(w))
  shuffle(lessonWords, rng).filter(isSentenceOk).slice(0, 8).forEach((w) => tasks.push(taskSentence(w, rng)))
  shuffle(data.morph, rng).slice(0, 6).forEach((it) => tasks.push(taskMorph(it, rng)))
  shuffle(lessonWords, rng).slice(0, 6).forEach((w) => tasks.push(taskChoice(w, 'toKk', data.words, data.words, rng)))
  shuffle(lessonWords, rng).slice(0, 2).forEach((w) => tasks.push(taskChoice(w, 'fromKk', data.words, data.words, rng)))
  shuffle(lessonWords.filter((w) => typable.has(w.id)), rng).slice(0, 2).forEach((w) => tasks.push(taskType(w)))
  return tasks
}

export function practiceTasks(mode: PracticeMode, pool: Pool, state: AppState, rng: () => number = Math.random): Task[] {
  const words = pool.words
  const typable = uniquelyTranslated(words)
  const pick = (n: number, filter?: (w: Word) => boolean): Word[] =>
    shuffle(filter ? words.filter(filter) : words, rng).slice(0, n)
  const sameTopic = (w: Word): Word[] => words.filter((x) => x.catId === w.catId)
  const makeChoice = (w: Word, dir: 'toKk' | 'fromKk'): ChoiceTask => taskChoice(w, dir, sameTopic(w), words, rng)

  if (mode === 'cards') {
    const byId = new Map(words.map((w) => [w.id, w] as const))
    const ids = dueIds(state, words.map((w) => w.id), 20, undefined, rng)
    return ids.flatMap((id) => {
      const w = byId.get(id)
      return w ? [taskCard(w)] : []
    })
  }
  if (mode === 'choice') return pick(15).map((w) => makeChoice(w, rng() < 0.5 ? 'toKk' : 'fromKk'))
  if (mode === 'type') return pick(10, (w) => typable.has(w.id)).map((w) => taskType(w))
  if (mode === 'sentence') return pick(10, isSentenceOk).map((w) => taskSentence(w, rng))
  if (mode === 'morph') return shuffle(pool.morph, rng).slice(0, 10).map((it) => taskMorph(it, rng))
  if (mode === 'quiz') return shuffle(pool.quiz, rng).slice(0, 10).map((it) => taskQuiz(it))

  // Микс: 4 карточки, 3 выбора, до 2 ввода, до 3 предложений, 3 морфемы, 2 вопроса.
  const picked = pick(12)
  const tasks: Task[] = []
  picked.slice(0, 4).forEach((w) => tasks.push(taskCard(w)))
  picked.slice(4, 7).forEach((w) => tasks.push(makeChoice(w, 'toKk')))
  picked.slice(7, 9).filter((w) => typable.has(w.id)).forEach((w) => tasks.push(taskType(w)))
  picked.slice(9, 12).filter(isSentenceOk).forEach((w) => tasks.push(taskSentence(w, rng)))
  shuffle(pool.morph, rng).slice(0, 3).forEach((it) => tasks.push(taskMorph(it, rng)))
  shuffle(pool.quiz, rng).slice(0, 2).forEach((it) => tasks.push(taskQuiz(it)))
  return shuffle(tasks, rng)
}

/** Поиск по казахскому слову, переводу и примеру (казахскому и переведённому). */
export function searchWords(words: readonly Word[], query: string, lang: Lang): Word[] {
  const q = query.trim().toLowerCase()
  if (!q) return words.slice()
  return words.filter((w) => {
    const tr = w[lang]
    return (
      w.kk.toLowerCase().includes(q) ||
      tr.w.toLowerCase().includes(q) ||
      w.ex.toLowerCase().includes(q) ||
      tr.ex.toLowerCase().includes(q)
    )
  })
}
