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
  loadAudioManifest: vi.fn(),
  state: {
    segments: [] as string[],
    course: null as unknown as Course,
    appState: null as unknown as AppState,
    loads: [] as Array<(signal: AbortSignal) => Promise<unknown>>,
    deps: [] as Array<readonly unknown[] | undefined>,
  },
}))

vi.mock('@/app/data', () => ({
  useCourse: () => mocks.state.course,
  dataClient: mocks.dataClient,
  useAsync: (load: (signal: AbortSignal) => Promise<unknown>, deps: readonly unknown[] | undefined) => {
    mocks.state.loads.push(load)
    mocks.state.deps.push(deps)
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
    loadAudioManifest: (...args: unknown[]) => mocks.loadAudioManifest(...args),
    useAudioManifest: () => ({ manifest: null, settled: true }),
    hasAudioClips: () => false,
  }
})

import { SessionPage, listenForLesson } from './Session'

const DICTS = { endings: { groups: [] } as unknown as Endings, stems: {} as unknown as Stems }
const CATEGORY = { words: [], morph: [], quiz: [] } as unknown as CategoryData
const CATEGORIES = [CATEGORY] as unknown as CategoryData[]
const ALL_CATEGORIES = [{ words: [], morph: [], quiz: [] }] as unknown as CategoryData[]

/**
 * Курс из четырёх тем. Поле level фикстуры у всех — 'a1' (dataTopicIdsFor его не читает);
 * уровни берутся из CATEGORY_LEVELS: greetings/family — A1, city/work — A2,
 * поэтому «Тренировка дня» на уровне A1 отбирает только первые две темы.
 */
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
  mocks.loadAudioManifest.mockReset().mockResolvedValue(null)
}

beforeEach(() => {
  vi.stubGlobal('window', { location: { hash: '' } })
  mocks.state.course = courseFixture()
  mocks.state.segments = []
  mocks.state.loads = []
  mocks.state.deps = []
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
  mocks.state.deps = []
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

describe('загрузчик занятия: границы, параллельность и манифест не блокирует старт', () => {
  it('spec === null: возвращает null и не делает запросов', async () => {
    const load = captureLoader('practice', ['practice', 'unknown-mode', 'greetings'])
    const result = await load(new AbortController().signal)

    expect(result).toBeNull()
    expect(mocks.dataClient.explainDictionaries).not.toHaveBeenCalled()
    expect(mocks.dataClient.category).not.toHaveBeenCalled()
    expect(mocks.dataClient.categories).not.toHaveBeenCalled()
    expect(mocks.dataClient.allCategories).not.toHaveBeenCalled()
    expect(mocks.loadAudioManifest).not.toHaveBeenCalled()
  })

  it('данные и манифест стартуют параллельно: при висящих словарях манифест уже запрошен', async () => {
    const dicts = deferred<typeof DICTS>()
    const manifest = deferred<unknown>()
    mocks.dataClient.explainDictionaries.mockReturnValue(dicts.promise)
    mocks.loadAudioManifest.mockReturnValue(manifest.promise)
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    const loading = load(new AbortController().signal)
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.loadAudioManifest).toHaveBeenCalledTimes(1)
    expect(mocks.loadAudioManifest.mock.calls[0], 'манифест запускается фоном без аргументов').toEqual([])

    dicts.resolve(DICTS)
    manifest.resolve(null)
    await expect(loading).resolves.toEqual({ ...DICTS, content: ALL_CATEGORIES })
  })

  it('манифест не блокирует старт: загрузчик отдаёт данные, пока манифест ещё в пути', async () => {
    vi.useFakeTimers()
    mocks.loadAudioManifest.mockReturnValue(new Promise(() => {}))
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    let settled = false
    const loading = load(new AbortController().signal).then((value) => {
      settled = true
      return value
    })
    await flush()
    await flush()

    expect(mocks.dataClient.explainDictionaries).toHaveBeenCalledTimes(1)
    expect(mocks.dataClient.allCategories).toHaveBeenCalledTimes(1)
    expect(mocks.loadAudioManifest).toHaveBeenCalledTimes(1)
    expect(mocks.loadAudioManifest.mock.calls[0], 'манифест запускается фоном без аргументов').toEqual([])
    expect(settled, 'загрузчик не ждёт таймер манифеста').toBe(true)

    const result = (await loading) as Record<string, unknown>
    // Манифест не входит в результат и не блокирует данные: только словари и content.
    expect(result).toEqual({ ...DICTS, content: ALL_CATEGORIES })
    expect(Object.keys(result).sort()).toEqual(['content', 'endings', 'stems'])
  })

  it('отклонение фонового манифеста не ломает старт и не даёт unhandled rejection', async () => {
    let rejectManifest: (reason: unknown) => void = () => {}
    const manifest = new Promise<unknown>((_resolve, reject) => {
      rejectManifest = reject
    })
    mocks.loadAudioManifest.mockReturnValue(manifest)
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    const result = (await load(new AbortController().signal)) as Record<string, unknown>
    expect(result).toEqual({ ...DICTS, content: ALL_CATEGORIES })
    expect(mocks.loadAudioManifest).toHaveBeenCalledTimes(1)

    let unhandled: unknown = null
    const onUnhandled = (reason: unknown) => {
      unhandled = reason
    }
    process.once('unhandledRejection', onUnhandled)
    rejectManifest(new Error('network'))
    await flush()
    await flush()
    process.removeListener('unhandledRejection', onUnhandled)
    expect(unhandled).toBeNull()
  })

  it('манифест приходит позже: результат загрузчика уже отдан, повторного запроса нет', async () => {
    const manifest = deferred<unknown>()
    mocks.loadAudioManifest.mockReturnValue(manifest.promise)
    const load = captureLoader('practice', ['practice', 'cards', 'all'])
    await expect(load(new AbortController().signal)).resolves.toEqual({ ...DICTS, content: ALL_CATEGORIES })
    manifest.resolve(null)
    await flush()
    expect(mocks.loadAudioManifest).toHaveBeenCalledTimes(1)
  })
})

describe('загрузчик занятия: зависимости useAsync', () => {
  /** deps, которые SessionPage передал в useAsync (первый вызов — загрузчик страницы). */
  function depsFor(kind: 'lesson' | 'practice', segments: string[]): readonly unknown[] {
    captureLoader(kind, segments)
    expect(mocks.state.deps.length, 'SessionPage не передал deps в useAsync').toBeGreaterThan(0)
    return mocks.state.deps[0] as readonly unknown[]
  }

  it('перезапускает загрузчик при смене каждого поля spec (kind, catId, lessonIndex, mode)', () => {
    const lesson1 = depsFor('lesson', ['lesson', 'greetings', '1'])
    const lesson2 = depsFor('lesson', ['lesson', 'greetings', '2'])
    const cardsGreetings = depsFor('practice', ['practice', 'cards', 'greetings'])
    const cardsFamily = depsFor('practice', ['practice', 'cards', 'family'])
    const choiceGreetings = depsFor('practice', ['practice', 'choice', 'greetings'])

    expect(lesson1, 'deps урока содержат kind').toContain('lesson')
    expect(cardsGreetings, 'deps тренировки содержат kind').toContain('practice')
    expect(lesson2, 'смена lessonIndex должна менять deps').not.toEqual(lesson1)
    expect(cardsFamily, 'смена catId должна менять deps').not.toEqual(cardsGreetings)
    expect(choiceGreetings, 'смена mode должна менять deps').not.toEqual(cardsGreetings)
    expect(cardsGreetings, 'смена kind должна менять deps').not.toEqual(lesson1)
  })
})

/**
 * Исходник для структурного разбора: комментарии, строковые/шаблонные и regex-литералы
 * заменяются пустыми, чтобы `listen:` и скобки в них не участвовали в анализе.
 */
function stripCode(text: string): string {
  let out = ''
  let i = 0
  const regexAllowedAfter = '=(:,![{;?&|+-*%^~<>'
  const regexKeywords = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'instanceof', 'new', 'delete', 'void', 'yield', 'await'])
  const startsRegex = (): boolean => {
    const trimmed = out.trimEnd()
    if (!trimmed) return true
    if (regexAllowedAfter.includes(trimmed.slice(-1))) return true
    const word = /([A-Za-z_$][\w$]*)$/.exec(trimmed)?.[1]
    return !!word && regexKeywords.has(word)
  }
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i += 1
      out += ' '
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 2
      out += ' '
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i += 1
      while (i < text.length) {
        const c = text[i]
        i += 1
        if (c === '\\' && i < text.length) {
          i += 1
          continue
        }
        if (c === quote) break
      }
      out += quote + quote
      continue
    }
    if (ch === '/' && startsRegex()) {
      let j = i + 1
      let inClass = false
      while (j < text.length) {
        const c = text[j]
        if (c === '\\') {
          j += 2
          continue
        }
        if (c === '\n') break
        if (c === '[') inClass = true
        else if (c === ']') inClass = false
        else if (c === '/' && !inClass) break
        j += 1
      }
      i = Math.min(j + 1, text.length)
      out += '/r/'
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/** Нормализованный код: переводы строк и повторные пробелы схлопнуты. */
function flattenCode(code: string): string {
  return code.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()
}

const LITERAL_WORDS = new Set(['true', 'false', 'null', 'undefined', 'NaN', 'Infinity'])

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Тело функции/компонента по имени: от открывающей `{` после параметров до парной `}`. */
function componentBody(code: string, name: string): string {
  const re = new RegExp('\\b(?:export\\s+)?function\\s+' + escapeRegExp(name) + '\\s*\\(')
  const match = re.exec(code)
  if (!match) throw new Error('в исходнике не найден компонент ' + name)
  let i = match.index + match[0].length - 1
  let parens = 0
  for (; i < code.length; i += 1) {
    if (code[i] === '(') parens += 1
    else if (code[i] === ')') {
      parens -= 1
      if (parens === 0) {
        i += 1
        break
      }
    }
  }
  const open = code.indexOf('{', i)
  if (open < 0) throw new Error('не найдено тело ' + name)
  let braces = 0
  for (let j = open; j < code.length; j += 1) {
    if (code[j] === '{') braces += 1
    else if (code[j] === '}') {
      braces -= 1
      if (braces === 0) return code.slice(open + 1, j)
    }
  }
  throw new Error('не закрыто тело ' + name)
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

interface ObjectLiteral {
  literal: string
  props: string[]
}

/** Объектные литералы — аргумент useRef(...) или правая часть `.current =` — в теле SessionPage. */
function snapshotObjects(bodyFlat: string): ObjectLiteral[] {
  const out: ObjectLiteral[] = []
  const re = /\buseRef(?:\s*<[^<>]*>)?\s*\(\s*\{|\.current\s*=\s*\{/g
  let match: RegExpExecArray | null
  while ((match = re.exec(bodyFlat))) {
    const open = match.index + match[0].lastIndexOf('{')
    let depth = 0
    let close = -1
    for (let i = open; i < bodyFlat.length; i += 1) {
      if (bodyFlat[i] === '{') depth += 1
      else if (bodyFlat[i] === '}') {
        depth -= 1
        if (depth === 0) {
          close = i
          break
        }
      }
    }
    if (close < 0) continue
    const literal = bodyFlat.slice(open, close + 1)
    const props = splitTopLevel(literal.slice(1, -1), ',').filter((prop) => prop.length > 0)
    out.push({ literal, props })
  }
  return out
}

function propertyKey(prop: string): string {
  const match = /^([A-Za-z_$][\w$]*)\s*(?::|$)/.exec(prop.trim())
  return match ? match[1] : ''
}

/**
 * Выражения `listen:` из снимков состояния latest (объект с ключами state и title):
 * только они охраняются; посторонние свойства, типы и строки вне снимков не считаются проводкой.
 */
function listenSnapshotExpressions(bodyFlat: string): string[] {
  const out: string[] = []
  for (const { literal, props } of snapshotObjects(bodyFlat)) {
    const keys = props.map(propertyKey)
    if (!keys.includes('state') || !keys.includes('title')) continue
    const prop = props.find((p) => propertyKey(p) === 'listen')
    if (!prop) throw new Error('в снимке состояния нет свойства listen: ' + literal)
    const colon = prop.indexOf(':')
    if (colon < 0) throw new Error('свойство listen должно быть выражением: ' + prop)
    out.push(prop.slice(colon + 1).trim())
  }
  return out
}

/** Аргументы всех определений вида `const <name> [: тип] = <fn>(…)` в переданном коде. */
function definitionCallArgs(code: string, name: string, fn: string): string[] {
  const re = new RegExp(
    '\\b(?:const|let|var)\\s+' + escapeRegExp(name) + '\\s*(?::\\s*[^=;]+)?=\\s*' + escapeRegExp(fn) + '\\s*\\(',
    'g',
  )
  const args: string[] = []
  let match: RegExpExecArray | null
  while ((match = re.exec(code))) {
    let depth = 1
    let i = match.index + match[0].length
    const start = i
    for (; i < code.length; i += 1) {
      const ch = code[i]
      if (ch === '(') depth += 1
      else if (ch === ')') {
        depth -= 1
        if (depth === 0) break
      }
    }
    args.push(code.slice(start, i).trim())
  }
  return args
}

/** Идентификаторы манифеста, связанные в SessionPage через useAudioManifest() (включая `manifest: alias`). */
function manifestIdentifiers(bodyFlat: string): Set<string> {
  const ids = new Set<string>()
  const destructured = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*useAudioManifest\s*\(/g
  let match: RegExpExecArray | null
  while ((match = destructured.exec(bodyFlat))) {
    for (const part of splitTopLevel(match[1], ',')) {
      const entry = part.trim()
      if (!entry) continue
      const renamed = /^manifest\s*:\s*([A-Za-z_$][\w$]*)$/.exec(entry)
      if (renamed) ids.add(renamed[1])
      else if (entry === 'manifest') ids.add('manifest')
    }
  }
  const property = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*useAudioManifest\s*\([^)]*\)\s*\.\s*manifest\b/g
  while ((match = property.exec(bodyFlat))) ids.add(match[1])
  return ids
}

/**
 * Значение для ветки голоса берётся из useKazakhVoice() в SessionPage — напрямую
 * (`const v = useKazakhVoice()`) или через локальную функцию-обёртку, которая его вызывает
 * (`const pick = () => useKazakhVoice(); const v = pick()`). Определения вне SessionPage не считаются.
 */
function voiceFromHook(bodyFlat: string, id: string): boolean {
  if (definitionCallArgs(bodyFlat, id, 'useKazakhVoice').length > 0) return true
  const assigned = new RegExp(
    '\\b(?:const|let|var)\\s+' + escapeRegExp(id) + '\\s*(?::\\s*[^=;]+)?=\\s*([A-Za-z_$][\\w$]*)\\s*\\(',
    'g',
  )
  let match: RegExpExecArray | null
  while ((match = assigned.exec(bodyFlat))) {
    const helper = match[1]
    const arrow = new RegExp(
      '\\b(?:const|let|var)\\s+' +
        escapeRegExp(helper) +
        '\\s*(?::[^=;]+)?=\\s*(?:async\\s*)?(?:\\([^)]*\\)|[A-Za-z_$][\\w$]*)\\s*=>\\s*(?:\\{\\s*return\\s+)?useKazakhVoice\\s*\\(',
    )
    if (arrow.test(bodyFlat)) return true
    const fn = new RegExp('\\bfunction\\s+' + escapeRegExp(helper) + '\\b[^{]*\\{[^}]*\\buseKazakhVoice\\s*\\(')
    if (fn.test(bodyFlat)) return true
  }
  return false
}

/** Ветка клипов: в SessionPage определён id = hasAudioClips(<идентификатор манифеста из useAudioManifest()>). */
function clipsFromManifest(bodyFlat: string, id: string, manifests: Set<string>): boolean {
  const args = definitionCallArgs(bodyFlat, id, 'hasAudioClips')
  return args.length > 0 && args.every((arg) => /^[A-Za-z_$][\w$]*$/.test(arg) && manifests.has(arg))
}

/** Идентификаторы settled из useAudioManifest() в SessionPage (включая `settled: alias` и `.settled`). */
function settledIdentifiers(bodyFlat: string): Set<string> {
  const ids = new Set<string>()
  const destructured = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*useAudioManifest\s*\(/g
  let match: RegExpExecArray | null
  while ((match = destructured.exec(bodyFlat))) {
    for (const part of splitTopLevel(match[1], ',')) {
      const entry = part.trim()
      if (!entry) continue
      const renamed = /^settled\s*:\s*([A-Za-z_$][\w$]*)$/.exec(entry)
      if (renamed) ids.add(renamed[1])
      else if (entry === 'settled') ids.add('settled')
    }
  }
  const property = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*useAudioManifest\s*\([^)]*\)\s*\.\s*settled\b/g
  while ((match = property.exec(bodyFlat))) ids.add(match[1])
  return ids
}

/** Идентификаторы enabled из useSoundPrefs() в SessionPage (включая `enabled: alias` и `.enabled`). */
function soundEnabledIdentifiers(bodyFlat: string): Set<string> {
  const ids = new Set<string>()
  const destructured = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*useSoundPrefs\s*\(/g
  let match: RegExpExecArray | null
  while ((match = destructured.exec(bodyFlat))) {
    for (const part of splitTopLevel(match[1], ',')) {
      const entry = part.trim()
      if (!entry) continue
      const renamed = /^enabled\s*:\s*([A-Za-z_$][\w$]*)$/.exec(entry)
      if (renamed) ids.add(renamed[1])
      else if (entry === 'enabled') ids.add('enabled')
    }
  }
  const property = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*useSoundPrefs\s*\([^)]*\)\s*\.\s*enabled\b/g
  while ((match = property.exec(bodyFlat))) ids.add(match[1])
  return ids
}

/** Правая часть объявления `const|let|var <id> = <выражение>;` в плоском коде. */
function variableInitializer(code: string, id: string): string | null {
  const re = new RegExp('\\b(?:const|let|var)\\s+' + escapeRegExp(id) + '\\s*(?::\\s*[^=;]+)?=\\s*', 'g')
  const match = re.exec(code)
  if (!match) return null
  let depth = 0
  let i = match.index + match[0].length
  const start = i
  for (; i < code.length; i += 1) {
    const ch = code[i]
    if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1
    else if (depth === 0) {
      if (ch === ';') break
      if (/\s/.test(ch) && /^(?:const|let|var|if|for|return|function|useEffect|await|export)\b/.test(code.slice(i).trimStart())) break
    }
  }
  return code.slice(start, i).trim()
}

/** Аргументы вызова `<fn>(...)`, если всё выражение — один вызов этой функции; иначе null. */
function callArgs(expr: string, fn: string): string[] | null {
  const text = stripOuterParens(expr)
  const head = new RegExp('^' + escapeRegExp(fn) + '\\s*\\(').exec(text)
  if (!head) return null
  let depth = 1
  let i = head[0].length
  const start = i
  for (; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1
    else if (text[i] === ')') {
      depth -= 1
      if (depth === 0) break
    }
  }
  if (depth !== 0 || text.slice(i + 1).trim() !== '') return null
  const inner = text.slice(start, i).trim()
  return inner ? splitTopLevel(inner, ',') : []
}

describe('занятие: решение о заданиях «на слух» (listenForLesson)', () => {
  // Полная таблица истинности: голос, клипы в манифесте, озвучка включена, манифест завершился (settled).
  it.each([
    [true, true, true, true, true],
    [true, true, true, false, true],
    [true, true, false, true, true],
    [true, true, false, false, true],
    [true, false, true, true, true],
    [true, false, true, false, true],
    [true, false, false, true, true],
    [true, false, false, false, true],
    [false, true, true, true, true],
    [false, true, true, false, true],
    [false, true, false, true, true],
    [false, true, false, false, true],
    [false, false, true, true, false],
    [false, false, true, false, true],
    [false, false, false, true, false],
    [false, false, false, false, false],
  ] as const)('голос=%s клипы=%s звук=%s settled=%s → %s', (voice, clips, sound, settled, expected) => {
    expect(listenForLesson(voice, clips, sound, settled)).toBe(expected)
  })

  it('манифест в полёте при включённой озвучке: задания «на слух» строятся (68 на холодном старте)', () => {
    expect(listenForLesson(false, false, true, false)).toBe(true)
  })

  it('манифест отказал до сборки (settled без клипов) и голоса нет: заданий «на слух» нет (65)', () => {
    expect(listenForLesson(false, false, true, true)).toBe(false)
  })

  it('озвучка выключена: заданий «на слух» нет, даже пока манифест не завершился', () => {
    expect(listenForLesson(false, false, false, false)).toBe(false)
  })

  it('системный голос: задания «на слух» есть независимо от звука и манифеста', () => {
    expect(listenForLesson(true, false, false, true)).toBe(true)
  })
})

describe('занятие: проводка listen в SessionPage', () => {
  it('listen — вызов listenForLesson(голос из useKazakhVoice, клипы из hasAudioClips, звук из useSoundPrefs, settled из useAudioManifest)', () => {
    const src = readFileSync(fileURLToPath(new URL('./Session.tsx', import.meta.url)), 'utf8')
    // Проверка по исходнику: флаг listen вычисляется при рендере и читается в сборке заданий.
    // Разбирается только тело SessionPage (сбалансированные скобки), без комментариев, строк,
    // шаблонных и regex-литералов; `listen:` берётся только из снимков состояния latest
    // (объекты с ключами state и title), поэтому посторонние свойства, типы и строки не мешают.
    // Проверяется смысл проводки без привязки к импортам, форматированию, порядку строк и именам:
    //  - listen — идентификатор, определённый в SessionPage вызовом listenForLesson(...) из 4 аргументов;
    //  - аргумент 1 (голос) — значение из useKazakhVoice() (!!voice / Boolean(voice) / voice), без настройки звука;
    //  - аргумент 2 (клипы) — идентификатор, определённый вызовом hasAudioClips(<манифест из useAudioManifest()>);
    //  - аргумент 3 (звук) — идентификатор enabled из useSoundPrefs();
    //  - аргумент 4 (манифест завершился) — идентификатор settled из useAudioManifest().
    // Семантику самого listenForLesson (включая `!settled` и пару soundEnabled && !settled) держат
    // таблица истинности выше и поведенческие сценарии; мутации условия ловит хотя бы одна из проверок.
    const body = flattenCode(componentBody(stripCode(src), 'SessionPage'))
    const manifests = manifestIdentifiers(body)
    expect(manifests.size, 'в SessionPage не найден идентификатор манифеста из useAudioManifest()').toBeGreaterThan(0)
    const settleds = settledIdentifiers(body)
    expect(settleds.size, 'в SessionPage не найден идентификатор settled из useAudioManifest()').toBeGreaterThan(0)
    const sounds = soundEnabledIdentifiers(body)
    expect(sounds.size, 'в SessionPage не найден идентификатор enabled из useSoundPrefs()').toBeGreaterThan(0)
    const exprs = listenSnapshotExpressions(body)
    expect(exprs.length, 'в SessionPage не найдено выражение listen: в снимке состояния').toBeGreaterThan(0)
    for (const expr of exprs) {
      const listenId = truthyIdentifier(stripOuterParens(expr))
      expect(listenId, 'listen в снимке состояния должен ссылаться на значение, а не на литерал: ' + expr).not.toBeNull()
      const init = variableInitializer(body, listenId as string)
      expect(init, 'в SessionPage не найдено определение ' + listenId).not.toBeNull()
      const args = callArgs(init as string, 'listenForLesson')
      expect(args, 'listen должен вычисляться вызовом listenForLesson(...): ' + init).not.toBeNull()
      expect(args, 'listenForLesson принимает 4 аргумента: ' + init).toHaveLength(4)
      const [voicePart, clipsPart, soundPart, settledPart] = (args as string[]).map((arg) => stripOuterParens(arg))

      const voiceId = truthyIdentifier(voicePart)
      expect(voiceId, 'ветка голоса в listen должна ссылаться на значение, а не на литерал: ' + voicePart).not.toBeNull()
      expect(
        voiceFromHook(body, voiceId as string),
        'ветка голоса в listen должна брать значение из useKazakhVoice() в SessionPage: ' + voicePart,
      ).toBe(true)

      expect(clipsPart, 'ветка клипов в listen должна быть идентификатором: ' + clipsPart).toMatch(/^[A-Za-z_$][\w$]*$/)
      expect(LITERAL_WORDS.has(clipsPart), 'ветка клипов в listen не должна быть литералом: ' + clipsPart).toBe(false)
      expect(
        clipsFromManifest(body, clipsPart, manifests),
        'ветка клипов в listen должна быть определена в SessionPage как hasAudioClips(<манифест из useAudioManifest()>): ' + clipsPart,
      ).toBe(true)

      expect(soundPart, 'ветка «озвучка включена» в listen должна быть идентификатором: ' + soundPart).toMatch(/^[A-Za-z_$][\w$]*$/)
      expect(
        sounds.has(soundPart),
        'ветка «озвучка включена» в listen должна брать enabled из useSoundPrefs() в SessionPage: ' + soundPart,
      ).toBe(true)

      expect(settledPart, 'ветка «манифест не завершился» в listen должна быть идентификатором: ' + settledPart).toMatch(/^[A-Za-z_$][\w$]*$/)
      expect(
        settleds.has(settledPart),
        'ветка «манифест не завершился» в listen должна брать settled из useAudioManifest() в SessionPage: ' + settledPart,
      ).toBe(true)
    }
  })
})
