// Загрузка данных курса с кэшированием промисов. Работает с любым fetch,
// поэтому клиент можно проверять вне браузера.

import type {
  CategoryData,
  Cheatsheet,
  CheatsheetIndex,
  Course,
  Endings,
  EndingsDrill,
  Lang,
  LevelId,
  LevelsData,
  LevelTest,
  MorphItem,
  QuizItem,
  Stems,
  Word,
  WordEntry,
} from './types'
import { CATEGORY_LEVELS, DEFAULT_LEVEL, type PracticeMode } from './tasks'
import { levelIndex } from './levels'

/** Вид данных темы: слова, морфемы или вопросы викторины. */
export type DataKind = 'words' | 'morph' | 'quiz'

/** Все виды данных темы — их берут урок, «Микс» и загрузка без указания видов. */
export const ALL_DATA_KINDS: readonly DataKind[] = ['words', 'morph', 'quiz']

/**
 * Какие виды данных нужны занятию — единственное место правила «режим → данные».
 * Урок (mode === null) берёт всё, как и раньше. В практике «Микс» — слова, морфемы и вопросы;
 * «Морфемы» и «Викторина» — только свой вид (задания строятся из одного пула);
 * остальные режимы (quick, cards, choice, type, sentence, context, weak) — только слова.
 */
export function dataKindsFor(mode: PracticeMode | null): readonly DataKind[] {
  if (mode === 'morph') return ['morph']
  if (mode === 'quiz') return ['quiz']
  if (mode === 'mix' || mode === null) return ALL_DATA_KINDS
  return ['words']
}

/**
 * Темы, которые нужно загрузить практике по всем темам (catId === 'all').
 * null — все темы, как раньше: «Микс», остальные режимы и уроки.
 * «Тренировка дня» (quick) в tasks.ts берёт слова только уровня ученика и ниже
 * (byLevelPool → wordsForLevel), поэтому грузим лишь темы этих уровней: пул и задания те же,
 * а файлов меньше. Уровни тем — те же CATEGORY_LEVELS, что и в byLevelPool; если среди тем
 * курса есть неизвестная по уровню, как и byLevelPool, отбор не применяем.
 */
export function dataTopicIdsFor(
  course: Course,
  mode: PracticeMode | null,
  level: LevelId | null | undefined,
): readonly string[] | null {
  if (mode !== 'quick') return null
  if (!course.categories.every((c) => c.id in CATEGORY_LEVELS)) return null
  const target = levelIndex(level ?? DEFAULT_LEVEL)
  if (target < 0) return []
  const ids = course.categories
    .filter((c) => levelIndex(CATEGORY_LEVELS[c.id]) <= target)
    .map((c) => c.id)
  // Все темы уровня — это полная загрузка, отдаём null, чтобы делиться кэшем allCategories.
  return ids.length === course.categories.length ? null : ids
}

export interface DataClient {
  course(signal?: AbortSignal): Promise<Course>
  /** Данные темы; kinds — какие виды грузить (по умолчанию все три), не загруженные приходят пустыми массивами. */
  category(id: string, signal?: AbortSignal, kinds?: readonly DataKind[]): Promise<CategoryData>
  /** Все темы; kinds — как у category(). */
  allCategories(signal?: AbortSignal, kinds?: readonly DataKind[]): Promise<CategoryData[]>
  categories(ids: readonly string[], signal?: AbortSignal, kinds?: readonly DataKind[]): Promise<CategoryData[]>
  /** Только слова тем, без морфем и викторин. */
  words(ids: readonly string[], signal?: AbortSignal): Promise<Word[]>
  /** Markdown раздела грамматики без шапки --- … ---. */
  grammar(id: string, lang: Lang, signal?: AbortSignal): Promise<string>
  explainDictionaries(signal?: AbortSignal): Promise<{ endings: Endings; stems: Stems }>
  levels(signal?: AbortSignal): Promise<LevelsData>
  levelTest(id: LevelId, signal?: AbortSignal): Promise<LevelTest>
  cheatsheetIndex(signal?: AbortSignal): Promise<CheatsheetIndex>
  cheatsheet(id: string, signal?: AbortSignal): Promise<Cheatsheet>
  endingsDrill(signal?: AbortSignal): Promise<EndingsDrill>
}

/** Таймаут одного запроса данных по умолчанию. */
export const DEFAULT_TIMEOUT_MS = 15_000

export interface DataClientOptions {
  base?: string
  fetch?: typeof fetch
  /** Таймаут одного запроса в миллисекундах; 0 или Infinity отключают ограничение. */
  timeoutMs?: number
}

interface WordsFile {
  id: string
  words: WordEntry[]
}

interface MorphFile {
  id: string
  items: MorphItem[]
}

interface QuizFile {
  id: string
  items: QuizItem[]
}

interface CacheEntry<T = unknown> {
  promise: Promise<T>
  controller: AbortController
  /** Сколько активных ожидающих не отменилось: пока больше нуля, сеть не прерываем. */
  consumers: number
  settled: boolean
}

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/

/** Снимает YAML-шапку в начале markdown-файла. */
function stripFrontMatter(markdown: string): string {
  const text = markdown.replace(/^\uFEFF/, '')
  return text.replace(FRONT_MATTER, '').trim()
}

function abortError(signal?: AbortSignal): Error {
  const reason: unknown = signal?.reason
  if (reason instanceof Error) return reason
  const error = new Error('Загрузка отменена')
  error.name = 'AbortError'
  return error
}

export function createDataClient(opts: DataClientOptions = {}): DataClient {
  const rawBase = opts.base ?? (import.meta.env.BASE_URL || '/') + 'data/'
  const base = rawBase.endsWith('/') ? rawBase : rawBase + '/'
  const fetcher: typeof fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const cache = new Map<string, CacheEntry>()

  function timeoutError(path: string): Error {
    const wait = timeoutMs >= 1000 ? `${timeoutMs / 1000} с` : `${timeoutMs} мс`
    return new Error('Не удалось загрузить ' + path + ': превышено время ожидания (' + wait + ')')
  }

  /**
   * Кэширует промис по ключу; отклонённый промис удаляется из кэша.
   * Отмена сигнала ожидающего не ломает общий запрос, пока его ждёт кто-то ещё;
   * если ждать перестали все — запрос прерывается и уходит из кэша.
   */
  function cached<T>(key: string, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(abortError(signal))

    let entry = cache.get(key) as CacheEntry<T> | undefined
    if (entry && !entry.settled && entry.controller.signal.aborted) {
      // Прерванный, но ещё не удалённый из кэша запрос не переиспользуем.
      const stale = entry as CacheEntry
      if (cache.get(key) === stale) cache.delete(key)
      entry = undefined
    }
    if (!entry) {
      const controller = new AbortController()
      const created: CacheEntry<T> = {
        controller,
        consumers: 0,
        settled: false,
        promise: undefined as unknown as Promise<T>,
      }
      created.promise = Promise.resolve()
        .then(() => load(controller.signal))
        .then(
          (value) => {
            created.settled = true
            return value
          },
          (err: unknown) => {
            created.settled = true
            if (cache.get(key) === (created as CacheEntry)) cache.delete(key)
            throw err
          },
        )
      // Отклонение может прийти до того, как его заберёт вызывающий: не шумим unhandled rejection.
      created.promise.catch(() => {})
      cache.set(key, created as CacheEntry)
      entry = created
    }

    const current = entry
    current.consumers += 1
    if (!signal) return current.promise

    return new Promise<T>((resolve, reject) => {
      let done = false
      const release = () => {
        if (current.settled) return
        current.consumers -= 1
        if (current.consumers <= 0) {
          if (cache.get(key) === (current as CacheEntry)) cache.delete(key)
          current.controller.abort(abortError(signal))
        }
      }
      const onAbort = () => {
        if (done) return
        done = true
        signal.removeEventListener('abort', onAbort)
        release()
        reject(abortError(signal))
      }
      signal.addEventListener('abort', onAbort, { once: true })
      current.promise.then(
        (value) => {
          if (done) return
          done = true
          signal.removeEventListener('abort', onAbort)
          release()
          resolve(value)
        },
        (err) => {
          if (done) return
          done = true
          signal.removeEventListener('abort', onAbort)
          release()
          reject(err)
        },
      )
    })
  }

  /** Запрос с таймаутом и отменой: по истечении срока отклоняется понятной ошибкой. */
  async function guarded<T>(
    path: string,
    signal: AbortSignal,
    run: (requestSignal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (signal.aborted) throw abortError(signal)
    const controller = new AbortController()
    const onAbort = () => controller.abort(abortError(signal))
    signal.addEventListener('abort', onAbort, { once: true })

    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let rejectTimeout: ((err: Error) => void) | undefined
    const timeout = new Promise<never>((_, reject) => {
      rejectTimeout = reject
    })
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true
        const err = timeoutError(path)
        controller.abort(err)
        rejectTimeout?.(err)
      }, timeoutMs)
    }

    try {
      return await Promise.race([run(controller.signal), timeout])
    } catch (err) {
      if (timedOut) throw timeoutError(path)
      throw err
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
  }

  async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
    return guarded(path, signal, async (requestSignal) => {
      const res = await fetcher(base + path, { signal: requestSignal })
      if (!res.ok) throw new Error('Не удалось загрузить ' + path + ' (HTTP ' + res.status + ')')
      return (await res.json()) as T
    })
  }

  async function getText(path: string, signal: AbortSignal): Promise<string> {
    return guarded(path, signal, async (requestSignal) => {
      const res = await fetcher(base + path, { signal: requestSignal })
      if (!res.ok) throw new Error('Не удалось загрузить ' + path + ' (HTTP ' + res.status + ')')
      return await res.text()
    })
  }

  function course(signal?: AbortSignal): Promise<Course> {
    return cached('course', (s) => getJson<Course>('course.json', s), signal)
  }

  /** Канонический ключ набора видов: порядок не важен, повторы схлопываются. */
  function kindsKey(kinds: ReadonlySet<DataKind>): string {
    return ALL_DATA_KINDS.filter((kind) => kinds.has(kind)).join('+')
  }

  /** Морфемы грамматической темы; кэш общий для всех категорий с той же темой. */
  function morphOf(topic: string, signal?: AbortSignal): Promise<MorphItem[]> {
    return cached(
      'morph:' + topic,
      async (s) => {
        const file = await getJson<MorphFile>('morph/' + topic + '.json', s)
        return file.items
      },
      signal,
    )
  }

  /** Вопросы викторины грамматической темы; кэш общий для всех категорий с той же темой. */
  function quizOf(topic: string, signal?: AbortSignal): Promise<QuizItem[]> {
    return cached(
      'quiz:' + topic,
      async (s) => {
        const file = await getJson<QuizFile>('quiz/' + topic + '.json', s)
        return file.items
      },
      signal,
    )
  }

  function category(
    id: string,
    signal?: AbortSignal,
    kinds: readonly DataKind[] = ALL_DATA_KINDS,
  ): Promise<CategoryData> {
    const wanted = new Set(kinds)
    return cached(
      'category:' + id + ':' + kindsKey(wanted),
      async (s) => {
        // Файлы morph и quiz лежат по грамматической теме категории, а не по её id.
        const data = await course(s)
        const cat = data.categories.find((c) => c.id === id)
        const topic = cat ? cat.grammar : id
        // Ненужные режиму виды не запрашиваются, а их части формы — пустые массивы,
        // чтобы пул, «Микс» и задания работали без правок. Запрошенные виды берутся из
        // общих покомпонентных кэшей: догрузка недостающего не качает уже загруженное.
        const [words, morph, quiz] = await Promise.all([
          wanted.has('words') ? wordsOf(id, s) : Promise.resolve([] as Word[]),
          wanted.has('morph') ? morphOf(topic, s) : Promise.resolve([] as MorphItem[]),
          wanted.has('quiz') ? quizOf(topic, s) : Promise.resolve([] as QuizItem[]),
        ])
        return { id, words, morph, quiz }
      },
      signal,
    )
  }

  function wordsOf(id: string, signal?: AbortSignal): Promise<Word[]> {
    return cached(
      'words:' + id,
      async (s) => {
        const file = await getJson<WordsFile>('words/' + id + '.json', s)
        return file.words.map((w) => ({ ...w, id: id + ':' + w.kk.toLowerCase(), catId: id }))
      },
      signal,
    )
  }

  /** Слова тем из списка id; неизвестные id пропускаются. */
  function words(ids: readonly string[], signal?: AbortSignal): Promise<Word[]> {
    return cached(
      'words-list:' + ids.join('\u0000'),
      async (s) => {
        const data = await course(s)
        const known = ids.filter((id) => data.categories.some((c) => c.id === id))
        const lists = await Promise.all(known.map((id) => wordsOf(id, s)))
        return lists.flat()
      },
      signal,
    )
  }

  function allCategories(
    signal?: AbortSignal,
    kinds: readonly DataKind[] = ALL_DATA_KINDS,
  ): Promise<CategoryData[]> {
    const wanted = new Set(kinds)
    const list = ALL_DATA_KINDS.filter((kind) => wanted.has(kind))
    return cached(
      'all-categories:' + kindsKey(wanted),
      async (s) => {
        const data = await course(s)
        return Promise.all(data.categories.map((c) => category(c.id, s, list)))
      },
      signal,
    )
  }

  /** Темы из списка id; неизвестные id пропускаются. */
  function categories(
    ids: readonly string[],
    signal?: AbortSignal,
    kinds: readonly DataKind[] = ALL_DATA_KINDS,
  ): Promise<CategoryData[]> {
    const wanted = new Set(kinds)
    const list = ALL_DATA_KINDS.filter((kind) => wanted.has(kind))
    return cached(
      'categories:' + ids.join('\u0000') + ':' + kindsKey(wanted),
      async (s) => {
        const data = await course(s)
        const known = ids.filter((id) => data.categories.some((c) => c.id === id))
        return Promise.all(known.map((id) => category(id, s, list)))
      },
      signal,
    )
  }

  function grammar(id: string, lang: Lang, signal?: AbortSignal): Promise<string> {
    return cached(
      'grammar:' + id + ':' + lang,
      async (s) => {
        const markdown = await getText('grammar/' + id + '.' + lang + '.md', s)
        return stripFrontMatter(markdown)
      },
      signal,
    )
  }

  function explainDictionaries(signal?: AbortSignal): Promise<{ endings: Endings; stems: Stems }> {
    return cached(
      'dictionaries',
      async (s) => {
        const [endings, stems] = await Promise.all([getJson<Endings>('endings.json', s), getJson<Stems>('stems.json', s)])
        return { endings, stems }
      },
      signal,
    )
  }

  function levels(signal?: AbortSignal): Promise<LevelsData> {
    return cached('levels', (s) => getJson<LevelsData>('levels.json', s), signal)
  }

  function levelTest(id: LevelId, signal?: AbortSignal): Promise<LevelTest> {
    return cached('leveltest:' + id, (s) => getJson<LevelTest>('leveltest/' + id + '.json', s), signal)
  }

  function cheatsheetIndex(signal?: AbortSignal): Promise<CheatsheetIndex> {
    return cached('cheatsheets', (s) => getJson<CheatsheetIndex>('cheatsheets/index.json', s), signal)
  }

  function cheatsheet(id: string, signal?: AbortSignal): Promise<Cheatsheet> {
    return cached('cheatsheet:' + id, (s) => getJson<Cheatsheet>('cheatsheets/' + id + '.json', s), signal)
  }

  function endingsDrill(signal?: AbortSignal): Promise<EndingsDrill> {
    return cached('endings-drill', (s) => getJson<EndingsDrill>('games/endings.json', s), signal)
  }

  return {
    course,
    category,
    allCategories,
    categories,
    words,
    grammar,
    explainDictionaries,
    levels,
    levelTest,
    cheatsheetIndex,
    cheatsheet,
    endingsDrill,
  }
}
