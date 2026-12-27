// Тело service worker. Вставляется в dist/sw.js после sw-core.js;
// константы SW_VERSION, PRECACHE, WARM и функции ядра уже определены выше.

const SHELL_CACHE = shellCacheName(SW_VERSION)

/** Абсолютный URL файла относительно области действия service worker (base: './' работает и в подпапке). */
function scopedUrl(path) {
  return new URL(path, self.registration.scope).href
}

/** Метаданные ответа для shouldCacheResponse: тип источника, успешность и Content-Type. */
function responseMeta(response) {
  return {
    ok: Boolean(response && response.ok),
    type: response ? response.type : '',
    contentType: response ? response.headers.get('content-type') : '',
  }
}

/** Кладёт ответ в кэш, только если он подходит по источнику и типу (каптив-порталы не портят кэш). */
async function cacheResponse(cacheName, url, response, kind) {
  if (!shouldCacheResponse(responseMeta(response), kind)) return
  try {
    const cache = await caches.open(cacheName)
    await cache.put(url, response.clone())
  } catch {
    // ошибка кэша не должна мешать ответу пользователю
  }
}

// При обновлении версии seo.css мог остаться в старом кэше оболочки: переносим его
// в текущий кэш, чтобы ранее посещённые SEO-страницы открывались офлайн со стилями.
async function carryOverSeoCss(obsoleteShells) {
  const seoUrl = scopedUrl(SEO_CSS_FILE)
  const current = await caches.open(SHELL_CACHE)
  if (await current.match(seoUrl)) return
  for (const name of obsoleteShells) {
    try {
      const old = await caches.open(name)
      const cached = await old.match(seoUrl)
      if (!cached) continue
      await cacheResponse(SHELL_CACHE, seoUrl, cached, 'shell')
      return
    } catch {
      // повреждённый старый кэш не должен мешать активации
    }
  }
}

// Установка: только precache оболочки. skipWaiting() здесь не вызывается —
// новая версия ждёт, пока пользователь нажмёт «Обновить».
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      const requests = PRECACHE.map((path) => new Request(scopedUrl(path), { cache: 'reload' }))
      // Один недоступный файл не должен отменять установку всей версии: каждый файл
      // кладётся независимо (allSettled), недостающее догрузится при первом запросе.
      await Promise.allSettled(requests.map((request) => cache.add(request)))
    })(),
  )
})

// Активация: удаляем старые кэши оболочки, забираем страницы и догружаем данные.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      const obsolete = selectCachesToDelete(names, SHELL_CACHE)
      await carryOverSeoCss(obsolete)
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
          if (shouldCacheResponse(responseMeta(response), dataResponseKind(url))) await cache.put(url, response)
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
  // 0 — без таймаута service worker: запрос живёт, пока его не отменит клиент.
  if (!timeoutMs) return fetch(request)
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

// Навигация: сеть с таймаутом (коротким, если есть копия в кэше), затем кэш страницы, затем
// index.html для оболочки или редирект на корень для вложенного адреса (иначе относительные
// assets/ не найдутся). Непосещённый адрес ждёт сеть дольше, чтобы медленный, но живой сервер
// успел ответить; офлайн (мгновенный отказ) сразу уходит в фолбэк.
async function handleNavigation(request) {
  const scope = self.registration.scope
  const appShell = isAppShellUrl(request.url, scope)
  const pages = await caches.open(PAGES_CACHE)
  const page = await pages.match(request.url, { ignoreSearch: true })
  const shell = await caches.open(SHELL_CACHE)
  const direct = await shell.match(request.url, { ignoreSearch: true })
  const index = await shell.match(scopedUrl('index.html'))
  const hasCopy = Boolean(page || direct || (appShell && index))
  let response = null
  try {
    response = await fetchWithTimeout(request, navigationFetchTimeout(hasCopy))
  } catch {
    response = null
  }
  if (response && response.status < 500) {
    // Статические SEO-страницы запоминаем для офлайна только при успешном ответе:
    // 404 и другой не-2xx в кэш не попадают (иначе офлайн-повтор показал бы закэшированную 404).
    // Оболочку обновляет только установка новой версии.
    if (shouldCacheNavigation(response, appShell)) await cacheResponse(PAGES_CACHE, request.url, response, 'page')
    return response
  }
  // Офлайн, таймаут или 5xx сервера — отвечаем из кэша.
  if (page) return page
  if (direct) return direct
  const action = offlineNavigationAction(request.url, scope, Boolean(index))
  if (action === 'index') return index
  if (action === 'redirect') return Response.redirect(scope, 302)
  return Response.error()
}

// Данные: network-first с таймаутом 3 с, только когда есть копия в кэше (DATA_CACHE, затем
// SHELL_CACHE); без копии запрос не обрываем — его отменит клиентский таймаут 15 с. Ошибка сети,
// таймаут или 5xx — отдаём копию.
async function handleData(request) {
  const url = request.url
  const data = await caches.open(DATA_CACHE)
  const hit = await data.match(url, { ignoreSearch: true })
  let fallback = null
  if (!hit) {
    const shell = await caches.open(SHELL_CACHE)
    fallback = await shell.match(url, { ignoreSearch: true })
  }
  let response = null
  try {
    response = await fetchWithTimeout(request, dataFetchTimeout(Boolean(hit || fallback)))
  } catch {
    response = null
  }
  if (response && response.ok) {
    await cacheResponse(DATA_CACHE, url, response, dataResponseKind(url))
    return response
  }
  // 4xx (кроме таймаута и обрыва) отдаём как есть, 5xx и обрыв — повод взять кэш.
  if (response && response.status < 500) return response
  if (hit) return hit
  if (fallback) return fallback
  if (response) return response
  return Response.error()
}

// Оболочка (assets/** с хэшем в имени, иконки, манифест, seo.css): из кэша сразу; промах
// (например, seo.css, которого не было при установке) забираем из сети и кладём в текущий кэш оболочки.
async function handleShell(request) {
  const shell = await caches.open(SHELL_CACHE)
  const hit = await shell.match(request.url, { ignoreSearch: true })
  if (hit) return hit
  try {
    const response = await fetch(request)
    if (response && response.ok) await cacheResponse(SHELL_CACHE, request.url, response, 'shell')
    return response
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
