// Стража статики (index.html, public/404.html, public/offline.html): каждый цвет в oklch()
// лежит внутри @supports (color: oklch(0% 0 0)), а в том же контексте (медиа-условие + селектор)
// у того же свойства есть hex/rgb-фолбэк того же цвета. Safari < 15.4 не знает oklch(), а в
// пользовательских свойствах (--bs-*, :root) предшествующее объявление не спасает: var() с
// неподдерживаемым значением отбрасывается на вычислении, поэтому фолбэк задан базой, а oklch — под @supports.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const FILES = ['index.html', 'public/404.html', 'public/offline.html'] as const
const SUPPORTS_OKLCH = '@supports (color: oklch(0% 0 0))'
/** Замок намеренный: равно текущему числу объявлений с oklch() в каждом файле. */
const EXPECTED_OKLCH: Record<(typeof FILES)[number], number> = {
  'index.html': 29,
  'public/404.html': 6,
  'public/offline.html': 28,
}

interface Entry {
  media: string
  supports: string[]
  selector: string
  prop: string
  value: string
}

type Rgba = { r: number; g: number; b: number; a: number }

const normalize = (text: string): string => text.replace(/\s+/g, ' ').trim()

function findMatchingBrace(css: string, open: number): number {
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/** Объявления CSS с контекстом: медиа-условие, цепочка @supports и нормализованный селектор. */
function collectEntries(rawCss: string): Entry[] {
  const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '')
  const entries: Entry[] = []
  const walk = (source: string, media: string, supports: string[]): void => {
    let cursor = 0
    while (cursor < source.length) {
      while (cursor < source.length && /[\s;]/.test(source[cursor] as string)) cursor++
      if (cursor >= source.length) break
      const open = source.indexOf('{', cursor)
      if (open === -1) break
      const prelude = normalize(source.slice(cursor, open))
      const close = findMatchingBrace(source, open)
      if (close === -1) break
      const body = source.slice(open + 1, close)
      if (prelude.startsWith('@media')) {
        walk(body, prelude, supports)
      } else if (prelude.startsWith('@supports')) {
        walk(body, media, [...supports, prelude])
      } else if (!prelude.startsWith('@')) {
        const selector = prelude
          .split(',')
          .map(normalize)
          .join(', ')
        for (const part of body.split(';')) {
          const colon = part.indexOf(':')
          if (colon === -1) continue
          const prop = part.slice(0, colon).trim()
          const value = normalize(part.slice(colon + 1))
          if (prop && value) entries.push({ media, supports, selector, prop, value })
        }
      }
      cursor = close + 1
    }
  }
  walk(css, '', [])
  return entries
}

const COLOR_TOKEN = /oklch\([^)]*\)|rgba?\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g

function colorTokens(value: string): string[] {
  return value.match(COLOR_TOKEN) ?? []
}

/** OKLCH → sRGB по формуле CSS Color 4 (как её считает браузер): 8-битные каналы и альфа 0..1. */
function parseOklch(text: string): Rgba | null {
  const match = /^oklch\(\s*([0-9.]+)(%?)\s+([0-9.]+)(%?)\s+([0-9.]+)(?:deg)?\s*(?:\/\s*([0-9.]+)(%?))?\s*\)$/i.exec(
    text.trim(),
  )
  if (!match) return null
  const lightness = Number(match[1]) / (match[2] === '%' ? 100 : 1)
  const chroma = Number(match[3]) / (match[4] === '%' ? 100 : 1)
  const hue = (Number(match[5]) * Math.PI) / 180
  const a = chroma * Math.cos(hue)
  const b = chroma * Math.sin(hue)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  const channels = linear.map((channel) => {
    const clamped = Math.min(1, Math.max(0, channel))
    const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
    return Math.round(encoded * 255)
  })
  const alpha =
    match[6] === undefined ? 1 : Number(match[6]) / (match[7] === '%' ? 100 : 1)
  return { r: channels[0] as number, g: channels[1] as number, b: channels[2] as number, a: alpha }
}

/** Hex (#rgb/#rgba/#rrggbb/#rrggbbaa) или rgb()/rgba() → 8-битные каналы и альфа 0..1. */
function parseFallback(text: string): Rgba | null {
  const value = text.trim()
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value)
  if (hex) {
    let digits = hex[1] as string
    if (digits.length === 3 || digits.length === 4) {
      digits = digits
        .split('')
        .map((ch) => ch + ch)
        .join('')
    }
    if (digits.length !== 6 && digits.length !== 8) return null
    const channel = (index: number): number => parseInt(digits.slice(index, index + 2), 16)
    return { r: channel(0), g: channel(2), b: channel(4), a: digits.length === 8 ? channel(6) / 255 : 1 }
  }
  const rgb = /^rgba?\(([^)]*)\)$/i.exec(value)
  if (!rgb) return null
  const body = (rgb[1] as string).trim()
  let alpha = 1
  let parts: string[]
  if (body.includes(',')) {
    parts = body.split(',').map((part) => part.trim())
    if (parts.length === 4) alpha = Number(parts.pop())
    if (parts.length !== 3) return null
  } else {
    const [colors, alphaPart] = body.split('/')
    parts = (colors as string).trim().split(/\s+/)
    if (parts.length !== 3 || parts.some((part) => !/^[0-9.]+%?$/.test(part))) return null
    if (alphaPart !== undefined) {
      const raw = alphaPart.trim()
      if (!/^[0-9.]+%?$/.test(raw)) return null
      alpha = Number(raw.replace('%', '')) / (raw.endsWith('%') ? 100 : 1)
    }
  }
  const nums = parts.map((part) => (part.endsWith('%') ? (Number(part.slice(0, -1)) / 100) * 255 : Number(part)))
  if (nums.some((n) => !Number.isFinite(n))) return null
  return {
    r: Math.round(nums[0] as number),
    g: Math.round(nums[1] as number),
    b: Math.round(nums[2] as number),
    a: alpha,
  }
}

function analyzeHtml(file: string, html: string): { oklchDeclarations: number; violations: string[] } {
  const style = (html.match(/<style>([\s\S]*?)<\/style>/) ?? [])[1] ?? ''
  const entries = collectEntries(style)
  const violations: string[] = []
  let oklchDeclarations = 0
  for (const entry of entries) {
    if (!/oklch\(/i.test(entry.value)) continue
    oklchDeclarations++
    const where = file + ': ' + entry.selector + ' { ' + entry.prop + ' }'
    const insideSupports = entry.supports.length > 0 && entry.supports.every((s) => s === SUPPORTS_OKLCH)
    if (!insideSupports) {
      violations.push(where + ' — oklch() вне ' + SUPPORTS_OKLCH + ': ' + entry.value)
      continue
    }
    const fallbacks = entries.filter(
      (other) =>
        other.media === entry.media &&
        other.selector === entry.selector &&
        other.prop === entry.prop &&
        other.supports.length === 0 &&
        !/oklch\(/i.test(other.value),
    )
    const fallback = fallbacks[fallbacks.length - 1]
    if (!fallback) {
      violations.push(
        where + ' — нет hex/rgb-фолбэка того же свойства в том же контексте (media: ' + (entry.media || 'нет') + ')',
      )
      continue
    }
    const expected = colorTokens(entry.value).map(parseOklch)
    const actual = colorTokens(fallback.value).map(parseFallback)
    if (expected.length === 0 || actual.length !== expected.length || expected.some((c, i) => !c || !actual[i])) {
      violations.push(where + ' — не разобраны цвета: ' + entry.value + ' ↔ ' + fallback.value)
      continue
    }
    for (let i = 0; i < expected.length; i++) {
      const o = expected[i] as Rgba
      const f = actual[i] as Rgba
      const near =
        Math.abs(o.r - f.r) <= 1 &&
        Math.abs(o.g - f.g) <= 1 &&
        Math.abs(o.b - f.b) <= 1 &&
        Math.abs(o.a - f.a) <= 0.01
      if (!near) {
        violations.push(where + ' — фолбэк ' + fallback.value + ' расходится с ' + colorTokens(entry.value)[i])
      }
    }
  }
  return { oklchDeclarations, violations }
}

function readRepo(rel: string): string {
  return readFileSync(fileURLToPath(new URL('../' + rel, import.meta.url)), 'utf8')
}

describe.each(FILES)('%s: фолбэки для oklch()', (file) => {
  const result = analyzeHtml(file, readRepo(file))

  it('каждый oklch() под @supports и с hex/rgb-фолбэком того же цвета', () => {
    expect(result.violations, result.violations.join('\n')).toEqual([])
  })

  it('число объявлений с oklch() совпадает с замком', () => {
    expect(result.oklchDeclarations).toBe(EXPECTED_OKLCH[file])
  })
})

describe('стража статики: мутации ловятся', () => {
  const indexHtml = readRepo('index.html')
  const html404 = readRepo('public/404.html')
  const offline = readRepo('public/offline.html')

  it('удалён hex-фолбэк у #boot-splash --bs-card — нарушение', () => {
    const mutated = indexHtml.replace('        --bs-card: #fcfeff;\n', '')
    expect(mutated).not.toBe(indexHtml)
    expect(analyzeHtml('index.html', mutated).violations.length).toBeGreaterThan(0)
  })

  it('удалён hex-фолбэк у html background — нарушение', () => {
    const mutated = indexHtml.replace('      html {\n        background: #f4f7f9;\n      }\n', '')
    expect(mutated).not.toBe(indexHtml)
    expect(analyzeHtml('index.html', mutated).violations.length).toBeGreaterThan(0)
  })

  it('hex-фолбэк заменён на другой цвет — нарушение', () => {
    const mutated = indexHtml.replace('      html {\n        background: #f4f7f9;', '      html {\n        background: #000000;')
    expect(mutated).not.toBe(indexHtml)
    expect(analyzeHtml('index.html', mutated).violations.length).toBeGreaterThan(0)
  })

  it('oklch() вне @supports (предшествующее объявление тому же свойству) — нарушение', () => {
    const synthetic =
      '<style>html { background: #f4f7f9; background: oklch(0.975 0.004 240); }</style>'
    expect(analyzeHtml('synthetic.html', synthetic).violations.length).toBeGreaterThan(0)
  })

  it('пользовательское свойство: hex вне @supports и oklch внутри — чисто', () => {
    const synthetic =
      '<style>:root { --x: #f4f7f9; } @supports (color: oklch(0% 0 0)) { :root { --x: oklch(0.975 0.004 240); } }</style>'
    const result = analyzeHtml('synthetic.html', synthetic)
    expect(result.violations).toEqual([])
    expect(result.oklchDeclarations).toBe(1)
  })

  it('404.html: удалён тёмный hex-фолбэк --background — нарушение', () => {
    const mutated = html404.replace('          --background: #0a1016;\n', '')
    expect(mutated).not.toBe(html404)
    expect(analyzeHtml('public/404.html', mutated).violations.length).toBeGreaterThan(0)
  })

  it('offline.html: удалён hex-фолбэк --primary-deep — нарушение', () => {
    const mutated = offline.replace('        --primary-deep: #08464c;\n', '')
    expect(mutated).not.toBe(offline)
    expect(analyzeHtml('public/offline.html', mutated).violations.length).toBeGreaterThan(0)
  })
})
