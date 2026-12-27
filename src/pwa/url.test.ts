import { describe, expect, it } from 'vitest'
import { resolveServiceWorkerUrl } from './url'

describe('resolveServiceWorkerUrl', () => {
  it('находит sw.js в корне сайта от адреса модуля приложения', () => {
    expect(resolveServiceWorkerUrl('https://example.com/assets/index-abc.js')).toBe('https://example.com/sw.js')
    expect(resolveServiceWorkerUrl('https://example.com/sub/assets/index-abc.js')).toBe('https://example.com/sub/sw.js')
  })

  it('при вложенном адресе страницы (404.html, SEO-страницы) якорем остаётся модуль приложения', () => {
    // moduleUrl указывает на assets/ приложения, а не на адрес текущей страницы
    expect(resolveServiceWorkerUrl('https://example.com/sub/assets/page-chunk.js')).toBe('https://example.com/sub/sw.js')
  })

  it('использует запасной адрес, если адрес модуля не http(s)', () => {
    expect(resolveServiceWorkerUrl('blob:https://example.com/abc', 'https://example.com/sub/page.html')).toBe(
      'https://example.com/sub/sw.js',
    )
    expect(resolveServiceWorkerUrl('https://example.com/assets/index.js', 'https://ignored.example/')).toBe(
      'https://example.com/sw.js',
    )
  })

  it('возвращает null, если адрес не определить', () => {
    expect(resolveServiceWorkerUrl('не адрес')).toBeNull()
  })
})
