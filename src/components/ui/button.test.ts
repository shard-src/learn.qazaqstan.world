import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buttonVariants } from './button'

const src = readFileSync(fileURLToPath(new URL('./button.tsx', import.meta.url)), 'utf8')

describe('кнопка: размеры и зависимости', () => {
  it('lg — не меньше 44 px на всех устройствах, sm — 36 px на десктопе', () => {
    expect(buttonVariants({ size: 'lg' })).toContain('h-11')
    expect(buttonVariants({ size: 'lg' })).toContain('min-h-11')
    expect(buttonVariants({ size: 'sm' })).toContain('h-9')
    expect(buttonVariants({ size: 'sm' })).not.toContain('h-8')
  })

  it('главная кнопка остаётся глиняной, варианты на месте', () => {
    expect(buttonVariants({ variant: 'default' })).toContain('clay-primary')
    for (const variant of ['destructive', 'outline', 'secondary', 'ghost', 'link'] as const) {
      expect(buttonVariants({ variant })).toBeTypeOf('string')
    }
  })

  it('cn берётся из @/lib/utils, а не из npm-пакета cn', () => {
    expect(src).toContain('import { cn } from "@/lib/utils"')
    expect(src).not.toContain('from "cn"')
  })
})
