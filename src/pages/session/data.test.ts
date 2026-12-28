import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataKind } from '@/lib/data'
import type { Course, LevelId } from '@/lib/types'
import type { PracticeMode } from '@/lib/tasks'

// Клиент данных настоящий (createDataClient) с подменённым fetch: проверяется реальный
// набор URL, который уходит в сеть для каждого маршрута/режима/уровня, и отсутствие повторов.
const h = vi.hoisted(() => ({
  calls: [] as string[],
  respond: (path: string): unknown => {
    throw new Error('нет ответа для ' + path)
  },
  resetClient: () => {},
}))

vi.mock('@/app/data', async () => {
  const { createDataClient } = await import('@/lib/data')
  const base = 'data/'
  const fetchStub = async (input: RequestInfo | URL): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const path = raw.startsWith(base) ? raw.slice(base.length) : raw
    h.calls.push(path)
    const payload = h.respond(path)
    return { ok: true, status: 200, json: async () => payload } as unknown as Response
  }
  const make = () => createDataClient({ base, fetch: fetchStub as unknown as typeof fetch, timeoutMs: 0 })
  let client = make()
  h.resetClient = () => {
    h.calls.length = 0
    client = make()
  }
  return {
    dataClient: {
      course: (signal?: AbortSignal) => client.course(signal),
      explainDictionaries: (signal?: AbortSignal) => client.explainDictionaries(signal),
      category: (id: string, signal?: AbortSignal, kinds?: readonly DataKind[]) => client.category(id, signal, kinds),
      allCategories: (signal?: AbortSignal, kinds?: readonly DataKind[]) => client.allCategories(signal, kinds),
      categories: (ids: readonly string[], signal?: AbortSignal, kinds?: readonly DataKind[]) =>
        client.categories(ids, signal, kinds),
    },
  }
})

import { dataClient } from '@/app/data'
import { loadSessionData } from './data'
import { specFromRoute } from './spec'

const CATS = [
  { id: 'greetings', grammar: 'intro', level: 'a1' },
  { id: 'family', grammar: 'possessive', level: 'a1' },
  { id: 'city', grammar: 'locative', level: 'a2' },
  { id: 'culture', grammar: 'culture', level: 'b1' },
  { id: 'politics', grammar: 'politics', level: 'c1' },
] as const

const COURSE = {
  version: 1,
  lessonSize: 10,
  lessonsPerCategory: 4,
  categories: CATS.map((c) => ({ ...c, icon: 'book', kk: c.id, name: { ru: c.id, en: c.id } })),
  grammar: [],
} as unknown as Course

const ALL = CATS.map((c) => c.id)
const A1 = ['greetings', 'family']
const A1_B1 = ['greetings', 'family', 'city', 'culture']

const KINDS: Record<PracticeMode, readonly DataKind[]> = {
  quick: ['words'],
  cards: ['words'],
  choice: ['words'],
  type: ['words'],
  sentence: ['words'],
  context: ['words'],
  weak: ['words'],
  morph: ['morph'],
  quiz: ['quiz'],
  mix: ['words', 'morph', 'quiz'],
}
const PRACTICE_MODES: PracticeMode[] = ['quick', 'cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix', 'weak']

/** Ожидаемый набор файлов по независимо записанному правилу курса. */
function filesFor(catId: string, kinds: readonly DataKind[], topics: readonly string[]): string[] {
  const files = new Set(['endings.json', 'stems.json'])
  const cats = catId === 'all' ? CATS.filter((c) => topics.includes(c.id)) : CATS.filter((c) => c.id === catId)
  for (const cat of cats) {
    if (kinds.includes('words')) files.add('words/' + cat.id + '.json')
    if (kinds.includes('morph')) files.add('morph/' + cat.grammar + '.json')
    if (kinds.includes('quiz')) files.add('quiz/' + cat.grammar + '.json')
  }
  return [...files].sort()
}

interface Row {
  name: string
  kind: 'lesson' | 'practice'
  segments: string[]
  level: LevelId
  query?: string
  files: string[]
}

const rows: Row[] = [
  {
    name: 'урок greetings/1: слова, морфемы и квиз темы + словари',
    kind: 'lesson',
    segments: ['lesson', 'greetings', '1'],
    level: 'a1',
    files: filesFor('greetings', ['words', 'morph', 'quiz'], ALL),
  },
  {
    name: 'урок greetings/1 на уровне B1: тот же набор файлов',
    kind: 'lesson',
    segments: ['lesson', 'greetings', '1'],
    level: 'b1',
    files: filesFor('greetings', ['words', 'morph', 'quiz'], ALL),
  },
  ...PRACTICE_MODES.map<Row>((mode) => ({
    name: mode + ', тема greetings: ' + KINDS[mode].join('+'),
    kind: 'practice',
    segments: ['practice', mode, 'greetings'],
    level: 'a1',
    files: filesFor('greetings', KINDS[mode], ALL),
  })),
  ...PRACTICE_MODES.map<Row>((mode) => ({
    name: mode + ', все темы (A1): ' + KINDS[mode].join('+'),
    kind: 'practice',
    segments: ['practice', mode, 'all'],
    level: 'a1',
    files: filesFor('all', KINDS[mode], mode === 'quick' ? A1 : ALL),
  })),
  {
    name: 'quick, все темы, уровень B1: темы A1–B1',
    kind: 'practice',
    segments: ['practice', 'quick', 'all'],
    level: 'b1',
    files: filesFor('all', ['words'], A1_B1),
  },
  {
    name: 'quick, все темы, «все уровни» (C1): полная загрузка слов',
    kind: 'practice',
    segments: ['practice', 'quick', 'all'],
    level: 'c1',
    files: filesFor('all', ['words'], ALL),
  },
  {
    name: '«Повторить» с главной: карточки по всем темам (?due=1)',
    kind: 'practice',
    segments: ['practice', 'cards', 'all'],
    level: 'a1',
    query: 'due=1',
    files: filesFor('all', ['words'], ALL),
  },
  {
    name: '«Повторить» с главной: карточки по теме (?due=1)',
    kind: 'practice',
    segments: ['practice', 'cards', 'greetings'],
    level: 'a1',
    query: 'due=1',
    files: filesFor('greetings', ['words'], ALL),
  },
  {
    name: '«Повторить ошибки»: weak по всем темам — только слова',
    kind: 'practice',
    segments: ['practice', 'weak', 'all'],
    level: 'a1',
    files: filesFor('all', ['words'], ALL),
  },
]

function answerFor(path: string): unknown {
  if (path === 'course.json') return COURSE
  if (path === 'endings.json') return { groups: [] }
  if (path === 'stems.json') return {}
  if (path.startsWith('words/')) return { id: path.slice('words/'.length, -'.json'.length), words: [] }
  if (path.startsWith('morph/')) return { id: path.slice('morph/'.length, -'.json'.length), items: [] }
  if (path.startsWith('quiz/')) return { id: path.slice('quiz/'.length, -'.json'.length), items: [] }
  throw new Error('лишний запрос данных: ' + path)
}

beforeEach(() => {
  h.respond = answerFor
  h.resetClient()
})

describe('занятие: spec → набор запрашиваемых файлов данных', () => {
  it.each(rows)('$name', async (row) => {
    // course.json приложение уже загрузило до рендера страницы занятия.
    await dataClient.course()
    h.calls.length = 0
    const spec = specFromRoute(row.kind, row.segments, COURSE, row.query ?? '')
    expect(spec, 'spec маршрута').not.toBeNull()
    const data = await loadSessionData(COURSE, spec!, row.level, new AbortController().signal)
    expect(data.content).toBeDefined()
    expect(data).toHaveProperty('endings')
    expect(data).toHaveProperty('stems')
    expect([...h.calls].sort()).toEqual(row.files)
    // Ни одного повторного запроса: каждый URL ровно один раз.
    expect(new Set(h.calls).size, 'повторные запросы: ' + h.calls.join(', ')).toBe(h.calls.length)
  })
})
