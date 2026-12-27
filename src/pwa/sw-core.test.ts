import { describe, expect, it } from 'vitest'
import {
  DATA_CACHE,
  PAGES_CACHE,
  buildServiceWorkerScript,
  classifyRequest,
  isAppShellUrl,
  isSkipWaitingMessage,
  planCacheLists,
  selectCachesToDelete,
  shellCacheName,
  shouldWarmData,
  stripModuleExports,
} from './sw-core.js'

describe('planCacheLists: списки precache и фоновой догрузки', () => {
  const files = [
    'index.html',
    '404.html',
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
    'grammar/dative/index.html',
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

  it('в precache попадают только оболочка и data/course.json', () => {
    expect(planCacheLists(files).precache).toEqual([
      'apple-touch-icon.png',
      'assets/index-abc123.css',
      'assets/index-abc123.js',
      'assets/onest-latin.woff2',
      'data/course.json',
      'favicon.svg',
      'icon-192.png',
      'icon-512.png',
      'icon-maskable-512.png',
      'index.html',
      'manifest.webmanifest',
    ])
  })

  it('SEO-страницы, 404.html, og-image и сам sw.js не кэшируются', () => {
    const { precache, warm } = planCacheLists(files)
    const excluded = [
      '404.html',
      'og-image.png',
      'robots.txt',
      'sitemap.xml',
      'sw.js',
      'grammar/dative/index.html',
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
})

describe('имена кэшей и версии', () => {
  it('имя кэша оболочки содержит версию сборки', () => {
    expect(shellCacheName('abc123')).toBe('kazakh-trainer-shell-abc123')
    expect(shellCacheName('v1')).not.toBe(shellCacheName('v2'))
  })

  it('кэши данных и страниц не привязаны к версии оболочки', () => {
    expect(DATA_CACHE).toBe('kazakh-trainer-data-v1')
    expect(PAGES_CACHE).toBe('kazakh-trainer-pages-v1')
    expect(DATA_CACHE.startsWith('kazakh-trainer-shell-')).toBe(false)
    expect(PAGES_CACHE.startsWith('kazakh-trainer-shell-')).toBe(false)
  })

  it('при активации удаляются только старые кэши оболочки', () => {
    const names = [
      'kazakh-trainer-shell-old',
      'kazakh-trainer-shell-v0',
      'kazakh-trainer-shell-new',
      DATA_CACHE,
      PAGES_CACHE,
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

  it('хэшированные assets/** — shell (из кэша сразу)', () => {
    expect(classifyRequest({ ...base, url: scope + 'assets/index-abc.js' })).toBe('shell')
    expect(classifyRequest({ ...base, url: scope + 'assets/chunk-123.js?v=1' })).toBe('shell')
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
    })
    expect(script).toContain('const SW_VERSION = "abc"')
    expect(script).toContain('const PRECACHE = ["index.html"]')
    expect(script).toContain('const WARM = ["data/a.json"]')
    expect(script).not.toMatch(/^export\b/m)
    expect(script).toContain('self.addEventListener("install"')
  })
})
