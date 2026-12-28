// Страница 404 (public/404.html): статическая заглушка GitHub Pages.
// Проверяем контраст ссылок и основного текста к фону страницы (WCAG 1.4.3, ≥ 4.5:1)
// в светлой и тёмной темах и сообщение браузеру о поддержке обеих тем.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const html = readFileSync(fileURLToPath(new URL('../public/404.html', import.meta.url)), 'utf8')
const style = (html.match(/<style>([\s\S]*?)<\/style>/) ?? [])[1] ?? ''

type Rule = { selectors: string[]; declarations: Record<string, string> }
type LinearRgb = [number, number, number]

/** Блок @media с указанным заголовком: тело блока и CSS без него (учёт вложенных скобок). */
function mediaBlock(css: string, prelude: string): { base: string; block: string } {
  const start = css.indexOf(prelude)
  if (start === -1) return { base: css, block: '' }
  const open = css.indexOf('{', start + prelude.length)
  if (open === -1) return { base: css, block: '' }
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) return { base: css.slice(0, start) + css.slice(i + 1), block: css.slice(open + 1, i) }
    }
  }
  return { base: css, block: '' }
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
    if (selectors.length === 0 || selectors.some((selector) => selector.startsWith('@'))) continue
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

/** Объявления правил с точным набором селекторов (порядок селекторов и свойств не важен). */
function declarationsOf(fragment: string, selectors: string[]): Record<string, string> {
  const wanted = selectors.slice().sort().join(',')
  const merged: Record<string, string> = {}
  for (const rule of cssRules(fragment)) {
    if (rule.selectors.slice().sort().join(',') === wanted) Object.assign(merged, rule.declarations)
  }
  return merged
}

/** Объявления корня документа: селектор `:root` и эквивалентный ему `html` равноправны. */
function rootDeclarations(fragment: string): Record<string, string> {
  const merged: Record<string, string> = {}
  for (const rule of cssRules(fragment)) {
    if (rule.selectors.length > 0 && rule.selectors.every((selector) => selector === ':root' || selector === 'html')) {
      Object.assign(merged, rule.declarations)
    }
  }
  return merged
}

/** Фон страницы в любой эквивалентной записи: `background-color` или шорткат `background`. */
function backgroundColor(declarations: Record<string, string>): string | undefined {
  return declarations['background-color'] ?? declarations['background']
}

/** Значение с подстановкой var(--x) из карты переменных (до 5 уровней вложенности). */
function resolveVars(value: string | undefined, vars: Record<string, string>): string {
  let current = (value ?? '').trim()
  for (let i = 0; i < 5; i++) {
    const match = current.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/)
    if (!match) break
    current = (vars[match[1]] ?? match[2] ?? '').trim()
  }
  return current
}

function decodeSrgb(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
}

/** Цвет CSS (hex #rgb/#rrggbb, rgb()/rgba() или oklch) → линейный sRGB 0..1 для контраста по WCAG 2.x. */
function parseColor(raw: string): LinearRgb | null {
  const value = raw.trim().toLowerCase()
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/)
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].split('').map((ch) => ch + ch).join('') : hex[1]
    return [0, 2, 4].map((i) => decodeSrgb(parseInt(digits.slice(i, i + 2), 16) / 255)) as LinearRgb
  }
  const rgb = value.match(/^rgba?\(([^)]+)\)$/)
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3)
    if (parts.length < 3) return null
    const channels = parts.map((part) => {
      const n = Number.parseFloat(part)
      if (!Number.isFinite(n)) return NaN
      return part.endsWith('%') ? Math.min(1, Math.max(0, n / 100)) : Math.min(1, Math.max(0, n / 255))
    })
    if (!channels.every(Number.isFinite)) return null
    return channels.map(decodeSrgb) as LinearRgb
  }
  const oklch = value.match(/^oklch\(([^)]+)\)$/)
  if (oklch) {
    const parts = oklch[1].split(/[\s/]+/).filter(Boolean)
    const lightness = Number.parseFloat(parts[0] ?? '')
    const chroma = Number.parseFloat(parts[1] ?? '')
    const hue = parts[2] === 'none' ? 0 : Number.parseFloat(parts[2] ?? '')
    if (![lightness, chroma, hue].every(Number.isFinite)) return null
    const rad = (hue * Math.PI) / 180
    const a = chroma * Math.cos(rad)
    const b = chroma * Math.sin(rad)
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
    const linear: LinearRgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    return linear.map((channel) => Math.min(1, Math.max(0, channel))) as LinearRgb
  }
  return null
}

function luminance([r, g, b]: LinearRgb): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(fg: LinearRgb, bg: LinearRgb): number {
  const a = luminance(fg)
  const b = luminance(bg)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const DARK_MEDIA = '@media (prefers-color-scheme: dark)'
const MIN_CONTRAST = 4.5

const { base: baseCss, block: darkCss } = mediaBlock(style, DARK_MEDIA)
const baseVars = rootDeclarations(baseCss)
const darkVars = { ...baseVars, ...rootDeclarations(darkCss) }

/** Фон страницы, текст и ссылки темы после подстановки var(--x). */
function themeColors(themeCss: string, vars: Record<string, string>) {
  const body = { ...declarationsOf(baseCss, ['body']), ...declarationsOf(themeCss, ['body']) }
  const link = { ...declarationsOf(baseCss, ['a']), ...declarationsOf(themeCss, ['a']) }
  return {
    bg: parseColor(resolveVars(backgroundColor(body), vars)),
    text: parseColor(resolveVars(body['color'], vars)),
    link: parseColor(resolveVars(link['color'], vars)),
  }
}

describe('public/404.html: контраст и тёмная тема', () => {
  it('светлая тема: ссылки не ниже 4.5:1 к фону страницы', () => {
    const { bg, link } = themeColors(baseCss, baseVars)
    expect(bg, 'не разобран фон страницы (body background)').not.toBeNull()
    expect(link, 'не разобран цвет ссылок (a color)').not.toBeNull()
    if (!bg || !link) return
    expect(contrast(link, bg)).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })

  it('светлая тема: основной текст не ниже 4.5:1 к фону страницы', () => {
    const { bg, text } = themeColors(baseCss, baseVars)
    expect(bg, 'не разобран фон страницы (body background)').not.toBeNull()
    expect(text, 'не разобран цвет текста (body color)').not.toBeNull()
    if (!bg || !text) return
    expect(contrast(text, bg)).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })

  it('тёмная тема (prefers-color-scheme: dark): ссылки и текст не ниже 4.5:1 к фону', () => {
    expect(darkCss, 'нет блока @media (prefers-color-scheme: dark)').not.toBe('')
    const { bg, text, link } = themeColors(darkCss, darkVars)
    expect(bg, 'не разобран тёмный фон страницы').not.toBeNull()
    expect(text, 'не разобран тёмный цвет текста').not.toBeNull()
    expect(link, 'не разобран тёмный цвет ссылок').not.toBeNull()
    if (!bg || !text || !link) return
    expect(contrast(link, bg)).toBeGreaterThanOrEqual(MIN_CONTRAST)
    expect(contrast(text, bg)).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })

  it('сообщает браузеру о поддержке светлой и тёмной тем (color-scheme: light dark)', () => {
    const meta = (html.match(/<meta\s+name="color-scheme"\s+content="([^"]+)"/) ?? [])[1]
    const scheme = resolveVars(baseVars['color-scheme'] ?? meta, baseVars)
    expect(scheme).toBe('light dark')
  })

  it('в разметке нет инлайновых стилей, которые обошли бы проверку контраста', () => {
    expect(html, 'инлайновый style перекрыл бы цвета темы из <style>').not.toMatch(/<[a-z][^>]*\sstyle\s*=/i)
  })
})
