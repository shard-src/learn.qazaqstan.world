import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const raw = readFileSync(fileURLToPath(new URL('./Course.tsx', import.meta.url)), 'utf8').replace(/\r\n?/g, '\n')
const flat = raw.replace(/\s+/g, ' ').trim()

/** JSX-блок ссылок грамматики в карточке темы главной: ветвь `grammar.length > 0`. */
function grammarBlock(source: string): string {
  const start = source.indexOf('{grammar.length > 0 ? (')
  expect(start, 'Course.tsx: нет блока грамматики в карточке темы').toBeGreaterThanOrEqual(0)
  const end = source.indexOf(') : null}', start)
  expect(end, 'Course.tsx: блок грамматики не закрыт').toBeGreaterThan(start)
  return source.slice(start, end)
}

/** Открывающие теги <Link ...> внутри фрагмента (className может быть многострочным). */
function linkTags(source: string): string[] {
  return source.match(/<Link\b[^>]*>/g) ?? []
}

describe('главная: тач-цели ссылок грамматики в карточке темы', () => {
  const block = grammarBlock(flat)

  it('в блоке грамматики есть ссылки на разделы /grammar/<id>', () => {
    expect(block).toContain('grammar.map((section)')
    const tags = linkTags(block)
    expect(tags.length, 'Course.tsx: нет ссылки грамматики в карточке темы').toBeGreaterThan(0)
    for (const tag of tags) expect(tag, 'адрес ссылки грамматики').toContain("to={'/grammar/' + section.id}")
  })

  it('каждая ссылка грамматики не ниже 44 px (min-h-touch) и не инлайновая', () => {
    for (const tag of linkTags(block)) {
      const cls = /className="([^"]*)"/.exec(tag)?.[1] ?? ''
      // Высота ссылки не меньше --size-touch (44 px): min-h-touch или min-h-11.
      expect(cls, 'тач-цель ссылки грамматики без min-h-touch: ' + tag).toMatch(/\b(min-h-touch|min-h-11)\b/)
      // min-height не действует на display: inline — ссылка должна быть флексом/блоком.
      expect(cls, 'ссылка грамматики инлайновая (min-height не сработает): ' + tag).toMatch(
        /\b(inline-flex|flex|block|grid)\b/,
      )
      expect(tag, 'ссылка грамматики не должна обходить правило тач-целей').not.toContain('data-touch="exempt"')
      expect(cls, 'ссылка грамматики не должна сбрасывать минимальную высоту').not.toMatch(/\bmin-h-0\b/)
    }
  })

  it('контейнер блока грамматики переносит ссылки без горизонтального переполнения', () => {
    expect(block).toMatch(/<p className="[^"]*\bflex-wrap\b/)
  })
})
