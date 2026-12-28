import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanupTestClients, mountClient } from './ui/test-dom'

const { removeBootSplash } = vi.hoisted(() => ({ removeBootSplash: vi.fn() }))
vi.mock('@/lib/boot-splash', () => ({ removeBootSplash }))

const chunkReload = vi.hoisted(() => ({ reloading: false }))
vi.mock('@/lib/chunk-reload', () => ({ isChunkReloading: () => chunkReload.reloading }))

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

describe('ErrorBoundary: идущая автоперезагрузка выглядит как загрузка, а не ошибка', () => {
  afterEach(async () => {
    chunkReload.reloading = false
    await cleanupTestClients()
    vi.restoreAllMocks()
  })

  it('при reloading=true показывает статус загрузки без текста ошибки и не пишет ошибку рендера в консоль', async () => {
    chunkReload.reloading = true
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = await mountClient()
    const create = client.React.createElement
    function Crash(): never {
      throw new Error('сбой ленивого чанка')
    }

    await client.render(create(ErrorBoundary, null, create(Crash)))
    expect(client.hasRole('status')).toBe(true)
    expect(client.hasAttribute('aria-busy', 'true')).toBe(true)
    expect(client.text()).not.toContain('Что-то пошло не так')
    expect(client.hasButton('Перезагрузить')).toBe(false)
    expect(consoleError.mock.calls.some((call) => call[0] === 'Ошибка рендера приложения:')).toBe(false)
  })

  it('без перезагрузки та же граница показывает честный экран ошибки и пишет ошибку рендера', async () => {
    chunkReload.reloading = false
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = await mountClient()
    const create = client.React.createElement
    function Crash(): never {
      throw new Error('сбой рендера')
    }

    await client.render(create(ErrorBoundary, null, create(Crash)))
    expect(client.hasRole('alert')).toBe(true)
    expect(client.text()).toContain('Что-то пошло не так')
    expect(client.hasButton('Перезагрузить')).toBe(true)
    expect(consoleError.mock.calls.some((call) => call[0] === 'Ошибка рендера приложения:')).toBe(true)
  })
})

describe('ErrorBoundary: сбой чанка диалога переводит подтверждение сброса во встроенный вариант', () => {
  afterEach(async () => {
    await cleanupTestClients()
    vi.doUnmock('./ui/dialog-runtime')
    vi.restoreAllMocks()
  })

  it('при недоступном чанке нажатие «Сбросить прогресс» показывает ResetInlineConfirm без Radix', async () => {
    vi.resetModules()
    vi.doMock('./ui/dialog-runtime', () => {
      throw new Error('сбой загрузки чанка диалога')
    })
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const client = await mountClient()
    const { ErrorBoundary: FreshErrorBoundary } = await import('./ErrorBoundary')
    const create = client.React.createElement
    function Crash(): never {
      throw new Error('ошибка рендера')
    }

    await client.render(create(FreshErrorBoundary, null, create(Crash)))
    expect(client.hasButton('Сбросить прогресс')).toBe(true)

    await client.clickButton('Сбросить прогресс')
    expect(await client.waitFor(() => client.hasRole('alertdialog'))).toBe(true)
    expect(client.text()).toContain('Сбросить весь прогресс?')
    expect(client.text()).toContain('Оставить прогресс')
    expect(client.hasButton('Сбросить прогресс')).toBe(true)
    // Radix-диалог не загрузился: его содержимого в DOM нет, работает встроенный вариант.
    expect(client.hasAttribute('data-slot', 'dialog-content')).toBe(false)
    expect(consoleError).toHaveBeenCalled()
  })
})
