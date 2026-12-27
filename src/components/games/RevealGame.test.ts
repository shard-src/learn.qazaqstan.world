import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const src = readFileSync(fileURLToPath(new URL('./RevealGame.tsx', import.meta.url)), 'utf8')

/** Алфавит клавиатуры игры: каждая буква — отдельная кнопка. */
const ALPHABET = Array.from('АӘБВГҒДЕЁЖЗИЙКҚЛМНҢОӨПРСТУҰҮФХҺЦЧШЩЪЫІЬЭЮЯ')

/** Ширина внутренней области карточки игры: main max-w-3xl (px-4 / sm:px-6) и clay-карточка (p-5 / sm:p-8). */
function cardInner(viewport: number): number {
  const main = Math.min(viewport, 768)
  const gutter = viewport >= 640 ? 48 : 32
  const padding = viewport >= 640 ? 64 : 40
  return main - gutter - padding
}

/** Зазор сетки в px по классу gap-* (шаг 4 px). */
function gapPx(cls: string[], viewport: number): number {
  let best = { min: -1, px: 0 }
  for (const token of cls) {
    const m = token.match(/^(?:(sm|md):)?gap-([\d.]+)$/)
    if (!m) continue
    const min = m[1] === 'sm' ? 640 : m[1] === 'md' ? 768 : 0
    if (viewport >= min && min > best.min) best = { min, px: Number(m[2]) * 4 }
  }
  return best.px
}

/** Число колонок сетки на данной ширине окна: base -> sm (640) -> md (768). */
function colsPx(cls: string[], viewport: number): number {
  let best = { min: -1, cols: 0 }
  for (const token of cls) {
    const m = token.match(/^(?:(sm|md):)?grid-cols-(\d+)$/)
    if (!m) continue
    const min = m[1] === 'sm' ? 640 : m[1] === 'md' ? 768 : 0
    if (viewport >= min && min > best.min) best = { min, cols: Number(m[2]) }
  }
  return best.cols
}

function classesOf(tag: string): string[] {
  const m = tag.match(/className="([^"]*)"/)
  return m ? m[1].split(/\s+/).filter(Boolean) : []
}

describe('игра «Открой слово»: клавиатура на телефоне — тач-цели 44×44 px и зазор 8 px', () => {
  const gridTag = src.match(/<div className="([^"]*grid-cols-\d+[^"]*)">/)
  const cls = gridTag ? gridTag[1].split(/\s+/).filter(Boolean) : []

  it('сетка клавиатуры найдена и содержит все 42 буквы отдельными кнопками', () => {
    expect(gridTag, 'не найдена сетка клавиатуры').not.toBeNull()
    expect(ALPHABET).toHaveLength(42)
    expect(src).toContain('{ALPHABET.map((letter) => {')
  })

  it('на 360 и 390 px колонки дают кнопку не меньше 44 px при зазоре не меньше 8 px', () => {
    for (const viewport of [360, 390]) {
      const gap = gapPx(cls, viewport)
      const cols = colsPx(cls, viewport)
      expect(cols, 'колонок на ' + viewport + ' px').toBeGreaterThan(0)
      expect(gap, 'зазор на ' + viewport + ' px').toBeGreaterThanOrEqual(8)
      const track = (cardInner(viewport) - (cols - 1) * gap) / cols
      expect(track, 'ширина кнопки на ' + viewport + ' px').toBeGreaterThanOrEqual(44)
    }
  })

  it('на широких экранах раскладка остаётся плотной: 11 колонок с md и 44 px на кнопку', () => {
    for (const viewport of [640, 768, 1280]) {
      const gap = gapPx(cls, viewport)
      const cols = colsPx(cls, viewport)
      expect(gap, 'зазор на ' + viewport + ' px').toBeGreaterThanOrEqual(8)
      const track = (cardInner(viewport) - (cols - 1) * gap) / cols
      expect(track, 'ширина кнопки на ' + viewport + ' px').toBeGreaterThanOrEqual(44)
    }
    expect(colsPx(cls, 1280)).toBe(11)
  })

  it('кнопка буквы — не меньше 44×44 px и не исключена из проверки тач-целей', () => {
    const button = src.match(/<button[\s\S]*?className="(word-block kk[^"]*)"/)
    expect(button, 'не найдена кнопка буквы').not.toBeNull()
    const tokens = ((button as RegExpMatchArray)[1] ?? '').split(/\s+/).filter(Boolean)
    expect(tokens).toEqual(expect.arrayContaining(['word-block', 'min-h-11', 'min-w-touch']))
    expect((button as RegExpMatchArray)[0]).not.toContain('data-touch="exempt"')
    expect(classesOf((button as RegExpMatchArray)[0])).not.toContain('grid-cols-7')
  })
})
