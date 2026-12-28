import { describe, expect, it } from 'vitest'
import {
  AUDIO_CACHE,
  AUDIO_CACHE_LIMIT,
  AUDIO_TIMEOUT_MS,
  DATA_CACHE,
  DATA_TIMEOUT_MS,
  NAV_TIMEOUT_MS,
  NAV_TIMEOUT_UNVISITED_MS,
  OFFLINE_STUB_EN,
  OFFLINE_STUB_RU,
  PAGES_CACHE,
  SEO_CSS_FILE,
  audioResponseKind,
  buildServiceWorkerScript,
  classifyRequest,
  dataFetchTimeout,
  dataResponseKind,
  isAppShellUrl,
  isOfflineStubUrl,
  isSkipWaitingMessage,
  manifestFetchTimeout,
  navigationFetchTimeout,
  offlineNavigationAction,
  offlineStubLang,
  pickNotificationClient,
  planCacheLists,
  selectAudioKeysToEvict,
  selectCachesToDelete,
  serviceWorkerVersionHash,
  shellCacheName,
  shouldCacheNavigation,
  shouldCacheResponse,
  shouldWarmData,
  stripModuleExports,
} from './sw-core.js'

describe('planCacheLists: списки precache и фоновой догрузки', () => {
  const files = [
    'index.html',
    '404.html',
    'offline.html',
    'en/offline.html',
    'manifest.webmanifest',
    'favicon.svg',
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-512.png',
    'apple-touch-icon.png',
    'og-image.png',
    'robots.txt',
    'sitemap.xml',
    'sw.js',
    'seo.css',
    'grammar/dative/index.html',
    'en/grammar/dative/index.html',
    'dative.html',
    'assets/index-abc123.js',
    'assets/index-abc123.css',
    'assets/onest-latin.woff2',
    'data/course.json',
    'data/stems.json',
    'data/words/greetings.json',
    'data/grammar/dative.ru.md',
    'data/leveltest/a1.json',
  ]

  it('в precache попадают только оболочка, офлайн-заглушка и data/course.json', () => {
    expect(OFFLINE_STUB_RU).toBe('offline.html')
    expect(OFFLINE_STUB_EN).toBe('en/offline.html')
    expect(planCacheLists(files).precache).toEqual([
      'apple-touch-icon.png',
      'assets/index-abc123.css',
      'assets/index-abc123.js',
      'assets/onest-latin.woff2',
      'data/course.json',
      'en/offline.html',
      'favicon.svg',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'index.html',
      'manifest.webmanifest',
      'offline.html',
    ])
  })

  it('офлайн-заглушка обоих языков лежит в precache, а не в warm', () => {
    const { precache, warm } = planCacheLists(files)
    for (const stub of [OFFLINE_STUB_RU, OFFLINE_STUB_EN]) {
      expect(precache).toContain(stub)
      expect(warm).not.toContain(stub)
    }
  })

  it('SEO-страницы, seo.css, 404.html, og-image и сам sw.js не кэшируются при установке', () => {
    const { precache, warm } = planCacheLists(files)
    const excluded = [
      '404.html',
      'og-image.png',
      'robots.txt',
      'sitemap.xml',
      'sw.js',
      'seo.css',
      'grammar/dative/index.html',
      'en/grammar/dative/index.html',
      'dative.html',
    ]
    for (const file of excluded) {
      expect(precache).not.toContain(file)
      expect(warm).not.toContain(file)
    }
  })

  it('в warm попадают остальные файлы data/** и только они', () => {
    const { warm } = planCacheLists(files)
    expect(warm).toEqual([
      'data/grammar/dative.ru.md',
      'data/leveltest/a1.json',
      'data/stems.json',
      'data/words/greetings.json',
    ])
    expect(warm).not.toContain('data/course.json')
  })

  it('нормализует обратные слэши и не дублирует пути', () => {
    const { precache, warm } = planCacheLists(['index.html', './index.html', 'data\\words\\a.json', 'data/words/a.json'])
    expect(precache).toEqual(['index.html'])
    expect(warm).toEqual(['data/words/a.json'])
  })

  it('аудио (audio/**) не попадает ни в precache, ни в warm: клипы кэшируются отдельно по запросу', () => {
    const audio = [
      'audio/manifest.json',
      'audio/animals/b0dc8829a7.mp3',
      'audio/greetings/0e1f2a3b4c.mp3',
    ]
    expect(planCacheLists(audio)).toEqual({ precache: [], warm: [] })
    const mixed = planCacheLists([...audio, 'index.html', 'data/words/a.json'])
    expect(mixed.precache).toEqual(['index.html'])
    expect(mixed.warm).toEqual(['data/words/a.json'])
  })
})

describe('имена кэшей и версии', () => {
  it('имя кэша оболочки содержит версию сборки', () => {
    expect(shellCacheName('abc123')).toBe('kazakh-trainer-shell-abc123')
    expect(shellCacheName('v1')).not.toBe(shellCacheName('v2'))
  })

  it('кэши данных, страниц и аудио не привязаны к версии оболочки', () => {
    expect(DATA_CACHE).toBe('kazakh-trainer-data-v1')
    expect(PAGES_CACHE).toBe('kazakh-trainer-pages-v1')
    expect(AUDIO_CACHE).toBe('kazakh-trainer-audio-v1')
    expect(DATA_CACHE.startsWith('kazakh-trainer-shell-')).toBe(false)
    expect(PAGES_CACHE.startsWith('kazakh-trainer-shell-')).toBe(false)
    expect(AUDIO_CACHE.startsWith('kazakh-trainer-shell-')).toBe(false)
  })

  it('при активации удаляются только старые кэши оболочки', () => {
    const names = [
      'kazakh-trainer-shell-old',
      'kazakh-trainer-shell-v0',
      'kazakh-trainer-shell-new',
      DATA_CACHE,
      PAGES_CACHE,
      AUDIO_CACHE,
      'other-app-cache',
    ]
    expect(selectCachesToDelete(names, 'kazakh-trainer-shell-new')).toEqual([
      'kazakh-trainer-shell-old',
      'kazakh-trainer-shell-v0',
    ])
  })

  it('если старых кэшей оболочки нет, удалять нечего', () => {
    expect(selectCachesToDelete([shellCacheName('a'), DATA_CACHE, PAGES_CACHE], shellCacheName('a'))).toEqual([])
  })
})

describe('classifyRequest: классификация запросов', () => {
  const scope = 'https://learn.example/sub/'
  const precache = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'assets/index-abc.js', 'data/course.json']
  const base = { method: 'GET', mode: 'cors', scope, precache }

  it('не-GET — non-get', () => {
    expect(classifyRequest({ ...base, url: scope + 'data/course.json', method: 'POST' })).toBe('non-get')
    expect(classifyRequest({ ...base, url: scope + 'data/course.json', method: 'HEAD' })).toBe('non-get')
  })

  it('чужой источник — cross-origin, даже навигация', () => {
    expect(classifyRequest({ ...base, url: 'https://cdn.example.net/font.woff2' })).toBe('cross-origin')
    expect(classifyRequest({ ...base, url: 'https://other.example/', mode: 'navigate' })).toBe('cross-origin')
  })

  it('переход по адресу — navigation, в том числе на статические SEO-страницы', () => {
    expect(classifyRequest({ ...base, url: scope, mode: 'navigate' })).toBe('navigation')
    expect(classifyRequest({ ...base, url: scope + 'index.html', mode: 'navigate' })).toBe('navigation')
    expect(classifyRequest({ ...base, url: scope + 'grammar/dative/', mode: 'navigate' })).toBe('navigation')
    expect(classifyRequest({ ...base, url: scope + 'dative.html', mode: 'navigate' })).toBe('navigation')
  })

  it('data/** — data, query-строка не мешает', () => {
    expect(classifyRequest({ ...base, url: scope + 'data/words/greetings.json' })).toBe('data')
    expect(classifyRequest({ ...base, url: scope + 'data/words/greetings.json?v=2' })).toBe('data')
    expect(classifyRequest({ ...base, url: scope + 'data/course.json' })).toBe('data')
  })

  it('audio/** — audio: манифест и клипы, query-строка не мешает', () => {
    expect(classifyRequest({ ...base, url: scope + 'audio/manifest.json' })).toBe('audio')
    expect(classifyRequest({ ...base, url: scope + 'audio/manifest.json?v=1' })).toBe('audio')
    expect(classifyRequest({ ...base, url: scope + 'audio/animals/b0dc8829a7.mp3' })).toBe('audio')
    expect(classifyRequest({ ...base, url: scope + 'audio/animals/b0dc8829a7.mp3?x=2' })).toBe('audio')
    // path с «audio/» не в начале пути файла — не аудио
    expect(classifyRequest({ ...base, url: scope + 'data/audio/a.mp3' })).toBe('data')
    expect(classifyRequest({ ...base, url: scope + 'assets/audio/a.mp3' })).toBe('shell')
  })

  it('хэшированные assets/** — shell (из кэша сразу)', () => {
    expect(classifyRequest({ ...base, url: scope + 'assets/index-abc.js' })).toBe('shell')
    expect(classifyRequest({ ...base, url: scope + 'assets/chunk-123.js?v=1' })).toBe('shell')
  })

  it('общий CSS SEO-страниц seo.css — shell, даже если его нет в precache', () => {
    expect(SEO_CSS_FILE).toBe('seo.css')
    expect(classifyRequest({ ...base, url: scope + 'seo.css' })).toBe('shell')
    expect(classifyRequest({ ...base, url: scope + 'seo.css?v=1' })).toBe('shell')
    expect(classifyRequest({ ...base, scope: 'https://learn.example/' , url: 'https://learn.example/seo.css' })).toBe('shell')
    // файл из подпапки страницы не считается seo.css
    expect(classifyRequest({ ...base, url: scope + 'grammar/seo.css' })).toBe('other')
  })

  it('остальные файлы precache — shell', () => {
    expect(classifyRequest({ ...base, url: scope + 'manifest.webmanifest' })).toBe('shell')
    expect(classifyRequest({ ...base, url: scope + 'icon-192.png' })).toBe('shell')
    expect(classifyRequest({ ...base, url: scope + 'index.html' })).toBe('shell')
  })

  it('остальное и адреса вне области действия — other', () => {
    expect(classifyRequest({ ...base, url: scope + 'robots.txt' })).toBe('other')
    expect(classifyRequest({ ...base, url: scope + 'og-image.png' })).toBe('other')
    expect(classifyRequest({ ...base, url: scope + 'grammar/dative/' })).toBe('other')
    expect(classifyRequest({ ...base, url: 'https://learn.example/other/data/course.json' })).toBe('other')
  })
})

describe('shouldCacheResponse: чужие ответы не портят кэш', () => {
  it('данные — только успешный basic-ответ JSON', () => {
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/json' }, 'data')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/json; charset=utf-8' }, 'data')).toBe(
      true,
    )
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/ld+json' }, 'data')).toBe(true)
    // каптив-портал: 200 HTML вместо JSON
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/html; charset=utf-8' }, 'data')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/plain' }, 'data')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: null }, 'data')).toBe(false)
  })

  it('Markdown грамматики (data/grammar/*.md) — text/markdown, но не HTML', () => {
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/markdown; charset=utf-8' }, 'markdown')).toBe(
      true,
    )
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/x-markdown' }, 'markdown')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/plain' }, 'markdown')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/html' }, 'markdown')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/json' }, 'markdown')).toBe(false)
    expect(shouldCacheResponse({ ok: false, type: 'basic', contentType: 'text/markdown' }, 'markdown')).toBe(false)
  })

  it('тип данных определяется по расширению: .md — Markdown, остальное — JSON', () => {
    expect(dataResponseKind('https://learn.example/sub/data/grammar/ablative.ru.md')).toBe('markdown')
    expect(dataResponseKind('https://learn.example/sub/data/grammar/intro.EN.MD?v=1')).toBe('markdown')
    expect(dataResponseKind('https://learn.example/sub/data/words/greetings.json')).toBe('data')
    expect(dataResponseKind('https://learn.example/sub/data/course.json')).toBe('data')
    expect(dataResponseKind('не адрес')).toBe('data')
  })

  it('страницы — только успешный basic-ответ HTML', () => {
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/html; charset=utf-8' }, 'page')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/html' }, 'page')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/json' }, 'page')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/plain' }, 'page')).toBe(false)
    expect(shouldCacheResponse({ ok: false, type: 'basic', contentType: 'text/html' }, 'page')).toBe(false)
  })

  it('оболочка — успешный basic-ответ, но не HTML', () => {
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/css' }, 'shell')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/javascript; charset=utf-8' }, 'shell')).toBe(
      true,
    )
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'image/png' }, 'shell')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/html' }, 'shell')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/xhtml+xml' }, 'shell')).toBe(false)
    expect(shouldCacheResponse({ ok: false, type: 'basic', contentType: 'text/css' }, 'shell')).toBe(false)
  })

  it('аудио — только успешный basic-ответ audio/mpeg или audio/mp3, манифест — JSON', () => {
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'audio/mpeg' }, 'audio')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'audio/mpeg; charset=binary' }, 'audio')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'audio/mp3' }, 'audio')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'audio/mp3; charset=binary' }, 'audio')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'audio/mp3' }, 'manifest')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'audio/mpeg' }, 'manifest')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/json' }, 'audio')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/html' }, 'audio')).toBe(false)
    expect(shouldCacheResponse({ ok: false, type: 'basic', contentType: 'audio/mpeg' }, 'audio')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/json' }, 'manifest')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'application/json; charset=utf-8' }, 'manifest')).toBe(true)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: 'text/html' }, 'manifest')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'cors', contentType: 'audio/mpeg' }, 'audio')).toBe(false)
  })

  it('аудио — только audio/mpeg и audio/mp3: похожие чужие MIME, пустые значения и параметры', () => {
    // Положительные: оба типа MP3 с параметрами, пробелами по краям и в разном регистре.
    for (const contentType of [
      'audio/mpeg; charset=binary',
      'audio/mp3; charset=binary',
      'audio/mp3;charset=binary',
      'audio/mp3 ; charset=binary',
      '  audio/mp3  ',
      '  audio/mpeg  ',
      'Audio/MP3',
      'AUDIO/MPEG',
      'Audio/Mpeg; charset=binary',
    ]) {
      expect(shouldCacheResponse({ ok: true, type: 'basic', contentType }, 'audio'), contentType).toBe(true)
    }
    // Отрицательные: «похожие, но чужие» аудио-типы в AUDIO_CACHE не попадают.
    for (const contentType of [
      'audio/wav',
      'audio/ogg',
      'audio/aac',
      'audio/mp4',
      'audio/x-mpeg',
      'audio/mp3a',
      'audio/*',
      'audio/',
      'audio',
      'audio/mp3x',
      'audio/mpeg-3',
      'audio/wav; charset=binary',
      'audio/ogg; charset=binary',
      ' audio/ogg ',
      'Audio/WAV',
      'AUDIO/OGG',
      'Audio/MP4; charset=binary',
      'application/octet-stream',
      'text/html',
      'text/html; charset=utf-8',
      'application/json',
      '',
      '   ',
    ]) {
      expect(shouldCacheResponse({ ok: true, type: 'basic', contentType }, 'audio'), contentType).toBe(false)
    }
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: null }, 'audio')).toBe(false)
    expect(shouldCacheResponse({ ok: true, type: 'basic', contentType: undefined }, 'audio')).toBe(false)
    // Манифест — только JSON: аудио-типы в ветке manifest отклоняются.
    for (const contentType of ['audio/mp3', 'audio/mpeg', 'audio/ogg', 'audio/mp3; charset=binary']) {
      expect(shouldCacheResponse({ ok: true, type: 'basic', contentType }, 'manifest'), contentType).toBe(false)
    }
  })

  it('тип ответа audio/**: клипы .mp3 — audio, манифест — JSON', () => {
    expect(audioResponseKind('https://learn.example/sub/audio/animals/b0dc8829a7.mp3')).toBe('audio')
    expect(audioResponseKind('https://learn.example/sub/audio/animals/b0dc8829a7.MP3?v=1')).toBe('audio')
    expect(audioResponseKind('https://learn.example/sub/audio/manifest.json')).toBe('manifest')
    expect(audioResponseKind('https://learn.example/sub/audio/manifest.json?v=2')).toBe('manifest')
    expect(audioResponseKind('не адрес')).toBe('audio')
  })

  it('любой ответ другого источника (cors/opaque/error) не кэшируется', () => {
    for (const type of ['cors', 'opaque', 'error', 'opaqueredirect', 'default']) {
      expect(shouldCacheResponse({ ok: true, type, contentType: 'application/json' }, 'data')).toBe(false)
      expect(shouldCacheResponse({ ok: true, type, contentType: 'text/html' }, 'page')).toBe(false)
      expect(shouldCacheResponse({ ok: true, type, contentType: 'text/css' }, 'shell')).toBe(false)
    }
    expect(shouldCacheResponse(null, 'data')).toBe(false)
    expect(shouldCacheResponse(undefined, 'page')).toBe(false)
  })
})

describe('selectAudioKeysToEvict: какие клипы удалить сверх лимита', () => {
  const clip = (i: number) => 'https://learn.example/sub/audio/animals/c' + i + '.mp3'
  const manifest = 'https://learn.example/sub/audio/manifest.json'

  it('лимит по умолчанию — 300 клипов', () => {
    expect(AUDIO_CACHE_LIMIT).toBe(300)
  })

  it('пока клипов не больше лимита, удалять нечего', () => {
    expect(selectAudioKeysToEvict([])).toEqual([])
    expect(selectAudioKeysToEvict([clip(1), clip(2)], 5)).toEqual([])
    expect(selectAudioKeysToEvict([clip(1), clip(2)], 2)).toEqual([])
  })

  it('сверх лимита удаляются самые старые по порядку ключей', () => {
    expect(selectAudioKeysToEvict([clip(1), clip(2), clip(3), clip(4)], 2)).toEqual([clip(1), clip(2)])
    expect(selectAudioKeysToEvict([clip(1), clip(2), clip(3), clip(4)], 3)).toEqual([clip(1)])
  })

  it('манифест в лимит клипов не входит и не вытесняется', () => {
    expect(selectAudioKeysToEvict([manifest, clip(1), clip(2), clip(3)], 2)).toEqual([clip(1)])
    expect(selectAudioKeysToEvict([manifest], 1)).toEqual([])
  })

  it('не-массив и некорректный лимит не ломают функцию', () => {
    expect(selectAudioKeysToEvict(null as unknown as string[])).toEqual([])
    expect(selectAudioKeysToEvict(undefined as unknown as string[])).toEqual([])
    expect(selectAudioKeysToEvict([manifest, clip(1)], 0)).toEqual([clip(1)])
    expect(selectAudioKeysToEvict([clip(1), clip(2)], 1.9)).toEqual([clip(1)])
  })
})

describe('shouldCacheNavigation: в кэш страниц попадает только успешный ответ', () => {
  it('успешный 2xx-ответ SEO-страницы кэшируется, 404 и 5xx — нет', () => {
    expect(shouldCacheNavigation({ ok: true, status: 200 }, false)).toBe(true)
    expect(shouldCacheNavigation({ ok: true, status: 301 }, false)).toBe(false)
    expect(shouldCacheNavigation({ ok: false, status: 404 }, false)).toBe(false)
    expect(shouldCacheNavigation({ ok: false, status: 500 }, false)).toBe(false)
    expect(shouldCacheNavigation({ ok: true, status: 404 }, false)).toBe(false)
    expect(shouldCacheNavigation(null, false)).toBe(false)
    expect(shouldCacheNavigation(undefined, false)).toBe(false)
  })

  it('оболочку приложения в кэш страниц не кладём никогда', () => {
    expect(shouldCacheNavigation({ ok: true, status: 200 }, true)).toBe(false)
  })
})

describe('serviceWorkerVersionHash: версия зависит от seo.css и оболочки', () => {
  const base = {
    core: 'core-code',
    template: 'template-code',
    precache: ['index.html', 'assets/app.js'],
    warm: ['data/words/a.json'],
    contents: { 'index.html': '<html></html>', 'assets/app.js': 'console.log(1)' },
  }

  it('детерминирован: одинаковый вход даёт одну версию (12 hex)', () => {
    const a = serviceWorkerVersionHash(base)
    const b = serviceWorkerVersionHash({ ...base, contents: { ...base.contents } })
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{12}$/)
  })

  it('правка seo.css (extra вне precache) меняет версию', () => {
    const before = serviceWorkerVersionHash({ ...base, extra: { 'seo.css': ':root { --bg: #fff; }' } })
    const after = serviceWorkerVersionHash({ ...base, extra: { 'seo.css': ':root { --bg: #000; }' } })
    expect(after).not.toBe(before)
    expect(serviceWorkerVersionHash({ ...base, extra: { 'seo.css': ':root { --bg: #fff; }' } })).toBe(before)
  })

  it('меняются логика SW, шаблон, файл оболочки и список данных — версия другая', () => {
    const original = serviceWorkerVersionHash({ ...base, extra: { 'seo.css': 'x' } })
    expect(serviceWorkerVersionHash({ ...base, core: 'core-code-2', extra: { 'seo.css': 'x' } })).not.toBe(original)
    expect(serviceWorkerVersionHash({ ...base, template: 'template-code-2', extra: { 'seo.css': 'x' } })).not.toBe(original)
    expect(serviceWorkerVersionHash({ ...base, warm: ['data/words/b.json'], extra: { 'seo.css': 'x' } })).not.toBe(original)
    expect(
      serviceWorkerVersionHash({
        ...base,
        contents: { ...base.contents, 'assets/app.js': 'console.log(2)' },
        extra: { 'seo.css': 'x' },
      }),
    ).not.toBe(original)
  })

  it('принимает байты файлов (Uint8Array) и строки одинаково', () => {
    const bytes = new TextEncoder().encode('console.log(1)')
    const asString = serviceWorkerVersionHash(base)
    const asBytes = serviceWorkerVersionHash({
      ...base,
      contents: { 'index.html': new TextEncoder().encode('<html></html>'), 'assets/app.js': bytes },
    })
    expect(asBytes).toBe(asString)
  })
})

describe('offlineNavigationAction: фолбэк навигации без сети', () => {
  const scope = 'https://learn.example/sub/'

  it('корень области и index.html отдают кэшированный index.html', () => {
    expect(offlineNavigationAction('https://learn.example/sub/', scope, true)).toBe('index')
    expect(offlineNavigationAction('https://learn.example/sub/index.html', scope, true)).toBe('index')
    expect(offlineNavigationAction('https://learn.example/sub/?x=1', scope, true)).toBe('index')
  })

  it('без кэшированного index.html оболочка получает ошибку', () => {
    expect(offlineNavigationAction('https://learn.example/sub/', scope, false)).toBe('error')
    expect(offlineNavigationAction('https://learn.example/sub/index.html', scope, false)).toBe('error')
  })

  it('непосещённая статическая страница получает офлайн-заглушку на языке адреса, а не редирект', () => {
    expect(offlineNavigationAction('https://learn.example/sub/grammar/ablative/', scope, true)).toBe('stub-ru')
    expect(offlineNavigationAction('https://learn.example/sub/grammar/ablative/', scope, false)).toBe('stub-ru')
    expect(offlineNavigationAction('https://learn.example/sub/topics/greetings/', scope, true)).toBe('stub-ru')
    expect(offlineNavigationAction('https://learn.example/sub/unknown/deep/path/', scope, true)).toBe('stub-ru')
    expect(offlineNavigationAction('https://learn.example/sub/dative.html', scope, true)).toBe('stub-ru')
    expect(offlineNavigationAction('https://learn.example/sub/en/grammar/intro/', scope, true)).toBe('stub-en')
    expect(offlineNavigationAction('https://learn.example/sub/en/grammar/intro/', scope, false)).toBe('stub-en')
    expect(offlineNavigationAction('https://learn.example/sub/en/words/greetings/salem/', scope, true)).toBe('stub-en')
    expect(offlineNavigationAction('https://learn.example/sub/en/', scope, true)).toBe('stub-en')
  })
})

describe('offlineStubLang: язык заглушки по адресу', () => {
  const scope = 'https://learn.example/sub/'
  const rootScope = 'https://learn.example/'

  it('/en/… внутри области действия — английский', () => {
    expect(offlineStubLang('https://learn.example/sub/en/grammar/intro/', scope)).toBe('en')
    expect(offlineStubLang('https://learn.example/sub/en/', scope)).toBe('en')
    expect(offlineStubLang('https://learn.example/sub/en', scope)).toBe('en')
    expect(offlineStubLang('https://learn.example/en/grammar/intro/', rootScope)).toBe('en')
  })

  it('остальные адреса — русский, включая похожие на /en/ префиксы', () => {
    expect(offlineStubLang('https://learn.example/sub/grammar/ablative/', scope)).toBe('ru')
    expect(offlineStubLang('https://learn.example/sub/topics/greetings/', scope)).toBe('ru')
    expect(offlineStubLang('https://learn.example/sub/enigma/', scope)).toBe('ru')
    expect(offlineStubLang('https://learn.example/sub/english/words/', scope)).toBe('ru')
    expect(offlineStubLang('https://learn.example/sub/', scope)).toBe('ru')
    expect(offlineStubLang('https://other.example/sub/en/grammar/intro/', scope)).toBe('ru')
    expect(offlineStubLang('не адрес', scope)).toBe('ru')
  })
})

describe('isOfflineStubUrl: адрес самого файла заглушки', () => {
  const scope = 'https://learn.example/sub/'

  it('узнаёт offline.html и en/offline.html в области действия', () => {
    expect(isOfflineStubUrl('https://learn.example/sub/offline.html', scope)).toBe(true)
    expect(isOfflineStubUrl('https://learn.example/sub/en/offline.html', scope)).toBe(true)
    expect(isOfflineStubUrl('https://learn.example/sub/offline.html?v=1', scope)).toBe(true)
  })

  it('не путает с SEO-страницами, 404.html и чужими адресами', () => {
    expect(isOfflineStubUrl('https://learn.example/sub/grammar/offline.html', scope)).toBe(false)
    expect(isOfflineStubUrl('https://learn.example/sub/en/', scope)).toBe(false)
    expect(isOfflineStubUrl('https://learn.example/sub/404.html', scope)).toBe(false)
    expect(isOfflineStubUrl('https://learn.example/sub/', scope)).toBe(false)
    expect(isOfflineStubUrl('https://other.example/sub/offline.html', scope)).toBe(false)
    expect(isOfflineStubUrl('https://learn.example/offline.html', scope)).toBe(false)
    expect(isOfflineStubUrl('не адрес', scope)).toBe(false)
  })
})

describe('таймауты сети service worker: зависят от наличия копии в кэше', () => {
  it('data/**: с копией в кэше — короткий таймаут 3 с', () => {
    expect(DATA_TIMEOUT_MS).toBe(3000)
    expect(dataFetchTimeout(true)).toBe(3000)
    expect(dataFetchTimeout(true)).toBe(DATA_TIMEOUT_MS)
  })

  it('data/**: без копии в кэше — без таймаута service worker (0), запрос отменит клиент', () => {
    expect(dataFetchTimeout(false)).toBe(0)
  })

  it('навигация: с точной копией в кэшах — короткий таймаут 2 с', () => {
    expect(NAV_TIMEOUT_MS).toBe(2000)
    expect(navigationFetchTimeout(true)).toBe(2000)
    expect(navigationFetchTimeout(true)).toBe(NAV_TIMEOUT_MS)
  })

  it('навигация: без копии (непосещённая SEO-страница) — ждём сеть дольше 8 с, затем фолбэк', () => {
    expect(NAV_TIMEOUT_UNVISITED_MS).toBe(8000)
    expect(navigationFetchTimeout(false)).toBe(NAV_TIMEOUT_UNVISITED_MS)
    expect(navigationFetchTimeout(false)).toBeGreaterThan(navigationFetchTimeout(true))
  })

  it('манифест озвучки: с копией в AUDIO_CACHE — таймаут 3 с, без копии — без таймаута (как data/**)', () => {
    expect(AUDIO_TIMEOUT_MS).toBe(3000)
    expect(manifestFetchTimeout(true)).toBe(AUDIO_TIMEOUT_MS)
    expect(manifestFetchTimeout(false)).toBe(0)
  })
})

describe('shouldWarmData: фоновая догрузка данных', () => {
  it('догружает при обычной сети', () => {
    expect(shouldWarmData({ onLine: true })).toBe(true)
    expect(shouldWarmData({ onLine: true, connection: { effectiveType: '4g', saveData: false } })).toBe(true)
    expect(shouldWarmData({ onLine: true, connection: { effectiveType: '3g', saveData: false } })).toBe(true)
  })

  it('не догружает без сети', () => {
    expect(shouldWarmData({ onLine: false })).toBe(false)
    expect(shouldWarmData(null)).toBe(false)
    expect(shouldWarmData(undefined)).toBe(false)
  })

  it('не догружает при экономии трафика и на медленном соединении', () => {
    expect(shouldWarmData({ onLine: true, connection: { effectiveType: '4g', saveData: true } })).toBe(false)
    expect(shouldWarmData({ onLine: true, connection: { effectiveType: '2g' } })).toBe(false)
    expect(shouldWarmData({ onLine: true, connection: { effectiveType: 'slow-2g' } })).toBe(false)
  })
})

describe('isAppShellUrl: адрес оболочки', () => {
  const scope = 'https://learn.example/sub/'

  it('корень области и index.html — оболочка', () => {
    expect(isAppShellUrl('https://learn.example/sub/', scope)).toBe(true)
    expect(isAppShellUrl('https://learn.example/sub/index.html', scope)).toBe(true)
    expect(isAppShellUrl('https://learn.example/sub/index.html?x=1', scope)).toBe(true)
  })

  it('SEO-страницы и чужие адреса — не оболочка', () => {
    expect(isAppShellUrl('https://learn.example/sub/grammar/dative/', scope)).toBe(false)
    expect(isAppShellUrl('https://learn.example/sub/dative.html', scope)).toBe(false)
    expect(isAppShellUrl('https://learn.example/', scope)).toBe(false)
    expect(isAppShellUrl('https://other.example/sub/', scope)).toBe(false)
  })
})

describe('pickNotificationClient: окно для фокуса при клике по уведомлению', () => {
  const scope = 'https://learn.example/sub/'
  const focus = () => undefined

  it('выбирает первое окно в области действия', () => {
    const first = { url: scope + 'index.html', focus }
    const second = { url: scope + 'grammar/dative/', focus }
    expect(pickNotificationClient([first, second], scope)).toBe(first)
  })

  it('пропускает окна вне области действия, чужих источников и без focus', () => {
    const inside = { url: scope, focus }
    expect(
      pickNotificationClient(
        [
          { url: 'https://learn.example/other/', focus },
          { url: 'https://other.example/sub/', focus },
          { url: 'https://learn.example/submarine/', focus },
          { url: 'битый адрес', focus },
          null,
          { url: scope },
          inside,
        ],
        scope,
      ),
    ).toBe(inside)
  })

  it('без подходящих окон или с битым scope возвращает null', () => {
    expect(pickNotificationClient([], scope)).toBeNull()
    expect(pickNotificationClient(null, scope)).toBeNull()
    expect(pickNotificationClient(undefined, scope)).toBeNull()
    expect(pickNotificationClient([{ url: 'https://learn.example/', focus }], scope)).toBeNull()
    expect(pickNotificationClient([{ url: scope, focus }], 'битый scope')).toBeNull()
  })
})

describe('isSkipWaitingMessage: согласие пользователя на обновление', () => {
  it('узнаёт только сообщение SKIP_WAITING', () => {
    expect(isSkipWaitingMessage({ type: 'SKIP_WAITING' })).toBe(true)
    expect(isSkipWaitingMessage({ type: 'OTHER' })).toBe(false)
    expect(isSkipWaitingMessage('SKIP_WAITING')).toBe(false)
    expect(isSkipWaitingMessage(null)).toBe(false)
    expect(isSkipWaitingMessage(undefined)).toBe(false)
  })
})

describe('сборка sw.js', () => {
  it('снимает export и не трогает остальной код', () => {
    const out = stripModuleExports(
      "export const A = 1\nexport function f() {}\nexport async function g() {}\n// export const keep = 1\nconst b = 2",
    )
    expect(out).not.toMatch(/^export\b/m)
    expect(out).toContain('const A = 1')
    expect(out).toContain('function f() {}')
    expect(out).toContain('async function g() {}')
    expect(out).toContain('// export const keep = 1')
  })

  it('вставляет версию и списки в шапку скрипта', () => {
    const script = buildServiceWorkerScript({
      version: 'abc',
      precache: ['index.html'],
      warm: ['data/a.json'],
      core: 'export const X = 1',
      template: 'self.addEventListener("install", () => {})',
      seo: ':root { --bg: #fff; }',
    })
    expect(script).toContain('const SW_VERSION = "abc"')
    expect(script).toContain('const PRECACHE = ["index.html"]')
    expect(script).toContain('const WARM = ["data/a.json"]')
    expect(script).toContain('const SEO_CSS_TEXT = ":root { --bg: #fff; }"')
    expect(script).not.toMatch(/^export\b/m)
    expect(script).toContain('self.addEventListener("install"')
  })
})
