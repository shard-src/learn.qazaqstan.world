// Безопасная мгновенная прокрутка (X-13): 'instant' есть в ScrollBehavior только с Safari 15.4,
// в Safari 15.0–15.3 конверсия enum бросает TypeError. Проверяем штатный путь (именно instant),
// запасной путь при TypeError и то, что все вызовы в src/ идут через один помощник.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { scrollIntoViewInstant, scrollToTop } from './scroll'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('scrollToTop: мгновенная прокрутка окна', () => {
  it('штатный режим: ровно один вызов window.scrollTo с behavior: instant', () => {
    const scrollTo = vi.fn()
    vi.stubGlobal('window', { scrollTo })
    scrollToTop()
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' })
  })

  it('Safari 15.0–15.3 (TypeError на instant): ошибка не вылетает, прокрутка идёт запасным вызовом', () => {
    const calls: unknown[][] = []
    const scrollTo = vi.fn((...args: unknown[]) => {
      calls.push(args)
      const first = args[0]
      if (first && typeof first === 'object' && (first as { behavior?: string }).behavior === 'instant') {
        throw new TypeError("The provided value 'instant' is not a valid enum value of type ScrollBehavior.")
      }
    })
    vi.stubGlobal('window', { scrollTo })
    expect(() => scrollToTop()).not.toThrow()
    expect(scrollTo).toHaveBeenCalledTimes(2)
    expect(calls[0]).toEqual([{ top: 0, behavior: 'instant' }])
    expect(calls[1]).toEqual([0, 0])
  })

  it('любой TypeError на объекте опций: запасной вызов без опций всё равно выполняется', () => {
    const scrollTo = vi.fn((...args: unknown[]) => {
      if (typeof args[0] === 'object') throw new TypeError('options are not supported')
    })
    vi.stubGlobal('window', { scrollTo })
    expect(() => scrollToTop()).not.toThrow()
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0)
    expect(scrollTo).toHaveBeenCalledTimes(2)
  })
})

describe('scrollIntoViewInstant: мгновенная прокрутка к элементу', () => {
  it('штатный режим: ровно один вызов с block: center и behavior: instant', () => {
    const scrollIntoView = vi.fn()
    scrollIntoViewInstant({ scrollIntoView })
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' })
  })

  it('Safari 15.0–15.3 (TypeError на instant): ошибка не вылетает, запасной вызов scrollIntoView(true)', () => {
    const calls: unknown[][] = []
    const scrollIntoView = vi.fn((...args: unknown[]) => {
      calls.push(args)
      const first = args[0]
      if (first && typeof first === 'object' && (first as { behavior?: string }).behavior === 'instant') {
        throw new TypeError("The provided value 'instant' is not a valid enum value of type ScrollBehavior.")
      }
    })
    expect(() => scrollIntoViewInstant({ scrollIntoView })).not.toThrow()
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
    expect(calls[0]).toEqual([{ block: 'center', behavior: 'instant' }])
    expect(calls[1]).toEqual([true])
  })
})

const SRC_DIR = fileURLToPath(new URL('..', import.meta.url))
const ALLOWED_HELPER = 'lib/scroll.ts'

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) files.push(...sourceFiles(full))
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) files.push(full)
  }
  return files
}

/** Комментарии не код: проверяем только исполняемые строки. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'\w])\/\/.*$/gm, '$1')
}

const RAW_INSTANT = /behavior\s*:\s*['"]instant['"]/

describe('стража прокрутки: сырой behavior: instant остался только в помощнике', () => {
  it('в исходниках src/ (кроме src/lib/scroll.ts и тестов) нет behavior: instant', () => {
    const offenders: string[] = []
    for (const full of sourceFiles(SRC_DIR)) {
      const rel = relative(SRC_DIR, full).replace(/\\/g, '/')
      if (rel === ALLOWED_HELPER) continue
      if (RAW_INSTANT.test(stripComments(readFileSync(full, 'utf8')))) offenders.push(rel)
    }
    expect(offenders).toEqual([])
  })

  it('помощник содержит оба мгновенных вызова (scrollTo и scrollIntoView)', () => {
    const code = stripComments(readFileSync(join(SRC_DIR, ALLOWED_HELPER), 'utf8'))
    expect(code.match(new RegExp(RAW_INSTANT.source, 'g'))?.length).toBe(2)
  })

  const sites = [
    { file: 'App.tsx', top: 1, into: 0 },
    { file: 'pages/Grammar.tsx', top: 2, into: 1 },
    { file: 'pages/LevelTest.tsx', top: 1, into: 0 },
  ]
  for (const site of sites) {
    it(site.file + ': прокрутка только через @/lib/scroll, без window.scrollTo и сырого instant', () => {
      const code = stripComments(readFileSync(join(SRC_DIR, site.file), 'utf8'))
      expect(code).toMatch(/import\s*\{[^}]*\b(scrollToTop|scrollIntoViewInstant)\b[^}]*\}\s*from\s*'@\/lib\/scroll'/)
      expect(code.match(/\bscrollToTop\s*\(/g)?.length ?? 0).toBe(site.top)
      expect(code.match(/\bscrollIntoViewInstant\s*\(/g)?.length ?? 0).toBe(site.into)
      expect(code).not.toMatch(/\bwindow\.scrollTo\s*\(/)
      expect(RAW_INSTANT.test(code)).toBe(false)
    })
  }
})
