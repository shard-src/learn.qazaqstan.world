// Сбой чанка marked, погашенный автоперезагрузкой (vite:preloadError + preventDefault),
// резолвит динамический импорт в undefined. Markdown.tsx в этом случае обязан остаться
// в состоянии загрузки и не повторять импорт на каждый вызов (W10-02, И-1).
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.resetModules()
  vi.doUnmock('@/lib/chunk-reload')
})

describe('Markdown: undefined-импорт marked во время автоперезагрузки', () => {
  it(
    'держит загрузку и не запускает повторный импорт на каждый вызов renderMarkdown',
    async () => {
      vi.resetModules()
      const isChunkReloading = vi.fn(() => true)
      vi.doMock('@/lib/chunk-reload', () => ({ isChunkReloading }))
      const { renderMarkdown } = await import('./Markdown')

      // Vitest не позволяет моку модуля резолвиться в undefined, поэтому подменяем значение,
      // приходящее в колбэк загрузчика marked. Перехват взводится только на время синхронного
      // вызова renderMarkdown и пропускает нативные колбэки Vite: так он берёт ровно
      // .then((mod) => …) загрузчика и не мешает await-продолжениям самого теста.
      const originalThen = Promise.prototype.then
      let armed = false
      let loaderCalls = 0
      let markLoaderInvoked = (): void => {}
      const loaderInvoked = new Promise<void>((resolve) => {
        markLoaderInvoked = resolve
      })
      const patchedThen = function (
        this: Promise<unknown>,
        onFulfilled?: ((value: unknown) => unknown) | null,
        onRejected?: ((reason: unknown) => unknown) | null,
      ): Promise<unknown> {
        if (
          armed &&
          typeof onFulfilled === 'function' &&
          !String(onFulfilled).includes('[native code]')
        ) {
          armed = false
          loaderCalls += 1
          const loader = onFulfilled
          return Reflect.apply(originalThen, this, [
            () => {
              markLoaderInvoked()
              return loader(undefined)
            },
            onRejected,
          ]) as Promise<unknown>
        }
        return Reflect.apply(originalThen, this, [onFulfilled, onRejected]) as Promise<unknown>
      }
      const callRender = (text: string): string => {
        armed = true
        try {
          return renderMarkdown(text)
        } finally {
          armed = false
        }
      }
      Promise.prototype.then = patchedThen as typeof Promise.prototype.then
      try {
        expect(callRender('Привет')).toBe('Привет')
        // Дожидаемся, пока резолвится настоящий import('marked') (несколько секунд): загрузчик
        // получает undefined, как после preventDefault() события vite:preloadError.
        await loaderInvoked
        // Даём отработать .catch цепочки загрузчика (ломающая мутация сбрасывает loading).
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(isChunkReloading.mock.calls.length, 'загрузчик marked дочитал undefined-импорт').toBe(1)
        // loading остался pending: повторный вызов не начинает новый импорт marked.
        expect(callRender('Привет')).toBe('Привет')
        await new Promise((resolve) => setTimeout(resolve, 0))
      } finally {
        Promise.prototype.then = originalThen
      }

      expect(loaderCalls).toBe(1)
      expect(isChunkReloading.mock.calls.length, 'загрузчик marked вызван ровно один раз').toBe(1)
    },
    30_000,
  )
})
