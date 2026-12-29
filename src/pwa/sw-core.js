// Чистые функции service worker и сборки списков кэша.
// Файл без зависимостей: его импортируют тесты и vite.config.ts, а шаблон service worker
// (sw-template.js) получает этот код без ESM-обёртки — плагин сборки снимает export.

/** Префикс версионируемых кэшей оболочки: при обновлении приложения старые удаляются. */
export const SHELL_CACHE_PREFIX = 'kazakh-trainer-shell-'

/** Кэш данных: переживает обновления оболочки, чтобы не качать заново ~2 МБ файлов data/**. */
export const DATA_CACHE = 'kazakh-trainer-data-v1'

/** Кэш статических страниц (SEO), открытых онлайн: офлайн они открываются из него. */
export const PAGES_CACHE = 'kazakh-trainer-pages-v1'

/**
 * Кэш предзаписанной озвучки (public/audio/**): манифест и клипы. Отдельный от версии
 * оболочки, чтобы клипы переживали обновления приложения; ограничен по числу клипов.
 */
export const AUDIO_CACHE = 'kazakh-trainer-audio-v1'

/** Сколько клипов хранить в AUDIO_CACHE: при превышении вытесняются самые старые. */
export const AUDIO_CACHE_LIMIT = 300

/** Файл курса нужен для загрузки приложения — он в precache оболочки. */
export const COURSE_FILE = 'data/course.json'

/** Общий CSS статических SEO-страниц (создаётся scripts/build-seo.mjs после vite build). */
export const SEO_CSS_FILE = 'seo.css'

/** Файлы офлайн-заглушки для непосещённых статических страниц (лежат в public/): ru и en. */
export const OFFLINE_STUB_RU = 'offline.html'
export const OFFLINE_STUB_EN = 'en/offline.html'

/** Таймауты ожидания сети service worker (мс), когда в кэше уже есть копия. */
export const NAV_TIMEOUT_MS = 2000
export const DATA_TIMEOUT_MS = 3000

/** Таймаут сети для манифеста озвучки, когда его копия уже есть в AUDIO_CACHE. */
export const AUDIO_TIMEOUT_MS = 3000

/** Таймаут навигации на адрес без копии в кэше (непосещённая SEO-страница): ждём сеть дольше. */
export const NAV_TIMEOUT_UNVISITED_MS = 8000

/**
 * Пауза фоновой догрузки после любого запроса страницы (мс): пришедший fetch не ждёт
 * прогрева и не делит с ним полосу — текущий фоновый запрос прерывается, следующий
 * стартует только после тишины (S-1).
 */
export const WARM_YIELD_MS = 800

/** Сколько файлов данных фоновая догрузка качает параллельно. */
export const WARM_WORKERS = 2

/**
 * Файлы оболочки из корня сайта. Перечислены по именам, чтобы не задеть
 * 404.html, og-image.png, robots.txt, sitemap.xml, sw.js, seo.css и SEO-страницы.
 */
export const PRECACHE_ROOT_FILES = [
  'index.html',
  'manifest.webmanifest',
  'favicon.svg',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
]

/**
 * Делит файлы сборки (относительные пути из dist) на два списка:
 * precache — оболочка для установки, warm — остальные данные для фоновой догрузки.
 * @param {string[]} files
 * @returns {{ precache: string[], warm: string[] }}
 */
export function planCacheLists(files) {
  const roots = new Set(PRECACHE_ROOT_FILES)
  const stubs = new Set([OFFLINE_STUB_RU, OFFLINE_STUB_EN])
  const precache = new Set()
  const warm = new Set()
  for (const raw of files) {
    const file = raw.replace(/\\/g, '/').replace(/^\.?\/+/, '')
    if (roots.has(file) || stubs.has(file) || file === COURSE_FILE) {
      precache.add(file)
    } else if (file.startsWith('assets/')) {
      if (!file.endsWith('.map')) precache.add(file)
    } else if (file.startsWith('data/')) {
      warm.add(file)
    }
  }
  const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  return { precache: [...precache].sort(byName), warm: [...warm].sort(byName) }
}

/**
 * Имя кэша оболочки для конкретной версии сборки.
 * @param {string} version
 * @returns {string}
 */
export function shellCacheName(version) {
  return SHELL_CACHE_PREFIX + version
}

/**
 * Какие кэши удалить при активации новой версии: все прежние кэши оболочки,
 * кроме текущего. Кэш данных, кэш страниц, кэш аудио и чужие кэши не трогаем.
 * @param {string[]} names
 * @param {string} currentShell
 * @returns {string[]}
 */
export function selectCachesToDelete(names, currentShell) {
  return names.filter((name) => name.startsWith(SHELL_CACHE_PREFIX) && name !== currentShell)
}

/**
 * Классифицирует запрос для обработчика fetch:
 * 'non-get' — не GET, 'cross-origin' — чужой источник, 'navigation' — переход по адресу,
 * 'data' — файлы data/**, 'audio' — предзаписанная озвучка audio/**, 'shell' — оболочка
 * (assets/**, seo.css, файлы precache), 'other' — остальное.
 * @param {{ url: string, method?: string, mode?: string, scope: string, precache?: Set<string> | string[] }} input
 * @returns {'non-get' | 'cross-origin' | 'navigation' | 'data' | 'audio' | 'shell' | 'other'}
 */
export function classifyRequest({ url, method = 'GET', mode = 'cors', scope, precache }) {
  if (String(method).toUpperCase() !== 'GET') return 'non-get'
  let target
  let scopeUrl
  try {
    target = new URL(url)
    scopeUrl = new URL(scope)
  } catch {
    return 'other'
  }
  if (target.origin !== scopeUrl.origin) return 'cross-origin'
  if (mode === 'navigate') return 'navigation'
  const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : scopeUrl.pathname + '/'
  if (!target.pathname.startsWith(scopePath)) return 'other'
  const relative = target.pathname.slice(scopePath.length)
  if (relative === SEO_CSS_FILE) return 'shell'
  if (relative.startsWith('data/')) return 'data'
  if (relative.startsWith('audio/')) return 'audio'
  if (relative.startsWith('assets/')) return 'shell'
  const known = precache instanceof Set ? precache : new Set(precache || [])
  if (known.has(relative)) return 'shell'
  return 'other'
}

/**
 * Ожидаемый тип ответа для файла data/**: грамматика лежит в Markdown (data/grammar/*.md),
 * остальные файлы — JSON.
 * @param {string} url
 * @returns {'data' | 'markdown'}
 */
export function dataResponseKind(url) {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.md') ? 'markdown' : 'data'
  } catch {
    return 'data'
  }
}

/**
 * Ожидаемый тип ответа для audio/**: клипы — mp3 (audio/mpeg или audio/mp3), манифест — JSON.
 * @param {string} url
 * @returns {'audio' | 'manifest'}
 */
export function audioResponseKind(url) {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.mp3') ? 'audio' : 'manifest'
  } catch {
    return 'audio'
  }
}

/**
 * Можно ли сохранить ответ в кэш: только успешный ответ своего источника (basic)
 * и подходящего типа. Каптив-порталы отвечают 200 HTML на любой адрес — такой ответ
 * отдаём пользователю, но кэш им не портим.
 * kind: 'data' — JSON, 'markdown' — Markdown (грамматика), 'page' — HTML,
 * 'shell' — статика (не HTML), 'audio' — клип озвучки (audio/mpeg или audio/mp3), 'manifest' — JSON.
 * @param {{ ok?: boolean, type?: string, contentType?: string | null } | null | undefined} meta
 * @param {'data' | 'markdown' | 'page' | 'shell' | 'audio' | 'manifest'} kind
 * @returns {boolean}
 */
export function shouldCacheResponse(meta, kind) {
  if (!meta || meta.ok !== true) return false
  if (meta.type !== 'basic') return false
  const mime = String(meta.contentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  if (kind === 'data') return mime === 'application/json' || mime.endsWith('+json')
  if (kind === 'manifest') return mime === 'application/json' || mime.endsWith('+json')
  if (kind === 'markdown') return mime === 'text/markdown' || mime === 'text/x-markdown' || mime === 'text/plain'
  if (kind === 'page') return mime === 'text/html' || mime === 'application/xhtml+xml'
  if (kind === 'shell') return mime !== 'text/html' && mime !== 'application/xhtml+xml'
  if (kind === 'audio') return mime === 'audio/mpeg' || mime === 'audio/mp3'
  return false
}

/**
 * Какие ключи кэша аудио удалить, чтобы клипов осталось не больше limit:
 * самые старые по порядку cache.keys(). Манифест (не .mp3) не вытесняется.
 * @param {string[]} keys
 * @param {number} [limit]
 * @returns {string[]}
 */
export function selectAudioKeysToEvict(keys, limit = AUDIO_CACHE_LIMIT) {
  if (!Array.isArray(keys)) return []
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 0
  const clips = keys.filter((key) => isAudioClipUrl(key))
  const excess = clips.length - cap
  return excess > 0 ? clips.slice(0, excess) : []
}

/** Клип озвучки — путь оканчивается на .mp3 (манифест — JSON). */
function isAudioClipUrl(url) {
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.mp3')
  } catch {
    return String(url).toLowerCase().split('?')[0].endsWith('.mp3')
  }
}

/**
 * Можно ли сохранить ответ навигации в PAGES_CACHE: только успешный ответ сети
 * (response.ok, статус 2xx) и только не для оболочки приложения. 404 и прочие
 * не-2xx (например, HTML-страница ошибки хостинга) в кэш не попадают, иначе
 * офлайн-повтор показал бы закэшированную 404.
 * @param {{ ok?: boolean, status?: number } | null | undefined} response
 * @param {boolean} appShell
 * @returns {boolean}
 */
export function shouldCacheNavigation(response, appShell) {
  if (appShell) return false
  if (!response || response.ok !== true) return false
  const status = typeof response.status === 'number' ? response.status : 200
  return status >= 200 && status < 300
}

/**
 * Нужно ли догружать данные в фоне: есть сеть, нет экономии трафика и не 2G.
 * @param {{ onLine?: boolean, connection?: { saveData?: boolean, effectiveType?: string } } | null | undefined} nav
 * @returns {boolean}
 */
export function shouldWarmData(nav) {
  if (!nav) return false
  if (nav.onLine === false) return false
  const connection = nav.connection
  if (connection) {
    if (connection.saveData === true) return false
    if (connection.effectiveType === 'slow-2g' || connection.effectiveType === '2g') return false
  }
  return true
}

/**
 * Адрес приложения-оболочки: корень области действия или index.html.
 * @param {string} url
 * @param {string} scope
 * @returns {boolean}
 */
export function isAppShellUrl(url, scope) {
  try {
    const target = new URL(url)
    const scopeUrl = new URL(scope)
    if (target.origin !== scopeUrl.origin) return false
    const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : scopeUrl.pathname + '/'
    return target.pathname === scopePath || target.pathname === scopePath + 'index.html'
  } catch {
    return false
  }
}

/**
 * Язык офлайн-заглушки по адресу: путь внутри области действия начинается с «en/»
 * (или равен «en») — английский, остальное — русский.
 * @param {string} url
 * @param {string} scope
 * @returns {'ru' | 'en'}
 */
export function offlineStubLang(url, scope) {
  try {
    const target = new URL(url)
    const scopeUrl = new URL(scope)
    if (target.origin !== scopeUrl.origin) return 'ru'
    const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : scopeUrl.pathname + '/'
    if (!target.pathname.startsWith(scopePath)) return 'ru'
    const relative = target.pathname.slice(scopePath.length)
    return relative === 'en' || relative.startsWith('en/') ? 'en' : 'ru'
  } catch {
    return 'ru'
  }
}

/**
 * Адрес самого файла офлайн-заглушки (offline.html или en/offline.html) в области действия:
 * такие переходы не запоминаются в PAGES_CACHE как «посещённая страница».
 * @param {string} url
 * @param {string} scope
 * @returns {boolean}
 */
export function isOfflineStubUrl(url, scope) {
  try {
    const target = new URL(url)
    const scopeUrl = new URL(scope)
    if (target.origin !== scopeUrl.origin) return false
    const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : scopeUrl.pathname + '/'
    if (!target.pathname.startsWith(scopePath)) return false
    const relative = target.pathname.slice(scopePath.length)
    return relative === OFFLINE_STUB_RU || relative === OFFLINE_STUB_EN
  } catch {
    return false
  }
}

/**
 * Что отдать при навигации, когда сеть не ответила (или 5xx) и точного совпадения
 * в кэшах нет:
 * 'index' — кэшированный index.html для оболочки (корень или index.html);
 * 'stub-ru' / 'stub-en' — самодостаточная офлайн-заглушка для непосещённой статической
 * страницы (язык по адресу: /en/… → английский, остальное → русский);
 * 'error' — index.html в кэше оболочки отсутствует.
 * @param {string} url
 * @param {string} scope
 * @param {boolean} indexCached
 * @returns {'index' | 'stub-ru' | 'stub-en' | 'error'}
 */
export function offlineNavigationAction(url, scope, indexCached) {
  if (isAppShellUrl(url, scope)) return indexCached ? 'index' : 'error'
  return offlineStubLang(url, scope) === 'en' ? 'stub-en' : 'stub-ru'
}

/**
 * Таймаут network-first для data/**: копия в кэше (DATA_CACHE или SHELL_CACHE) есть —
 * 3 с, и при таймауте отдаётся кэш; копии нет — 0 (service worker не обрывает запрос:
 * его отменяет клиентский таймаут 15 с, иначе медленная сеть давала бы ложную ошибку).
 * @param {boolean} hasCache
 * @returns {number} миллисекунды или 0 — без таймаута
 */
export function dataFetchTimeout(hasCache) {
  return hasCache ? DATA_TIMEOUT_MS : 0
}

/**
 * Таймаут network-first для манифеста озвучки (audio/manifest.json): копия в AUDIO_CACHE
 * есть — 3 с, и при таймауте отдаётся копия; копии нет — 0 (запрос не обрываем: его
 * отменит клиент, а ответ успеет закэшироваться).
 * @param {boolean} hasCache
 * @returns {number} миллисекунды или 0 — без таймаута
 */
export function manifestFetchTimeout(hasCache) {
  return hasCache ? AUDIO_TIMEOUT_MS : 0
}

/**
 * Таймаут онлайн-навигации: точная копия в кэшах (оболочка или посещённая страница) есть —
 * 2 с, и при таймауте отдаётся копия; копии нет (непосещённая SEO-страница) — 8 с, чтобы
 * медленный, но живой сервер успел ответить до офлайн-заглушки. Мгновенный
 * отказ сети (офлайн) по-прежнему сразу уходит в фолбэк.
 * @param {boolean} hasCache
 * @returns {number}
 */
export function navigationFetchTimeout(hasCache) {
  return hasCache ? NAV_TIMEOUT_MS : NAV_TIMEOUT_UNVISITED_MS
}

/**
 * Сообщение от приложения с просьбой активировать новую версию.
 * @param {unknown} data
 * @returns {boolean}
 */
export function isSkipWaitingMessage(data) {
  return Boolean(data && typeof data === 'object' && /** @type {{ type?: unknown }} */ (data).type === 'SKIP_WAITING')
}

/**
 * Окно для фокуса при клике по уведомлению: только клиенты в области действия service worker
 * (сайт может стоять в подпапке, а matchAll с includeUncontrolled отдаёт все окна источника).
 * Возвращает первый подходящий клиент с методом focus или null.
 * @param {Array<{ url?: string, focus?: () => unknown } | null | undefined> | null | undefined} clients
 * @param {string} scope
 * @returns {{ url?: string, focus?: () => unknown } | null}
 */
export function pickNotificationClient(clients, scope) {
  if (!Array.isArray(clients)) return null
  let scopeUrl
  try {
    scopeUrl = new URL(scope)
  } catch {
    return null
  }
  const scopePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : scopeUrl.pathname + '/'
  for (const client of clients) {
    if (!client || typeof client.url !== 'string') continue
    if (typeof client.focus !== 'function') continue
    try {
      const target = new URL(client.url)
      if (target.origin !== scopeUrl.origin) continue
      if (!target.pathname.startsWith(scopePath)) continue
    } catch {
      continue
    }
    return client
  }
  return null
}

/**
 * Убирает export из ESM-исходника, чтобы вставить его в классический service worker.
 * @param {string} source
 * @returns {string}
 */
export function stripModuleExports(source) {
  return source.replace(/^export\s+(?=(?:const|let|var|function|async\s+function|class)\b)/gm, '')
}

const FNV_OFFSET = 0xcbf29ce484222325n
const FNV_PRIME = 0x100000001b3n
const FNV_MASK = 0xffffffffffffffffn

/** FNV-1a 64 бита по байтам: детерминированный хеш без зависимостей от node:crypto. */
function hashBytes(hash, bytes) {
  let h = hash
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i])
    h = (h * FNV_PRIME) & FNV_MASK
  }
  return h
}

function hashPart(hash, part) {
  if (part instanceof Uint8Array) return hashBytes(hash, part)
  const text = String(part)
  if (typeof TextEncoder !== 'undefined') return hashBytes(hash, new TextEncoder().encode(text))
  let h = hash
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i) & 0xff)
    h = (h * FNV_PRIME) & FNV_MASK
  }
  return h
}

/**
 * Версия кэша оболочки: детерминированный хеш (12 hex-символов) логики service worker,
 * содержимого файлов precache (contents), списка фоновой догрузки и дополнительных
 * файлов вне precache (extra, например seo.css). seo.css отдаётся cache-first из
 * SHELL_CACHE, поэтому его правка обязана менять версию — иначе вернувшиеся
 * пользователи получат старые стили SEO-страниц.
 * @param {{ core: string, template: string, precache: string[], warm: string[], contents?: Record<string, string | Uint8Array>, extra?: Record<string, string | Uint8Array> }} input
 * @returns {string}
 */
export function serviceWorkerVersionHash({ core, template, precache, warm, contents = {}, extra = {} }) {
  let h = FNV_OFFSET
  h = hashPart(h, core)
  h = hashPart(h, '\0')
  h = hashPart(h, template)
  h = hashPart(h, '\0')
  for (const file of precache) {
    h = hashPart(h, file)
    h = hashPart(h, '\0')
    const content = contents[file]
    if (content !== undefined) {
      h = hashPart(h, content)
      h = hashPart(h, '\0')
    }
  }
  h = hashPart(h, JSON.stringify(warm))
  for (const name of Object.keys(extra).sort()) {
    h = hashPart(h, '\0')
    h = hashPart(h, name)
    h = hashPart(h, '\0')
    h = hashPart(h, extra[name])
  }
  return h.toString(16).padStart(16, '0').slice(0, 12)
}

/**
 * Собирает итоговый sw.js: константы сборки, код ядра и тело обработчиков.
 * seo — текст текущего seo.css (SEO_CSS из scripts/build-seo.mjs): установка кладёт его
 * в новый кэш оболочки, чтобы стили SEO-страниц всегда совпадали со сборкой.
 * @param {{ version: string, precache: string[], warm: string[], core: string, template: string, seo?: string }} input
 * @returns {string}
 */
export function buildServiceWorkerScript({ version, precache, warm, core, template, seo = '' }) {
  const header = [
    '// Сгенерировано при сборке плагином service-worker (vite.config.ts). Не редактируйте вручную.',
    'const SW_VERSION = ' + JSON.stringify(version),
    'const PRECACHE = ' + JSON.stringify(precache),
    'const WARM = ' + JSON.stringify(warm),
    'const SEO_CSS_TEXT = ' + JSON.stringify(seo),
  ].join('\n')
  return header + '\n\n' + stripModuleExports(core) + '\n\n' + template + '\n'
}
