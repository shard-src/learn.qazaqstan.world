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

const DYNAMIC_FUNCTION = /(?:var|calc|env|min|max|clamp)\s*\(/i
const NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/
const PERCENT = /^-?(?:\d+(?:\.\d+)?|\.\d+)%$/

/** Альфа CSS (число 0..1 или процент) → доля; null — не разобрано (fail closed). */
function parseAlpha(raw: string): number | null {
  const value = raw.trim()
  if (NUMBER.test(value)) return Number(value)
  if (PERCENT.test(value)) return Number(value.slice(0, -1)) / 100
  return null
}

/**
 * Непрозрачность: альфа отсутствует или равна 1 / 100%. Любая альфа меньше 1 — fail closed:
 * контраст полупрозрачного цвета к фону не считается, цвет не разбирается (тест красный).
 */
function isOpaqueAlpha(alpha: string | undefined): boolean {
  if (alpha === undefined) return true
  return parseAlpha(alpha) === 1
}

/** rgb()/rgba() в легаси-синтаксисе (запятые) и современном (пробелы, альфа через '/'). */
function parseRgbFunction(body: string): LinearRgb | null {
  if (DYNAMIC_FUNCTION.test(body)) return null
  let colorPart = body
  let alpha: string | undefined
  const slash = body.indexOf('/')
  if (slash !== -1) {
    if (body.indexOf('/', slash + 1) !== -1) return null
    colorPart = body.slice(0, slash)
    alpha = body.slice(slash + 1).trim()
    if (alpha === '' || /\s/.test(alpha)) return null
  }
  const parts = colorPart.split(/[\s,]+/).filter(Boolean)
  if (alpha === undefined && colorPart.includes(',')) {
    // Легаси-синтаксис с запятыми: четвёртый компонент — альфа.
    if (parts.length === 4) alpha = parts.pop()
  }
  if (parts.length !== 3) return null
  if (!isOpaqueAlpha(alpha)) return null
  const channels: number[] = []
  for (const part of parts) {
    if (!NUMBER.test(part) && !PERCENT.test(part)) return null
    const n = Number.parseFloat(part)
    if (!Number.isFinite(n)) return null
    channels.push(PERCENT.test(part) ? Math.min(1, Math.max(0, n / 100)) : Math.min(1, Math.max(0, n / 255)))
  }
  return channels.map(decodeSrgb) as LinearRgb
}

/** oklch(L C H) и oklch(L C H / alpha); альфа меньше 1 — fail closed. */
function parseOklchFunction(body: string): LinearRgb | null {
  if (DYNAMIC_FUNCTION.test(body)) return null
  const parts = body.split('/')
  if (parts.length > 2) return null
  const alpha = parts.length === 2 ? parts[1].trim() : undefined
  if (alpha !== undefined && (alpha === '' || /\s/.test(alpha))) return null
  if (!isOpaqueAlpha(alpha)) return null
  const comps = parts[0].split(/[\s,]+/).filter(Boolean)
  if (comps.length !== 3) return null
  const lightness = comps[0] === 'none' ? Number.NaN : Number.parseFloat(comps[0])
  const chroma = comps[1] === 'none' ? 0 : comps[1].endsWith('%') ? Number.parseFloat(comps[1]) / 100 : Number.parseFloat(comps[1])
  const hue = comps[2] === 'none' ? 0 : Number.parseFloat(comps[2])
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

/**
 * Цвет CSS → линейный sRGB 0..1 для контраста по WCAG 2.x.
 * Разбираются только непрозрачные цвета: hex #rgb/#rrggbb, rgb()/rgba() и oklch().
 * Цвет с альфой меньше 1 (включая современный синтаксис через '/'), 8-значный hex и
 * неизвестные функции (hsl и прочие) дают null — тест падает (fail closed).
 */
function parseColor(raw: string): LinearRgb | null {
  const value = raw.trim().toLowerCase()
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/)
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].split('').map((ch) => ch + ch).join('') : hex[1]
    return [0, 2, 4].map((i) => decodeSrgb(parseInt(digits.slice(i, i + 2), 16) / 255)) as LinearRgb
  }
  const rgb = value.match(/^rgba?\(([^)]*)\)$/)
  if (rgb) return parseRgbFunction(rgb[1])
  const oklch = value.match(/^oklch\(([^)]*)\)$/)
  if (oklch) return parseOklchFunction(oklch[1])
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

describe('public/404.html: разбор цвета — непрозрачность обязательна (fail closed)', () => {
  const translucent = [
    'rgba(18, 111, 119, 0.02)',
    'rgba(18, 111, 119, 0.5)',
    'rgb(18 111 119 / 2%)',
    'rgb(18 111 119 / 0.05)',
    'rgba(44, 178, 191, 0.05)',
    'rgb(44 178 191 / 0.5)',
    'oklch(0.5 0.1 200 / 0.05)',
    'oklch(0.5 0.1 200 / 50%)',
    'oklch(0.495 0.08 205 / 0.1)',
    'hsl(200 50% 40% / 0.1)',
    'hsl(200 50% 40%)',
    'color-mix(in oklch, oklch(0.495 0.08 205), white)',
    '#126f7705',
    '#126f',
    'oklch(calc(0.975) 0.004 240)',
  ]
  for (const color of translucent) {
    it('цвет с альфой меньше 1 или неизвестной функцией не разбирается: ' + color, () => {
      expect(parseColor(color), 'ожидается fail closed (null): ' + color).toBeNull()
    })
  }

  const opaque = [
    'rgb(18, 111, 119)',
    'rgb(18 111 119)',
    'rgba(18, 111, 119, 1)',
    'rgb(18 111 119 / 1)',
    'rgb(18 111 119 / 100%)',
    'oklch(0.5 0.1 200)',
    'oklch(0.495 0.08 205 / 1)',
    'oklch(0.495 0.08 205 / 100%)',
    '#126f77',
    '#fff',
  ]
  for (const color of opaque) {
    it('непрозрачный цвет разбирается: ' + color, () => {
      expect(parseColor(color), 'ожидается разбор непрозрачного цвета: ' + color).not.toBeNull()
    })
  }
})
