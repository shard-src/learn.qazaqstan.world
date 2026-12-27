import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('./LevelTest.tsx', import.meta.url)), 'utf8')

describe('шапка теста уровня: компактная строка и полоса прогресса', () => {
  it('шапка одной строкой высотой 56 px плюс полоса прогресса — не выше 64 px', () => {
    expect(src).toMatch(/<div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4 sm:gap-3 sm:px-6">/)
    // в строке шапки нет flex-wrap: ничего не переносится на вторую строку
    const row = src.match(/<div className="mx-auto flex h-14[^"]*">/)?.[0] ?? ''
    expect(row).not.toContain('flex-wrap')
    expect(src).toContain('role="progressbar"')
  })

  it('заголовок в одну строку с обрезкой многоточием и не сжимается по буквам', () => {
    expect(src).toMatch(/<h1 className="min-w-0 flex-1 truncate text-label font-medium" title=\{title\}>\{title\}<\/h1>/)
    expect(src).toMatch(/<span className="min-w-0 flex-1 truncate text-label font-medium" title=\{title\}>\{title\}<\/span>/)
    expect(src).not.toContain('min-w-[8rem]')
  })

  it('кнопка выхода — иконочная с подписью для скринридера, счётчик цели и серия на месте', () => {
    expect(src).toMatch(/aria-label=\{t\('test\.exit'\)\}/)
    expect(src).toContain("t('lesson.daily.goal'")
    expect(src).toContain("t('lesson.daily.streak'")
  })

  it('черновик теста сохраняется и очищается после завершения', () => {
    expect(src).toContain('readTestDraft(level)')
    expect(src).toContain('saveTestDraft(')
    expect(src).toContain('clearTestDraft(level)')
  })
})
