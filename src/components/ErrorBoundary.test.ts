import { describe, expect, it, vi } from 'vitest'

const { removeBootSplash } = vi.hoisted(() => ({ removeBootSplash: vi.fn() }))
vi.mock('@/lib/boot-splash', () => ({ removeBootSplash }))

import { ErrorBoundary } from './ErrorBoundary'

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
