import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import {
  AUDIO_CACHE,
  AUDIO_CACHE_LIMIT,
  AUDIO_TIMEOUT_MS,
  DATA_CACHE,
  OFFLINE_STUB_EN,
  OFFLINE_STUB_RU,
  PAGES_CACHE,
  WARM_YIELD_MS,
  buildServiceWorkerScript,
  shellCacheName,
} from './sw-core.js'

// Настоящие таймеры для страховки тестов: сами тесты с таймаутом SW работают на фейковых.
const realSetTimeout = setTimeout
const realClearTimeout = clearTimeout

/** Страховка от зависания теста: отклоняет ожидание через ms реального времени. */
function withRealDeadline<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = realSetTimeout(() => reject(new Error(label)), ms)
    promise.then(
      (value) => {
        realClearTimeout(timer)
        resolve(value)
      },
      (error) => {
        realClearTimeout(timer)
        reject(error)
      },
    )
  })
}

const SCOPE = 'https://learn.example/sub/'
const HERE = path.dirname(fileURLToPath(import.meta.url))

interface FakeResponseInit {
  status?: number
  type?: string
  contentType?: string
  location?: string
  headers?: Record<string, string>
}

class FakeHeaders {
  private readonly values: Map<string, string>
  constructor(init: Record<string, string>) {
    this.values = new Map(Object.entries(init).map(([k, v]) => [k.toLowerCase(), v]))
  }
  get(name: string): string | null {
    return this.values.get(name.toLowerCase()) ?? null
  }
}

class FakeResponse {
  status: number
  ok: boolean
  type: string
  headers: FakeHeaders
  body: string
  location: string | null
  constructor(body = '', init: FakeResponseInit = {}) {
    const status = init.status ?? 200
    this.status = status
    this.ok = status >= 200 && status < 300
    this.type = init.type ?? 'basic'
    const headers: Record<string, string> = { ...(init.headers ?? {}) }
    if (init.contentType) headers['content-type'] = init.contentType
    this.headers = new FakeHeaders(headers)
    this.body = body
    this.location = init.location ?? null
  }
  text(): Promise<string> {
    return Promise.resolve(this.body)
  }
  clone(): FakeResponse {
    return new FakeResponse(this.body, {
      status: this.status,
      type: this.type,
      contentType: this.headers.get('content-type') ?? undefined,
      location: this.location ?? undefined,
    })
  }
  static redirect(url: string, status = 302): FakeResponse {
    return new FakeResponse('', { status, contentType: '', location: url })
  }
  static error(): FakeResponse {
    return new FakeResponse('', { status: 0, type: 'error', contentType: '' })
  }
}

class FakeRequest {
  url: string
  constructor(url: string, _init?: unknown) {
    this.url = url
  }
}

type FetchHandler = (url: string, init?: { signal?: AbortSignal }) => Promise<FakeResponse> | FakeResponse

interface FakeWindowClient {
  url: string
  focus?: () => Promise<unknown>
}

interface SwHarnessOptions {
  version?: string
  scope?: string
  precache?: string[]
  warm?: string[]
  seo?: string
  fetch?: FetchHandler
  failOn?: string[]
  navigator?: Record<string, unknown>
  windows?: FakeWindowClient[]
}

function contentTypeFor(url: string): string {
  if (url.endsWith('.html') || url.endsWith('/')) return 'text/html; charset=utf-8'
  if (url.endsWith('.js')) return 'text/javascript; charset=utf-8'
  if (url.endsWith('.css')) return 'text/css; charset=utf-8'
  if (url.endsWith('.json') || url.endsWith('.webmanifest')) return 'application/json'
  if (url.endsWith('.svg')) return 'image/svg+xml'
  if (url.endsWith('.png')) return 'image/png'
  if (url.endsWith('.mp3')) return 'audio/mpeg'
  return 'application/octet-stream'
}

/** Мини-окружение service worker: кэши в памяти, фейковые Request/Response и перехват событий. */
function createSw(options: SwHarnessOptions = {}) {
  const version = options.version ?? 'ver1'
  const scope = options.scope ?? SCOPE
  const precache = options.precache ?? ['index.html']
  const warm = options.warm ?? []
  const failOn = new Set(options.failOn ?? [])
  const stubHtml = (url: string) =>
    url.endsWith('/' + OFFLINE_STUB_EN)
      ? '<!doctype html><html lang="en"><head><title>stub-en</title></head><body><main><h1>Offline</h1><a href="./">Open the trainer</a></main></body></html>'
      : '<!doctype html><html lang="ru"><head><title>stub-ru</title></head><body><main><h1>Нет сети</h1><a href="./">Открыть тренажёр</a></main></body></html>'
  let fetchHandler: FetchHandler =
    options.fetch ??
    ((url) =>
      new FakeResponse(url.endsWith('/offline.html') ? stubHtml(url) : 'ok', {
        status: 200,
        contentType: contentTypeFor(url),
      }))
  const cacheMap = new Map<string, Map<string, FakeResponse>>()
  const fetchUrl = async (url: string, init?: { signal?: AbortSignal }): Promise<FakeResponse> => fetchHandler(url, init)
  const openCache = (name: string): Map<string, FakeResponse> => {
    let store = cacheMap.get(name)
    if (!store) {
      store = new Map()
      cacheMap.set(name, store)
    }
    return store
  }
  const caches = {
    async open(name: string) {
      const store = openCache(name)
      return {
        async match(url: string | { url: string }) {
          const key = typeof url === 'string' ? url : url.url
          const hit = store.get(key)
          return hit ? hit.clone() : undefined
        },
        async put(url: string | { url: string }, response: FakeResponse) {
          const key = typeof url === 'string' ? url : url.url
          store.set(key, response)
        },
        async add(request: FakeRequest) {
          if (failOn.has(request.url)) throw new TypeError('Failed to fetch')
          const response = await fetchUrl(request.url)
          if (!response.ok) throw new TypeError('Failed to fetch')
          store.set(request.url, response)
        },
        async keys() {
          return [...store.keys()].map((url) => new FakeRequest(url))
        },
        async delete(url: string | { url: string }) {
          const key = typeof url === 'string' ? url : url.url
          return store.delete(key)
        },
      }
    },
    async keys() {
      return [...cacheMap.keys()]
    },
    async delete(name: string) {
      return cacheMap.delete(name)
    },
  }
  const handlers: Record<string, Array<(event: unknown) => void>> = {}
  let skipped = false
  const windows = options.windows ?? []
  const openWindowCalls: string[] = []
  const matchAllCalls: Array<Record<string, unknown>> = []
  const self = {
    registration: { scope },
    navigator: options.navigator ?? { onLine: false },
    clients: {
      claim: async () => undefined,
      matchAll: async (query: Record<string, unknown> = {}) => {
        matchAllCalls.push(query)
        if (query.type !== undefined && query.type !== 'window') return []
        return windows
      },
      openWindow: async (url: string) => {
        openWindowCalls.push(url)
        return null
      },
    },
    skipWaiting: () => {
      skipped = true
    },
    addEventListener(type: string, fn: (event: unknown) => void) {
      const list = handlers[type] ?? []
      list.push(fn)
      handlers[type] = list
    },
  }
  const core = readFileSync(path.join(HERE, 'sw-core.js'), 'utf8')
  const template = readFileSync(path.join(HERE, 'sw-template.js'), 'utf8')
  const script = buildServiceWorkerScript({ version, precache, warm, core, template, seo: options.seo ?? '' })
  // fetch с поддержкой AbortSignal: fetchWithTimeout обрывает зависший запрос по signal.
  const fetchWithSignal = (input: string | FakeRequest, init?: { signal?: AbortSignal }) => {
    const url = typeof input === 'string' ? input : input.url
    const signal = init && init.signal
    if (!signal) return fetchUrl(url, init)
    return new Promise<FakeResponse>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error('Aborted'))
        return
      }
      signal.addEventListener('abort', () => reject(new Error('Aborted')))
      fetchUrl(url, init).then(resolve, reject)
    })
  }
  const context = vm.createContext({
    self,
    caches,
    fetch: fetchWithSignal,
    Request: FakeRequest,
    Response: FakeResponse,
    URL,
    setTimeout,
    clearTimeout,
    AbortController,
    TextEncoder,
    console,
  })
  vm.runInContext(script, context)

  const waitEvents = async (type: string) => {
    const waits: Array<Promise<unknown>> = []
    for (const fn of handlers[type] ?? []) {
      fn({ waitUntil: (p: Promise<unknown>) => waits.push(p) })
    }
    await Promise.all(waits)
  }
  const navigate = async (url: string): Promise<FakeResponse> => {
    const box: { response: Promise<FakeResponse> | null } = { response: null }
    const request = { url, method: 'GET', mode: 'navigate' }
    for (const fn of handlers.fetch ?? []) {
      fn({
        request,
        respondWith: (p: Promise<FakeResponse>) => {
          box.response = p
        },
      })
    }
    if (!box.response) throw new Error('fetch не перехвачен')
    return box.response
  }
  // Запрос статики (seo.css, assets/**): идёт в handleShell.
  const fetchAsset = async (url: string): Promise<FakeResponse> => {
    const box: { response: Promise<FakeResponse> | null } = { response: null }
    const request = { url, method: 'GET', mode: 'cors' }
    for (const fn of handlers.fetch ?? []) {
      fn({
        request,
        respondWith: (p: Promise<FakeResponse>) => {
          box.response = p
        },
      })
    }
    if (!box.response) throw new Error('fetch не перехвачен')
    return box.response
  }
  // Клик по уведомлению: событие notificationclick с уведомлением и waitUntil.
  const clickNotification = async (): Promise<{ closed: boolean }> => {
    const notification = {
      closed: false,
      close: () => {
        notification.closed = true
      },
    }
    const waits: Array<Promise<unknown>> = []
    for (const fn of handlers.notificationclick ?? []) {
      fn({ notification, waitUntil: (p: Promise<unknown>) => waits.push(p) })
    }
    await Promise.all(waits)
    return notification
  }
  return {
    install: () => waitEvents('install'),
    activate: () => waitEvents('activate'),
    navigate,
    fetchAsset,
    clickNotification,
    cacheMap,
    openWindowCalls,
    matchAllCalls,
    setFetch: (fn: FetchHandler) => {
      fetchHandler = fn
    },
    skipped: () => skipped,
  }
}

describe('шаблон service worker: установка, навигация и активация', () => {
  it('установка устойчива: один недоступный файл не отменяет precache остальных', async () => {
    const sw = createSw({
      precache: ['index.html', 'assets/app.js', 'assets/bad.js'],
      failOn: [SCOPE + 'assets/bad.js'],
    })
    await expect(sw.install()).resolves.toBeUndefined()
    const shell = sw.cacheMap.get(shellCacheName('ver1'))
    expect(shell?.has(SCOPE + 'index.html')).toBe(true)
    expect(shell?.has(SCOPE + 'assets/app.js')).toBe(true)
    expect(shell?.has(SCOPE + 'assets/bad.js')).toBe(false)
    // обновление по-прежнему только по кнопке: install не вызывает skipWaiting
    expect(sw.skipped()).toBe(false)
  })

  it('404 HTML не попадает в кэш страниц: офлайн-повтор показывает заглушку, а не закэшированную 404', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    const pageUrl = SCOPE + 'grammar/dative/'
    sw.setFetch(() => new FakeResponse('<html>404</html>', { status: 404, contentType: 'text/html' }))
    const online = await sw.navigate(pageUrl)
    expect(online.status).toBe(404)
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(pageUrl) ?? false).toBe(false)
    // офлайн: непосещённая статическая страница получает заглушку, а не закэшированную 404
    sw.setFetch(() => {
      throw new TypeError('offline')
    })
    const offline = await sw.navigate(pageUrl)
    expect(offline.status).toBe(200)
    expect(offline.body).toContain('lang="ru"')
    expect(offline.body).not.toContain('404')
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(pageUrl) ?? false).toBe(false)
  })

  it('успешная 200-страница кэшируется и офлайн открывается из кэша, а не заглушкой', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    const pageUrl = SCOPE + 'grammar/dative/'
    sw.setFetch(() => new FakeResponse('<html>dative</html>', { status: 200, contentType: 'text/html' }))
    const online = await sw.navigate(pageUrl)
    expect(online.status).toBe(200)
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(pageUrl)).toBe(true)
    sw.setFetch(() => {
      throw new TypeError('offline')
    })
    const offline = await sw.navigate(pageUrl)
    expect(offline.status).toBe(200)
    expect(offline.body).toBe('<html>dative</html>')
  })

  it('5xx не кэшируется, офлайн отдаёт заглушку для SEO-страницы и index.html для оболочки', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    sw.setFetch(() => new FakeResponse('<html>502</html>', { status: 502, contentType: 'text/html' }))
    const failed = await sw.navigate(SCOPE + 'unknown/page/')
    expect(failed.status).toBe(200)
    expect(failed.body).toContain('lang="ru"')
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(SCOPE + 'unknown/page/') ?? false).toBe(false)
    sw.setFetch(() => {
      throw new TypeError('offline')
    })
    const shellNav = await sw.navigate(SCOPE)
    expect(shellNav.status).toBe(200)
    expect(shellNav.body).toBe('ok')
  })

  it('установка кладёт в новый кэш текущий seo.css, а не старый из прошлого кэша', async () => {
    const sw = createSw({ precache: ['index.html'], seo: 'body{background:rgb(1,2,3)}' })
    const oldStore = new Map<string, FakeResponse>()
    sw.cacheMap.set(shellCacheName('old'), oldStore)
    oldStore.set(SCOPE + 'seo.css', new FakeResponse('body{color:red}', { status: 200, contentType: 'text/css' }))
    await sw.install()
    await sw.activate()
    expect(sw.cacheMap.has(shellCacheName('old'))).toBe(false)
    const current = sw.cacheMap.get(shellCacheName('ver1'))
    expect(current?.get(SCOPE + 'seo.css')?.body).toBe('body{background:rgb(1,2,3)}')
  })

  it('содержимое seo.css изменилось → старый файл не переносится, промах тянет свежий из сети', async () => {
    const sw = createSw({ precache: ['index.html'], seo: '' })
    const oldStore = new Map<string, FakeResponse>()
    sw.cacheMap.set(shellCacheName('old'), oldStore)
    oldStore.set(SCOPE + 'seo.css', new FakeResponse('body{color:red}', { status: 200, contentType: 'text/css' }))
    await sw.install()
    await sw.activate()
    expect(sw.cacheMap.has(shellCacheName('old'))).toBe(false)
    expect(sw.cacheMap.get(shellCacheName('ver1'))?.has(SCOPE + 'seo.css')).toBe(false)
    sw.setFetch(() => new FakeResponse('body{background:rgb(1,2,3)}', { status: 200, contentType: 'text/css' }))
    const fresh = await sw.fetchAsset(SCOPE + 'seo.css')
    expect(fresh.status).toBe(200)
    expect(fresh.body).toBe('body{background:rgb(1,2,3)}')
    expect(sw.cacheMap.get(shellCacheName('ver1'))?.get(SCOPE + 'seo.css')?.body).toBe('body{background:rgb(1,2,3)}')
  })

  it('активация переносит недостающий index.html из старого кэша, если установка его не скачала', async () => {
    const sw = createSw({
      precache: ['index.html', 'assets/app.js'],
      failOn: [SCOPE + 'index.html', SCOPE + 'assets/app.js'],
    })
    const oldStore = new Map<string, FakeResponse>()
    sw.cacheMap.set(shellCacheName('old'), oldStore)
    oldStore.set(SCOPE + 'index.html', new FakeResponse('<html>old</html>', { status: 200, contentType: 'text/html' }))
    oldStore.set(SCOPE + 'assets/app.js', new FakeResponse('app', { status: 200, contentType: 'text/javascript' }))
    await sw.install()
    expect(sw.cacheMap.get(shellCacheName('ver1'))?.has(SCOPE + 'index.html')).toBe(false)
    await sw.activate()
    const current = sw.cacheMap.get(shellCacheName('ver1'))
    expect(current?.get(SCOPE + 'index.html')?.body).toBe('<html>old</html>')
    expect(current?.get(SCOPE + 'assets/app.js')?.body).toBe('app')
    expect(sw.cacheMap.has(shellCacheName('old'))).toBe(false)
  })
})

describe('шаблон service worker: офлайн-заглушка для непосещённой статической страницы', () => {
  const offline = () => {
    throw new TypeError('offline')
  }

  it('непосещённая статическая страница офлайн → русская заглушка с <base> корня области действия', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    sw.setFetch(offline)
    const response = await sw.navigate(SCOPE + 'grammar/harmony/')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.body).toContain('lang="ru"')
    expect(response.body).toContain('<base href="' + SCOPE + '" />')
    expect(response.body).toContain('href="./"')
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(SCOPE + 'grammar/harmony/') ?? false).toBe(false)
  })

  it('/en/… офлайн → английская заглушка', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    sw.setFetch(offline)
    const response = await sw.navigate(SCOPE + 'en/grammar/harmony/')
    expect(response.status).toBe(200)
    expect(response.body).toContain('lang="en"')
    expect(response.body).toContain('Open the trainer')
    expect(response.body).toContain('<base href="' + SCOPE + '" />')
  })

  it('маршруты приложения (корень и index.html) офлайн получают оболочку, а не заглушку', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    sw.setFetch(offline)
    const root = await sw.navigate(SCOPE)
    expect(root.status).toBe(200)
    expect(root.body).toBe('ok')
    const index = await sw.navigate(SCOPE + 'index.html')
    expect(index.status).toBe(200)
    expect(index.body).toBe('ok')
  })

  it('без заглушек офлайн-корень, index.html и корень с query отдаются из SHELL_CACHE без редиректа (страховка от петли)', async () => {
    const sw = createSw({
      precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN],
      failOn: [SCOPE + OFFLINE_STUB_RU, SCOPE + OFFLINE_STUB_EN],
    })
    await sw.install()
    sw.setFetch(offline)
    for (const url of [SCOPE, SCOPE + 'index.html', SCOPE + '?q=1']) {
      const response = await sw.navigate(url)
      expect(response.status, url).toBe(200)
      expect(response.location, url).toBeNull()
      expect(response.body, url).toBe('ok')
    }
  })

  it('онлайн-переход на файл заглушки не кэмит его как посещённую страницу', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    sw.setFetch((url) => new FakeResponse('<html>network ' + url + '</html>', { status: 200, contentType: 'text/html' }))
    const ru = await sw.navigate(SCOPE + OFFLINE_STUB_RU)
    expect(ru.body).toContain('network ' + SCOPE + OFFLINE_STUB_RU)
    const en = await sw.navigate(SCOPE + OFFLINE_STUB_EN)
    expect(en.body).toContain('network ' + SCOPE + OFFLINE_STUB_EN)
    const pages = sw.cacheMap.get(PAGES_CACHE)
    expect(pages?.has(SCOPE + OFFLINE_STUB_RU) ?? false).toBe(false)
    expect(pages?.has(SCOPE + OFFLINE_STUB_EN) ?? false).toBe(false)
  })

  it('если установка не докачала заглушку, офлайн-переход на вложенный адрес возвращает на корень области действия', async () => {
    const sw = createSw({
      precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN],
      failOn: [SCOPE + OFFLINE_STUB_RU, SCOPE + OFFLINE_STUB_EN],
    })
    await sw.install()
    sw.setFetch(offline)
    // Обе локали и вложенный адрес: редирект на корень, а не index.html как есть.
    const ru = await sw.navigate(SCOPE + 'grammar/converb/')
    expect(ru.status).toBe(302)
    expect(ru.location).toBe(SCOPE)
    const en = await sw.navigate(SCOPE + 'en/grammar/converb/')
    expect(en.status).toBe(302)
    expect(en.location).toBe(SCOPE)
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(SCOPE + 'grammar/converb/') ?? false).toBe(false)
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(SCOPE + 'en/grammar/converb/') ?? false).toBe(false)
  })

  it('без заглушки и без index.html офлайн — ошибка сети (Response.error)', async () => {
    const sw = createSw({
      precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN],
      failOn: [SCOPE + 'index.html', SCOPE + OFFLINE_STUB_RU, SCOPE + OFFLINE_STUB_EN],
    })
    await sw.install()
    sw.setFetch(offline)
    const response = await sw.navigate(SCOPE + 'grammar/converb/')
    expect(response.status).toBe(0)
    expect(response.type).toBe('error')
  })

  it('scope с кавычками, & и <script> экранируется в <base>, разметка не ломается', async () => {
    const badScope = 'https://learn.example/sub/&"><script>alert(1)</script>/'
    const sw = createSw({ scope: badScope, precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    sw.setFetch(offline)
    const target = new URL('grammar/converb/', badScope).href
    const response = await sw.navigate(target)
    expect(response.status).toBe(200)
    const base = response.body.match(/<base href="([^"]*)" \/>/)?.[1]
    expect(base).toBe('https://learn.example/sub/&amp;&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;/')
    // Сырой <script> и неэкранированные кавычки/& в атрибут не попадают.
    expect(response.body).not.toContain('<script>')
    expect(response.body).not.toContain('&"><')
    // Значение атрибута, каким его увидит HTML-парсер (сущности декодируются обратно).
    const decoded = (base ?? '')
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
    expect(decoded).toBe(badScope)
    expect(new URL('./', decoded).origin).toBe('https://learn.example')
  })

  it('прямой офлайн-переход на файл заглушки отдаёт её же с <base> области действия', async () => {
    const sw = createSw({ precache: ['index.html', OFFLINE_STUB_RU, OFFLINE_STUB_EN] })
    await sw.install()
    sw.setFetch(offline)
    const response = await sw.navigate(SCOPE + OFFLINE_STUB_EN)
    expect(response.status).toBe(200)
    expect(response.body).toContain('lang="en"')
    expect(response.body).toContain('<base href="' + SCOPE + '" />')
  })
})

describe('шаблон service worker: кэш аудио', () => {
  const manifestUrl = SCOPE + 'audio/manifest.json'
  const clipUrl = SCOPE + 'audio/animals/b0dc8829a7.mp3'

  it('манифест: сначала сеть, онлайн обновляет копию, офлайн отдаёт её из кэша', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    let body = '{"version":1,"words":{"animals:акула":{"w":"b0dc8829a7.mp3","e":"d7cb8fcf04.mp3"}}}'
    sw.setFetch((url) => new FakeResponse(url === manifestUrl ? body : 'ok', { status: 200, contentType: contentTypeFor(url) }))
    const online = await sw.fetchAsset(manifestUrl)
    expect(online.status).toBe(200)
    expect(online.body).toBe(body)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.get(manifestUrl)?.body).toBe(body)

    // Новый манифест онлайн подхватывается и заменяет копию в кэше.
    body = '{"version":1,"words":{}}'
    const updated = await sw.fetchAsset(manifestUrl)
    expect(updated.body).toBe(body)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.get(manifestUrl)?.body).toBe(body)

    // Офлайн — копия из кэша.
    sw.setFetch(() => {
      throw new TypeError('offline')
    })
    const offline = await sw.fetchAsset(manifestUrl)
    expect(offline.status).toBe(200)
    expect(offline.body).toBe(body)
  })

  it('манифест: зависшая сеть при копии в кэше — через таймаут отдаётся копия из кэша', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const sw = createSw({ precache: ['index.html'] })
      await sw.install()
      const cached = '{"version":1,"words":{"animals:акула":{"w":"b0dc8829a7.mp3","e":"d7cb8fcf04.mp3"}}}'
      const store = new Map<string, FakeResponse>()
      sw.cacheMap.set(AUDIO_CACHE, store)
      store.set(manifestUrl, new FakeResponse(cached, { status: 200, contentType: 'application/json' }))
      // Сеть «висит»: запрос не отвечает и не отклоняется.
      sw.setFetch(() => new Promise<FakeResponse>(() => {}))
      let settled = false
      const pending = sw.fetchAsset(manifestUrl).then((response) => {
        settled = true
        return response
      })
      await vi.advanceTimersByTimeAsync(AUDIO_TIMEOUT_MS - 1)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      const response = await withRealDeadline(pending, 1000, 'манифест завис: таймаут сети не сработал')
      expect(response.status).toBe(200)
      expect(response.body).toBe(cached)
    } finally {
      vi.useRealTimers()
    }
  })

  it('манифест: без копии в кэше запрос не обрывается таймаутом (как data/**)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const sw = createSw({ precache: ['index.html'] })
      await sw.install()
      let calls = 0
      sw.setFetch(() => {
        calls += 1
        return new Promise<FakeResponse>(() => {})
      })
      let settled = false
      void sw.fetchAsset(manifestUrl).then(() => {
        settled = true
      })
      await vi.advanceTimersByTimeAsync(AUDIO_TIMEOUT_MS * 3)
      expect(settled).toBe(false)
      expect(calls).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('клип .mp3: сначала кэш, повторный запрос офлайн отдаётся без сети', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    const calls: string[] = []
    sw.setFetch((url) => {
      calls.push(url)
      return new FakeResponse('mp3-bytes', { status: 200, contentType: contentTypeFor(url) })
    })
    const first = await sw.fetchAsset(clipUrl)
    expect(first.status).toBe(200)
    expect(first.body).toBe('mp3-bytes')
    expect(calls).toEqual([clipUrl])
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(clipUrl)).toBe(true)

    sw.setFetch(() => {
      throw new TypeError('offline')
    })
    const again = await sw.fetchAsset(clipUrl)
    expect(again.status).toBe(200)
    expect(again.body).toBe('mp3-bytes')
  })

  it('клип с content-type audio/mp3 (как отдаёт GitHub Pages) попадает в AUDIO_CACHE и играет офлайн, HTML — нет', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    sw.setFetch((url) =>
      new FakeResponse('mp3-mp3-bytes', {
        status: 200,
        contentType: url === clipUrl ? 'audio/mp3' : 'text/html; charset=utf-8',
      }),
    )
    const online = await sw.fetchAsset(clipUrl)
    expect(online.status).toBe(200)
    expect(online.body).toBe('mp3-mp3-bytes')
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(clipUrl)).toBe(true)

    // Офлайн клип отдаётся из AUDIO_CACHE без обращения к сети.
    sw.setFetch(() => {
      throw new TypeError('offline')
    })
    const offline = await sw.fetchAsset(clipUrl)
    expect(offline.status).toBe(200)
    expect(offline.body).toBe('mp3-mp3-bytes')

    // HTML вместо клипа (каптив-портал) в AUDIO_CACHE не попадает, даже если это ответ на .mp3.
    const other = SCOPE + 'audio/animals/html-instead.mp3'
    sw.setFetch(() => new FakeResponse('<html>captive</html>', { status: 200, contentType: 'text/html' }))
    const captive = await sw.fetchAsset(other)
    expect(captive.status).toBe(200)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(other) ?? false).toBe(false)
  })

  it('клип .mp3 с чужим аудио-типом (audio/ogg, audio/wav) в AUDIO_CACHE не попадает', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    const oggUrl = SCOPE + 'audio/animals/ogg-clip.mp3'
    const wavUrl = SCOPE + 'audio/animals/wav-clip.mp3'
    sw.setFetch((url) =>
      new FakeResponse('not-allowed', {
        status: 200,
        contentType: url === oggUrl ? 'audio/ogg' : 'audio/wav',
      }),
    )
    const ogg = await sw.fetchAsset(oggUrl)
    expect(ogg.status).toBe(200)
    expect(ogg.body).toBe('not-allowed')
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(oggUrl) ?? false).toBe(false)

    const wav = await sw.fetchAsset(wavUrl)
    expect(wav.status).toBe(200)
    expect(wav.body).toBe('not-allowed')
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(wavUrl) ?? false).toBe(false)

    // Исправный audio/mp3 в той же сессии по-прежнему кэшируется — стража не односторонняя.
    sw.setFetch(() => new FakeResponse('mp3-ok', { status: 200, contentType: 'audio/mp3' }))
    const ok = await sw.fetchAsset(clipUrl)
    expect(ok.status).toBe(200)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(clipUrl)).toBe(true)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(oggUrl) ?? false).toBe(false)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(wavUrl) ?? false).toBe(false)
  })

  it('404 и HTML вместо mp3 в кэш аудио не попадают', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    sw.setFetch(() => new FakeResponse('<html>404</html>', { status: 404, contentType: 'text/html' }))
    const missing = await sw.fetchAsset(clipUrl)
    expect(missing.status).toBe(404)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(clipUrl) ?? false).toBe(false)

    sw.setFetch(() => new FakeResponse('<html>captive</html>', { status: 200, contentType: 'text/html' }))
    const captive = await sw.fetchAsset(clipUrl)
    expect(captive.status).toBe(200)
    expect(sw.cacheMap.get(AUDIO_CACHE)?.has(clipUrl) ?? false).toBe(false)
  })

  it('сверх лимита вытесняются самые старые клипы, манифест остаётся', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    const store = new Map<string, FakeResponse>()
    sw.cacheMap.set(AUDIO_CACHE, store)
    store.set(manifestUrl, new FakeResponse('{"version":1,"words":{}}', { status: 200, contentType: 'application/json' }))
    for (let i = 0; i < AUDIO_CACHE_LIMIT; i++) {
      store.set(SCOPE + 'audio/animals/old' + i + '.mp3', new FakeResponse('old', { status: 200, contentType: 'audio/mpeg' }))
    }
    sw.setFetch((url) => new FakeResponse('new', { status: 200, contentType: contentTypeFor(url) }))
    const fresh = SCOPE + 'audio/animals/new.mp3'
    const response = await sw.fetchAsset(fresh)
    expect(response.body).toBe('new')
    expect(store.has(fresh)).toBe(true)
    expect(store.has(SCOPE + 'audio/animals/old0.mp3')).toBe(false)
    expect(store.has(SCOPE + 'audio/animals/old1.mp3')).toBe(true)
    expect(store.has(manifestUrl)).toBe(true)
    expect([...store.keys()].filter((key) => key.endsWith('.mp3'))).toHaveLength(AUDIO_CACHE_LIMIT)
  })
})

describe('шаблон service worker: клик по уведомлению напоминания', () => {
  it('фокусирует уже открытое окно приложения и закрывает уведомление', async () => {
    let focused = false
    const sw = createSw({
      windows: [
        {
          url: SCOPE + 'index.html',
          focus: async () => {
            focused = true
          },
        },
      ],
    })
    const notification = await sw.clickNotification()
    expect(focused).toBe(true)
    expect(notification.closed).toBe(true)
    expect(sw.openWindowCalls).toEqual([])
    expect(sw.matchAllCalls).toEqual([{ type: 'window', includeUncontrolled: true }])
  })

  it('без открытых окон открывает приложение в корне области действия (подпапка), а не в /', async () => {
    const sw = createSw({ windows: [] })
    const notification = await sw.clickNotification()
    expect(sw.openWindowCalls).toEqual([SCOPE])
    expect(sw.openWindowCalls).not.toContain('https://learn.example/')
    expect(notification.closed).toBe(true)
  })

  it('окна вне области действия и чужих источников не фокусируются — открывается приложение', async () => {
    let focused = false
    const sw = createSw({
      windows: [
        {
          url: 'https://learn.example/other/',
          focus: async () => {
            focused = true
          },
        },
        {
          url: 'https://other.example/sub/',
          focus: async () => {
            focused = true
          },
        },
      ],
    })
    await sw.clickNotification()
    expect(focused).toBe(false)
    expect(sw.openWindowCalls).toEqual([SCOPE])
  })

  it('если существующее окно не удалось сфокусировать, открывается новое окно приложения', async () => {
    const sw = createSw({
      windows: [
        {
          url: SCOPE,
          focus: async () => {
            throw new Error('focus failed')
          },
        },
      ],
    })
    await sw.clickNotification()
    expect(sw.openWindowCalls).toEqual([SCOPE])
  })
})
describe('service worker: прогрев данных не блокирует активацию (S-1)', () => {
  /** Ответы data/** держатся в полёте, пока тест не отпустит их; прерывание по AbortSignal фиксируется. */
  function deferredWarm() {
    const calls: string[] = []
    const aborted: string[] = []
    const resolvers = new Map<string, () => void>()
    let holdData = true
    const respond = (url: string): FakeResponse =>
      new FakeResponse('{"ok":true}', { status: 200, contentType: contentTypeFor(url) })
    const handler: FetchHandler = (url, init) => {
      if (url.includes('/data/')) {
        calls.push(url)
        if (!holdData) return respond(url)
        return new Promise<FakeResponse>((resolve, reject) => {
          const abort = () => {
            aborted.push(url)
            reject(new Error('Aborted'))
          }
          if (init?.signal?.aborted) {
            abort()
            return
          }
          init?.signal?.addEventListener('abort', abort, { once: true })
          resolvers.set(url, () => resolve(respond(url)))
        })
      }
      return new FakeResponse(url.endsWith('/index.html') ? '<html>shell</html>' : 'ok', {
        status: 200,
        contentType: contentTypeFor(url),
      })
    }
    return {
      calls,
      aborted,
      handler,
      release: () => {
        const pendingResolvers = [...resolvers.values()]
        resolvers.clear()
        for (const resolve of pendingResolvers) resolve()
      },
      stopHold: () => {
        holdData = false
      },
    }
  }

  async function waitFor(check: () => boolean, ms: number, label: string): Promise<void> {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      if (check()) return
      await new Promise((resolve) => realSetTimeout(resolve, 20))
    }
    throw new Error(label)
  }

  it('активация завершается до конца warmData; второй клиент во время прогрева не ждёт и получает оболочку', async () => {
    const d = deferredWarm()
    const sw = createSw({
      precache: ['index.html'],
      warm: ['data/a.json', 'data/b.json'],
      navigator: { onLine: true },
      fetch: d.handler,
    })
    await sw.install()
    // Мутация «await warmData() в activate» не даст activate разрешиться за 2 с: fetch данных висит.
    await withRealDeadline(sw.activate(), 2000, 'activate ждёт warmData')
    await waitFor(() => d.calls.length > 0, 1000, 'прогрев не стартовал после активации')
    // Второй клиент во время прогрева: навигация не ждёт warmData.
    const nav = await withRealDeadline(sw.navigate(SCOPE), 1000, 'навигация ждёт warmData')
    expect(nav.status).toBe(200)
    // Пришедший fetch прервал текущий фоновый запрос (прогрев уступает странице).
    await waitFor(() => d.aborted.length > 0, 500, 'фоновый запрос не прерван запросом страницы')
    // После паузы тишины прогрев возобновляется и догружает все файлы WARM в DATA_CACHE.
    d.stopHold()
    await waitFor(
      () => {
        d.release()
        const store = sw.cacheMap.get(DATA_CACHE)
        return Boolean(store?.has(SCOPE + 'data/a.json') && store?.has(SCOPE + 'data/b.json'))
      },
      WARM_YIELD_MS + 3000,
      'WARM не догружен в DATA_CACHE после паузы',
    )
    expect([...(sw.cacheMap.get(DATA_CACHE)?.keys() ?? [])].sort()).toEqual([
      SCOPE + 'data/a.json',
      SCOPE + 'data/b.json',
    ])
  })

  it('повторная активация и второй клиент не запускают прогрев заново', async () => {
    const d = deferredWarm()
    const sw = createSw({
      precache: ['index.html'],
      warm: ['data/a.json'],
      navigator: { onLine: true },
      fetch: d.handler,
    })
    await sw.install()
    await withRealDeadline(sw.activate(), 2000, 'activate ждёт warmData')
    await waitFor(() => d.calls.length === 1, 1000, 'прогрев не стартовал')
    // Повторная активация во время идущего прогрева не запускает второй проход: без guard
    // «if (warmRun) return warmRun» второй warmData дошёл бы до fetch этого же файла за те же
    // микротики (файла в кэше ещё нет). Даём время и тик таймера и проверяем, что запрос один.
    await withRealDeadline(sw.activate(), 1000, 'повторная активация ждёт warmData')
    await withRealDeadline(sw.activate(), 1000, 'третья активация ждёт warmData')
    await new Promise((resolve) => realSetTimeout(resolve, 300))
    expect(d.calls).toEqual([SCOPE + 'data/a.json'])
    // Второй клиент (навигация) тоже не запускает новый проход: прогрев уступает странице —
    // прерывает текущий фоновый запрос и после паузы тишины повторяет его ровно один раз.
    const nav = await withRealDeadline(sw.navigate(SCOPE), 1000, 'навигация ждёт warmData')
    expect(nav.status).toBe(200)
    await waitFor(() => d.aborted.length === 1, 500, 'фоновый запрос не прерван запросом страницы')
    d.stopHold()
    await waitFor(
      () => {
        d.release()
        return Boolean(sw.cacheMap.get(DATA_CACHE)?.has(SCOPE + 'data/a.json'))
      },
      WARM_YIELD_MS + 3000,
      'WARM не догружен',
    )
    // Итого ровно 2 запроса файла: первый прерван навигацией, второй — его повтор после паузы.
    expect(d.calls).toEqual([SCOPE + 'data/a.json', SCOPE + 'data/a.json'])
    const callsAfterWarm = d.calls.length
    // Файл уже в кэше: следующая активация не делает новых запросов.
    await withRealDeadline(sw.activate(), 1000, 'активация после прогрева')
    await new Promise((resolve) => realSetTimeout(resolve, 80))
    expect(d.calls.length).toBe(callsAfterWarm)
  })

  it('после fetch страницы следующий фоновый запрос стартует только после паузы тишины', async () => {
    const d = deferredWarm()
    const sw = createSw({
      precache: ['index.html'],
      warm: ['data/a.json'],
      navigator: { onLine: true },
      fetch: d.handler,
    })
    await sw.install()
    await sw.activate()
    await waitFor(() => d.calls.length === 1, 1000, 'прогрев не стартовал')
    const nav = await sw.navigate(SCOPE)
    expect(nav.status).toBe(200)
    await waitFor(() => d.aborted.length === 1, 500, 'фоновый запрос не прерван')
    const quietStart = Date.now()
    await new Promise((resolve) => realSetTimeout(resolve, Math.max(50, WARM_YIELD_MS - 150)))
    // За время паузы новый фоновый запрос не ушёл: прогрев не делит полосу с запросом страницы.
    expect(d.calls.length).toBe(1)
    d.stopHold()
    await waitFor(
      () => {
        d.release()
        return Boolean(sw.cacheMap.get(DATA_CACHE)?.has(SCOPE + 'data/a.json'))
      },
      WARM_YIELD_MS + 3000,
      'WARM не догружен после паузы',
    )
    expect(Date.now() - quietStart).toBeGreaterThanOrEqual(WARM_YIELD_MS - 100)
  })

  it('saveData, 2G и офлайн: прогрев не запускается, активация завершается', async () => {
    const navs = [
      { onLine: false },
      { onLine: true, connection: { saveData: true } },
      { onLine: true, connection: { effectiveType: '2g' } },
      { onLine: true, connection: { effectiveType: 'slow-2g' } },
    ]
    for (const nav of navs) {
      const d = deferredWarm()
      const sw = createSw({
        precache: ['index.html'],
        warm: ['data/a.json'],
        navigator: nav,
        fetch: d.handler,
      })
      await sw.install()
      await withRealDeadline(sw.activate(), 2000, 'activate ждёт warmData')
      await new Promise((resolve) => realSetTimeout(resolve, 50))
      expect(d.calls, JSON.stringify(nav)).toEqual([])
    }
  })
})
