import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { PAGES_CACHE, buildServiceWorkerScript, shellCacheName } from './sw-core.js'

const SCOPE = 'https://learn.example/sub/'
const HERE = path.dirname(fileURLToPath(import.meta.url))

interface FakeResponseInit {
  status?: number
  type?: string
  contentType?: string
  location?: string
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
    this.headers = new FakeHeaders(init.contentType ? { 'content-type': init.contentType } : {})
    this.body = body
    this.location = init.location ?? null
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

type FetchHandler = (url: string) => Promise<FakeResponse> | FakeResponse

interface FakeWindowClient {
  url: string
  focus?: () => Promise<unknown>
}

interface SwHarnessOptions {
  version?: string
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
  return 'application/octet-stream'
}

/** Мини-окружение service worker: кэши в памяти, фейковые Request/Response и перехват событий. */
function createSw(options: SwHarnessOptions = {}) {
  const version = options.version ?? 'ver1'
  const precache = options.precache ?? ['index.html']
  const warm = options.warm ?? []
  const failOn = new Set(options.failOn ?? [])
  let fetchHandler: FetchHandler =
    options.fetch ?? ((url) => new FakeResponse('ok', { status: 200, contentType: contentTypeFor(url) }))
  const cacheMap = new Map<string, Map<string, FakeResponse>>()
  const fetchUrl = async (url: string): Promise<FakeResponse> => fetchHandler(url)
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
    registration: { scope: SCOPE },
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
  const context = vm.createContext({
    self,
    caches,
    fetch: (input: string | FakeRequest) => fetchUrl(typeof input === 'string' ? input : input.url),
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

  it('404 HTML не попадает в кэш страниц: офлайн-повтор не показывает закэшированную 404', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    const pageUrl = SCOPE + 'grammar/dative/'
    sw.setFetch(() => new FakeResponse('<html>404</html>', { status: 404, contentType: 'text/html' }))
    const online = await sw.navigate(pageUrl)
    expect(online.status).toBe(404)
    expect(sw.cacheMap.get(PAGES_CACHE)?.has(pageUrl) ?? false).toBe(false)
    // офлайн: вложенный адрес получает редирект на корень области, а не закэшированную 404
    sw.setFetch(() => {
      throw new TypeError('offline')
    })
    const offline = await sw.navigate(pageUrl)
    expect(offline.status).toBe(302)
    expect(offline.location).toBe(SCOPE)
  })

  it('успешная 200-страница кэшируется и офлайн открывается из кэша', async () => {
    const sw = createSw({ precache: ['index.html'] })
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

  it('5xx не кэшируется, офлайн отдаёт фолбэк и index.html для оболочки', async () => {
    const sw = createSw({ precache: ['index.html'] })
    await sw.install()
    sw.setFetch(() => new FakeResponse('<html>502</html>', { status: 502, contentType: 'text/html' }))
    const failed = await sw.navigate(SCOPE + 'unknown/page/')
    expect(failed.status).toBe(302)
    expect(failed.location).toBe(SCOPE)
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
