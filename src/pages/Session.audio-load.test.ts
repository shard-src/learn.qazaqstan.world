import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blankState } from '@/lib/store'
import type { Endings, LevelId, Stems } from '@/lib/types'
import type { AppState, CategoryData, Course } from '@/lib/types'

/*
 * Загрузчик занятия проверяется поведенчески: SessionPage рендерится в строку (SSR),
 * useAsync подменяется и отдаёт свой колбэк-загрузчик, dataClient и модуль озвучки — моки.
 * Проверяется, что загрузчик делает: какие запросы и с какими аргументами шлёт,
 * параллельно ли стартуют данные и манифест, что возвращает и как переживает зависший манифест.
 * Привязки к списку импортов, именам локальных переменных и форматированию нет.
 */

const mocks = vi.hoisted(() => ({
  dataClient: {
    explainDictionaries: vi.fn(),
    category: vi.fn(),
    allCategories: vi.fn(),
    categories: vi.fn(),
  },
  waitForAudioManifest: vi.fn(),
  loadAudioManifest: vi.fn(),
  state: {
    segments: [] as string[],
    course: null as unknown as Course,
    appState: null as unknown as AppState,
    loads: [] as Array<(signal: AbortSignal) => Promise<unknown>>,
  },
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.state.course,
  dataClient: mocks.dataClient,
  useAsync: (load: (signal: AbortSignal) => Promise<unknown>) => {
    mocks.state.loads.push(load)
    return { data: null, loading: true, error: false, retry: () => {} }
  },
}))

vi.mock('@/app/store', () => ({
  useStore: () => ({ state: mocks.state.appState, update: () => {} }),
}))

vi.mock('@/app/i18n', () => ({
  useI18n: () => ({ lang: 'ru', t: (key: string) => key, plural: () => '' }),
}))

vi.mock('@/app/router', () => ({
  useRoute: () => ({ path: '/' + mocks.state.segments.join('/'), segments: mocks.state.segments }),
  navigate: vi.fn(),
  Link: ({ children }: { children?: unknown }) => children ?? null,
}))

vi.mock('@/lib/audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/audio')>()
  return {
    ...actual,
    waitForAudioManifest: (...args: unknown[]) => mocks.waitForAudioManifest(...args),
    loadAudioManifest: (...args: unknown[]) => mocks.loadAudioManifest(...args),
    useAudioManifest: () => ({ manifest: null, settled: true }),
    hasAudioClips: () => false,
  }
})

import { AUDIO_MANIFEST_WAIT_MS } from '@/lib/audio'
import { SessionPage } from './Session'

const DICTS = { endings: { groups: [] } as unknown as Endings, stems: {} as unknown as Stems }
const CATEGORY = { words: [], morph: [], quiz: [] } as unknown as CategoryData
const CATEGORIES = [CATEGORY] as unknown as CategoryData[]
const ALL_CATEGORIES = [{ words: [], morph: [], quiz: [] }] as unknown as CategoryData[]

/** Курс: две темы A1 и две темы A2 — «Тренировка дня» на уровне A1 отбирает только первые две. */
const COURSE_CATEGORY_IDS = ['greetings', 'family', 'city', 'work']

function courseFixture(): Course {
  return {
    version: 1,
    lessonSize: 10,
    lessonsPerCategory: 4,
    categories: COURSE_CATEGORY_IDS.map((id) => ({
      id,
      icon: 'book',
      grammar: id,
      kk: id,
      name: { ru: id, en: id },
      level: 'a1',
    })),
    grammar: [],
  } as unknown as Course
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
}

function resetMocks() {
  mocks.dataClient.explainDictionaries.mockReset().mockResolvedValue(DICTS)
  mocks.dataClient.category.mockReset().mockResolvedValue(CATEGORY)
  mocks.dataClient.categories.mockReset().mockResolvedValue(CATEGORIES)
  mocks.dataClient.allCategories.mockReset().mockResolvedValue(ALL_CATEGORIES)
  mocks.waitForAudioManifest.mockReset().mockResolvedValue(null)
  // Безграничное ожидание манифеста при зависшей сети не резолвится никогда.
  mocks.loadAudioManifest.mockReset().mockImplementation(() => new Promise(() => {}))
}

beforeEach(() => {
  vi.stubGlobal('window', { location: { hash: '' } })
  mocks.state.course = courseFixture()
  mocks.state.segments = []
  mocks.state.loads = []
  resetMocks()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/**
 * Рендерит SessionPage в строку и возвращает колбэк-загрузчик, который она передала в useAsync.
 * Первым useAsync вызывает сам SessionPage; дочерние компоненты (например, GrammarSheet)
 * вызывают его позже — их загрузчики не берём.
 */
function captureLoader(kind: 'lesson' | 'practice', segments: string[], level: LevelId = 'a1') {
  mocks.state.segments = segments
  mocks.state.appState = blankState({ level })
  mocks.state.loads = []
  renderToStaticMarkup(h(SessionPage, { kind }))
  const load = mocks.state.loads[0]
  expect(load, 'SessionPage не передал загрузчик в useAsync').toBeDefined()
  return load as (signal: AbortSignal) => Promise<unknown>
}

describe('загрузчик занятия: запросы данных по spec', () => {
  it('одна тема: category(catId, signal, kinds), результат — словари и content', async () => {
    const load = captureLoader('practice', ['practice', 'cards', 'greetings'])
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledWith(signal)
    expect(mocks.dataClient.category).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.category).toHaveBeenCalledWith('greetings', signal, ['words'])
    expect(mocks.dataClient.categories).not.toHaveBeenCalled()
    expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()

    expect(result).toEqual({ ...DICTS, content: CATEGORY })
    expect(result.content).toBe(CATEGORY)
    expect(result.endings).toBe(DICTS.endings)
    expect(result.stems).toBe(DICTS.stems)
    expect(Object.keys(result).sort()).toEqual(['content', 'endings', 'stems'])
  })

  it('все темы с отбором по уровню (quick на all): categories(topicIds, signal, kinds)', async () => {
    const load = captureLoader('practice', ['practice', 'quick', 'all'], 'a1')
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledWith(signal)
    expect(mocks.dataClient.categories).toHaveBeenCalledTimes(1)
    // Явный список тем уровня A1, а не вызов dataTopicIdsFor: правило отбора проверяется по смыслу.
    expect(mocks.dataClient.categories).toHaveBeenCalledWith(['greetings', 'family'], signal, ['words'])
    expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(result.content).toBe(CATEGORIES)
  })

  it('quick на all, когда уровень покрывает все темы: allCategories(signal, kinds)', async () => {
    const load = captureLoader('practice', ['practice', 'quick', 'all'], 'c1')
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>

    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledWith(signal, ['words'])
    expect(mocks.dataClient.categories).not.toHaveBeenCalled()
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(result.content).toBe(ALL_CATEGORIES)
  })

  it.each([
    ['cards, одна тема', 'practice', ['practice', 'cards', 'greetings'], ['words'], 'category'],
    ['cards, все темы', 'practice', ['practice', 'cards', 'all'], ['words'], 'allCategories'],
    ['quick, одна тема', 'practice', ['practice', 'quick', 'greetings'], ['words'], 'category'],
    ['choice, одна тема', 'practice', ['practice', 'choice', 'greetings'], ['words'], 'category'],
    ['type, одна тема', 'practice', ['practice', 'type', 'greetings'], ['words'], 'category'],
    ['sentence, одна тема', 'practice', ['practice', 'sentence', 'greetings'], ['words'], 'category'],
    ['context, одна тема', 'practice', ['practice', 'context', 'greetings'], ['words'], 'category'],
    ['weak, одна тема', 'practice', ['practice', 'weak', 'greetings'], ['words'], 'category'],
    ['morph, одна тема', 'practice', ['practice', 'morph', 'greetings'], ['morph'], 'category'],
    ['morph, все темы', 'practice', ['practice', 'morph', 'all'], ['morph'], 'allCategories'],
    ['quiz, одна тема', 'practice', ['practice', 'quiz', 'greetings'], ['quiz'], 'category'],
    ['quiz, все темы', 'practice', ['practice', 'quiz', 'all'], ['quiz'], 'allCategories'],
    ['mix, одна тема', 'practice', ['practice', 'mix', 'greetings'], ['words', 'morph', 'quiz'], 'category'],
    ['урок', 'lesson', ['lesson', 'greetings', '1'], ['words', 'morph', 'quiz'], 'category'],
  ] as const)('виды данных по режиму: %s', async (_name, kind, segments, kinds, method) => {
    const load = captureLoader(kind, [...segments], 'a1')
    const signal = new AbortController().signal
    const result = (await load(signal)) as Record<string, unknown>
    const expectedKinds = [...kinds]

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledWith(signal)
    if (method === 'category') {
      expect(mocks.dataClient.category).toHaveBeenCalledTimes(1)
      expect(mocks.dataClient.category).toHaveBeenCalledWith('greetings', signal, expectedKinds)
      expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()
      expect(mocks.dataClient.categories).not.toHaveBeenCalled()
      expect(result.content).toBe(CATEGORY)
    } else {
      expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
      expect(mocks.dataClient.allCategories).toHaveBeenCalledWith(signal, expectedKinds)
      expect(mocks.dataClient.category).not.toHaveBeenCalled()
      expect(mocks.dataClient.categories).not.toHaveBeenCalled()
      expect(result.content).toBe(ALL_CATEGORIES)
    }
    expect(result).toEqual({ ...DICTS, content: result.content })
  })
})

describe('загрузчик занятия: границы, параллельность и ограниченное ожидание манифеста', () => {
  it('spec === null: возвращает null и не делает запросов', async () => {
    const load = captureLoader('practice', ['practice', 'unknown-mode', 'greetings'])
    const result = await load(new AbortController().signal)

    expect(result).toBeNull()
    expect(mocks.dataClient.explainDictionaries).not.toHaveBeenCalled()
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(mocks.dataClient.categories).not.toHaveBeenCalled()
    expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()
    expect(mocks.waitForAudioManifest).not.toHaveBeenCalled()
    expect(mocks.loadAudioManifest).not.toHaveBeenCalled()
  })

  it('данные и манифест стартуют параллельно: при висящих словарях манифест уже запрошен', async () => {
    const dicts = deferred<typeof DICTS>()
    const manifest = deferred<unknown>()
    mocks.dataClient.explainDictionaries.mockReturnValue(dicts.promise)
    mocks.waitForAudioManifest.mockReturnValue(manifest.promise)
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    const loading = load(new AbortController().signal)
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.waitForAudioManifest).toHaveBeenCalledTimes(1)

    dicts.resolve(DICTS)
    manifest.resolve(null)
    await expect(loading).resolves.toEqual({ ...DICTS, content: ALL_CATEGORIES })
  })

  it('данные и манифест стартуют параллельно: при висящем манифесте данные уже запрошены', async () => {
    const manifest = deferred<unknown>()
    mocks.waitForAudioManifest.mockReturnValue(manifest.promise)
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    const loading = load(new AbortController().signal)
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(mocks.waitForAudioManifest).toHaveBeenCalledTimes(1)

    manifest.resolve(null)
    await expect(loading).resolves.toEqual({ ...DICTS, content: ALL_CATEGORIES })
  })

  it('висящий манифест: загрузка завершается через ~AUDIO_MANIFEST_WAIT_MS с данными и без манифеста', async () => {
    vi.useFakeTimers()
    // Ограниченное ожидание ведёт себя как waitForAudioManifest: по таймеру AUDIO_MANIFEST_WAIT_MS → null.
    mocks.waitForAudioManifest.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(null), AUDIO_MANIFEST_WAIT_MS)
        }),
    )
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    let settled = false
    const loading = load(new AbortController().signal).then((value) => {
      settled = true
      return value
    })
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.waitForAudioManifest).toHaveBeenCalledTimes(1)
    expect(mocks.loadAudioManifest).not.toHaveBeenCalled()
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(AUDIO_MANIFEST_WAIT_MS - 1)
    await flush()
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    await flush()
    expect(settled).toBe(true)

    const result = (await loading) as Record<string, unknown>
    // Манифест не входит в результат и не блокирует данные: только словари и content.
    expect(result).toEqual({ ...DICTS, content: ALL_CATEGORIES })
    expect(Object.keys(result).sort()).toEqual(['content', 'endings', 'stems'])
  })
})

/** Исходник без комментариев: строки и шаблонные литералы сохраняются как есть. */
function stripComments(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      out += ch
      i += 1
      while (i < text.length) {
        const c = text[i]
        out += c
        i += 1
        if (c === '\\' && i < text.length) {
          out += text[i]
          i += 1
          continue
        }
        if (c === quote) break
      }
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/** Нормализованный исходник: без комментариев, переводы строк и повторные пробелы схлопнуты. */
function flattenSource(source: string): string {
  return stripComments(source).replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

const LITERAL_WORDS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity'])

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Выражения после всех `listen:` (в нормализованном исходнике) до запятой или скобки верхнего уровня. */
function listenExpressions(flat: string): string[] {
  const out: string[] = []
  const re = /\blisten\s*:/g
  let m: RegExpExecArray | null
  while ((m = re.exec(flat))) {
    let depth = 0
    let i = m.index + m[0].length
    const start = i
    for (; i < flat.length; i += 1) {
      const ch = flat[i]
      if (ch === '(' || ch === '[' || ch === '{') depth += 1
      else if (ch === ')' || ch === ']' || ch === '}') {
        if (depth === 0) break
        depth -= 1
      } else if (ch === ',' && depth === 0) break
    }
    out.push(flat.slice(start, i).trim())
  }
  return out
}

/** Разбивает выражение по оператору верхнего уровня (вне скобок и строк). */
function splitTopLevel(expr: string, op: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i += 1
      while (i < expr.length) {
        if (expr[i] === '\\') {
          i += 2
          continue
        }
        if (expr[i] === quote) break
        i += 1
      }
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1
    else if (depth === 0 && expr.startsWith(op, i)) {
      parts.push(expr.slice(start, i))
      i += op.length - 1
      start = i + 1
    }
  }
  parts.push(expr.slice(start))
  return parts.map((part) => part.trim())
}

/** Снимает внешние скобки, если они охватывают всё выражение: `(a || b)` → `a || b`. */
function stripOuterParens(expr: string): string {
  let text = expr.trim()
  while (text.startsWith('(') && text.endsWith(')')) {
    let depth = 0
    let closesAtEnd = false
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === '(') depth += 1
      else if (text[i] === ')') {
        depth -= 1
        if (depth === 0) {
          closesAtEnd = i === text.length - 1
          break
        }
      }
    }
    if (!closesAtEnd) break
    text = text.slice(1, -1).trim()
  }
  return text
}

/** Идентификатор, истинность которого проверяет операнд: `x`, `!!x` или `Boolean(x)`; иначе null. */
function truthyIdentifier(operand: string): string | null {
  const text = operand.trim()
  const bang = /^!!\s*([A-Za-z_$][\w$]*)$/.exec(text)
  if (bang && !LITERAL_WORDS.has(bang[1])) return bang[1]
  const bool = /^Boolean\s*\(\s*([A-Za-z_$][\w$]*)\s*\)$/.exec(text)
  if (bool && !LITERAL_WORDS.has(bool[1])) return bool[1]
  if (/^[A-Za-z_$][\w$]*$/.test(text) && !LITERAL_WORDS.has(text)) return text
  return null
}

/** Аргументы всех определений вида `const <name> [: тип] = <fn>(…)` в нормализованном исходнике. */
function definitionCallArgs(flat: string, name: string, fn: string): string[] {
  const re = new RegExp(
    '\\b(?:const|let|var)\\s+' + escapeRegExp(name) + '\\s*(?::\\s*[^=;]+)?=\\s*' + escapeRegExp(fn) + '\\s*\\(',
    'g',
  )
  const args: string[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(flat))) {
    let depth = 1
    let i = m.index + m[0].length
    const start = i
    for (; i < flat.length; i += 1) {
      const ch = flat[i]
      if (ch === '(') depth += 1
      else if (ch === ')') {
        depth -= 1
        if (depth === 0) break
      }
    }
    args.push(flat.slice(start, i).trim())
  }
  return args
}

describe('занятие: «на слух» по манифесту или голосу', () => {
  it('listen — дизъюнкция голоса и наличия клипов; без манифеста заданий «на слух» нет', () => {
    const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')
    const flat = flattenSource(src)
    // Единственная проверка по исходнику: флаг listen вычисляется при рендере и читается
    // в сборке заданий — без браузера и правки продуктового кода это поведение не проверить.
    // Проверяется смысл проводки без привязки к импортам, форматированию, порядку строк и именам:
    //  - listen — дизъюнкция ровно двух операндов (не && и не одиночный операнд);
    //  - ветка голоса — не литерал, а значение из useKazakhVoice() (!!voice / Boolean(voice) / voice);
    //  - ветка клипов — не литерал, а идентификатор, определённый вызовом
    //    hasAudioClips(<непустой аргумент, не null/undefined>), ср. const hasClips = hasAudioClips(audioManifest).
    const exprs = listenExpressions(flat)
    expect(exprs.length, 'в Session.tsx не найдено выражение listen:').toBeGreaterThan(0)
    for (const expr of exprs) {
      const parts = splitTopLevel(stripOuterParens(expr), '||')
      expect(parts, 'listen: ' + expr).toHaveLength(2)
      const voicePart = parts[0]
      const clipsPart = parts[1]

      const voiceId = truthyIdentifier(voicePart)
      expect(voiceId, 'ветка голоса в listen должна ссылаться на значение, а не на литерал: ' + voicePart).not.toBeNull()
      expect(
        definitionCallArgs(flat, voiceId as string, 'useKazakhVoice').length,
        'ветка голоса в listen должна брать значение из useKazakhVoice(): ' + voicePart,
      ).toBeGreaterThan(0)

      expect(clipsPart, 'ветка клипов в listen должна быть идентификатором: ' + clipsPart).toMatch(
        /^[A-Za-z_$][\w$]*$/,
      )
      expect(
        LITERAL_WORDS.has(clipsPart),
        'ветка клипов в listen не должна быть литералом: ' + clipsPart,
      ).toBe(false)
      const clipArgs = definitionCallArgs(flat, clipsPart, 'hasAudioClips')
      expect(
        clipArgs.some((arg) => arg.length > 0 && arg !== 'null' && arg !== 'undefined'),
        'ветка клипов в listen должна быть определена как hasAudioClips(<аргумент, не null/undefined>): ' + clipsPart,
      ).toBe(true)
    }
  })
})
