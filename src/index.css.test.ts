// Тест на общие стили приложения (src/index.css): таблицы .prose и узкие экраны.
// Стили статических SEO-страниц проверяет scripts/build-seo.test.mjs по собранному seo.css.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const cssText = readFileSync(fileURLToPath(new URL('./index.css', import.meta.url)), 'utf8')

type Rule = { selectors: string[]; declarations: Record<string, string> }

/** Тело блока с указанным заголовком (@media …) с учётом вложенных фигурных скобок. */
function cssBlock(css: string, prelude: string): string {
  const start = css.indexOf(prelude)
  if (start === -1) return ''
  const open = css.indexOf('{', start + prelude.length)
  if (open === -1) return ''
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) return css.slice(open + 1, i)
    }
  }
  return ''
}

/** Правила CSS из фрагмента: селекторы и объявления; комментарии отбрасываются. */
function cssRules(fragment: string): Rule[] {
  const rules: Rule[] = []
  const clean = fragment.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const match of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]
      .split(',')
      .map((part) => part.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
    if (selectors.some((selector) => selector.startsWith('@'))) continue
    const declarations: Record<string, string> = {}
    for (const part of match[2].split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      declarations[part.slice(0, colon).trim()] = part.slice(colon + 1).replace(/\s+/g, ' ').trim()
    }
    rules.push({ selectors, declarations })
  }
  return rules
}

/** Объявления правил с точным набором селекторов: порядок свойств и пробелы не важны. */
function declarationsOf(fragment: string, selectors: string[]): Record<string, string> {
  const wanted = selectors.slice().sort().join(',')
  const merged: Record<string, string> = {}
  for (const rule of cssRules(fragment)) {
    if (rule.selectors.slice().sort().join(',') === wanted) Object.assign(merged, rule.declarations)
  }
  return merged
}

/** Отступы из сокращённой записи padding в rem. */
function paddingRem(value: string | undefined): { vertical: number; horizontal: number } | null {
  if (!value) return null
  const parts = value
    .trim()
    .split(/\s+/)
    .map((part) => (/^[\d.]+rem$/.test(part) ? Number.parseFloat(part) : Number.NaN))
  if (parts.length === 0 || parts.some((part) => Number.isNaN(part))) return null
  if (parts.length === 1) return { vertical: parts[0], horizontal: parts[0] }
  return { vertical: parts[0], horizontal: parts[1] }
}

const MEDIA_NARROW = '@media (max-width: 480px)'
const mediaStart = cssText.indexOf(MEDIA_NARROW)
const baseCss = mediaStart === -1 ? cssText : cssText.slice(0, mediaStart)
const narrowCss = cssBlock(cssText, MEDIA_NARROW)
const CELLS = ['.prose th', '.prose td']

describe('.prose: таблицы', () => {
  it('ячейки переносят длинные слова: overflow-wrap: anywhere', () => {
    const cell = declarationsOf(baseCss, CELLS)
    expect(cell['overflow-wrap']).toBe('anywhere')
  })

  it('на узких экранах (≤ 480 px) горизонтальные отступы ячеек уменьшены', () => {
    const base = paddingRem(declarationsOf(baseCss, CELLS).padding)
    expect(base, 'нет правила .prose th, .prose td с padding в базовых стилях').not.toBeNull()
    const narrow = paddingRem(declarationsOf(narrowCss, CELLS).padding)
    expect(narrow, 'нет правила .prose th, .prose td с padding в блоке @media (max-width: 480px)').not.toBeNull()
    if (!base || !narrow) return
    expect(narrow.horizontal).toBeLessThan(base.horizontal)
    expect(narrow.vertical).toBeGreaterThan(0)
  })

  it('на узких экранах переносятся только длинные токены: break-word вместо anywhere', () => {
    // anywhere делает min-content колонки равным одному символу: таблица сжимает колонку уже
    // самого длинного слова и рвёт обычные слова по буквам. break-word сохраняет страховку для токенов.
    expect(declarationsOf(narrowCss, CELLS)['overflow-wrap']).toBe('break-word')
  })
})
