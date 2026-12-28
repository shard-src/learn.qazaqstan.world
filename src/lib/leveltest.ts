// Сборка теста уровня: часть вопросов берётся из банка, часть создаётся по примерам слов уровня.
// Варианты и порядок вопросов перемешиваются при каждой попытке.

import { clozeGap, shuffle, type TypeTask } from './tasks'
import type { Lang, LevelTest, LevelTestItem, Word } from './types'

export type QuestionKind = 'grammar' | 'usage' | 'reading' | 'vocab'

/** Вопрос с выбором варианта. */
export interface ChoiceQuestion {
  key: string
  kind: QuestionKind
  /** Раздел грамматики, тема курса или 'text'. */
  topic: string
  q: Record<Lang, string>
  /** Казахские варианты или переводы на язык интерфейса. */
  options: { kk: string[] } | Record<Lang, string[]>
  correct: number
  why: Record<Lang, string>
  /** Слово, которое проверяет вопрос: осталось у словарных вопросов из старых черновиков. */
  wordId?: string
}

/** Пропуск в казахском предложении и его перевод. */
export interface TypedGap {
  /** Часть предложения до пропуска. */
  before: string
  /** Слово в том виде, в каком оно стоит в предложении, — верный ответ. */
  form: string
  /** Часть предложения после пропуска. */
  after: string
  /** Перевод предложения. */
  ru: string
  en: string
}

/** Словарный вопрос с вводом слова: казахское предложение с пропуском и его перевод. */
export interface TypedQuestion {
  key: string
  kind: QuestionKind
  topic: string
  q: Record<Lang, string>
  why: Record<Lang, string>
  /** Слово, которое проверяет вопрос. */
  wordId: string
  typed: TypedGap
}

export type TestQuestion = ChoiceQuestion | TypedQuestion

/** Вопрос с вводом слова: вариантов нет, ответ проверяется по пропуску. */
export function isTypedQuestion(q: TestQuestion): q is TypedQuestion {
  return 'typed' in q
}

/** Доля словарных вопросов в тесте: остальные берутся из банка. */
export const VOCAB_SHARE = 0.4

/** Варианты вопроса на языке интерфейса. */
export function questionOptions(q: ChoiceQuestion, lang: Lang): string[] {
  return 'kk' in q.options ? q.options.kk.slice() : q.options[lang].slice()
}

/** Перемешивает варианты и пересчитывает индекс верного. */
export function shuffleOptions<T extends ChoiceQuestion>(q: T, rng: () => number = Math.random): T {
  const source: readonly string[] = 'kk' in q.options ? q.options.kk : q.options.ru
  const order = shuffle(source.map((_, i) => i), rng)
  const permute = (list: readonly string[]): string[] => order.map((i) => list[i] ?? '')
  const options = 'kk' in q.options ? { kk: permute(q.options.kk) } : { ru: permute(q.options.ru), en: permute(q.options.en) }
  return { ...q, options, correct: order.indexOf(q.correct) } as T
}

/**
 * Нормализация текста варианта для дедупликации: регистр, ё → е, краевые и повторные пробелы.
 * Знаки препинания и дефис значимы: «:», «,», «—» и «үлкен-кіші» — разные варианты.
 */
export function normalizeOption(text: string): string {
  return text.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
}

/**
 * Убирает варианты, повторяющие друг друга после normalizeOption, и пересчитывает correct.
 * Верный вариант не удаляется: если он дублировал более ранний, убирается ранний дубль.
 * Параллельные ru/en-варианты удаляются одним индексом, поэтому переводы остаются согласованы.
 */
export function dedupeOptions<T extends ChoiceQuestion>(q: T): T {
  const isKk = 'kk' in q.options
  const kkList: readonly string[] = 'kk' in q.options ? q.options.kk : []
  const ruList: readonly string[] = 'kk' in q.options ? [] : (q.options as Record<Lang, string[]>).ru
  const enList: readonly string[] = 'kk' in q.options ? [] : (q.options as Record<Lang, string[]>).en
  const length = (isKk ? kkList : ruList).length
  const same = (i: number, j: number): boolean => {
    if (isKk) return normalizeOption(kkList[i] ?? '') === normalizeOption(kkList[j] ?? '')
    return (
      normalizeOption(ruList[i] ?? '') === normalizeOption(ruList[j] ?? '') ||
      normalizeOption(enList[i] ?? '') === normalizeOption(enList[j] ?? '')
    )
  }
  const kept: number[] = []
  for (let i = 0; i < length; i++) {
    const dup = kept.findIndex((j) => same(i, j))
    if (dup < 0) {
      kept.push(i)
    } else if (i === q.correct) {
      kept[dup] = i
    }
  }
  if (kept.length === length || kept.length < 2) return q
  const correct = kept.indexOf(q.correct)
  const pick = (list: readonly string[]): string[] => kept.map((i) => list[i] ?? '')
  const options = isKk ? { kk: pick(kkList) } : { ru: pick(ruList), en: pick(enList) }
  return { ...q, options, correct: correct >= 0 ? correct : q.correct } as T
}

function fromBank(item: LevelTestItem, key: string): ChoiceQuestion {
  const options = 'kk' in item.options ? { kk: item.options.kk.slice() } : { ru: item.options.ru.slice(), en: item.options.en.slice() }
  return dedupeOptions({ key, kind: item.kind, topic: item.topic, q: item.q, options, correct: item.correct, why: item.why })
}

/**
 * Словарный вопрос: казахское предложение с пропуском и его перевод — ученик вписывает
 * пропущенное слово. Угадать нельзя: вариантов нет, верный ответ — слово в том виде, в каком
 * оно стоит в предложении (форма слова, а не начальная форма). Если слова в примере нет,
 * вопрос не создаётся.
 */
function vocabQuestion(word: Word): TypedQuestion | null {
  const gap = clozeGap(word)
  if (!gap) return null
  return {
    key: word.id,
    kind: 'vocab',
    topic: word.catId,
    q: { ru: 'Впишите пропущенное слово', en: 'Fill in the missing word' },
    why: {
      ru: `${word.kk} — «${word.ru.w}»`,
      en: `${word.kk} — “${word.en.w}”`,
    },
    wordId: word.id,
    typed: { before: gap.before, form: gap.form, after: gap.after, ru: word.ru.ex, en: word.en.ex },
  }
}

/**
 * Задание ввода для разбора ответа (explainAnswer): эталон — слово в том виде, в каком оно
 * стоит в предложении. Переводы слова разбору не нужны, поэтому они пустые.
 */
export function typedTask(q: TypedQuestion): TypeTask {
  const { before, form, after, ru, en } = q.typed
  return {
    key: q.key,
    kind: 'type',
    stage: 'check',
    word: {
      id: q.wordId,
      catId: q.topic,
      kk: form,
      ex: [before, form, after].filter(Boolean).join(' '),
      ru: { w: '', ex: ru },
      en: { w: '', ex: en },
    },
  }
}

/**
 * Вопросы теста: до 40 % — словарные (по примерам слов уровня), остальные — из банка.
 * Сначала берутся вопросы, которых не было в прошлых попытках (seen).
 */
export function buildLevelTest(bank: LevelTest, words: readonly Word[], seen: readonly string[], rng: () => number = Math.random): TestQuestion[] {
  const seenSet = new Set(seen)

  const vocab: TypedQuestion[] = []
  const vocabNeed = Math.round(bank.size * VOCAB_SHARE)
  const freshWords = shuffle(words.filter((w) => !seenSet.has(w.id)), rng)
  const anyWords = freshWords.concat(shuffle(words.filter((w) => seenSet.has(w.id)), rng))
  for (const w of anyWords) {
    if (vocab.length >= vocabNeed) break
    const q = vocabQuestion(w)
    if (q) vocab.push(q)
  }

  const bankNeed = Math.max(0, bank.size - vocab.length)
  const grammarNeed = Math.round((bankNeed * 7) / 12)
  const usageNeed = Math.round((bankNeed * 3) / 12)
  const readingNeed = Math.max(0, bankNeed - grammarNeed - usageNeed)

  const taken = new Set<string>()
  const pick = (kind: 'grammar' | 'usage' | 'reading', need: number): LevelTestItem[] => {
    const rest = bank.items.filter((it) => it.kind === kind && !taken.has(it.id))
    const chosen = shuffle(rest.filter((it) => !seenSet.has(it.id)), rng)
      .concat(shuffle(rest.filter((it) => seenSet.has(it.id)), rng))
      .slice(0, need)
    chosen.forEach((it) => taken.add(it.id))
    return chosen
  }
  const picked = [...pick('grammar', grammarNeed), ...pick('usage', usageNeed), ...pick('reading', readingNeed)]
  if (picked.length < bankNeed) {
    picked.push(...shuffle(bank.items.filter((it) => !taken.has(it.id)), rng).slice(0, bankNeed - picked.length))
  }

  // key вопроса — его id в банке или id слова: по ним следующая попытка узнаёт показанные вопросы.
  const questions = shuffle([...picked.map((it) => fromBank(it, it.id)), ...vocab], rng)
  return questions.map((q) => (isTypedQuestion(q) ? q : dedupeOptions(shuffleOptions(q, rng))))
}

/** Процент верных ответов. */
export function testPercent(ok: number, total: number): number {
  return total > 0 ? Math.round((ok / total) * 100) : 0
}

export interface TopicScore {
  topic: string
  ok: number
  total: number
}

/** Счёт по темам: сначала темы с ошибками. */
export function scoreByTopic(questions: readonly TestQuestion[], answers: readonly boolean[]): TopicScore[] {
  const map = new Map<string, TopicScore>()
  questions.forEach((q, i) => {
    const item = map.get(q.topic) ?? { topic: q.topic, ok: 0, total: 0 }
    item.total += 1
    if (answers[i]) item.ok += 1
    map.set(q.topic, item)
  })
  return Array.from(map.values()).sort((a, b) => a.ok / a.total - b.ok / b.total || b.total - a.total)
}
