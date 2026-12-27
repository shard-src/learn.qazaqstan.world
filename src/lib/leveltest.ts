// Сборка теста уровня: часть вопросов берётся из банка, часть создаётся по словам уровня.
// Варианты и порядок вопросов перемешиваются при каждой попытке.

import { shuffle, wordKeys } from './tasks'
import type { Lang, LevelTest, LevelTestItem, Word } from './types'

export type QuestionKind = 'grammar' | 'usage' | 'reading' | 'vocab'

export interface TestQuestion {
  key: string
  kind: QuestionKind
  /** Раздел грамматики, тема курса или 'text'. */
  topic: string
  q: Record<Lang, string>
  /** Казахские варианты или переводы на язык интерфейса. */
  options: { kk: string[] } | Record<Lang, string[]>
  correct: number
  why: Record<Lang, string>
  /** Слово, которое проверяет вопрос (только у словарных вопросов). */
  wordId?: string
}

/** Доля словарных вопросов в тесте: остальные берутся из банка. */
export const VOCAB_SHARE = 0.4

/** Варианты вопроса на языке интерфейса. */
export function questionOptions(q: TestQuestion, lang: Lang): string[] {
  return 'kk' in q.options ? q.options.kk.slice() : q.options[lang].slice()
}

/** Перемешивает варианты и пересчитывает индекс верного. */
export function shuffleOptions<T extends TestQuestion>(q: T, rng: () => number = Math.random): T {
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
export function dedupeOptions<T extends TestQuestion>(q: T): T {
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

function fromBank(item: LevelTestItem, key: string): TestQuestion {
  const options = 'kk' in item.options ? { kk: item.options.kk.slice() } : { ru: item.options.ru.slice(), en: item.options.en.slice() }
  return dedupeOptions({ key, kind: item.kind, topic: item.topic, q: item.q, options, correct: item.correct, why: item.why })
}

/** Словарный вопрос: слово и три отвлекающих слова той же темы. */
function vocabQuestion(word: Word, peers: readonly Word[], toKk: boolean, key: string, rng: () => number): TestQuestion | null {
  // Отвлекающие не должны повторять друг друга или слово вопроса ни по-казахски, ни в переводе.
  const used = new Set(wordKeys(word))
  const distractors: Word[] = []
  for (const w of shuffle(peers, rng)) {
    if (distractors.length >= 3) break
    if (w.id === word.id) continue
    const keys = wordKeys(w)
    if (keys.some((k) => used.has(k))) continue
    keys.forEach((k) => used.add(k))
    distractors.push(w)
  }
  if (distractors.length < 3) return null
  const all = [word, ...distractors]
  const why = {
    ru: `${word.kk} — «${word.ru.w}». ${word.ru.ex}`,
    en: `${word.kk} — “${word.en.w}”. ${word.en.ex}`,
  }
  if (toKk) {
    return {
      key,
      kind: 'vocab',
      topic: word.catId,
      q: {
        ru: `Выберите казахское слово: «${word.ru.w}»`,
        en: `Choose the Kazakh word for “${word.en.w}”`,
      },
      options: { kk: all.map((w) => w.kk) },
      correct: 0,
      why,
      wordId: word.id,
    }
  }
  return {
    key,
    kind: 'vocab',
    topic: word.catId,
    q: {
      ru: `Что означает «${word.kk}»?`,
      en: `What does “${word.kk}” mean?`,
    },
    options: { ru: all.map((w) => w.ru.w), en: all.map((w) => w.en.w) },
    correct: 0,
    why,
    wordId: word.id,
  }
}

/**
 * Вопросы теста: до 40 % — словарные (по словам уровня), остальные — из банка.
 * Сначала берутся вопросы, которых не было в прошлых попытках (seen).
 */
export function buildLevelTest(bank: LevelTest, words: readonly Word[], seen: readonly string[], rng: () => number = Math.random): TestQuestion[] {
  const seenSet = new Set(seen)
  const byCat = new Map<string, Word[]>()
  for (const w of words) {
    const list = byCat.get(w.catId)
    if (list) list.push(w)
    else byCat.set(w.catId, [w])
  }

  const vocab: TestQuestion[] = []
  const vocabNeed = Math.round(bank.size * VOCAB_SHARE)
  const freshWords = shuffle(words.filter((w) => !seenSet.has(w.id)), rng)
  const anyWords = freshWords.concat(shuffle(words.filter((w) => seenSet.has(w.id)), rng))
  for (const w of anyWords) {
    if (vocab.length >= vocabNeed) break
    const q = vocabQuestion(w, byCat.get(w.catId) ?? [], vocab.length % 2 === 0, w.id, rng)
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
  return questions.map((q) => dedupeOptions(shuffleOptions(q, rng)))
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
