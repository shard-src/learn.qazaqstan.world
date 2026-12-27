// Конструкторы заданий и проверка ответов. Чистые функции без DOM и React.

import type { AppState, CategoryData, Course, Lang, LevelId, MorphItem, Pool, QuizItem, Word, WordEntry } from './types'
import { levelIndex } from './levels'
import { dueIds } from './store'
import { splitSentence } from './split-sentence.js'

/** Этапы занятия: от знакомства со словами до проверки. */
export type StageId = 'words' | 'context' | 'sentences' | 'morph' | 'grammar' | 'check'

export const STAGES: readonly StageId[] = ['words', 'context', 'sentences', 'morph', 'grammar', 'check']

export interface TaskBase {
  key: string
  /** Этап занятия, к которому относится задание. */
  stage: StageId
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

/** Слово в контексте: в предложении пропущено слово, нужно выбрать его из вариантов. */
export interface ClozeTask extends TaskBase {
  kind: 'cloze'
  word: Word
  /** Часть предложения до пропуска. */
  before: string
  /** Часть предложения после пропуска. */
  after: string
  /** Слово в том виде, в каком оно стоит в предложении. */
  form: string
  options: Word[]
  correct: number
}

/** Перевод предложения: казахское предложение и варианты перевода. */
export interface TranslateTask extends TaskBase {
  kind: 'translate'
  word: Word
  options: Word[]
  correct: number
}

/** Аудирование: слово произносится вслух, нужно выбрать перевод. */
export interface ListenTask extends TaskBase {
  kind: 'listen'
  word: Word
  options: Word[]
  correct: number
}

/** Пары: соединить казахские слова с переводами. */
export interface MatchTask extends TaskBase {
  kind: 'match'
  words: Word[]
}

export type Task =
  | CardTask
  | ChoiceTask
  | TypeTask
  | SentenceTask
  | MorphTask
  | QuizTask
  | ClozeTask
  | TranslateTask
  | ListenTask
  | MatchTask

export type PracticeMode = 'cards' | 'choice' | 'type' | 'sentence' | 'morph' | 'quiz' | 'context' | 'mix' | 'weak' | 'quick'

/** Что известно о среде, когда собирается занятие. */
export interface TaskOptions {
  /** Есть ли казахский голос: без него задания на аудирование не создаются. */
  listen?: boolean
  /** Момент времени для просроченных слов (по умолчанию — сейчас). */
  now?: number
  /** Слова ближайшего урока: из них «Тренировка дня» добирает новые слова. */
  nextLessonWords?: readonly Word[]
  /** «Повторить» с главной: в «Карточках» только слова к повторению, без добора новых. */
  due?: boolean
}

const CHOICE_SIZE = 4
/** Слабые слова: сколько слов берём (общий лимит с «Прогрессом») и сколько заданий делаем — тренировка короткая. */
export const WEAK_LIMIT = 12
const WEAK_MAX_TASKS = 18
/** Сколько слабых слов повторяем карточкой перед заданиями. */
const WEAK_CARDS = 2

/** Тренировка дня: короткое занятие, 12–15 заданий (~ 3 минуты по 12 с на задание). */
export const QUICK_MIN_TASKS = 12
export const QUICK_MAX_TASKS = 15
/** Сколько карточек-повторений максимум в сессии «Повторить» с главной. */
export const REVIEW_MAX_TASKS = 20
/** Сколько слов каждого вида берём в тренировку дня: к повторению, слабых и новых из урока. */
const QUICK_DUE = 8
const QUICK_WEAK = 4
const QUICK_NEW = 8
/** Меньше этого числа слов тренировка дня не опускается: добираем первые слова урока или пула. */
const QUICK_WORDS_MIN = 8
/** Сколько карточек-знакомств идёт в начале тренировки дня. */
const QUICK_CARDS = 2

/** Уровень по умолчанию, если ученик ещё не выбрал свой: новичок начинает с A1. */
export const DEFAULT_LEVEL: LevelId = 'a1'

/** Сколько слов нужно «Миксу»: если в выбранном уровне их меньше, добираем с ближайшего нижнего. */
const MIX_WORDS = 12

/**
 * Уровень каждой темы курса — копия поля level из data/course.json.
 * Нужна здесь, чтобы «Тренировка дня» и «Микс» отбирали слова по уровню без загрузки данных курса;
 * совпадение с data/course.json проверяет тест в tasks.test.ts.
 */
export const CATEGORY_LEVELS: Record<string, LevelId> = {
  greetings: 'a1',
  family: 'a1',
  home: 'a1',
  food: 'a1',
  clothes: 'a1',
  time: 'a1',
  nature: 'a1',
  animals: 'a1',
  verbs: 'a1',
  sport: 'a1',
  city: 'a2',
  school: 'a2',
  work: 'a2',
  body: 'a2',
  shopping: 'a2',
  travel: 'a2',
  words: 'a2',
  culture: 'b1',
  tech: 'b1',
  feelings: 'b1',
  health: 'b1',
  education: 'b1',
  economy: 'b2',
  law: 'b2',
  media: 'b2',
  politics: 'c1',
  literature: 'c1',
}

/** Примерное время одного задания в секундах: по нему оценивается длительность занятия. */
export const SECONDS_PER_TASK = 12

/** Оценка длительности занятия в минутах по числу заданий; без заданий — 0. */
export function estimateMinutes(taskCount: number): number {
  if (!Number.isFinite(taskCount) || taskCount <= 0) return 0
  return Math.max(1, Math.round((taskCount * SECONDS_PER_TASK) / 60))
}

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

/**
 * Нормализация ответа для сравнения: нижний регистр, ё → е, только казахские буквы и разделители.
 * Пробел и дефис (тире) взаимозаменяемы и приводятся к одному разделителю — пробелу: «аты-жөні»
 * и «аты жөні» совпадают. Краевые разделители убираются, повторные схлопываются до одного, но
 * разделитель между частями значим: «сәлем әлем» и «сәлемәлем» — разные ответы. Остальные знаки
 * препинания отбрасываются.
 */
export function normalizeAnswer(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[-‐‑‒–—−]/g, ' ')
    .replace(/[^а-яәғқңөұүһі\s]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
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

/** Ключи, по которым варианты ответа не должны совпадать: казахское слово и оба перевода. */
export function wordKeys(w: Word): string[] {
  return ['kk:' + w.kk.trim().toLowerCase(), 'ru:' + w.ru.w.trim().toLowerCase(), 'en:' + w.en.w.trim().toLowerCase()]
}

/** Ключи, по которым варианты перевода предложения не должны совпадать. */
export function sentenceKeys(w: Word): string[] {
  return ['ru:' + w.ru.ex.trim().toLowerCase(), 'en:' + w.en.ex.trim().toLowerCase()]
}

/**
 * Случайные слова без повторов: в выборке не встречаются одинаковые казахские слова
 * (омонимы из разных тем) и одинаковые переводы на русском и английском.
 */
export function pickWords(words: readonly Word[], n: number, rng: () => number = Math.random): Word[] {
  const out: Word[] = []
  const used = new Set<string>()
  for (const w of shuffle(words, rng)) {
    if (out.length >= n) break
    const keys = wordKeys(w)
    if (keys.some((key) => used.has(key))) continue
    keys.forEach((key) => used.add(key))
    out.push(w)
  }
  return out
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
 * Отвлекающие варианты: сначала слова темы, затем остальной пул. Два варианта не должны
 * совпадать по ключам — иначе у задания было бы два верных ответа. Если подходящих слов
 * не хватает, вариантов будет меньше четырёх.
 */
function pickBy(
  word: Word,
  topic: readonly Word[],
  all: readonly Word[],
  keysOf: (w: Word) => string[],
  rng: () => number,
): Word[] {
  const chosen: Word[] = []
  const used = new Set<string>(keysOf(word))
  const need = CHOICE_SIZE - 1
  const add = (w: Word): void => {
    const keys = keysOf(w)
    if (keys.some((key) => used.has(key))) return
    keys.forEach((key) => used.add(key))
    chosen.push(w)
  }
  for (const w of shuffle(topic, rng)) {
    if (chosen.length >= need) break
    add(w)
  }
  if (chosen.length < need) {
    // В теме мало подходящих слов — добираем из остального пула.
    for (const w of shuffle(all, rng)) {
      if (chosen.length >= need) break
      add(w)
    }
  }
  return chosen
}

function pickDistractors(word: Word, topic: readonly Word[], all: readonly Word[], rng: () => number): Word[] {
  return pickBy(word, topic, all, wordKeys, rng)
}

const EDGE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu

/** Слово без знаков препинания по краям. */
function bare(token: string): string {
  return token.replace(EDGE, '')
}

// Окончания, которые образуют форму того же слова: множественное число, притяжание, падежи,
// личные окончания, время, отрицание, деепричастие и причастие. Словообразовательные суффиксы
// (профессия -шы/-ші, -лық, -хана и другие) сюда не входят: «қақпашы» — другое слово, а не форма «қақпа».
const FORM_ENDINGS: readonly string[] = Array.from(
  new Set([
    'лар', 'лер', 'дар', 'дер', 'тар', 'тер',
    'ым', 'ім', 'м', 'ам', 'ем', 'ың', 'ің', 'ң', 'ыңыз', 'іңіз', 'ңыз', 'ңіз', 'ы', 'і', 'сы', 'сі',
    'ымыз', 'іміз', 'мыз', 'міз',
    'да', 'де', 'та', 'те', 'ға', 'ге', 'қа', 'ке', 'дан', 'ден', 'тан', 'тен', 'нан',
    // местный и дательный падеж после притяжательного окончания: көлеңкесінде, үйірмесіне
    'нда', 'нде', 'на', 'не',
    'ны', 'ні', 'ды', 'ді', 'ты', 'ті', 'ның', 'нің', 'дың', 'дің', 'тың', 'тің',
    'мен', 'бен', 'пен',
    'мын', 'мін', 'пын', 'пін', 'бын', 'бін', 'амын', 'емін', 'ймын', 'ймін',
    'сың', 'сің', 'асың', 'есің', 'йсың', 'йсің', 'ады', 'еді', 'йды', 'йді', 'седі',
    'пыз', 'піз', 'быз', 'біз', 'амыз', 'еміз', 'ймыз', 'йміз',
    'дым', 'дім', 'тым', 'тім', 'дыңыз', 'діңіз', 'дық', 'дік', 'тық', 'тік',
    'ма', 'ме', 'майды', 'мейді', 'мадым', 'медім', 'мадың', 'медің', 'мады', 'меді',
    'ып', 'іп', 'п', 'ған', 'ген', 'қан', 'кен', 'ар', 'ер', 'р', 'мақ', 'мек',
  ]),
)

const POSSESSIVE_ENDING = /^(?:ы|і|сы|сі|ым|ім|м|ам|ем|ың|ің|ң|ыңыз|іңіз|ңыз|ңіз|ымыз|іміз|мыз|міз)$/
const STEM_VOICING: Record<string, string> = { п: 'б', к: 'г', қ: 'ғ' }
const VOWEL_START = /^[аәеёиоөұүыіэюя]/

/**
 * Делится ли хвост после основы на окончания формы. Показатель винительного «н» после
 * притяжательного окончания (анасы → анасын) допускается только в конце и только после притяжания.
 */
function isFormSuffix(rest: string): boolean {
  const memo = new Map<string, boolean>()
  const walk = (pos: number, lastPossessive: boolean): boolean => {
    if (pos === rest.length) return true
    const key = pos + (lastPossessive ? '+' : '-')
    const cached = memo.get(key)
    if (cached !== undefined) return cached
    let ok = false
    if (rest[pos] === 'н' && pos + 1 === rest.length && lastPossessive) ok = true
    if (!ok) {
      for (const end of FORM_ENDINGS) {
        if (rest.startsWith(end, pos) && walk(pos + end.length, POSSESSIVE_ENDING.test(end))) {
          ok = true
          break
        }
      }
    }
    memo.set(key, ok)
    return ok
  }
  return rest.length > 0 && walk(0, false)
}

/** Форма того же слова: основа плюс окончание (с учётом озвончения п, к, қ перед гласной). */
function isInflectedForm(kk: string, token: string): boolean {
  if (!token.startsWith(kk)) {
    const last = kk[kk.length - 1] ?? ''
    const voiced = STEM_VOICING[last]
    if (!voiced) return false
    const stem = kk.slice(0, -1) + voiced
    if (!token.startsWith(stem) || token.length <= stem.length) return false
    const rest = token.slice(stem.length)
    return VOWEL_START.test(rest) && isFormSuffix(rest)
  }
  const rest = token.slice(kk.length)
  return rest.length > 0 && isFormSuffix(rest)
}

/**
 * Где в примере стоит само слово: точное совпадение или корректная форма этого слова
 * (кітап → кітапты, кітабым). Похожие, но другие слова (қақпа → қақпашы, жаттықтыру →
 * жаттықтырушы) не принимаются. Возвращает части предложения до и после пропуска или null.
 * form — слово в том виде, в каком оно стоит в предложении, вместе со знаками препинания.
 */
export function clozeGap(word: WordEntry): { before: string; form: string; after: string } | null {
  const kk = word.kk.trim().toLowerCase()
  if (kk.length < 2) return null
  const parts = word.ex.trim().split(/\s+/).filter(Boolean)
  const forms = parts.map((part) => bare(part).toLowerCase())
  let at = forms.indexOf(kk)
  if (at < 0 && kk.length >= 4) at = forms.findIndex((form) => form !== kk && isInflectedForm(kk, form))
  if (at < 0) return null
  return { before: parts.slice(0, at).join(' '), form: parts[at], after: parts.slice(at + 1).join(' ') }
}

function taskCard(word: Word): CardTask {
  return { key: nextKey('card'), kind: 'card', stage: 'words', word }
}

/**
 * Варианты задания с выбором: верный и до трёх отвлекающих. pickBy берёт слова из темы,
 * а если их не хватает — из остального пула, поэтому вариантов всегда не меньше трёх.
 * Если подходящих слов не хватает и трёх вариантов не набирается, задание не создаётся (null).
 */
function taskChoice(word: Word, dir: 'toKk' | 'fromKk', topic: readonly Word[], all: readonly Word[], rng: () => number): ChoiceTask | null {
  const options = shuffle([word, ...pickDistractors(word, topic, all, rng)], rng)
  if (options.length < 3) return null
  return { key: nextKey('choice'), kind: 'choice', stage: 'check', word, dir, options, correct: options.indexOf(word) }
}

function taskType(word: Word): TypeTask {
  return { key: nextKey('type'), kind: 'type', stage: 'check', word }
}

function taskSentence(word: Word, rng: () => number): SentenceTask {
  // Знаки препинания прячутся в punct и в блоки банка не попадают.
  const parts = splitSentence(word.ex)
  return { key: nextKey('sentence'), kind: 'sentence', stage: 'sentences', word, parts, bank: shuffle(parts, rng) }
}

function taskMorph(item: MorphItem, rng: () => number): MorphTask {
  // Отвлекающие, совпавшие с правильными блоками или повторяющиеся, отбрасываем.
  const extra = item.wrong.filter((b, i) => !item.blocks.includes(b) && item.wrong.indexOf(b) === i)
  return { key: nextKey('morph'), kind: 'morph', stage: 'morph', item, bank: shuffle(item.blocks.concat(extra), rng) }
}

function taskQuiz(item: QuizItem): QuizTask {
  return { key: nextKey('quiz'), kind: 'quiz', stage: 'grammar', item }
}

function taskCloze(word: Word, topic: readonly Word[], all: readonly Word[], rng: () => number): ClozeTask | null {
  const gap = clozeGap(word)
  if (!gap) return null
  const options = shuffle([word, ...pickDistractors(word, topic, all, rng)], rng)
  if (options.length < 3) return null
  return { key: nextKey('cloze'), kind: 'cloze', stage: 'context', word, ...gap, options, correct: options.indexOf(word) }
}

function taskTranslate(word: Word, all: readonly Word[], rng: () => number): TranslateTask | null {
  const options = shuffle([word, ...pickBy(word, all, all, sentenceKeys, rng)], rng)
  if (options.length < 3) return null
  return { key: nextKey('translate'), kind: 'translate', stage: 'context', word, options, correct: options.indexOf(word) }
}

function taskListen(word: Word, topic: readonly Word[], all: readonly Word[], rng: () => number): ListenTask | null {
  const options = shuffle([word, ...pickDistractors(word, topic, all, rng)], rng)
  if (options.length < 3) return null
  return { key: nextKey('listen'), kind: 'listen', stage: 'context', word, options, correct: options.indexOf(word) }
}

function taskMatch(words: readonly Word[]): MatchTask {
  return { key: nextKey('match'), kind: 'match', stage: 'context', words: words.slice() }
}

/**
 * Задания «слова в контексте»: пропуски в предложениях, переводы предложений, аудирование и пары.
 * Каждое слово из выборки попадает только в одно задание.
 */
function contextTasks(
  picked: readonly Word[],
  all: readonly Word[],
  rng: () => number,
  opts: TaskOptions,
  // Откуда брать дистракторы для слова: по умолчанию сама выборка, как в остальных режимах.
  topicOf: (w: Word) => readonly Word[] = () => picked,
): Task[] {
  const tasks: Task[] = []
  const used = new Set<string>()
  const take = (pool: readonly Word[], limit: number): Word[] => pool.filter((w) => !used.has(w.id)).slice(0, limit)
  for (const w of take(picked.filter((w) => clozeGap(w)), 6)) {
    const task = taskCloze(w, topicOf(w), all, rng)
    if (!task) continue
    tasks.push(task)
    used.add(w.id)
  }
  for (const w of take(picked.filter(isSentenceOk), 4)) {
    const task = taskTranslate(w, all, rng)
    if (!task) continue
    tasks.push(task)
    used.add(w.id)
  }
  if (opts.listen) {
    for (const w of take(picked, 3)) {
      const task = taskListen(w, topicOf(w), all, rng)
      if (!task) continue
      tasks.push(task)
      used.add(w.id)
    }
  }
  const pairs = pickWords(take(picked, 8), 8, rng)
  for (let i = 0; i + 3 <= pairs.length; i += 4) tasks.push(taskMatch(pairs.slice(i, i + 4)))
  return tasks
}

/**
 * Урок: карточки всех слов, слова в контексте, предложения, морфемы, вопросы по грамматике
 * и проверка (выбор ответа и ввод).
 */
export function lessonTasks(
  course: Course,
  data: CategoryData,
  lessonIndex: number,
  rng: () => number = Math.random,
  opts: TaskOptions = {},
): Task[] {
  const size = course.lessonSize
  const lessonWords = data.words.slice(lessonIndex * size, (lessonIndex + 1) * size)
  const typable = uniquelyTranslated(data.words)
  const tasks: Task[] = lessonWords.map((w) => taskCard(w))
  tasks.push(...contextTasks(shuffle(lessonWords, rng), data.words, rng, opts))
  shuffle(lessonWords, rng)
    .filter(isSentenceOk)
    .slice(0, 8)
    .forEach((w) => tasks.push(taskSentence(w, rng)))
  shuffle(data.morph, rng)
    .slice(0, 6)
    .forEach((it) => tasks.push(taskMorph(it, rng)))
  shuffle(data.quiz, rng)
    .slice(0, 4)
    .forEach((it) => tasks.push(taskQuiz(it)))
  shuffle(lessonWords, rng)
    .slice(0, 6)
    .forEach((w) => {
      const task = taskChoice(w, 'toKk', data.words, data.words, rng)
      if (task) tasks.push(task)
    })
  shuffle(lessonWords, rng)
    .slice(0, 2)
    .forEach((w) => {
      const task = taskChoice(w, 'fromKk', data.words, data.words, rng)
      if (task) tasks.push(task)
    })
  shuffle(lessonWords.filter((w) => typable.has(w.id)), rng)
    .slice(0, 2)
    .forEach((w) => tasks.push(taskType(w)))
  return tasks
}

/** План занятия: этапы по порядку и число заданий в каждом; пустые этапы пропускаются. */
export function planOf(tasks: readonly Task[]): { stage: StageId; count: number }[] {
  return STAGES.map((stage) => ({ stage, count: tasks.filter((t) => t.stage === stage).length })).filter((s) => s.count > 0)
}

/**
 * Слабые слова пула: были ошибки и есть ответы. Порядок как в weakWords на «Прогрессе»:
 * больше ошибок → хуже точность → больше ответов → id; слов не больше WEAK_LIMIT.
 * Слова вне пула и без ошибок не попадают.
 */
function weakPoolWords(words: readonly Word[], state: AppState): Word[] {
  const weak: { word: Word; wrong: number; pct: number; answers: number }[] = []
  for (const w of words) {
    const stat = state.words[w.id]
    if (!stat || stat.w <= 0 || stat.n <= 0) continue
    const pct = Math.min(100, Math.max(0, Math.round((stat.c / stat.n) * 100)))
    weak.push({ word: w, wrong: stat.w, pct, answers: stat.n })
  }
  weak.sort(
    (a, b) =>
      b.wrong - a.wrong ||
      a.pct - b.pct ||
      b.answers - a.answers ||
      (a.word.id < b.word.id ? -1 : a.word.id > b.word.id ? 1 : 0),
  )
  return weak.slice(0, WEAK_LIMIT).map((item) => item.word)
}

/**
 * Второе задание по слабому слову, отличное от выбора ответа: ввод (если перевод уникален),
 * сборка предложения (если пример подходит) или задание в контексте. Тип выбирается случайно
 * из подходящих, чтобы тренировка не была однообразной.
 */
function weakExtra(
  word: Word,
  all: readonly Word[],
  typable: ReadonlySet<string>,
  topicOf: (w: Word) => readonly Word[],
  rng: () => number,
  opts: TaskOptions,
): Task | null {
  const kinds = shuffle(['type', 'sentence', 'context'] as const, rng)
  for (const kind of kinds) {
    if (kind === 'type' && typable.has(word.id)) return taskType(word)
    if (kind === 'sentence' && isSentenceOk(word)) return taskSentence(word, rng)
    if (kind === 'context') {
      const [task] = contextTasks([word], all, rng, opts, topicOf)
      if (task) return task
    }
  }
  return null
}

/**
 * Слова тренировки дня: сначала то, что пора повторить (dueIds), затем слабые слова (если они есть)
 * и несколько новых слов из ближайшего урока. Новому пользователю, которому нечего повторять,
 * достаются первые слова ближайшего урока (или начала пула, если список урока не передан).
 */
function quickWords(words: readonly Word[], state: AppState, rng: () => number, opts: TaskOptions): Word[] {
  const byId = new Map(words.map((w) => [w.id, w] as const))
  const now = opts.now ?? Date.now()
  const ids = words.map((w) => w.id)
  const picked: Word[] = []
  const used = new Set<string>()
  const add = (w: Word | undefined): boolean => {
    if (!w || used.has(w.id)) return false
    used.add(w.id)
    picked.push(w)
    return true
  }
  // dueIds отдаёт сначала просроченные по due, затем новые слова: вторые отбрасываем.
  let dueCount = 0
  for (const id of dueIds(state, ids, ids.length, now, rng)) {
    if (dueCount >= QUICK_DUE) break
    const stat = state.words[id]
    if (!stat || stat.n <= 0 || stat.due > now) continue
    if (add(byId.get(id))) dueCount += 1
  }
  // Слабое слово, которое уже пора повторять, второй раз не добавляем; слабых берём не больше QUICK_WEAK.
  let weakCount = 0
  for (const w of weakPoolWords(words, state)) {
    if (weakCount >= QUICK_WEAK) break
    if (add(w)) weakCount += 1
  }
  // Новые слова: из слов ближайшего урока, которые ещё не встречались в ответах. Если слов урока
  // нет в пуле (другая тема или уровень после отбора), новые слова берём из самого пула.
  const lessonSource = opts.nextLessonWords && opts.nextLessonWords.length > 0 ? opts.nextLessonWords : null
  const lessonWords = lessonSource && lessonSource.some((w) => byId.has(w.id)) ? lessonSource : words
  let added = 0
  for (const w of lessonWords) {
    if (added >= QUICK_NEW) break
    const stat = state.words[w.id]
    if (stat && stat.n > 0) continue
    if (add(byId.get(w.id))) added += 1
  }
  // Если источников мало (нечего повторять, нет слабых и новых) — добираем первые слова урока или пула,
  // чтобы тренировка осталась короткой, но не из двух-трёх заданий.
  for (const w of lessonWords) {
    if (picked.length >= QUICK_WORDS_MIN) break
    add(byId.get(w.id))
  }
  // Слов урока может не оказаться в пуле (другая тема): тогда берём первые слова пула.
  if (picked.length === 0) {
    for (const w of words) {
      if (picked.length >= QUICK_WORDS_MIN) break
      add(w)
    }
  }
  return picked
}

/**
 * Тренировка дня: короткий набор из 12–15 заданий по словам из quickWords. Карточки-знакомства,
 * затем выбор ответа на каждое слово, вторые задания по словам и добор заданиями в контексте,
 * пока набор не наберёт минимум. Пустой пул даёт пустой набор.
 */
function quickTasks(
  words: readonly Word[],
  state: AppState,
  rng: () => number,
  opts: TaskOptions,
  typable: ReadonlySet<string>,
): Task[] {
  const picked = quickWords(words, state, rng, opts)
  if (picked.length === 0) return []
  // Тренировка дня короткая и пока без аудирования: listen-задания добавит отдельная задача про звук.
  const quickOpts: TaskOptions = { ...opts, listen: false }
  const topicOf = (w: Word): Word[] => words.filter((x) => x.catId === w.catId)
  const tasks: Task[] = []
  const carded = new Set(picked.slice(0, QUICK_CARDS).map((w) => w.id))
  picked.slice(0, QUICK_CARDS).forEach((w) => tasks.push(taskCard(w)))
  for (const w of picked) {
    if (tasks.length >= QUICK_MAX_TASKS) break
    const dir = rng() < 0.5 ? 'toKk' : 'fromKk'
    const task =
      taskChoice(w, dir, topicOf(w), words, rng) ??
      taskChoice(w, dir === 'toKk' ? 'fromKk' : 'toKk', topicOf(w), words, rng)
    if (task) tasks.push(task)
  }
  for (const w of shuffle(picked, rng)) {
    if (tasks.length >= QUICK_MAX_TASKS) break
    if (carded.has(w.id)) continue
    const extra = weakExtra(w, words, typable, topicOf, rng, quickOpts)
    if (extra) tasks.push(extra)
  }
  if (tasks.length < QUICK_MIN_TASKS) {
    for (const task of shuffle(contextTasks(shuffle(picked, rng), words, rng, quickOpts, topicOf), rng)) {
      if (tasks.length >= QUICK_MAX_TASKS) break
      tasks.push(task)
    }
  }
  return shuffle(tasks, rng)
}

/**
 * Слова для тренировки выбранного уровня: сначала все слова уровня из профиля (у новичка — A1),
 * затем, если их меньше need, слова ближайшего нижнего уровня и так до A1. Слова более высоких
 * уровней не берутся никогда. Порядок слов внутри уровня сохраняется.
 */
export function wordsForLevel(words: readonly Word[], state: AppState, need: number): Word[] {
  const target = levelIndex(state.level ?? DEFAULT_LEVEL)
  if (target < 0) return []
  const byLevel = new Map<number, Word[]>()
  for (const word of words) {
    const level = CATEGORY_LEVELS[word.catId]
    if (!level) continue
    const index = levelIndex(level)
    if (index < 0 || index > target) continue
    const list = byLevel.get(index)
    if (list) list.push(word)
    else byLevel.set(index, [word])
  }
  const out: Word[] = []
  for (let index = target; index >= 0 && out.length < need; index--) {
    const list = byLevel.get(index)
    if (list) out.push(...list)
  }
  return out
}

/**
 * Пул для «Тренировки дня» и «Микса»: при выбранной теме (одна категория) и для пула
 * с неизвестными темами фильтр по уровню не применяется — слова остаются как есть.
 */
function byLevelPool(mode: PracticeMode, words: readonly Word[], state: AppState): readonly Word[] {
  if (mode !== 'quick' && mode !== 'mix') return words
  const categories = new Set(words.map((w) => w.catId))
  if (categories.size <= 1) return words
  for (const id of categories) if (!(id in CATEGORY_LEVELS)) return words
  return wordsForLevel(words, state, mode === 'quick' ? QUICK_WORDS_MIN : MIX_WORDS)
}

/**
 * Слова для сессии «Повторить» с главной: только слова с ответами и наступившим сроком
 * повторения, самые срочные первыми (как в dueIds), не больше REVIEW_MAX_TASKS.
 * N ≤ лимита — ровно N карточек, N > лимита — лимит самых срочных; новые слова не добираются.
 */
function dueReviewIds(words: readonly Word[], state: AppState, now: number): string[] {
  return words
    .filter((w) => {
      const s = state.words[w.id]
      return !!s && s.n > 0 && s.due <= now
    })
    .sort((a, b) => state.words[a.id].due - state.words[b.id].due)
    .slice(0, REVIEW_MAX_TASKS)
    .map((w) => w.id)
}

export function practiceTasks(
  mode: PracticeMode,
  pool: Pool,
  state: AppState,
  rng: () => number = Math.random,
  opts: TaskOptions = {},
): Task[] {
  // «Тренировка дня» и «Микс» собираются из слов выбранного уровня (у новичка — A1),
  // а если слов уровня не хватает — с ближайшего нижнего; выше выбранного уровня не берём.
  const words = byLevelPool(mode, pool.words, state)
  const typable = uniquelyTranslated(words)
  const pick = (n: number, filter?: (w: Word) => boolean): Word[] =>
    shuffle(filter ? words.filter(filter) : words, rng).slice(0, n)
  const sameTopic = (w: Word): Word[] => words.filter((x) => x.catId === w.catId)
  const makeChoice = (w: Word, dir: 'toKk' | 'fromKk'): ChoiceTask | null => taskChoice(w, dir, sameTopic(w), words, rng)

  if (mode === 'quick') return quickTasks(words, state, rng, opts, typable)
  if (mode === 'cards') {
    const byId = new Map(words.map((w) => [w.id, w] as const))
    // «Повторить» с главной: ровно слова к повторению, без добора новых.
    const ids = opts.due
      ? dueReviewIds(words, state, opts.now ?? Date.now())
      : dueIds(state, words.map((w) => w.id), 20, undefined, rng)
    return ids.flatMap((id) => {
      const w = byId.get(id)
      return w ? [taskCard(w)] : []
    })
  }
  if (mode === 'choice') {
    return pick(15).flatMap((w) => {
      const task = makeChoice(w, rng() < 0.5 ? 'toKk' : 'fromKk')
      return task ? [task] : []
    })
  }
  if (mode === 'type') return pick(10, (w) => typable.has(w.id)).map((w) => taskType(w))
  if (mode === 'sentence') return pick(10, isSentenceOk).map((w) => taskSentence(w, rng))
  if (mode === 'morph') return shuffle(pool.morph, rng).slice(0, 10).map((it) => taskMorph(it, rng))
  if (mode === 'quiz') return shuffle(pool.quiz, rng).slice(0, 10).map((it) => taskQuiz(it))
  if (mode === 'context') return contextTasks(pick(14), words, rng, opts)
  if (mode === 'weak') {
    // Тренировка по слабым словам: короткий набор, по 1–2 задания разного типа на слово.
    const weak = weakPoolWords(words, state)
    if (weak.length === 0) return []
    const topicOf = (w: Word): Word[] => words.filter((x) => x.catId === w.catId)
    const tasks: Task[] = []
    // Карточки — только для первых слабых слов, не больше WEAK_CARDS.
    const carded = new Set(weak.slice(0, WEAK_CARDS).map((w) => w.id))
    weak.slice(0, WEAK_CARDS).forEach((w) => tasks.push(taskCard(w)))
    // Выбор ответа: по одному заданию на каждое слабое слово.
    for (const w of weak) {
      const dir = rng() < 0.5 ? 'toKk' : 'fromKk'
      const task =
        taskChoice(w, dir, topicOf(w), words, rng) ??
        taskChoice(w, dir === 'toKk' ? 'fromKk' : 'toKk', topicOf(w), words, rng)
      if (task) tasks.push(task)
    }
    // Второе задание по слову; слова с карточкой уже имеют два задания и в добор не попадают.
    for (const w of shuffle(weak, rng)) {
      if (tasks.length >= WEAK_MAX_TASKS) break
      if (carded.has(w.id)) continue
      const extra = weakExtra(w, words, typable, topicOf, rng, opts)
      if (extra) tasks.push(extra)
    }
    return shuffle(tasks, rng)
  }

  // Микс: 4 карточки, 3 выбора, до 2 ввода, до 3 предложений, 3 морфемы, 2 вопроса, до 2 заданий в контексте.
  const picked = pick(12)
  const tasks: Task[] = []
  picked.slice(0, 4).forEach((w) => tasks.push(taskCard(w)))
  picked.slice(4, 7).forEach((w) => {
    const task = makeChoice(w, 'toKk')
    if (task) tasks.push(task)
  })
  picked.slice(7, 9).filter((w) => typable.has(w.id)).forEach((w) => tasks.push(taskType(w)))
  picked.slice(9, 12).filter(isSentenceOk).forEach((w) => tasks.push(taskSentence(w, rng)))
  shuffle(pool.morph, rng)
    .slice(0, 3)
    .forEach((it) => tasks.push(taskMorph(it, rng)))
  shuffle(pool.quiz, rng)
    .slice(0, 2)
    .forEach((it) => tasks.push(taskQuiz(it)))
  tasks.push(...shuffle(contextTasks(picked.slice(9, 12), words, rng, opts), rng).slice(0, 2))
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
