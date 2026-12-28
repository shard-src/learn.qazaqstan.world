import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Course } from '@/lib/types'
import type { Spec } from './spec'

// preload.ts проверяется на границе с загрузчиком данных: loadSessionData подменён,
// поэтому видны вызовы самого слоя ранней загрузки — дедупликация по ключу и отложенная
// отмена (в prefetch.test.ts с настоящим dataClient эти слои маскирует кэш dataClient).
const h = vi.hoisted(() => ({
  calls: [] as Array<{ signal: AbortSignal | undefined }>,
  pending: [] as Array<{ resolve: (value: unknown) => void; reject: (reason: unknown) => void }>,
}))

vi.mock('./data', () => ({
  loadSessionData: (_course: unknown, _spec: unknown, _level: unknown, signal?: AbortSignal) => {
    h.calls.push({ signal })
    return new Promise((resolve, reject) => {
      h.pending.push({ resolve, reject })
    })
  },
}))

import { startSessionPreload } from './preload'

const COURSE = { version: 1, categories: [], grammar: [] } as unknown as Course
const SPEC: Spec = { kind: 'lesson', catId: 'greetings', lessonIndex: 0, number: 1, mode: null }

/** Прокручивает микрозадачи и одну макрозадачу: отложенная отмена может быть на Promise или setTimeout. */
async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (let i = 0; i < 8; i += 1) await Promise.resolve()
}

beforeEach(() => {
  h.calls.length = 0
  h.pending.length = 0
})

describe('preload.ts: дедупликация записей и отложенная отмена ранней загрузки', () => {
  it('повторный запуск с тем же ключом переиспользует идущую загрузку: loadSessionData вызывается один раз', async () => {
    const first = startSessionPreload(COURSE, SPEC, 'a1')
    const second = startSessionPreload(COURSE, SPEC, 'a1')
    expect(h.calls, 'дубль ранней загрузки по тому же ключу').toHaveLength(1)
    const signal = h.calls[0]?.signal
    expect(signal).toBeDefined()

    // Пока держателей двое, release одного загрузку не отменяет.
    first.release()
    expect(signal?.aborted).toBe(false)
    await flush()
    expect(signal?.aborted).toBe(false)
    expect(h.calls).toHaveLength(1)

    second.release()
    await flush()
    expect(signal?.aborted).toBe(true)
    h.pending[0]?.resolve(null)
  })

  it('отмена в release отложена: без второго держателя запрос прерывается не синхронно, а после микрозадачи', async () => {
    const handle = startSessionPreload(COURSE, SPEC, 'a1')
    const signal = h.calls[0]?.signal
    expect(signal).toBeDefined()
    expect(signal?.aborted).toBe(false)

    handle.release()
    expect(signal?.aborted, 'abort не должен вызываться синхронно внутри release').toBe(false)
    await flush()
    expect(signal?.aborted).toBe(true)
    h.pending[0]?.resolve(null)
  })

  it('StrictMode-цикл (release и повторный запуск в одном тике) даёт одну загрузку без отмены', async () => {
    const first = startSessionPreload(COURSE, SPEC, 'a1')
    const signal = h.calls[0]?.signal
    expect(signal).toBeDefined()

    first.release()
    const second = startSessionPreload(COURSE, SPEC, 'a1')
    expect(h.calls, 'повторный запуск в том же тике не должен создавать вторую загрузку').toHaveLength(1)
    expect(signal?.aborted).toBe(false)

    await flush()
    expect(h.calls).toHaveLength(1)
    expect(signal?.aborted, 'загрузку забрал второй держатель — отменять её нельзя').toBe(false)

    second.release()
    await flush()
    expect(signal?.aborted).toBe(true)
    h.pending[0]?.resolve(null)
  })

  it('после отмены запись удаляется: новый запуск с тем же ключом начинает новую загрузку', async () => {
    const first = startSessionPreload(COURSE, SPEC, 'a1')
    const signal1 = h.calls[0]?.signal
    first.release()
    await flush()
    expect(signal1?.aborted).toBe(true)

    const second = startSessionPreload(COURSE, SPEC, 'a1')
    expect(h.calls).toHaveLength(2)
    const signal2 = h.calls[1]?.signal
    expect(signal2).not.toBe(signal1)
    expect(signal2?.aborted).toBe(false)

    second.release()
    await flush()
    expect(signal2?.aborted).toBe(true)
    h.pending.forEach((item) => item.resolve(null))
  })

  it('разные ключи (уровень или режим) — независимые загрузки', async () => {
    const lessonA1 = startSessionPreload(COURSE, SPEC, 'a1')
    const lessonA2 = startSessionPreload(COURSE, SPEC, 'a2')
    expect(h.calls).toHaveLength(2)
    expect(h.calls[0]?.signal).not.toBe(h.calls[1]?.signal)

    lessonA1.release()
    await flush()
    expect(h.calls[0]?.signal?.aborted).toBe(true)
    expect(h.calls[1]?.signal?.aborted).toBe(false)

    lessonA2.release()
    await flush()
    expect(h.calls[1]?.signal?.aborted).toBe(true)
    h.pending.forEach((item) => item.resolve(null))
  })

  it('ошибка ранней загрузки не даёт unhandled rejection и освобождает запись для повторного запуска', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const first = startSessionPreload(COURSE, SPEC, 'a1')
      h.pending[0]?.reject(new Error('сеть недоступна'))
      await flush()
      expect(unhandled).toEqual([])

      const second = startSessionPreload(COURSE, SPEC, 'a1')
      expect(h.calls).toHaveLength(2)
      first.release()
      second.release()
      await flush()
      h.pending[1]?.resolve(null)
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('без spec ранняя загрузка ничего не запрашивает', () => {
    const handle = startSessionPreload(COURSE, null, 'a1')
    expect(h.calls).toEqual([])
    expect(() => handle.release()).not.toThrow()
  })
})
