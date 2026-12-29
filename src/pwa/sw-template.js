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

// Текущий seo.css (текст из сборки — SEO_CSS в scripts/build-seo.mjs) кладётся в кэш
// при установке. Старый seo.css из прежнего кэша не переносится: после правки стилей
// он бы вечно перекрывал новый, и SEO-страницы оставались бы со старыми стилями.
async function cacheSeoCss(cache) {
  if (typeof SEO_CSS_TEXT !== 'string' || !SEO_CSS_TEXT) return
  try {
    await cache.put(
      scopedUrl(SEO_CSS_FILE),
      new Response(SEO_CSS_TEXT, { headers: { 'content-type': 'text/css; charset=utf-8' } }),
    )
  } catch {
    // не удалось положить стили — при первом онлайн-запросе их заберёт handleShell
  }
}

// Установка могла не докачать часть файлов оболочки (сеть пропала посреди precache):
// недостающее переносим из прежних кэшей, чтобы удаление старых кэшей не оставило
// офлайн-оболочку неполной.
async function carryOverMissingPrecache(obsolete) {
  if (obsolete.length === 0) return
  const current = await caches.open(SHELL_CACHE)
  for (const path of PRECACHE) {
    const url = scopedUrl(path)
    if (await current.match(url)) continue
    for (const name of obsolete) {
      try {
        const old = await caches.open(name)
        const cached = await old.match(url)
        if (!cached) continue
        await current.put(url, cached.clone())
        break
      } catch {
        // повреждённый старый кэш не должен мешать активации
      }
    }
  }
}

// Есть ли index.html хотя бы в одном из старых кэшей оболочки.
async function anyObsoleteHasIndex(obsolete) {
  const indexUrl = scopedUrl('index.html')
  for (const name of obsolete) {
    try {
      const old = await caches.open(name)
      if (await old.match(indexUrl)) return true
    } catch {
      // повреждённый старый кэш не считаем запасной копией
    }
  }
  return false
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
      await cacheSeoCss(cache)
    })(),
  )
})

// Активация: удаляем старые кэши оболочки, забираем страницы и догружаем данные.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      const obsolete = selectCachesToDelete(names, SHELL_CACHE)
      await carryOverMissingPrecache(obsolete)
      const current = await caches.open(SHELL_CACHE)
      const hasIndex = Boolean(await current.match(scopedUrl('index.html')))
      // Если в новом кэше нет index.html и перенести его из старого не вышло, старые кэши
      // не удаляем: иначе офлайн-оболочка пропадёт до следующего успешного обновления.
      if (hasIndex || !(await anyObsoleteHasIndex(obsolete))) {
        await Promise.all(obsolete.map((name) => caches.delete(name)))
      }
      await self.clients.claim()
      // Прогрев данных запускаем после активации и вне waitUntil (S-1): иначе промис activate
      // не разрешается, пока не докачаются все файлы WARM, и новый клиент (вторая вкладка,
      // возврат или перезагрузка) ждёт окончания прогрева вместо мгновенного ответа из кэша.
      void startWarmData()
    })(),
  )
})

// Сообщение от страницы: активация новой версии только по согласию пользователя.
self.addEventListener('message', (event) => {
  if (isSkipWaitingMessage(event.data)) self.skipWaiting()
})

// Клик по уведомлению напоминания (показано через registration.showNotification):
// закрываем уведомление и фокусируем уже открытое окно приложения, а если его нет —
// открываем приложение в корне области действия (self.registration.scope), а не в '/':
// сайт может стоять в подпапке (base: './').
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const client = pickNotificationClient(windows, self.registration.scope)
      if (client) {
        try {
          return await client.focus()
        } catch {
          // окно не удалось сфокусировать — открываем новое
        }
      }
      if (typeof self.clients.openWindow === 'function') return self.clients.openWindow(self.registration.scope)
      return undefined
    })(),
  )
})

// Состояние фоновой догрузки: один проход на service worker (повторные активации и
// несколько клиентов не запускают второй), запросы уступают странице (S-1).
let warmRun = null
let warmQuietUntil = 0
const warmControllers = new Set()

/** Пришёл запрос страницы: прерываем текущие фоновые запросы и откладываем прогрев. */
function yieldWarmToPage() {
  warmQuietUntil = Date.now() + WARM_YIELD_MS
  for (const controller of warmControllers) {
    try {
      controller.abort()
    } catch {
      // запрос уже завершён
    }
  }
  warmControllers.clear()
}

/** Ждёт тишины после последнего запроса страницы: прогрев не делит с ним полосу. */
async function waitWarmQuiet() {
  for (;;) {
    const wait = warmQuietUntil - Date.now()
    if (wait <= 0) return
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}

/** Запускает прогрев данных один раз; повторный вызов возвращает идущий проход. */
function startWarmData() {
  if (warmRun) return warmRun
  warmRun = warmData()
    .catch(() => {
      // догрузка фоновая: её сбой не должен всплывать необработанным отказом
    })
    .finally(() => {
      warmRun = null
    })
  return warmRun
}

/** Фоновая догрузка data/**: по WARM_WORKERS файла, только при сети и без экономии трафика; ошибки молча пропускаются. */
async function warmData() {
  if (!shouldWarmData(self.navigator)) return
  try {
    const cache = await caches.open(DATA_CACHE)
    const queue = []
    for (const path of WARM) {
      const url = scopedUrl(path)
      const cached = await cache.match(url)
      if (!cached) queue.push(url)
    }
    const worker = async () => {
      while (queue.length > 0) {
        await waitWarmQuiet()
        const url = queue.shift()
        if (!url) return
        const controller = new AbortController()
        warmControllers.add(controller)
        try {
          const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
          if (controller.signal.aborted) {
            queue.unshift(url)
            continue
          }
          if (shouldCacheResponse(responseMeta(response), dataResponseKind(url))) await cache.put(url, response)
        } catch {
          // Прервано запросом страницы — вернём файл в очередь и повторим после тишины;
          // обычная ошибка сети — пропускаем, повторим при следующей активации.
          if (controller.signal.aborted) queue.unshift(url)
        } finally {
          warmControllers.delete(controller)
        }
      }
    }
    const workers = []
    for (let i = 0; i < WARM_WORKERS; i++) workers.push(worker())
    await Promise.all(workers)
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

/** Экранирует значение атрибута HTML: scope с «&» или кавычками не должен ломать разметку. */
function escapeAttribute(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// Заглушка отдаётся на адрес вложенной страницы (например, /grammar/harmony/): без <base>
// относительная ссылка «Открыть тренажёр» вела бы на этот же адрес SEO-страницы. Ставим
// корень области действия service worker — он же корень приложения (в том числе в подпапке,
// base: './'), поэтому ссылка из заглушки всегда открывает тренажёр.
async function withScopeBase(stub, scope) {
  try {
    const html = await stub.text()
    if (typeof html !== 'string' || !html) return stub
    const base = '<base href="' + escapeAttribute(scope) + '" />'
    const body = html.includes('<base href="/" />')
      ? html.replace('<base href="/" />', base)
      : html.includes('</head>')
        ? html.replace('</head>', base + '</head>')
        : base + html
    const contentType = stub.headers.get('content-type') || 'text/html; charset=utf-8'
    return new Response(body, { status: 200, headers: { 'content-type': contentType } })
  } catch {
    return stub
  }
}

// Офлайн-заглушка для непосещённой статической страницы: файл из precache оболочки
// (offline.html или en/offline.html). Если установка его не докачала, возвращаем на корень
// области действия: кэшированный index.html как есть на вложенном адресе сломал бы
// относительные ./assets и ./data/course.json, а по корню приложение откроется из SHELL_CACHE.
// Без index.html в кэше — ошибка сети.
async function offlineStubResponse(path, index) {
  const shell = await caches.open(SHELL_CACHE)
  const stub = await shell.match(scopedUrl(path))
  if (stub) return withScopeBase(stub, self.registration.scope)
  if (index) return Response.redirect(self.registration.scope, 302)
  return Response.error()
}

// Навигация: сеть с таймаутом (коротким, если есть копия в кэше), затем кэш страницы, затем
// index.html для оболочки или офлайн-заглушка для непосещённой статической страницы.
// Непосещённый адрес ждёт сеть дольше, чтобы медленный, но живой сервер успел ответить;
// офлайн (мгновенный отказ) сразу уходит в фолбэк.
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
    // Оболочку обновляет только установка новой версии, а саму офлайн-заглушку в кэш
    // страниц не кладём: она всегда лежит в SHELL_CACHE как файл precache.
    if (!isOfflineStubUrl(request.url, scope) && shouldCacheNavigation(response, appShell)) {
      await cacheResponse(PAGES_CACHE, request.url, response, 'page')
    }
    return response
  }
  // Офлайн, таймаут или 5xx сервера — отвечаем из кэша.
  if (page) return page
  if (direct) return isOfflineStubUrl(request.url, scope) ? withScopeBase(direct, scope) : direct
  const action = offlineNavigationAction(request.url, scope, Boolean(index))
  if (action === 'index') return index
  if (action === 'stub-ru') return offlineStubResponse(OFFLINE_STUB_RU, index)
  if (action === 'stub-en') return offlineStubResponse(OFFLINE_STUB_EN, index)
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
    // seo.css при промахе берём в обход HTTP-кэша браузера: после релиза там может
    // лежать прошлая версия стилей до истечения max-age.
    const fresh = request.url === scopedUrl(SEO_CSS_FILE)
    const response = await fetch(request, fresh ? { cache: 'no-cache' } : undefined)
    if (response && response.ok) await cacheResponse(SHELL_CACHE, request.url, response, 'shell')
    return response
  } catch {
    return Response.error()
  }
}

// Кладёт ответ аудио в AUDIO_CACHE и вытесняет самые старые клипы сверх лимита.
// Манифест (не .mp3) не вытесняется: он обновляется онлайн и нужен офлайн.
async function cacheAudio(cache, url, response) {
  if (!shouldCacheResponse(responseMeta(response), audioResponseKind(url))) return
  try {
    await cache.put(url, response.clone())
    const keys = await cache.keys()
    const urls = keys.map((key) => (typeof key === 'string' ? key : key.url))
    const evict = new Set(selectAudioKeysToEvict(urls))
    if (evict.size === 0) return
    for (let i = 0; i < keys.length; i++) {
      if (evict.has(urls[i])) await cache.delete(keys[i])
    }
  } catch {
    // ошибка кэша не должна мешать ответу пользователю
  }
}

// Звук (audio/**): манифест — сначала сеть с таймаутом (при зависании — кэш; новый манифест
// подхватывается онлайн, офлайн работает); клипы неизменяемы (имя — хеш текста) — сначала кэш.
async function handleAudio(request) {
  const url = request.url
  const audio = await caches.open(AUDIO_CACHE)
  if (audioResponseKind(url) === 'audio') {
    const hit = await audio.match(url)
    if (hit) return hit
    try {
      // Клип маленький, поэтому просим его целиком по URL (без Range-заголовка): на Range
      // сервер отвечает 206, а частичный ответ Cache API не сохраняет — офлайн клип не играл бы.
      const response = await fetch(url)
      if (response && response.ok) await cacheAudio(audio, url, response)
      return response
    } catch {
      return Response.error()
    }
  }
  // Манифест: сеть с таймаутом (3 с, если копия уже в кэше), затем копия из кэша — как в
  // handleData: зависшая сеть не мешает отдать закэшированный манифест.
  const hit = await audio.match(url, { ignoreSearch: true })
  let response = null
  try {
    response = await fetchWithTimeout(request, manifestFetchTimeout(Boolean(hit)))
  } catch {
    response = null
  }
  if (response && response.ok) {
    await cacheAudio(audio, url, response)
    return response
  }
  if (hit) return hit
  return response || Response.error()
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
  // Любой запрос страницы важнее прогрева: не ждём его и не делим с ним полосу (S-1).
  yieldWarmToPage()
  if (kind === 'navigation') {
    event.respondWith(handleNavigation(request))
    return
  }
  if (kind === 'data') {
    event.respondWith(handleData(request))
    return
  }
  if (kind === 'audio') {
    event.respondWith(handleAudio(request))
    return
  }
  event.respondWith(handleShell(request))
})
