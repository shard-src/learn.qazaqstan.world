import { beforeAll, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDataClient } from './data'
import { createExplainer } from './explain.js'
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
