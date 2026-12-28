import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const src = readFileSync(fileURLToPath(new URL('./GrammarArticle.tsx', import.meta.url)), 'utf8')

/** Исходник без привязки к форматированию: переводы строк и повторные пробелы схлопываются. */
const flatSrc = src.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

/** Открывающий тег <name …>. */
function openTag(text: string, name: string): string {
  const m = text.match(new RegExp('<' + name + '\\b[^>]*>'))
  expect(m, 'не найден тег <' + name + '>').not.toBeNull()
  return m![0]
}

/** Классы тега как набор токенов — проверки не зависят от порядка классов. */
function classesOf(tag: string): string[] {
  const m = tag.match(/className="([^"]*)"/)
  expect(m, 'у тега нет className').not.toBeNull()
  return m![1].split(/\s+/).filter(Boolean)
}

describe('грамматика: карточка раздела занимает всю ширину контейнера страницы', () => {
  const articleTag = openTag(flatSrc, 'article')
  const navTag = openTag(flatSrc, 'nav')

  it('карточка статьи не уже контейнера: без mx-auto и max-w-*, остаётся .clay на всю ширину', () => {
    const cls = classesOf(articleTag)
    expect(cls).toEqual(expect.arrayContaining(['clay', 'flex', 'w-full', 'flex-col', 'gap-6', 'p-5', 'sm:p-8']))
    expect(cls.filter((c) => /(?:^|:)mx-auto$/.test(c))).toEqual([])
    expect(cls.filter((c) => /(?:^|:)max-w-/.test(c))).toEqual([])
  })

  it('навигация соседних разделов тоже на всю ширину контейнера', () => {
    const cls = classesOf(navTag)
    expect(cls).toEqual(
      expect.arrayContaining(['flex', 'w-full', 'flex-col', 'gap-3', 'sm:flex-row', 'sm:items-stretch', 'sm:justify-between']),
    )
    expect(cls.filter((c) => /(?:^|:)mx-auto$/.test(c))).toEqual([])
    expect(cls.filter((c) => /(?:^|:)max-w-/.test(c))).toEqual([])
  })

  it('текст статьи по-прежнему рендерит Markdown (.prose 72ch), карточка его не сжимает', () => {
    expect(flatSrc).toContain('<Markdown text={data} />')
  })
})
