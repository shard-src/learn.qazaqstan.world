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

export interface DataClient {
  course(): Promise<Course>
  category(id: string): Promise<CategoryData>
  allCategories(): Promise<CategoryData[]>
  categories(ids: readonly string[]): Promise<CategoryData[]>
  /** Только слова тем, без морфем и викторин. */
  words(ids: readonly string[]): Promise<Word[]>
  /** Markdown раздела грамматики без шапки --- … ---. */
  grammar(id: string, lang: Lang): Promise<string>
  explainDictionaries(): Promise<{ endings: Endings; stems: Stems }>
  levels(): Promise<LevelsData>
  levelTest(id: LevelId): Promise<LevelTest>
  cheatsheetIndex(): Promise<CheatsheetIndex>
  cheatsheet(id: string): Promise<Cheatsheet>
  endingsDrill(): Promise<EndingsDrill>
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

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/

/** Снимает YAML-шапку в начале markdown-файла. */
function stripFrontMatter(markdown: string): string {
  const text = markdown.replace(/^\uFEFF/, '')
  return text.replace(FRONT_MATTER, '').trim()
}

export function createDataClient(opts: { base?: string; fetch?: typeof fetch } = {}): DataClient {
  const rawBase = opts.base ?? (import.meta.env.BASE_URL || '/') + 'data/'
  const base = rawBase.endsWith('/') ? rawBase : rawBase + '/'
  const fetcher: typeof fetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const cache = new Map<string, Promise<unknown>>()

  /** Кэширует промис по ключу; отклонённый промис удаляется из кэша. */
  function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const hit = cache.get(key)
    if (hit) return hit as Promise<T>
    const promise = Promise.resolve()
      .then(load)
      .catch((err: unknown) => {
        cache.delete(key)
        throw err
      })
    cache.set(key, promise)
    return promise
  }

  async function getJson<T>(path: string): Promise<T> {
    const res = await fetcher(base + path)
    if (!res.ok) throw new Error('Не удалось загрузить ' + path + ' (HTTP ' + res.status + ')')
    return (await res.json()) as T
  }

  async function getText(path: string): Promise<string> {
    const res = await fetcher(base + path)
    if (!res.ok) throw new Error('Не удалось загрузить ' + path + ' (HTTP ' + res.status + ')')
    return await res.text()
  }

  function course(): Promise<Course> {
    return cached('course', () => getJson<Course>('course.json'))
  }

  function category(id: string): Promise<CategoryData> {
    return cached('category:' + id, async () => {
      // Файлы morph и quiz лежат по грамматической теме категории, а не по её id.
      const data = await course()
      const cat = data.categories.find((c) => c.id === id)
      const topic = cat ? cat.grammar : id
      const [words, morphFile, quizFile] = await Promise.all([
        wordsOf(id),
        getJson<MorphFile>('morph/' + topic + '.json'),
        getJson<QuizFile>('quiz/' + topic + '.json'),
      ])
      return { id, words, morph: morphFile.items, quiz: quizFile.items }
    })
  }

  function wordsOf(id: string): Promise<Word[]> {
    return cached('words:' + id, async () => {
      const file = await getJson<WordsFile>('words/' + id + '.json')
      return file.words.map((w) => ({ ...w, id: id + ':' + w.kk, catId: id }))
    })
  }

  /** Слова тем из списка id; неизвестные id пропускаются. */
  function words(ids: readonly string[]): Promise<Word[]> {
    return course()
      .then((data) => {
        const known = ids.filter((id) => data.categories.some((c) => c.id === id))
        return Promise.all(known.map((id) => wordsOf(id)))
      })
      .then((lists) => lists.flat())
  }

  function allCategories(): Promise<CategoryData[]> {
    return course().then((data) => Promise.all(data.categories.map((c) => category(c.id))))
  }

  /** Темы из списка id; неизвестные id пропускаются. */
  function categories(ids: readonly string[]): Promise<CategoryData[]> {
    return course().then((data) => {
      const known = ids.filter((id) => data.categories.some((c) => c.id === id))
      return Promise.all(known.map((id) => category(id)))
    })
  }

  function grammar(id: string, lang: Lang): Promise<string> {
    return cached('grammar:' + id + ':' + lang, async () => {
      const markdown = await getText('grammar/' + id + '.' + lang + '.md')
      return stripFrontMatter(markdown)
    })
  }

  function explainDictionaries(): Promise<{ endings: Endings; stems: Stems }> {
    return cached('dictionaries', async () => {
      const [endings, stems] = await Promise.all([getJson<Endings>('endings.json'), getJson<Stems>('stems.json')])
      return { endings, stems }
    })
  }

  function levels(): Promise<LevelsData> {
    return cached('levels', () => getJson<LevelsData>('levels.json'))
  }

  function levelTest(id: LevelId): Promise<LevelTest> {
    return cached('leveltest:' + id, () => getJson<LevelTest>('leveltest/' + id + '.json'))
  }

  function cheatsheetIndex(): Promise<CheatsheetIndex> {
    return cached('cheatsheets', () => getJson<CheatsheetIndex>('cheatsheets/index.json'))
  }

  function cheatsheet(id: string): Promise<Cheatsheet> {
    return cached('cheatsheet:' + id, () => getJson<Cheatsheet>('cheatsheets/' + id + '.json'))
  }

  function endingsDrill(): Promise<EndingsDrill> {
    return cached('endings-drill', () => getJson<EndingsDrill>('games/endings.json'))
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
