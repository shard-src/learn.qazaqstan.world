import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

/** Файлы моей зоны (вне PR #38), которые выводят казахский текст. */
const ZONE = [
  './Blocks.tsx',
  './ErrorBoundary.tsx',
  './ExplainPanel.tsx',
  './GrammarSheet.tsx',
  './KazakhKeyboard.tsx',
  './grammar/GrammarHead.tsx',
  './dict/WordItem.tsx',
  './games/AssembleGame.tsx',
  './games/EndingsGame.tsx',
  './games/FindGame.tsx',
  './games/PairsGame.tsx',
  './games/RevealGame.tsx',
  './games/SortGame.tsx',
  './games/SpeedGame.tsx',
  '../pages/LevelTest.tsx',
  '../pages/Levels.tsx',
]

/** Файлы моей зоны, в которых только русский интерфейс: казахских текстовых узлов нет. */
const INTERFACE_ONLY = [
  './AchievementsToast.tsx',
  './Ring.tsx',
  './SaveStatusBanner.tsx',
  './StatTile.tsx',
  '../pages/Achievements.tsx',
  '../pages/GamePlay.tsx',
  '../pages/Games.tsx',
  '../pages/Grammar.tsx',
  '../pages/NotFound.tsx',
]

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

describe('разметка lang="kk" в моей зоне', () => {
  it('каждый элемент с литеральным классом kk помечен lang', () => {
    let checked = 0
    for (const rel of ZONE) {
      const src = read(rel)
      const re = /className="([^"]*)"/g
      let m: RegExpExecArray | null
      while ((m = re.exec(src))) {
        const classes = (m[1] ?? '').split(/\s+/).filter(Boolean)
        if (!classes.includes('kk')) continue
        checked += 1
        const tag = tagAt(src, m.index)
        expect(tag, rel + ': ' + tag.slice(0, 140)).toMatch(/\blang=/)
      }
    }
    expect(checked).toBeGreaterThanOrEqual(12)
  })

  it('условные казахские строки получают lang="kk" только для казахского текста', () => {
    const pairs = read('./games/PairsGame.tsx')
    expect(pairs).toContain("lang={card.kk ? 'kk' : undefined}")

    const speed = read('./games/SpeedGame.tsx')
    expect(speed).toContain("lang={question.toKk ? undefined : 'kk'}")
    expect(speed).toContain("lang={question.toKk ? 'kk' : undefined}")

    const levelTest = read('../pages/LevelTest.tsx')
    expect(levelTest).toContain("lang={kk ? 'kk' : undefined}")

    const explain = read('./ExplainPanel.tsx')
    expect(explain).toContain("lang={ending.wrong ? 'kk' : undefined}")
    expect(explain).toContain("lang={ending.right ? 'kk' : undefined}")
    expect(explain).toContain('<span className="sr-only" lang={lang}>')
  })

  it('страницы и плашки без казахского текста не помечают интерфейс lang="kk"', () => {
    for (const rel of INTERFACE_ONLY) {
      const src = read(rel)
      expect(src, rel).not.toMatch(/lang=["']kk["']/)
    }
  })
})
