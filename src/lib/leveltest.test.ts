import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { VOCAB_SHARE, buildLevelTest, dedupeOptions, normalizeOption, questionOptions, scoreByTopic, shuffleOptions, testPercent } from './leveltest'
import { wordKeys } from './tasks'
import type { TestQuestion } from './leveltest'
import type { Lang, LevelTest, LevelTestItem, Word } from './types'

const DATA_ROOT = fileURLToPath(new URL('../../data/', import.meta.url))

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

function bankId(i: number): string {
  return 'a1-' + String(i).padStart(3, '0')
}

function bankItem(i: number, kind: LevelTestItem['kind']): LevelTestItem {
  const n = String(i).padStart(3, '0')
  return {
    id: bankId(i),
    kind,
    topic: kind === 'grammar' ? 'plural' : 'text',
    q: { ru: 'Вопрос ' + n, en: 'Question ' + n },
    options: { kk: ['верно' + n, 'ложно' + n, 'иначе' + n, 'прочее' + n] },
    correct: i % 4,
    why: { ru: 'Потому что ' + n, en: 'Because ' + n },
  }
}

/** Банк: 60 грамматических, 30 речевых и 30 текстовых вопросов. */
function bank(): LevelTest {
  const items: LevelTestItem[] = []
  for (let i = 1; i <= 60; i++) items.push(bankItem(i, 'grammar'))
  for (let i = 61; i <= 90; i++) items.push(bankItem(i, 'usage'))
  for (let i = 91; i <= 120; i++) items.push(bankItem(i, 'reading'))
  return { id: 'a1', size: 20, pass: 70, items }
}

function word(catId: string, i: number): Word {
  const n = String(i)
  return {
    id: catId + ':сөз' + n,
    catId,
    kk: 'Сөз' + n,
    ex: 'Бұл сөз' + n + ' мысал.',
    ru: { w: 'слово' + n, ex: 'Это пример ' + n + '.' },
    en: { w: 'word' + n, ex: 'This is example ' + n + '.' },
  }
}

const words: Word[] = [
  ...Array.from({ length: 30 }, (_, i) => word('a', i)),
  ...Array.from({ length: 30 }, (_, i) => word('b', i)),
]

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i)
}

const base: TestQuestion = {
  key: 'x',
  kind: 'grammar',
  topic: 'plural',
  q: { ru: 'Вопрос', en: 'Question' },
  options: { kk: ['бір', 'екі', 'үш', 'төрт'] },
  correct: 0,
  why: { ru: 'Потому', en: 'Because' },
}

describe('buildLevelTest', () => {
  it('даёт size вопросов: до 40 % словарных, остальные из банка, без повторов', () => {
    const test = bank()
    const qs = buildLevelTest(test, words, [], mulberry32(1))
    expect(qs).toHaveLength(test.size)
    const vocab = qs.filter((q) => q.kind === 'vocab')
    const fromBank = qs.filter((q) => q.kind !== 'vocab')
    expect(vocab).toHaveLength(Math.round(test.size * VOCAB_SHARE))
    expect(fromBank).toHaveLength(test.size - vocab.length)
    expect(new Set(qs.map((q) => q.key)).size).toBe(qs.length)
    for (const q of qs) {
      const options = questionOptions(q, 'ru')
      expect(options).toHaveLength(4)
      expect(new Set(options).size).toBe(4)
      expect(q.correct).toBeGreaterThanOrEqual(0)
      expect(q.correct).toBeLessThan(4)
    }
    // из банка берутся вопросы всех трёх видов, верный вариант сохраняется после перестановки
    expect(new Set(fromBank.map((q) => q.kind))).toEqual(new Set(['grammar', 'usage', 'reading']))
    for (const q of fromBank) {
      const item = test.items.find((it) => it.id === q.key)
      expect(item).toBeDefined()
      if (!item || !('kk' in item.options)) continue
      expect(questionOptions(q, 'ru')[q.correct]).toBe(item.options.kk[item.correct])
    }
  })

  it('словарные вопросы: слово и три отвлекающих слова той же темы с другими переводами', () => {
    const qs = buildLevelTest(bank(), words, [], mulberry32(2)).filter((q) => q.kind === 'vocab')
    expect(qs).toHaveLength(8)
    for (const q of qs) {
      const w = words.find((x) => x.id === q.wordId)
      expect(w).toBeDefined()
      if (!w) continue
      expect(q.key).toBe(w.id)
      expect(q.topic).toBe(w.catId)
      const toKk = 'kk' in q.options
      const options = questionOptions(q, 'ru')
      expect(options[q.correct]).toBe(toKk ? w.kk : w.ru.w)
      const peers = words.filter((x) => x.catId === w.catId)
      for (let i = 0; i < options.length; i++) {
        if (i === q.correct) continue
        expect(peers.some((p) => (toKk ? p.kk : p.ru.w) === options[i])).toBe(true)
      }
    }
  })

  it('не повторяет вопросы прошлых попыток, пока хватает новых', () => {
    const test = bank()
    const seenBank = [...range(1, 30), ...range(61, 75), ...range(91, 105)].map(bankId)
    const seenWords = words.slice(0, 50).map((w) => w.id)
    const qs = buildLevelTest(test, words, [...seenBank, ...seenWords], mulberry32(3))
    expect(qs).toHaveLength(20)
    const fromBank = qs.filter((q) => q.kind !== 'vocab')
    expect(fromBank).toHaveLength(12)
    for (const q of fromBank) expect(seenBank).not.toContain(q.key)
    const vocab = qs.filter((q) => q.kind === 'vocab')
    expect(vocab).toHaveLength(8)
    for (const q of vocab) expect(seenWords).not.toContain(q.key)
  })

  it('если новых не хватает, берёт и показанные ранее вопросы', () => {
    const test = bank()
    const seen = test.items.map((it) => it.id).concat(words.map((w) => w.id))
    const qs = buildLevelTest(test, words, seen, mulberry32(4))
    expect(qs).toHaveLength(20)
    expect(new Set(qs.map((q) => q.key)).size).toBe(20)
  })

  it('детерминирован при одном зерне и различается при разных', () => {
    const test = bank()
    const a = buildLevelTest(test, words, [], mulberry32(5))
    const b = buildLevelTest(test, words, [], mulberry32(5))
    const c = buildLevelTest(test, words, [], mulberry32(6))
    const order = (list: TestQuestion[]): string[] => list.map((q) => q.key + ':' + q.correct)
    expect(order(a)).toEqual(order(b))
    expect(order(a)).not.toEqual(order(c))
    // исходные данные не меняются
    expect(test.items[0].correct).toBe(1)
    expect(words[0].ru.w).toBe('слово0')
  })

  it('отвлекающие словарного вопроса уникальны по казахскому слову и обоим переводам', () => {
    const w = (kk: string, ru: string, en: string): Word => ({
      id: 'a:' + kk + ':' + ru,
      catId: 'a',
      kk,
      ex: 'Бұл ' + kk + '.',
      ru: { w: ru, ex: 'Это ' + ru + '.' },
      en: { w: en, ex: 'This is ' + en + '.' },
    })
    const tricky: Word[] = [
      w('Ай', 'луна', 'moon'),
      w('Ай', 'месяц', 'month'), // омоним
      w('Бір', 'один', 'one'),
      w('Екі', 'два', 'one'), // тот же английский перевод
      w('Үш', 'три', 'three'),
      w('Төрт', 'четыре', 'four'),
      w('Бес', 'пять', 'five'),
      w('Алты', 'шесть', 'six'),
    ]
    const small: LevelTest = { ...bank(), size: 4 }
    let checked = 0
    for (let seed = 1; seed <= 40; seed++) {
      const qs = buildLevelTest(small, tricky, [], mulberry32(seed)).filter((q) => q.kind === 'vocab')
      expect(qs).toHaveLength(2)
      for (const q of qs) {
        const toKk = 'kk' in q.options
        const options = questionOptions(q, 'ru')
        expect(options).toHaveLength(4)
        expect(new Set(options).size).toBe(4)
        const keys = new Set<string>()
        for (const text of options) {
          const picked = tricky.find((x) => (toKk ? x.kk : x.ru.w) === text)
          expect(picked).toBeDefined()
          if (!picked) continue
          for (const key of wordKeys(picked)) {
            expect(keys.has(key)).toBe(false)
            keys.add(key)
          }
        }
        checked += 1
      }
    }
    expect(checked).toBe(80)
  })
})

describe('shuffleOptions', () => {
  it('переставляет варианты и пересчитывает верный индекс', () => {
    const ruOptions = ['А', 'Б', 'В', 'Г']
    const enOptions = ['A', 'B', 'C', 'D']
    const q: TestQuestion = { ...base, options: { ru: ruOptions, en: enOptions }, correct: 2 }
    const positions = new Set<number>()
    for (let seed = 1; seed <= 40; seed++) {
      const next = shuffleOptions(q, mulberry32(seed))
      const ru = questionOptions(next, 'ru')
      const en = questionOptions(next, 'en')
      expect(ru[next.correct]).toBe('В')
      expect(en[next.correct]).toBe('C')
      expect([...ru].sort()).toEqual([...ruOptions].sort())
      expect([...en].sort()).toEqual([...enOptions].sort())
      // порядок переводов совпадает
      expect(ru.indexOf('А')).toBe(en.indexOf('A'))
      expect(ru.indexOf('Б')).toBe(en.indexOf('B'))
      positions.add(next.correct)
    }
    expect(positions.size).toBeGreaterThan(1)
    // исходный вопрос не изменён
    expect(ruOptions).toEqual(['А', 'Б', 'В', 'Г'])
    expect(q.correct).toBe(2)
  })

  it('работает с казахскими вариантами', () => {
    const next = shuffleOptions(base, mulberry32(9))
    const options = questionOptions(next, 'ru')
    expect(options[next.correct]).toBe('бір')
    expect([...options].sort()).toEqual(['бір', 'екі', 'төрт', 'үш'].sort())
  })
})

describe('questionOptions', () => {
  it('отдаёт казахские варианты или перевод на язык интерфейса', () => {
    expect(questionOptions(base, 'en')).toEqual(['бір', 'екі', 'үш', 'төрт'])
    const trOptions: Record<Lang, string[]> = { ru: ['А', 'Б'], en: ['A', 'B'] }
    const tr: TestQuestion = { ...base, options: trOptions }
    expect(questionOptions(tr, 'ru')).toEqual(['А', 'Б'])
    expect(questionOptions(tr, 'en')).toEqual(['A', 'B'])
    // возвращается копия, а не исходный массив
    questionOptions(tr, 'ru').push('В')
    expect(trOptions.ru).toEqual(['А', 'Б'])
  })
})

describe('normalizeOption и dedupeOptions', () => {
  it('normalizeOption: регистр, ё → е, пробелы; пунктуация и дефис значимы', () => {
    expect(normalizeOption('  Қала  ')).toBe('қала')
    expect(normalizeOption('үлкен   кіші')).toBe('үлкен кіші')
    expect(normalizeOption('Ёлка')).toBe('елка')
    expect(normalizeOption('үлкен-кіші')).not.toBe(normalizeOption('үлкен кіші'))
    expect(normalizeOption('БҰҰ.')).not.toBe(normalizeOption('БҰҰ'))
  })

  it('dedupeOptions: убирает дубли kk и пересчитывает correct', () => {
    const q: TestQuestion = { ...base, options: { kk: ['бір', 'Бір ', 'екі', 'үш'] }, correct: 2 }
    const next = dedupeOptions(q)
    expect(questionOptions(next, 'ru')).toEqual(['бір', 'екі', 'үш'])
    expect(next.correct).toBe(1)
    expect(questionOptions(next, 'ru')[next.correct]).toBe('екі')
    // исходный вопрос не изменён
    expect(q.options).toEqual({ kk: ['бір', 'Бір ', 'екі', 'үш'] })
  })

  it('dedupeOptions: верный вариант не удаляется', () => {
    const q: TestQuestion = { ...base, options: { kk: ['бір', 'Бір', 'екі', 'үш'] }, correct: 1 }
    const next = dedupeOptions(q)
    expect(questionOptions(next, 'ru')).toEqual(['Бір', 'екі', 'үш'])
    expect(next.correct).toBe(0)
    expect(questionOptions(next, 'ru')[next.correct]).toBe('Бір')
  })

  it('dedupeOptions: ru и en чистятся одним индексом', () => {
    const q: TestQuestion = { ...base, options: { ru: ['А', 'а', 'Б', 'В'], en: ['A', 'a', 'B', 'C'] }, correct: 2 }
    const next = dedupeOptions(q)
    expect(questionOptions(next, 'ru')).toEqual(['А', 'Б', 'В'])
    expect(questionOptions(next, 'en')).toEqual(['A', 'B', 'C'])
    expect(next.correct).toBe(1)
    // дубль только в en тоже удаляется вместе с парным ru-вариантом, переводы остаются согласованы
    const enDup: TestQuestion = { ...base, options: { ru: ['А', 'Б', 'В', 'Г'], en: ['A', 'a', 'B', 'C'] }, correct: 2 }
    const fixed = dedupeOptions(enDup)
    expect(questionOptions(fixed, 'ru')).toEqual(['А', 'В', 'Г'])
    expect(questionOptions(fixed, 'en')).toEqual(['A', 'B', 'C'])
    expect(fixed.correct).toBe(1)
    expect(questionOptions(fixed, 'ru')[fixed.correct]).toBe('В')
    expect(questionOptions(fixed, 'en')[fixed.correct]).toBe('B')
  })

  it('dedupeOptions: без дублей возвращает тот же вопрос', () => {
    const q: TestQuestion = { ...base, options: { kk: ['бір', 'екі', 'үш', 'төрт'] } }
    expect(dedupeOptions(q)).toBe(q)
  })

  it('buildLevelTest: вопрос банка с дублями приходит без повторов, верный текст сохранён', () => {
    const dupEarly: LevelTestItem = {
      ...bankItem(1, 'grammar'),
      options: { kk: ['верно', 'Верно ', 'ложно', 'иначе'] },
      correct: 0,
    }
    const first = buildLevelTest({ id: 'a1', size: 1, pass: 70, items: [dupEarly] }, [], [], mulberry32(1))
    expect(first).toHaveLength(1)
    const opts = questionOptions(first[0], 'ru')
    expect(opts).toHaveLength(3)
    expect(new Set(opts.map(normalizeOption)).size).toBe(3)
    expect(opts[first[0].correct]).toBe('верно')

    const dupCorrect: LevelTestItem = {
      ...bankItem(2, 'grammar'),
      options: { kk: ['верно', 'Верно', 'ложно', 'иначе'] },
      correct: 1,
    }
    const second = buildLevelTest({ id: 'a1', size: 1, pass: 70, items: [dupCorrect] }, [], [], mulberry32(2))
    expect(second).toHaveLength(1)
    const opts2 = questionOptions(second[0], 'ru')
    expect(opts2).toHaveLength(3)
    expect(opts2[second[0].correct]).toBe('Верно')
  })

  it('реальный банк: 224 вопроса, варианты без дублей, минимум 3, верный индекс указывает на верный текст', async () => {
    const ids = ['a1', 'a2', 'b1', 'b2', 'c1']
    let total = 0
    for (const id of ids) {
      const test = JSON.parse(await readFile(path.join(DATA_ROOT, 'leveltest', id + '.json'), 'utf8')) as LevelTest
      const qs = buildLevelTest({ ...test, size: test.items.length }, [], [], mulberry32(1))
      expect(qs).toHaveLength(test.items.length)
      for (const q of qs) {
        total += 1
        const item = test.items.find((it) => it.id === q.key)
        expect(item).toBeDefined()
        if (!item) continue
        const langs: Lang[] = 'kk' in item.options ? ['ru'] : ['ru', 'en']
        for (const lang of langs) {
          const options = questionOptions(q, lang)
          expect(options.length).toBeGreaterThanOrEqual(3)
          expect(new Set(options.map(normalizeOption)).size).toBe(options.length)
          const original = 'kk' in item.options ? item.options.kk : item.options[lang]
          expect(options[q.correct]).toBe(original[item.correct])
        }
        expect(q.correct).toBeGreaterThanOrEqual(0)
        expect(q.correct).toBeLessThan(questionOptions(q, 'ru').length)
      }
    }
    expect(total).toBe(224)
  })
})

describe('testPercent и scoreByTopic', () => {
  it('считает процент и округляет', () => {
    expect(testPercent(0, 0)).toBe(0)
    expect(testPercent(0, 20)).toBe(0)
    expect(testPercent(20, 20)).toBe(100)
    expect(testPercent(14, 20)).toBe(70)
    expect(testPercent(1, 3)).toBe(33)
    expect(testPercent(2, 3)).toBe(67)
  })

  it('группирует ответы по темам и ставит темы с ошибками первыми', () => {
    const mk = (topic: string): TestQuestion => ({ ...base, topic })
    const qs = [mk('plural'), mk('plural'), mk('text'), mk('locative')]
    expect(scoreByTopic(qs, [true, false, true, false])).toEqual([
      { topic: 'locative', ok: 0, total: 1 },
      { topic: 'plural', ok: 1, total: 2 },
      { topic: 'text', ok: 1, total: 1 },
    ])
    expect(scoreByTopic([], [])).toEqual([])
  })
})
