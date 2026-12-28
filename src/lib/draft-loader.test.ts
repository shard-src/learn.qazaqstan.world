// Сбой чанка черновиков, погашенный автоперезагрузкой, резолвит динамические импорты
// в undefined. draft-loader обязан не сохранять пустые модули: иначе чтение черновиков
// падает на undefined.readDraft() (W10-02, И-1).
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.resetModules()
  vi.restoreAllMocks()
})

describe('draft-loader: пустые модули после сбоя чанка не сохраняются', () => {
  it('импорт, резолвленный в undefined, оставляет черновики пустыми и не роняет чтение', async () => {
    vi.resetModules()
    const { preloadDraftModules, readCourseDrafts } = await import('./draft-loader')
    expect(readCourseDrafts()).toBeNull()

    // Vitest не позволяет моку модуля резолвиться в undefined: подменяем только результат
    // Promise.all, который получает preloadDraftModules. Сами import() выполняются
    // по-настоящему и дожидаются завершения, чтобы не оставить хвостов после теста.
    const originalAll = Promise.all
    Promise.all = ((imports: Promise<unknown>[]) =>
      originalAll.call(Promise, imports).then(() => [undefined, undefined] as const)) as unknown as typeof Promise.all
    let pending = Promise.resolve()
    try {
      pending = preloadDraftModules()
    } finally {
      Promise.all = originalAll
    }
    await expect(pending).resolves.toBeUndefined()
    expect(readCourseDrafts()).toBeNull()
  })
})
