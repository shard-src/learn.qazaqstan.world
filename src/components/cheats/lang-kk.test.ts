import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('../../pages/Cheatsheets.tsx', import.meta.url)), 'utf8')

/** Открывающий тег, внутри которого стоит className: учитывает вложенные фигурные скобки. */
function tagAt(text: string, classNameIndex: number): string {
  const start = text.lastIndexOf('<', classNameIndex)
  let depth = 0
  let i = start + 1
  for (; i < text.length; i++) {
    const ch = text[i]
    if (ch === '{') depth += 1
    else if (ch === '}' && depth > 0) depth -= 1
    else if (ch === '>' && depth === 0) break
  }
  return text.slice(start, i + 1)
}

describe('шпаргалки: lang="kk" у казахского текста', () => {
  it('каждый элемент с литеральным классом kk помечен lang="kk"', () => {
    let checked = 0
    const re = /className="([^"]*)"/g
    let m: RegExpExecArray | null
    while ((m = re.exec(src))) {
      const classes = (m[1] ?? '').split(/\s+/).filter(Boolean)
      if (!classes.includes('kk')) continue
      const tag = tagAt(src, m.index)
      checked += 1
      expect(tag, tag.slice(0, 140)).toMatch(/\blang=/)
    }
    expect(checked).toBeGreaterThanOrEqual(8)
  })

  it('текст тренажёра подписан заголовком, скрытая обрезанная подпись убрана', () => {
    expect(src).not.toContain('htmlFor="cheat-drill"')
    expect(src).toContain('id="cheat-drill-title"')
    expect(src).toContain('aria-labelledby="cheat-drill-title"')
  })

  it('кнопка раскрытия перевода не размонтируется и сообщает aria-expanded', () => {
    expect(src).toContain('aria-expanded={revealed}')
    expect(src).toContain("const revealed = shown.has(id)")
  })
})
