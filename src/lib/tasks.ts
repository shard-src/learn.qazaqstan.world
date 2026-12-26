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

/** Пример подходит для сборки предложения, если в нём от 3 до 7 слов. */
export function isSentenceOk(word: WordEntry): boolean {
  const n = word.ex.trim().split(/\s+/).filter(Boolean).length
  return n >= 3 && n <= 7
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

/** Элемент для explain(): правильные блоки предложения и переводы-подсказки. */
export function sentenceItem(task: SentenceTask): { blocks: string[]; ru: { prompt: string }; en: { prompt: string } } {
  return {
    blocks: task.parts.map((part) => part.text),
    ru: { prompt: task.word.ru.ex },
    en: { prompt: task.word.en.ex },
  }
}

function taskCard(word: Word): CardTask {
  return { key: nextKey('card'), kind: 'card', word }
}

function sameTranslation(a: WordEntry, b: WordEntry): boolean {
  return a.ru.w.toLowerCase() === b.ru.w.toLowerCase() || a.en.w.toLowerCase() === b.en.w.toLowerCase()
}

/** Отвлекающие варианты: слова той же темы с другим переводом, затем остальной пул. */
function pickDistractors(word: Word, topic: readonly Word[], all: readonly Word[], rng: () => number): Word[] {
  const chosen: Word[] = []
  const used = new Set<string>([word.id])
  const need = CHOICE_SIZE - 1
  for (const w of shuffle(topic, rng)) {
    if (chosen.length >= need) break
    if (used.has(w.id) || sameTranslation(w, word)) continue
    used.add(w.id)
    chosen.push(w)
  }
  if (chosen.length < need) {
    // В пуле мало слов с другим переводом — добираем любыми оставшимися.
    for (const w of shuffle(all, rng)) {
      if (chosen.length >= need) break
      if (used.has(w.id)) continue
      used.add(w.id)
      chosen.push(w)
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
  const tasks: Task[] = lessonWords.map((w) => taskCard(w))
  shuffle(lessonWords, rng).filter(isSentenceOk).slice(0, 8).forEach((w) => tasks.push(taskSentence(w, rng)))
  shuffle(data.morph, rng).slice(0, 6).forEach((it) => tasks.push(taskMorph(it, rng)))
  shuffle(lessonWords, rng).slice(0, 6).forEach((w) => tasks.push(taskChoice(w, 'toKk', data.words, data.words, rng)))
  shuffle(lessonWords, rng).slice(0, 2).forEach((w) => tasks.push(taskChoice(w, 'fromKk', data.words, data.words, rng)))
  shuffle(lessonWords, rng).slice(0, 2).forEach((w) => tasks.push(taskType(w)))
  return tasks
}

export function practiceTasks(mode: PracticeMode, pool: Pool, state: AppState, rng: () => number = Math.random): Task[] {
  const words = pool.words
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
  if (mode === 'type') return pick(10).map((w) => taskType(w))
  if (mode === 'sentence') return pick(10, isSentenceOk).map((w) => taskSentence(w, rng))
  if (mode === 'morph') return shuffle(pool.morph, rng).slice(0, 10).map((it) => taskMorph(it, rng))
  if (mode === 'quiz') return shuffle(pool.quiz, rng).slice(0, 10).map((it) => taskQuiz(it))

  // Микс: 4 карточки, 3 выбора, 2 ввода, до 3 предложений, 3 морфемы, 2 вопроса.
  const picked = pick(12)
  const tasks: Task[] = []
  picked.slice(0, 4).forEach((w) => tasks.push(taskCard(w)))
  picked.slice(4, 7).forEach((w) => tasks.push(makeChoice(w, 'toKk')))
  picked.slice(7, 9).forEach((w) => tasks.push(taskType(w)))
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
