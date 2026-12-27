import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { pwa } from '../i18n/pwa'

const src = readFileSync(fileURLToPath(new URL('./PwaBanner.tsx', import.meta.url)), 'utf8')

describe('плашка PWA', () => {
  it('в потоке, с role=status и без фиксации поверх экрана', () => {
    expect(src).toMatch(/<div\s+role="status"\s+aria-live="polite"\s+className="[^"]*"\s*>/)
    const rootClass = src.match(/<div\s+role="status"[\s\S]*?className="([^"]*)"/)?.[1] ?? ''
    expect(rootClass).toContain('print-hide')
    expect(rootClass).not.toMatch(/\b(fixed|absolute|sticky)\b/)
  })

  it('на узких экранах показывает короткое сообщение, с 640 px — прежнее', () => {
    expect(src).toMatch(/<span className="sm:hidden">\{t\('pwa\.update\.availableShort'\)\}<\/span>/)
    expect(src).toMatch(/<span className="hidden sm:inline">\{t\('pwa\.update\.available'\)\}<\/span>/)
    expect(src).toMatch(/<span className="sm:hidden">\{t\('pwa\.install\.availableShort'\)\}<\/span>/)
    expect(src).toMatch(/<span className="hidden sm:inline">\{t\('pwa\.install\.available'\)\}<\/span>/)
    for (const key of ['pwa.update.availableShort', 'pwa.install.availableShort'] as const) {
      expect(pwa[key].ru.length).toBeGreaterThan(0)
      expect(pwa[key].en.length).toBeGreaterThan(0)
    }
    expect(pwa['pwa.update.availableShort'].ru.length).toBeLessThan(pwa['pwa.update.available'].ru.length)
    expect(pwa['pwa.update.availableShort'].en.length).toBeLessThan(pwa['pwa.update.available'].en.length)
    expect(pwa['pwa.install.availableShort'].ru.length).toBeLessThan(pwa['pwa.install.available'].ru.length)
    expect(pwa['pwa.install.availableShort'].en.length).toBeLessThan(pwa['pwa.install.available'].en.length)
  })

  it('кнопки плашки сохраняют прежние действия', () => {
    expect(src).toMatch(/onClick=\{applyUpdate\}/)
    expect(src).toMatch(/onClick=\{dismissUpdate\}/)
    expect(src).toMatch(/onClick=\{\(\) => void promptInstall\(\)\}/)
    expect(src).toMatch(/onClick=\{dismissInstall\}/)
  })
})
