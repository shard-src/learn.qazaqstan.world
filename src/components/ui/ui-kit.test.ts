// Страж UI-кита: размеры по токенам DESIGN.md, контраст границ и длительности движения.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buttonVariants } from './button'

const read = (name: string) => readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8')

const inputSrc = read('./input.tsx')
const selectSrc = read('./select.tsx')
const switchSrc = read('./switch.tsx')
const dialogSrc = read('./dialog.tsx')
const sheetSrc = read('./sheet.tsx')
const css = read('../../index.css')

describe('размеры компонентов из токенов', () => {
  it('Button default — 40 px (h-control), sm — 36, lg — 44', () => {
    expect(buttonVariants({ size: 'default' })).toContain('h-control')
    expect(buttonVariants({ size: 'default' })).not.toContain('h-9')
    expect(buttonVariants({ size: 'sm' })).toContain('h-9')
    expect(buttonVariants({ size: 'lg' })).toContain('h-11')
    expect(buttonVariants({ size: 'lg' })).toContain('min-h-11')
  })

  it('Input и SelectTrigger по умолчанию — 40 px (h-control)', () => {
    expect(inputSrc).toContain('h-control')
    expect(inputSrc).not.toMatch(/\bh-9\b/)
    expect(selectSrc).toContain('data-[size=default]:h-control')
  })

  it('SelectItem на сенсорных — не ниже 44 px, Switch — зона 44×44', () => {
    expect(selectSrc).toContain('pointer-coarse:min-h-touch')
    expect(switchSrc).toContain('size-11')
    expect(switchSrc).toContain('data-slot="switch-track"')
  })
})

describe('границы и движение', () => {
  it('outline-кнопка берёт границу из --input и не заливает тёмный фон под неё', () => {
    const outline = buttonVariants({ variant: 'outline' })
    expect(outline).toContain('border-input')
    expect(outline).not.toContain('dark:border-input')
    expect(outline).not.toContain('dark:bg-input/30')
  })

  it('шторка открывается за --dur-slow, закрывается за --dur-base; без 500/300 мс', () => {
    expect(sheetSrc).toContain('data-[state=open]:duration-(--dur-slow)')
    expect(sheetSrc).toContain('data-[state=closed]:duration-(--dur-base)')
    expect(sheetSrc).not.toContain('duration-500')
    expect(sheetSrc).not.toContain('duration-300')
    expect(dialogSrc).toContain('duration-(--dur-base)')
    expect(dialogSrc).not.toMatch(/\bduration-200\b/)
  })

  it('шапка шторки оставляет зазор ≥ 8 px между заголовком и кнопкой закрытия', () => {
    // Кнопка закрытия: right-3 (12 px) + 44 px на сенсорных = 56 px от правого края;
    // pr-16 (64 px) оставляет 8 px на сенсорных и 12 px на десктопе (кнопка 40 px).
    expect(sheetSrc).toContain('p-4 pr-16')
    expect(sheetSrc).toContain('right-3')
    expect(sheetSrc).toContain('size-10')
  })

  it('DialogTitle и SheetTitle — из типографической шкалы (text-heading)', () => {
    const dialogTitle = dialogSrc.slice(dialogSrc.indexOf('function DialogTitle'), dialogSrc.indexOf('function DialogDescription'))
    expect(dialogTitle).toContain('text-heading')
    expect(dialogTitle).not.toContain('text-lg')
    const sheetTitle = sheetSrc.slice(sheetSrc.indexOf('function SheetTitle'), sheetSrc.indexOf('function SheetDescription'))
    expect(sheetTitle).toContain('text-heading')
  })
})

describe('контраст --input (границы полей и outline-кнопок) в обеих темах', () => {
  type Oklch = { L: number; C: number; H: number }
  const primitives = new Map<string, Oklch>()
  for (const match of css.matchAll(/--((?:n|a)-\d+):\s*oklch\(([^)]+)\)/g)) {
    const [L, C, H] = match[2].trim().split(/\s+/).map(Number)
    primitives.set(match[1], { L, C, H })
  }
  const role = (name: string): Oklch => {
    const value = primitives.get(name)
    if (!value) throw new Error('нет примитива ' + name)
    return value
  }
  const blend = (fg: Oklch, bg: Oklch, part: number): Oklch => ({
    L: fg.L * part + bg.L * (1 - part),
    C: fg.C * part + bg.C * (1 - part),
    H: fg.H,
  })
  const luminance = ({ L, C, H }: Oklch): number => {
    const h = (H * Math.PI) / 180
    const a = C * Math.cos(h)
    const b = C * Math.sin(h)
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b
    const s_ = L - 0.0894841775 * a - 1.291485548 * b
    const l = l_ ** 3
    const m = m_ ** 3
    const s = s_ ** 3
    const [r, g, bl] = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((channel) => Math.min(1, Math.max(0, channel)))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const contrast = (a: Oklch, b: Oklch): number => {
    const la = luminance(a)
    const lb = luminance(b)
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
  }
  const input = role('n-500')

  it('светлая тема: --input на фоне страницы, карточки и accent — не ниже 3:1', () => {
    for (const surface of ['n-50', 'n-25', 'a-50']) {
      expect(contrast(input, role(surface)), surface).toBeGreaterThanOrEqual(3)
    }
  })

  it('тёмная тема: --input на фоне, карточке, accent и заливках input/20, accent/50 — не ниже 3:1', () => {
    const surfaces = [role('n-950'), role('n-900'), role('a-900')]
    for (const surface of surfaces) expect(contrast(input, surface)).toBeGreaterThanOrEqual(3)
    expect(contrast(input, blend(input, role('n-900'), 0.2))).toBeGreaterThanOrEqual(3)
    expect(contrast(input, blend(role('a-900'), role('n-900'), 0.5))).toBeGreaterThanOrEqual(3)
  })
})
