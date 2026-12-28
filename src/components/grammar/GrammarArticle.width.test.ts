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

/** Открывающие теги <Link …> исходника (без схлопывания пробелов). */
function linkTags(text: string): string[] {
  return [...text.matchAll(/<Link\b[^>]*>/g)].map((m) => m[0])
}

/** Выражение className={cn(…)} ссылки: строки классов и условие single. */
function navClassExpr(tag: string): string {
  const m = tag.match(/className=\{cn\(\s*([\s\S]*?)\s*\)\}/)
  expect(m, 'className ссылки должен собираться через cn()').not.toBeNull()
  return m![1].replace(/\s+/g, ' ').trim()
}

/** Ветки тернарника single ? 'одна карточка' : 'два соседа'. */
function neighbourBranches(expr: string): { single: string; both: string } {
  const m = expr.match(/single \? '([^']*)' : '([^']*)'/)
  expect(m, 'ширина карточки соседа должна зависеть от single: ' + expr).not.toBeNull()
  return { single: m![1], both: m![2] }
}

describe('грамматика: статья занимает всю ширину карточки', () => {
  const articleTag = openTag(flatSrc, 'article')
  const navTag = openTag(flatSrc, 'nav')

  it('карточка статьи не уже контейнера: без mx-auto и max-w-*, остаётся .clay на всю ширину', () => {
    const cls = classesOf(articleTag)
    expect(cls).toEqual(expect.arrayContaining(['clay', 'flex', 'w-full', 'flex-col', 'gap-6', 'p-5', 'sm:p-8']))
    expect(cls.filter((c) => /(?:^|:)mx-auto$/.test(c))).toEqual([])
    expect(cls.filter((c) => /(?:^|:)max-w-/.test(c))).toEqual([])
  })

  it('текст статьи не ограничен 72ch: Markdown получает max-w-none', () => {
    const tag = openTag(flatSrc, 'Markdown')
    expect(tag).toContain('text={data}')
    expect(classesOf(tag)).toContain('max-w-none')
  })

  it('навигация соседних разделов на всю ширину контейнера', () => {
    const cls = classesOf(navTag)
    expect(cls).toEqual(
      expect.arrayContaining(['flex', 'w-full', 'flex-col', 'gap-3', 'sm:flex-row', 'sm:items-stretch', 'sm:justify-between']),
    )
    expect(cls.filter((c) => /(?:^|:)mx-auto$/.test(c))).toEqual([])
    expect(cls.filter((c) => /(?:^|:)max-w-/.test(c))).toEqual([])
  })

  it('один сосед (первый или последний раздел) занимает всю строку, 48% — только для двух', () => {
    expect(flatSrc).toContain('const single = !prev || !next')
    const links = linkTags(src)
    const prevTag = links.find((t) => t.includes('prev.section.id'))
    const nextTag = links.find((t) => t.includes('next.section.id'))
    expect(prevTag, 'не найдена ссылка «Предыдущий раздел»').toBeDefined()
    expect(nextTag, 'не найдена ссылка «Следующий раздел»').toBeDefined()
    for (const [name, tag] of [['prev', prevTag!], ['next', nextTag!]] as const) {
      const b = neighbourBranches(navClassExpr(tag))
      expect(b.single + ' (' + name + ')', 'одиночная карточка на всю ширину строки').toContain('w-full')
      expect(b.single).not.toContain('max-w-[48%]')
      expect(b.both).toContain('sm:max-w-[48%]')
    }
    // 48% встречается ровно дважды — в ветках для двух соседей.
    expect((src.match(/sm:max-w-\[48%\]/g) ?? []).length).toBe(2)
  })
})
