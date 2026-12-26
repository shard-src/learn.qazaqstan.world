import { beforeAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDataClient } from './data'
import { assemble, createExplainer } from './explain.js'
import { blankState } from './store'
import { checkSentence, practiceTasks, sentenceItem } from './tasks'
import type { SentenceTask } from './tasks'
import type { CategoryData, Course, Pool } from './types'

const DATA_ROOT = fileURLToPath(new URL('../../data/', import.meta.url))
const BASE = 'https://trainer.test/data/'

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

// Подставной fetch читает реальные файлы курса из data/.
const fetchStub: typeof fetch = async (input) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!url.startsWith(BASE)) return new Response('bad base', { status: 400 })
  const rel = decodeURIComponent(url.slice(BASE.length))
  try {
    const body = await readFile(path.join(DATA_ROOT, rel), 'utf8')
    return new Response(body, {
      status: 200,
      headers: { 'content-type': rel.endsWith('.json') ? 'application/json' : 'text/markdown' },
    })
  } catch {
    return new Response('not found', { status: 404 })
  }
}

let course: Course
let greetings: CategoryData
let allCategories: CategoryData[]
let explainer: ReturnType<typeof createExplainer>
let grammarIds: Set<string>

beforeAll(async () => {
  const client = createDataClient({ base: BASE, fetch: fetchStub })
  const [loadedCourse, dicts, first, cats] = await Promise.all([
    client.course(),
    client.explainDictionaries(),
    client.category('greetings'),
    client.allCategories(),
  ])
  course = loadedCourse
  greetings = first
  allCategories = cats
  grammarIds = new Set(course.grammar.map((g) => g.id))
  explainer = createExplainer({ endings: dicts.endings, stems: dicts.stems, grammar: course.grammar })
})

function sentenceTasks(pool: Pool, seed: number): SentenceTask[] {
  return practiceTasks('sentence', pool, blankState(), mulberry32(seed)).filter(
    (t): t is SentenceTask => t.kind === 'sentence',
  )
}

/** Меняет местами соседние разные блоки, чтобы перестановка точно изменила ответ. */
function swapDifferentNeighbours(blocks: string[]): string[] {
  let i = 0
  while (i + 1 < blocks.length && blocks[i] === blocks[i + 1]) i++
  expect(i + 1).toBeLessThan(blocks.length)
  const answer = blocks.slice()
  ;[answer[i], answer[i + 1]] = [answer[i + 1], answer[i]]
  return answer
}

describe('связка tasks + explain.js на реальных данных', () => {
  it('материалы загружены: курс, словарь окончаний, основы и грамматика', () => {
    expect(course.categories).toHaveLength(27)
    expect(grammarIds.size).toBeGreaterThanOrEqual(20)
    expect(greetings.words).toHaveLength(100)
    expect(allCategories).toHaveLength(27)
    expect(grammarIds.has('wordorder')).toBe(true)
  })

  it('правильный ответ предложения даёт ok: true без замечаний', () => {
    const pool: Pool = { words: greetings.words, morph: greetings.morph, quiz: greetings.quiz }
    const tasks = sentenceTasks(pool, 7)
    expect(tasks).toHaveLength(10)
    for (const task of tasks) {
      const item = sentenceItem(task)
      const answer = task.parts.map((p) => p.text)
      expect(checkSentence(task, answer)).toBe(true)
      for (const lang of ['ru', 'en'] as const) {
        const res = explainer.explain(item, answer, lang)
        expect(res.ok).toBe(true)
        expect(res.issues).toEqual([])
        expect(res.solution.length).toBeGreaterThan(0)
      }
    }
  })

  it('перестановка двух блоков даёт ok: false, непустые reason и существующие id грамматики', () => {
    const greetingsPool: Pool = { words: greetings.words, morph: greetings.morph, quiz: greetings.quiz }
    const allPool: Pool = {
      words: allCategories.flatMap((c) => c.words),
      morph: allCategories.flatMap((c) => c.morph),
      quiz: allCategories.flatMap((c) => c.quiz),
    }
    const tasks = [...sentenceTasks(greetingsPool, 7), ...sentenceTasks(allPool, 2026)]
    expect(tasks).toHaveLength(20)

    let orderIssuesRu = 0
    for (const task of tasks) {
      const item = sentenceItem(task)
      expect(item.blocks).toEqual(task.parts.map((p) => p.text))
      const answer = swapDifferentNeighbours(item.blocks)
      expect(checkSentence(task, answer)).toBe(false)
      for (const lang of ['ru', 'en'] as const) {
        const res = explainer.explain(item, answer, lang)
        expect(res.ok).toBe(false)
        expect(res.title.length).toBeGreaterThan(0)
        expect(res.issues.length).toBeGreaterThan(0)
        for (const issue of res.issues) {
          expect(typeof issue.reason).toBe('string')
          expect(issue.reason.length).toBeGreaterThan(0)
          expect(Array.isArray(issue.grammar)).toBe(true)
          for (const id of issue.grammar) expect(grammarIds.has(id)).toBe(true)
        }
        const order = res.issues.filter((issue) => issue.type === 'order')
        expect(order.length).toBeGreaterThan(0)
        expect(order.some((issue) => issue.grammar.includes('wordorder'))).toBe(true)
        if (lang === 'ru') orderIssuesRu += order.length
      }
    }
    expect(orderIssuesRu).toBeGreaterThanOrEqual(tasks.length)
  })
})

describe('assemble', () => {
  it('склеивает окончание с основой и озвончает п, к, қ перед гласной', () => {
    expect(assemble(['кітап', '-ым'])).toBe('кітабым')
    expect(assemble(['мектеп', '-і'])).toBe('мектебі')
    expect(assemble(['бақ', '-ы'])).toBe('бағы')
    expect(assemble(['Мен', 'кітап', '-ым', 'оқимын'])).toBe('Мен кітабым оқимын')
  })

  it('не озвончает перед согласной и у других согласных', () => {
    expect(assemble(['кітап', '-ты'])).toBe('кітапты')
    expect(assemble(['кітап', '-қа'])).toBe('кітапқа')
    expect(assemble(['бала', '-ға'])).toBe('балаға')
    expect(assemble(['сөз', '-ім'])).toBe('сөзім')
    expect(assemble(['-ым'])).toBe('-ым')
  })
})

describe('решение и разбор ошибок', () => {
  it('решение морфемы — фраза без дефиса, с одним знаком в конце', () => {
    const allMorph = allCategories.flatMap((c) => c.morph)
    expect(allMorph.length).toBeGreaterThan(200)
    for (const item of allMorph) {
      for (const lang of ['ru', 'en'] as const) {
        const res = explainer.explain(item, item.blocks, lang)
        expect(res.ok).toBe(true)
        expect(res.solution).not.toContain(' -')
        expect(res.solution).toMatch(/[.!?]$/)
        expect(res.solution).not.toMatch(/[.!?][.!?]/)
      }
    }
  })

  it('кітап + -ым → кітабым: решение собирается с озвончением', () => {
    const clothes = allCategories.find((c) => course.categories.find((cat) => cat.id === c.id)?.grammar === 'harmony')
    expect(clothes).toBeDefined()
    if (!clothes) return
    const item = clothes.morph[1]
    expect(item.blocks).toEqual(['Бұл', 'менің', 'жаңа', 'кітап', '-ым'])
    const res = explainer.explain(item, item.blocks, 'ru')
    expect(res.ok).toBe(true)
    expect(res.solution).toBe('Бұл менің жаңа кітабым.')
  })

  it('решение предложения — пример из словаря со знаками препинания', () => {
    const pool: Pool = { words: greetings.words, morph: greetings.morph, quiz: greetings.quiz }
    const tasks = sentenceTasks(pool, 7)
    expect(tasks).toHaveLength(10)
    for (const task of tasks) {
      const item = sentenceItem(task)
      for (const lang of ['ru', 'en'] as const) {
        const res = explainer.explain(item, item.blocks, lang)
        expect(res.ok).toBe(true)
        expect(res.solution).toBe(task.word.ex)
      }
    }
  })

  it('гармония гласных: причина называет последнюю гласную основы', () => {
    const item = { blocks: ['кітап', '-ты'], ru: { prompt: 'Книга.' }, en: { prompt: 'A book.' } }
    const res = explainer.explain(item, ['кітап', '-ті'], 'ru')
    expect(res.ok).toBe(false)
    expect(res.issues).toHaveLength(1)
    expect(res.issues[0].type).toBe('ending')
    expect(res.issues[0].rule).toBe('Гармония гласных')
    expect(res.issues[0].reason).toContain('Последняя гласная основы «кітап»')
    expect(res.issues[0].wrong).toBe('-ті')
    expect(res.issues[0].right).toBe('-ты')
    const en = explainer.explain(item, ['кітап', '-ті'], 'en')
    expect(en.issues[0].rule).toBe('Vowel harmony')
  })

  it('недостающий повторяющийся блок указывает на позицию последнего вхождения', () => {
    const item = {
      blocks: ['мен', 'алма', 'жеймін', 'мен'],
      ru: { prompt: 'Я ем яблоко.' },
      en: { prompt: 'I eat an apple.' },
    }
    const res = explainer.explain(item, ['мен', 'алма', 'жеймін'], 'ru')
    expect(res.ok).toBe(false)
    expect(res.issues).toHaveLength(1)
    expect(res.issues[0].type).toBe('missing')
    expect(res.issues[0].pos).toBe(3)
    expect(res.issues[0].right).toBe('мен')
  })

  it('окончание, оторванное от своей основы, и общий случай перестановки', () => {
    const item = {
      blocks: ['Сен', 'сабақ', '-қа', 'кел'],
      ru: { prompt: 'Ты идёшь на урок.' },
      en: { prompt: 'You are going to the lesson.' },
    }
    const lost = explainer.explain(item, ['Сен', 'сабақ', 'кел', '-қа'], 'ru')
    expect(lost.ok).toBe(false)
    expect(lost.issues).toHaveLength(1)
    expect(lost.issues[0].type).toBe('order')
    expect(lost.issues[0].wrong).toBeNull()
    expect(lost.issues[0].right).toBe('-қа')
    expect(lost.issues[0].reason).toContain('сразу после неё')
    expect(lost.issues[0].reason).toContain('сабақ')

    const general = explainer.explain(item, ['кел', 'Сен', 'сабақ', '-қа'], 'ru')
    expect(general.ok).toBe(false)
    expect(general.issues).toHaveLength(1)
    expect(general.issues[0].type).toBe('order')
    expect(general.issues[0].reason).toContain('Несколько блоков')
    expect(general.issues[0].reason).not.toContain('Окончание')
  })
})
