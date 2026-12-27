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

describe('шпаргалки: доступное имя кнопки раскрытия включает перевод', () => {
  /** Исходник без привязки к переносам строк: проверки структуры не зависят от форматирования. */
  const flat = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\s+/g, ' ').trim()

  const cell = flat(src.match(/function Cell\([\s\S]*?\n\}/)?.[0] ?? '')

  it('в раскрытом состоянии перевод озвучивается, в скрытом — скрыт от скринридера', () => {
    expect(cell.length).toBeGreaterThan(0)
    const revealedStart = cell.indexOf('{revealed ? (')
    const hiddenStart = cell.indexOf(') : (', revealedStart)
    const end = cell.indexOf('</button>', hiddenStart)
    expect(revealedStart).toBeGreaterThan(-1)
    expect(hiddenStart).toBeGreaterThan(revealedStart)
    expect(end).toBeGreaterThan(hiddenStart)
    const revealedBranch = cell.slice(revealedStart, hiddenStart)
    const hiddenBranch = cell.slice(hiddenStart, end)

    // Раскрытый перевод входит в доступное имя кнопки: aria-hidden у него нет, подсказка и слово — узлы.
    expect(cell).toContain('aria-expanded={revealed}')
    expect(revealedBranch).toContain("<span className=\"sr-only\">{t('cheats.revealed')}: </span>")
    expect(revealedBranch).toContain('<span className="kk" lang="kk">{cell.kk}</span>')
    expect(revealedBranch).toContain('<span className="block text-caption text-muted-foreground">')
    expect(revealedBranch).not.toContain('aria-hidden')

    // Скрытый перевод остаётся только для печати: многоточие и print-reveal скрыты от скринридера.
    expect(hiddenBranch).toContain("<span className=\"sr-only\">{t('cheats.reveal')}: </span>")
    expect(hiddenBranch).toContain('<span className="kk" lang="kk">{cell.kk}</span>')
    expect(hiddenBranch).toContain('aria-hidden="true"')
    expect(hiddenBranch).toContain(
      '<span className="print-reveal text-caption text-muted-foreground" aria-hidden="true">{cell[lang]}</span>',
    )
  })
})
