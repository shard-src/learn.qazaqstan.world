import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const raw = readFileSync(fileURLToPath(new URL('./Cheatsheets.tsx', import.meta.url)), 'utf8').replace(/\r\n?/g, '\n')

/** Открывающий тег обёртки таблицы (прокручиваемый контейнер) в BlockView. */
function tableWrapperTag(source: string): string {
  const table = source.indexOf('<table className="w-full border-collapse text-sm">')
  expect(table, 'Cheatsheets.tsx: не найдена таблица шпаргалки').toBeGreaterThanOrEqual(0)
  const start = source.lastIndexOf('<div', table)
  expect(start, 'Cheatsheets.tsx: нет обёртки таблицы').toBeGreaterThanOrEqual(0)
  const tag = source.slice(start, table)
  expect(tag, 'Cheatsheets.tsx: таблица не внутри div-обёртки').toContain('overflow-x-auto')
  return tag
}

describe('шпаргалки: прокручиваемая таблица доступна с клавиатуры', () => {
  const tag = tableWrapperTag(raw)

  it('обёртка таблицы фокусируется штатно (tabIndex=0)', () => {
    expect(tag).toContain('tabIndex={0}')
  })

  it('у обёртки есть роль region или group', () => {
    expect(tag).toMatch(/role="(region|group)"/)
  })

  it('у обёртки есть непустое доступное имя: подпись таблицы на языке страницы или название шпаргалки', () => {
    expect(tag).toMatch(/aria-label=\{tableLabel\}/)
    const assign = /const tableLabel\s*=\s*([^\n]+)/.exec(raw)?.[1] ?? ''
    expect(assign, 'Cheatsheets.tsx: не найдено имя таблицы').toContain('block.caption?.[lang]')
    expect(assign, 'Cheatsheets.tsx: нет запасного имени — названия шпаргалки').toContain('fallbackLabel')
    expect(raw, 'Cheatsheets.tsx: BlockView не получает название шпаргалки').toMatch(/fallbackLabel=\{sheet\.title\[lang\]\}/)
    expect(raw, 'Cheatsheets.tsx: пустая подпись не должна оставаться именем').not.toContain('aria-label=""')
  })

  it('фокус виден токенами проекта, прокрутка по горизонтали сохранена', () => {
    expect(tag).toContain('overflow-x-auto')
    expect(tag).toContain('focus-visible:outline-2')
    expect(tag).toContain('focus-visible:outline-offset-2')
    expect(tag).toContain('focus-visible:outline-ring')
  })
})
