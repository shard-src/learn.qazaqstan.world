import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const raw = readFileSync(fileURLToPath(new URL('./GrammarSheet.tsx', import.meta.url)), 'utf8').replace(/\r\n?/g, '\n')

/** Фокусируемая обёртка внутри ScrollArea: открывающий тег. */
function scrollWrapperTag(source: string): string {
  const scroll = source.indexOf('<ScrollArea')
  expect(scroll, 'GrammarSheet.tsx: нет ScrollArea').toBeGreaterThanOrEqual(0)
  const start = source.indexOf('<div', scroll)
  expect(start, 'GrammarSheet.tsx: внутри ScrollArea нет фокусируемой обёртки').toBeGreaterThan(scroll)
  const end = source.indexOf('>', start)
  expect(end).toBeGreaterThan(start)
  return source.slice(start, end + 1)
}

describe('шторка грамматики: прокручиваемый контент доступен с клавиатуры', () => {
  const tag = scrollWrapperTag(raw)

  it('обёртка внутри ScrollArea фокусируется штатно (tabIndex=0)', () => {
    expect(tag).toContain('tabIndex={0}')
  })

  it('обёртка имеет роль и непустое имя раздела на языке страницы', () => {
    expect(tag).toMatch(/role="(region|group)"/)
    expect(tag).toContain('aria-label={scrollLabel}')
    expect(raw).toMatch(/const scrollLabel\s*=\s*[^\n]*section\?\.title\[lang\][^\n]*t\('lesson\.grammarTitle'\)/)
    expect(raw).not.toContain('aria-label=""')
  })

  it('фокус виден токенами проекта, ScrollArea из ui/* не подменён', () => {
    expect(tag).toContain('focus-visible:outline-2')
    expect(tag).toContain('focus-visible:outline-offset-2')
    expect(tag).toContain('focus-visible:outline-ring')
    expect(raw).toContain("from '@/components/ui/scroll-area'")
    // Обёртка стоит вокруг всего содержимого (загрузка/ошибка/markdown), а не только вокруг Markdown.
    const scroll = raw.slice(raw.indexOf('<ScrollArea'))
    expect(scroll).toMatch(/<div[\s\S]*?>\s*\{loading \?/)
  })
})
