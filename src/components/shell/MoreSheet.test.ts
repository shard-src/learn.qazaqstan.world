// Страж шторки «Ещё»: кнопка закрытия не перекрывает первую строку списка.
// Геометрия вычисляется из классов MoreSheet.tsx / sheet.tsx и токенов src/index.css.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { cn } from '@/lib/utils'

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

const moreSheetSrc = read('./MoreSheet.tsx')
const sheetSrc = read('../ui/sheet.tsx')
const css = read('../../index.css')

const ROOT_PX = 16

function tokenRem(name: string): number {
  const match = css.match(new RegExp('--' + name + ':\\s*([0-9.]+)rem'))
  if (!match) throw new Error('нет токена --' + name + ' в src/index.css')
  return Number(match[1]) * ROOT_PX
}

/** Шаг шкалы Tailwind из --spacing (0.25rem = 4 px). */
function spaceStep(): number {
  const match = css.match(/--spacing:\s*([0-9.]+)rem/)
  if (!match) throw new Error('нет токена --spacing в src/index.css')
  return Number(match[1]) * ROOT_PX
}

const STEP = spaceStep()

function classAttr(src: string, regex: RegExp): string {
  const match = src.match(regex)
  if (!match) throw new Error('не найден класс: ' + regex)
  return match[1]
}

/** Значение утилиты из шкалы: p-4 → 16 px, size-10 → 40 px. */
function scaleValue(cls: string, utility: string): number | undefined {
  const match = cls.match(new RegExp('(?:^|\\s)' + utility + '-(\\d+)(?:\\s|$)'))
  return match ? Number(match[1]) * STEP : undefined
}

/** Итоговый нижний отступ: pb-N перекрывает p-N (tailwind-merge уже применил приоритет). */
function paddingBottom(cls: string): number {
  return scaleValue(cls, 'pb') ?? scaleValue(cls, 'p') ?? 0
}

function headerTop(cls: string): number {
  return scaleValue(cls, 'pt') ?? scaleValue(cls, 'p') ?? 0
}

describe('шторка «Ещё»: кнопка «Закрыть» не перекрывает первую строку', () => {
  // Базовая шапка SheetHeader из sheet.tsx (p-4 pr-16); MoreSheet добавляет pb-2 — как в разметке, через cn().
  const sheetHeaderMatch = sheetSrc.match(/function SheetHeader[\s\S]*?cn\("([^"]+)"/)
  if (!sheetHeaderMatch) throw new Error('не найдена базовая шапка SheetHeader в sheet.tsx')
  const headerBase = sheetHeaderMatch[1]
  const headerOverride = classAttr(moreSheetSrc, /<SheetHeader className="([^"]*)"/)
  const headerCls = cn(headerBase, headerOverride)
  const listCls = classAttr(moreSheetSrc, /<ul className="([^"]*)"/)

  // Кнопка закрытия в SheetContent: absolute top-3 right-3 … size-10 (в sheet.tsx).
  const closeCls = classAttr(sheetSrc, /<SheetPrimitive\.Close className="([^"]*)"/)
  const closeTop = scaleValue(closeCls, 'top')
  const closeSize = scaleValue(closeCls, 'size')
  expect(closeTop).toBeDefined()
  expect(closeSize).toBeDefined()

  const titleHeight = tokenRem('text-heading') * Number(css.match(/--text-heading--line-height:\s*([0-9.]+)/)?.[1])
  const listTop = scaleValue(listCls, 'pt') ?? 0
  const rowTop = headerTop(headerCls) + titleHeight + paddingBottom(headerCls) + listTop

  it('зазор между кнопкой (40 px мышь / 44 px coarse) и первой строкой — не меньше 8 px', () => {
    const touch = tokenRem('size-touch')
    const mouseCloseBottom = closeTop! + closeSize!
    const coarseCloseBottom = closeTop! + Math.max(closeSize!, touch)
    expect(rowTop - mouseCloseBottom).toBeGreaterThanOrEqual(8)
    expect(rowTop - coarseCloseBottom).toBeGreaterThanOrEqual(8)
  })

  it('верхний отступ списка положительный и перекрывает нижнюю границу кнопки', () => {
    expect(listTop).toBeGreaterThan(0)
    expect(paddingBottom(headerCls) + listTop).toBeGreaterThan(tokenRem('size-touch') - headerTop(headerCls) - titleHeight)
  })

  it('размер кнопки (40 мышь / 44 coarse) и высота строк 48 px сохранены', () => {
    expect(closeSize).toBe(40)
    expect(tokenRem('size-touch')).toBe(44)
    // Строка списка — ссылка 48 px (min-h-row + локальный подъём --size-touch на сенсорных).
    expect(moreSheetSrc).toContain('min-h-row')
    expect(moreSheetSrc).toContain('[--size-touch:var(--size-row)]')
    expect(tokenRem('size-row')).toBe(48)
    // Зазор шапки из #60: pr-16 (64 px) против right-3 (12) + 44 = 56 px на сенсорных.
    expect(headerBase).toContain('pr-16')
    expect(closeCls).toContain('right-3')
  })
})
