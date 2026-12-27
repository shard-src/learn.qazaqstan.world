import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { I18nProvider } from '@/app/i18n'
import { games } from '@/i18n/games'
import type { Lang, Word } from '@/lib/types'
import { FindGame } from './FindGame'

const noop = () => {}

const word = (kk: string, ru: string, en: string): Word => ({
  id: 'test:' + kk,
  catId: 'test',
  kk,
  ex: 'Мысал.',
  ru: { w: ru, ex: 'Пример.' },
  en: { w: en, ex: 'Example.' },
})

// Переводы разные: pickWords отбрасывает слова с одинаковыми переводами.
const words: Word[] = [
  word('әке', 'отец', 'father'),
  word('ана', 'мать', 'mother'),
  word('нан', 'хлеб', 'bread'),
  word('қала', 'город', 'city'),
  word('бала', 'ребёнок', 'child'),
  word('гүл', 'цветок', 'flower'),
  word('кітап', 'книга', 'book'),
  word('мектеп', 'школа', 'school'),
]

function render(lang: Lang): string {
  return renderToStaticMarkup(
    h(I18nProvider, { lang, children: h(FindGame, { words, lang, rounds: 4, onFinish: noop, onScore: noop }) }),
  )
}

interface Cell {
  attrs: string
  inner: string
}

function cellButtons(html: string): Cell[] {
  const out: Cell[] = []
  const re = /<button\b([^>]*)>([\s\S]*?)<\/button>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(html))) out.push({ attrs: m[1] ?? '', inner: m[2] ?? '' })
  return out
}

function textOf(inner: string): string {
  return inner
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function prefix(lang: Lang, r: number, c: number): string {
  return lang === 'ru' ? 'Строка ' + r + ', столбец ' + c + ':' : 'Row ' + r + ', column ' + c + ':'
}

describe('игра «Найди слова»: имя клетки из содержимого с lang="kk" у буквы', () => {
  for (const lang of ['ru', 'en'] as const) {
    it('64 клетки без aria-label, буква в span lang="kk", префикс на языке интерфейса (' + lang + ')', () => {
      const html = render(lang)
      const cells = cellButtons(html)
      expect(cells).toHaveLength(64)
      cells.forEach((cell, i) => {
        const r = Math.floor(i / 8) + 1
        const c = (i % 8) + 1
        const label = prefix(lang, r, c)
        const letter = /<span lang="kk">([^<]*)<\/span>/.exec(cell.inner)?.[1] ?? ''
        expect(cell.attrs, 'клетка ' + i).not.toContain('aria-label')
        expect(cell.attrs, 'клетка ' + i).toContain('aria-pressed="false"')
        expect(letter, 'клетка ' + i).not.toBe('')
        expect(cell.inner, 'клетка ' + i).toContain('<span class="sr-only">' + label + ' </span>')
        expect(textOf(cell.inner), 'клетка ' + i).toBe(label + ' ' + letter)
        expect(cell.inner.match(/lang="kk"/g), 'клетка ' + i).toHaveLength(1)
      })
    })
  }

  it('FindGame не задаёт имя клетки через aria-label', () => {
    const src = readFileSync(fileURLToPath(new URL('./FindGame.tsx', import.meta.url)), 'utf8')
    const start = src.indexOf('data-cell={i}')
    const end = src.indexOf('</button>', start)
    const cell = src.slice(start, end)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(cell).not.toContain('aria-label')
    expect(cell).toContain("{' '}</span>")
    expect(cell).toContain('<span lang="kk">{letter}</span>')
  })
})

describe('строка games.find.cell — только префикс, без буквы', () => {
  it('ru и en без плейсхолдера {letter}', () => {
    expect(games['games.find.cell']).toEqual({ ru: 'Строка {r}, столбец {c}:', en: 'Row {r}, column {c}:' })
    expect(games['games.find.cell'].ru).not.toContain('{letter}')
    expect(games['games.find.cell'].en).not.toContain('{letter}')
  })
})
