import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDataClient } from './data'
import type { Course, Endings, Stems } from './types'

const DATA_ROOT = fileURLToPath(new URL('../../data/', import.meta.url))
const BASE = 'https://trainer.test/data/'

function textResponse(body: string, status = 200, type = 'application/json'): Response {
  return new Response(body, { status, headers: { 'content-type': type } })
}

/** Подставной fetch, читающий реальные файлы из data/ через node:fs. */
function createStub() {
  const calls: string[] = []
  const fetchStub: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push(url)
    if (!url.startsWith(BASE)) return textResponse('bad base', 400, 'text/plain')
    const rel = decodeURIComponent(url.slice(BASE.length))
    try {
      const body = await readFile(path.join(DATA_ROOT, rel), 'utf8')
      return textResponse(body, 200, rel.endsWith('.json') ? 'application/json' : 'text/markdown; charset=utf-8')
    } catch {
      return textResponse('not found', 404, 'text/plain')
    }
  }
  return { calls, fetchStub }
}

describe('createDataClient', () => {
  it('course(): читает курс и кэширует промис', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const course: Course = await client.course()
    expect(course.version).toBe(1)
    expect(course.lessonSize).toBe(25)
    expect(course.lessonsPerCategory).toBe(4)
    expect(course.categories).toHaveLength(27)
    expect(course.grammar.length).toBeGreaterThanOrEqual(27)
    expect(calls).toEqual([BASE + 'course.json'])
    const again = await client.course()
    expect(again).toBe(course)
    expect(calls).toHaveLength(1)
  })

  it('allCategories(): 27 тем по 100 слов с ru и en, id и catId у слов; кэш не повторяет запросы', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const cats = await client.allCategories()
    expect(cats).toHaveLength(27)
    expect(new Set(cats.map((c) => c.id)).size).toBe(27)

    let total = 0
    for (const cat of cats) {
      expect(cat.id.length).toBeGreaterThan(0)
      expect(cat.words).toHaveLength(100)
      expect(cat.morph.length).toBeGreaterThan(0)
      expect(cat.quiz.length).toBeGreaterThan(0)
      for (const w of cat.words) {
        expect(w.catId).toBe(cat.id)
        expect(w.id).toBe(cat.id + ':' + w.kk.toLowerCase())
        expect(w.kk.trim().length).toBeGreaterThan(0)
        expect(w.ex.trim().length).toBeGreaterThan(0)
        expect(w.ru.w.trim().length).toBeGreaterThan(0)
        expect(w.ru.ex.trim().length).toBeGreaterThan(0)
        expect(w.en.w.trim().length).toBeGreaterThan(0)
        expect(w.en.ex.trim().length).toBeGreaterThan(0)
      }
      total += cat.words.length
    }
    expect(total).toBe(2700)

    // 1 запрос course.json + по 3 файла (words, morph, quiz) на тему
    expect(calls).toHaveLength(1 + 27 * 3)
    expect(calls).toContain(BASE + 'course.json')

    // morph и quiz лежат по грамматической теме категории: greetings -> intro
    const greetings = cats.find((c) => c.id === 'greetings')
    expect(greetings).toBeDefined()
    expect(greetings?.morph).toHaveLength(8)
    expect(greetings?.quiz).toHaveLength(4)
    expect(calls).toContain(BASE + 'morph/intro.json')
    expect(calls).toContain(BASE + 'quiz/intro.json')
    expect(calls).not.toContain(BASE + 'morph/greetings.json')
    expect(calls).not.toContain(BASE + 'quiz/greetings.json')

    // слова получили переводы и примеры обоих языков
    const hello = greetings?.words.find((w) => w.kk === 'Сәлем')
    expect(hello).toBeDefined()
    expect(hello?.ru.w).toBe('Привет')
    expect(hello?.en.w).toBe('hi')

    const before = calls.length
    const cached = await client.category('greetings')
    expect(cached).toBe(greetings)
    expect(calls).toHaveLength(before)
    await client.allCategories()
    expect(calls).toHaveLength(before)
  })

  it('words(): только слова тем, без морфем и викторин; неизвестные id пропускаются', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const list = await client.words(['greetings', 'nope', 'family'])
    expect(list).toHaveLength(200)
    expect(list.filter((w) => w.catId === 'greetings')).toHaveLength(100)
    expect(list.filter((w) => w.catId === 'family')).toHaveLength(100)
    expect(list.every((w) => w.id === w.catId + ':' + w.kk.toLowerCase())).toBe(true)
    expect(calls).toEqual([BASE + 'course.json', BASE + 'words/greetings.json', BASE + 'words/family.json'])
    // повторный вызов берёт слова из кэша
    await client.words(['greetings'])
    expect(calls).toHaveLength(3)
  })

  it('levels() и levelTest(): уровни и банк вопросов, кэш не повторяет запросы', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const levels = await client.levels()
    expect(levels.levels.map((l) => l.id)).toEqual(['a1', 'a2', 'b1', 'b2', 'c1', 'c2'])
    expect(levels.levels.filter((l) => l.kaztest).map((l) => l.id)).toEqual(['a1', 'a2', 'b1', 'b2', 'c1'])
    const test = await client.levelTest('a1')
    expect(test.id).toBe('a1')
    expect(test.size).toBe(20)
    expect(test.pass).toBe(70)
    expect(test.items.length).toBeGreaterThanOrEqual(40)
    expect(new Set(test.items.map((i) => i.id)).size).toBe(test.items.length)
    expect(calls).toEqual([BASE + 'levels.json', BASE + 'leveltest/a1.json'])
    expect(await client.levels()).toBe(levels)
    expect(await client.levelTest('a1')).toBe(test)
    expect(calls).toHaveLength(2)
  })

  it('cheatsheetIndex() и cheatsheet(): список листов и сам лист', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const index = await client.cheatsheetIndex()
    expect(index.items.length).toBeGreaterThan(0)
    for (const item of index.items) {
      expect(['a1', 'a2', 'b1', 'b2', 'c1']).toContain(item.level)
    }
    const first = index.items[0]
    const sheet = await client.cheatsheet(first.id)
    expect(sheet.id).toBe(first.id)
    expect(sheet.level).toBe(first.level)
    expect(sheet.blocks.length).toBeGreaterThanOrEqual(2)
    expect(sheet.drill.length).toBeGreaterThanOrEqual(5)
    expect(calls).toEqual([BASE + 'cheatsheets/index.json', BASE + 'cheatsheets/' + first.id + '.json'])
  })

  it('endingsDrill(): записи для игры «Окончания»', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const drill = await client.endingsDrill()
    expect(drill.id).toBe('endings')
    expect(drill.items.length).toBeGreaterThanOrEqual(80)
    expect(calls).toEqual([BASE + 'games/endings.json'])
  })

  it('grammar(): снимает шапку --- … --- и кэширует по языку', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const ru = await client.grammar('intro', 'ru')
    expect(ru.startsWith('---')).toBe(false)
    expect(ru).not.toContain('id: intro')
    expect(ru.startsWith('Личные местоимения')).toBe(true)
    expect(ru).toContain('Мен студентпін.')

    const en = await client.grammar('intro', 'en')
    expect(en.startsWith('---')).toBe(false)
    expect(en).not.toContain('id: intro')
    expect(en.startsWith('Personal pronouns')).toBe(true)
    expect(en).toContain('Мен студентпін.')

    expect(calls).toEqual([BASE + 'grammar/intro.ru.md', BASE + 'grammar/intro.en.md'])
    expect(await client.grammar('intro', 'ru')).toBe(ru)
    expect(calls).toHaveLength(2)
  })

  it('explainDictionaries(): возвращает endings и stems и кэширует их', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    const { endings, stems }: { endings: Endings; stems: Stems } = await client.explainDictionaries()
    expect(endings.groups.length).toBeGreaterThan(0)
    expect(endings.groups[0].forms.length).toBeGreaterThan(0)
    expect(stems.stems.length).toBeGreaterThan(0)
    expect(stems.stems[0].kk.length).toBeGreaterThan(0)
    expect(calls).toEqual([BASE + 'endings.json', BASE + 'stems.json'])
    const again = await client.explainDictionaries()
    expect(again.endings).toBe(endings)
    expect(calls).toHaveLength(2)
  })

  it('неудачный запрос не кэшируется: повтор снова идёт в сеть, а затем может удаться', async () => {
    const { calls, fetchStub } = createStub()
    const client = createDataClient({ base: BASE, fetch: fetchStub })
    await expect(client.grammar('nope', 'ru')).rejects.toThrow()
    expect(calls).toEqual([BASE + 'grammar/nope.ru.md'])
    await expect(client.grammar('nope', 'ru')).rejects.toThrow()
    expect(calls).toHaveLength(2)

    await expect(client.category('nope')).rejects.toThrow()
    const afterFail = calls.length
    await expect(client.category('nope')).rejects.toThrow()
    expect(calls.length).toBeGreaterThan(afterFail)

    // Первый ответ 500, второй — успешный: ошибка не застряла в кэше.
    let failFirst = true
    const seen: string[] = []
    const flaky: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      seen.push(url)
      if (url.endsWith('course.json') && failFirst) {
        failFirst = false
        return textResponse('fail', 500, 'text/plain')
      }
      return fetchStub(input, init)
    }
    const flakyClient = createDataClient({ base: BASE, fetch: flaky })
    await expect(flakyClient.course()).rejects.toThrow(/500/)
    const course = await flakyClient.course()
    expect(course.categories).toHaveLength(27)
    expect(seen.filter((u) => u.endsWith('course.json'))).toHaveLength(2)
  })

  it('база без завершающего слэша и база по умолчанию дают корректные пути', async () => {
    const first = createStub()
    const noSlash = createDataClient({ base: BASE.slice(0, -1), fetch: first.fetchStub })
    await noSlash.course()
    expect(first.calls).toEqual([BASE + 'course.json'])

    const seen: string[] = []
    const anyFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      seen.push(url)
      return textResponse(JSON.stringify({ version: 1, lessonSize: 25, lessonsPerCategory: 4, categories: [], grammar: [] }))
    }
    const byDefault = createDataClient({ fetch: anyFetch })
    await byDefault.course()
    expect(seen).toHaveLength(1)
    expect(seen[0].endsWith('data/course.json')).toBe(true)
  })

  it('зависший запрос отклоняется по таймауту понятной ошибкой и не остаётся в кэше', async () => {
    const seen: string[] = []
    const signals: (AbortSignal | null | undefined)[] = []
    let hang = true
    const hangOnce: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      seen.push(url)
      signals.push(init?.signal)
      if (hang) {
        hang = false
        // Запрос «завис»: не отвечает и не слушает отмену — таймаут всё равно должен сработать.
        return new Promise<Response>(() => {})
      }
      return Promise.resolve(
        textResponse(JSON.stringify({ version: 1, lessonSize: 25, lessonsPerCategory: 4, categories: [], grammar: [] })),
      )
    }
    const client = createDataClient({ base: BASE, fetch: hangOnce, timeoutMs: 25 })
    await expect(client.course()).rejects.toThrow(/превышено время ожидания/)
    expect(seen).toHaveLength(1)
    // Зависший запрос получил сигнал отмены от таймаута.
    expect(signals[0]?.aborted).toBe(true)
    // Ошибка не застряла в кэше: повтор снова идёт в сеть и может удаться.
    const course = await client.course()
    expect(course.version).toBe(1)
    expect(seen).toHaveLength(2)
  })

  it('AbortSignal отменяет запрос; отменённый промис не кэшируется', async () => {
    const controller = new AbortController()
    const calls: string[] = []
    const waiters: { signal?: AbortSignal; resolve: (res: Response) => void }[] = []
    const abortable: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push(url)
      return new Promise<Response>((resolve, reject) => {
        const fail = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        const signal = init?.signal ?? undefined
        if (signal?.aborted) {
          fail()
          return
        }
        signal?.addEventListener('abort', fail, { once: true })
        waiters.push({ signal, resolve })
      })
    }
    const client = createDataClient({ base: BASE, fetch: abortable })

    // Уже отменённый сигнал даже не доходит до сети.
    const abortedBefore = new AbortController()
    abortedBefore.abort()
    await expect(client.course(abortedBefore.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls).toHaveLength(0)

    const request = client.course(controller.signal)
    await new Promise((r) => setTimeout(r, 0))
    expect(waiters).toHaveLength(1)
    const requestSignal = waiters[0]?.signal
    controller.abort()
    await expect(request).rejects.toMatchObject({ name: 'AbortError' })
    expect(requestSignal?.aborted).toBe(true)

    // Отменённый запрос не в кэше: повтор снова идёт в сеть.
    const retry = client.course()
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toHaveLength(2)
    waiters[1]?.resolve(
      textResponse(JSON.stringify({ version: 1, lessonSize: 25, lessonsPerCategory: 4, categories: [], grammar: [] })),
    )
    await expect(retry).resolves.toMatchObject({ version: 1 })
  })

  it('отмена одного ожидающего не ломает общий запрос, пока его ждёт другой', async () => {
    const first = new AbortController()
    const second = new AbortController()
    const calls: string[] = []
    const waiters: { signal?: AbortSignal; resolve: (res: Response) => void }[] = []
    const shared: typeof fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push(url)
      return new Promise<Response>((resolve, reject) => {
        const fail = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        const signal = init?.signal ?? undefined
        if (signal?.aborted) {
          fail()
          return
        }
        signal?.addEventListener('abort', fail, { once: true })
        waiters.push({ signal, resolve })
      })
    }
    const client = createDataClient({ base: BASE, fetch: shared })
    const a = client.course(first.signal)
    const b = client.course(second.signal)
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toHaveLength(1)

    first.abort()
    await expect(a).rejects.toMatchObject({ name: 'AbortError' })
    // Общий запрос ещё нужен второму ожидающему — не отменяем.
    expect(waiters[0]?.signal?.aborted).toBe(false)

    waiters[0]?.resolve(
      textResponse(JSON.stringify({ version: 1, lessonSize: 25, lessonsPerCategory: 4, categories: [], grammar: [] })),
    )
    await expect(b).resolves.toMatchObject({ version: 1 })
    expect(calls).toHaveLength(1)
  })
})
