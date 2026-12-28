import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const { removeBootSplash } = vi.hoisted(() => ({ removeBootSplash: vi.fn() }))
vi.mock('@/lib/boot-splash', () => ({ removeBootSplash }))

import { ErrorBoundary, ResetInlineConfirm } from './ErrorBoundary'

describe('ErrorBoundary: ошибка рендера снимает заставку', () => {
  it('getDerivedStateFromError переводит границу в failed', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true })
  })

  it('componentDidCatch снимает статичную заставку, чтобы ErrorFallback был виден', () => {
    // Ошибка может случиться до layout-эффекта App: заставка (z-index: 100) не должна
    // навсегда перекрывать экран восстановления.
    removeBootSplash.mockClear()
    const boundary = new ErrorBoundary({ children: null })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    boundary.componentDidCatch(new Error('boom'), { componentStack: '' })
    expect(removeBootSplash).toHaveBeenCalledTimes(1)
    expect(removeBootSplash).toHaveBeenCalledWith()
    spy.mockRestore()
  })
})

describe('ErrorBoundary: подтверждение сброса без Radix при сбое чанка', () => {
  it('встроенное подтверждение содержит заголовок, описание и обе кнопки', () => {
    const html = renderToStaticMarkup(
      h(ResetInlineConfirm, {
        title: 'Сбросить прогресс?',
        description: 'Прогресс вернётся к началу.',
        cancelLabel: 'Отмена',
        confirmLabel: 'Сбросить прогресс',
        onCancel: () => {},
        onConfirm: () => {},
      }),
    )
    expect(html).toContain('role="alertdialog"')
    expect(html).toContain('aria-labelledby="error-reset-title"')
    expect(html).toContain('aria-describedby="error-reset-description"')
    expect(html).toContain('Сбросить прогресс?')
    expect(html).toContain('Прогресс вернётся к началу.')
    expect(html).toContain('Отмена')
    expect((html.match(/<button/g) ?? []).length).toBe(2)
  })
})
