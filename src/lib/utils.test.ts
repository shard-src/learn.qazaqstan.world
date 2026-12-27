import { describe, expect, it } from 'vitest'
import { cn } from './utils'

describe('cn: слияние классов Tailwind', () => {
  it('кегли шкалы не пропадают рядом с цветом текста', () => {
    expect(cn('text-micro text-primary')).toBe('text-micro text-primary')
    expect(cn('text-caption text-muted-foreground')).toBe('text-caption text-muted-foreground')
    for (const size of ['display', 'title', 'heading', 'body', 'label']) {
      expect(cn('text-' + size + ' text-primary')).toBe('text-' + size + ' text-primary')
    }
  })

  it('конфликтующие утилиты по-прежнему схлопываются до последней', () => {
    expect(cn('text-primary text-muted-foreground')).toBe('text-muted-foreground')
    expect(cn('p-2 p-4')).toBe('p-4')
    expect(cn('text-sm text-micro')).toBe('text-micro')
    expect(cn('text-micro text-label')).toBe('text-label')
  })

  it('условные классы clsx и переопределения размеров кнопки работают вместе', () => {
    expect(cn('h-9 min-h-11', false && 'hidden', undefined, ['px-4'])).toBe('h-9 min-h-11 px-4')
  })
})
