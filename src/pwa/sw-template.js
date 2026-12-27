// Тело service worker. Вставляется в dist/sw.js после sw-core.js;
// константы SW_VERSION, PRECACHE, WARM и функции ядра уже определены выше.

const SHELL_CACHE = shellCacheName(SW_VERSION)
const NAV_TIMEOUT_MS = 3000

/** Абсолютный URL файла относительно области действия service worker (base: './' работает и в подпапке). */
function scopedUrl(path) {
  return new URL(path, self.registration.scope).href
}

// Установка: только precache оболочки. skipWaiting() здесь не вызывается —
// новая версия ждёт, пока пользователь нажмёт «Обновить».
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      const requests = PRECACHE.map((path) => new Request(scopedUrl(path), { cache: 'reload' }))
      await cache.addAll(requests)
    })(),
  )
})

// Активация: удаляем старые кэши оболочки, забираем открытые страницы и догружаем данные.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      const obsolete = selectCachesToDelete(names, SHELL_CACHE)
      await Promise.all(obsolete.map((name) => caches.delete(name)))
      await self.clients.claim()
      await warmData()
    })(),
  )
})

// Сообщение от страницы: активация новой версии только по согласию пользователя.
self.addEventListener('message', (event) => {
  if (isSkipWaitingMessage(event.data)) self.skipWaiting()
})

/** Фоновая догрузка data/**: по два файла, только при сети и без экономии трафика; ошибки молча пропускаются. */
async function warmData() {
  if (!shouldWarmData(self.navigator)) return
  try {
    const cache = await caches.open(DATA_CACHE)
    const pending = []
    for (const path of WARM) {
      const url = scopedUrl(path)
      const cached = await cache.match(url)
      if (!cached) pending.push(url)
    }
    let next = 0
    const worker = async () => {
      while (next < pending.length) {
        const url = pending[next++]
        try {
          const response = await fetch(url, { cache: 'no-store' })
          if (response && response.ok) await cache.put(url, response)
        } catch {
          // догрузка фоновая: ошибку пропускаем, повторим при следующей активации
        }
      }
    }
    await Promise.all([worker(), worker()])
  } catch {
    // кэш не открылся — догрузка не критична
  }
}

function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    fetch(request, { signal: controller.signal }).then(
      (response) => {
        clearTimeout(timer)
        resolve(response)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

// Навигация: сеть с коротким таймаутом, затем кэш страницы, затем кэшированный index.html.
async function handleNavigation(request) {
  try {
    const response = await fetchWithTimeout(request, NAV_TIMEOUT_MS)
    if (response && response.ok && response.type === 'basic' && !isAppShellUrl(request.url, self.registration.scope)) {
      // Статические SEO-страницы запоминаем для офлайна. Оболочку обновляет только установка новой версии.
      const copy = response.clone()
      caches
        .open(PAGES_CACHE)
        .then((cache) => cache.put(request.url, copy))
        .catch(() => {})
    }
    return response
  } catch {
    // нет сети или истёк таймаут — отвечаем из кэша
  }
  const pages = await caches.open(PAGES_CACHE)
  const page = await pages.match(request.url, { ignoreSearch: true })
  if (page) return page
  const shell = await caches.open(SHELL_CACHE)
  const direct = await shell.match(request.url, { ignoreSearch: true })
  if (direct) return direct
  const index = await shell.match(scopedUrl('index.html'))
  if (index) return index
  return Response.error()
}

// Данные: свежий ответ из сети (он же обновляет кэш), при её отсутствии — из кэша данных,
// а для data/course.json — из precache оболочки.
async function handleData(request) {
  try {
    const response = await fetch(request)
    if (response && response.ok) {
      const copy = response.clone()
      caches
        .open(DATA_CACHE)
        .then((cache) => cache.put(request.url, copy))
        .catch(() => {})
    }
    return response
  } catch {
    // офлайн — отвечаем из кэша
  }
  const data = await caches.open(DATA_CACHE)
  const hit = await data.match(request.url, { ignoreSearch: true })
  if (hit) return hit
  const shell = await caches.open(SHELL_CACHE)
  const fallback = await shell.match(request.url, { ignoreSearch: true })
  if (fallback) return fallback
  return Response.error()
}

// Оболочка (assets/** с хэшем в имени, иконки, манифест): из кэша сразу, иначе из сети.
async function handleShell(request) {
  const shell = await caches.open(SHELL_CACHE)
  const hit = await shell.match(request.url, { ignoreSearch: true })
  if (hit) return hit
  try {
    return await fetch(request)
  } catch {
    return Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const kind = classifyRequest({
    url: request.url,
    method: request.method,
    mode: request.mode,
    scope: self.registration.scope,
    precache: PRECACHE,
  })
  if (kind === 'non-get' || kind === 'cross-origin' || kind === 'other') return
  if (kind === 'navigation') {
    event.respondWith(handleNavigation(request))
    return
  }
  if (kind === 'data') {
    event.respondWith(handleData(request))
    return
  }
  event.respondWith(handleShell(request))
})
