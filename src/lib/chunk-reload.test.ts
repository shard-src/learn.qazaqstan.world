import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  CHUNK_RELOAD_EVENT,
  CHUNK_RELOAD_KEY,
  CHUNK_RELOAD_WINDOW_MS,
  handleChunkLoadError,
  readChunkReloadAt,
  type ChunkReloadEnv,
  type ChunkReloadStorage,
} from './chunk-reload'

function read(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const NOW = 1_700_000_000_000

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

function makeEnv(patch: Partial<ChunkReloadEnv> = {}) {
  const storage = memoryStorage()
  const reload = vi.fn()
  const env: ChunkReloadEnv = { storage, online: true, now: NOW, reload, ...patch }
  return { env, storage, reload }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('readChunkReloadAt: чтение метки времени', () => {
  it('без метки возвращает null', () => {
    expect(readChunkReloadAt(memoryStorage())).toBeNull()
  })

  it('разбирает числовую метку в миллисекундах', () => {
    expect(readChunkReloadAt(memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW) }))).toBe(NOW)
  })

  it('битые значения считает отсутствием метки', () => {
    for (const raw of ['', 'abc', '0', '-5', 'NaN', 'Infinity']) {
      expect(readChunkReloadAt(memoryStorage({ [CHUNK_RELOAD_KEY]: raw })), raw).toBeNull()
    }
  })
})

describe('handleChunkLoadError: первая автоматическая перезагрузка', () => {
  it('онлайн без метки: пишет метку времени и перезагружает ровно один раз', () => {
    const { env, storage, reload } = makeEnv()
    expect(handleChunkLoadError(env)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(NOW))
  })

  it('битая метка в хранилище не мешает перезагрузке', () => {
    const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: 'oops' })
    const reload = vi.fn()
    const env: ChunkReloadEnv = { storage, online: true, now: NOW, reload }
    expect(handleChunkLoadError(env)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(NOW))
  })

  it('офлайн: не перезагружает и не трогает метку (сбой не связан с деплоем)', () => {
    const { env, storage, reload } = makeEnv({ online: false })
    expect(handleChunkLoadError(env)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    expect(storage.map.has(CHUNK_RELOAD_KEY)).toBe(false)
  })
})

describe('handleChunkLoadError: окно 30 секунд без цикла', () => {
  it('повторный сбой в пределах окна не перезагружает страницу', () => {
    for (const delta of [0, 1, 10_000, CHUNK_RELOAD_WINDOW_MS - 1]) {
      const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW) })
      const reload = vi.fn()
      const env: ChunkReloadEnv = { storage, online: true, now: NOW + delta, reload }
      expect(handleChunkLoadError(env), String(delta)).toBe(false)
      expect(reload, String(delta)).not.toHaveBeenCalled()
      // Метка не переписывается неудачной попыткой.
      expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(NOW))
    }
  })

  it('после истечения окна (ровно 30 с) перезагрузка снова разрешена', () => {
    const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW) })
    const reload = vi.fn()
    const later = NOW + CHUNK_RELOAD_WINDOW_MS
    const env: ChunkReloadEnv = { storage, online: true, now: later, reload }
    expect(handleChunkLoadError(env)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(later))
  })

  it('величина окна закреплена литералом 30 000 мс: 15 000 и 29 999 мс — запрет, 30 000 мс — разрешено', () => {
    for (const delta of [15_000, 29_999]) {
      const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW) })
      const reload = vi.fn()
      const env: ChunkReloadEnv = { storage, online: true, now: NOW + delta, reload }
      expect(handleChunkLoadError(env), String(delta)).toBe(false)
      expect(reload, String(delta)).not.toHaveBeenCalled()
      expect(storage.map.get(CHUNK_RELOAD_KEY), String(delta)).toBe(String(NOW))
    }

    const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW) })
    const reload = vi.fn()
    const env: ChunkReloadEnv = { storage, online: true, now: NOW + 30_000, reload }
    expect(handleChunkLoadError(env)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(NOW + 30_000))
  })

  it('метка в будущем (часы переведены назад) блокирует перезагрузку, а не зацикливает', () => {
    const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW + 60_000) })
    const reload = vi.fn()
    const env: ChunkReloadEnv = { storage, online: true, now: NOW, reload }
    expect(handleChunkLoadError(env)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('handleChunkLoadError: недоступный sessionStorage и ошибки не всплывают', () => {
  it('storage === null: не перезагружает, исключений нет', () => {
    const reload = vi.fn()
    const env: ChunkReloadEnv = { storage: null, online: true, now: NOW, reload }
    expect(() => handleChunkLoadError(env)).not.toThrow()
    expect(handleChunkLoadError(env)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('getItem бросает: не перезагружает, исключений нет', () => {
    const storage: ChunkReloadStorage = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: vi.fn(),
    }
    const reload = vi.fn()
    const env: ChunkReloadEnv = { storage, online: true, now: NOW, reload }
    expect(() => handleChunkLoadError(env)).not.toThrow()
    expect(handleChunkLoadError(env)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('setItem бросает: метку сохранить нельзя — не перезагружает (иначе был бы цикл)', () => {
    const storage: ChunkReloadStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    const reload = vi.fn()
    const env: ChunkReloadEnv = { storage, online: true, now: NOW, reload }
    expect(() => handleChunkLoadError(env)).not.toThrow()
    expect(handleChunkLoadError(env)).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('reload() бросает: ошибка не всплывает, возвращается false', () => {
    const { env, storage } = makeEnv({
      reload: () => {
        throw new Error('reload failed')
      },
    })
    expect(() => handleChunkLoadError(env)).not.toThrow()
    expect(handleChunkLoadError(env)).toBe(false)
    // Метка записана до вызова reload: даже при сбое перезагрузки повтора в окне не будет.
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(NOW))
  })
})

interface FakeWindow {
  listeners: Record<string, Array<(event: FakeEvent) => void>>
  location: { reload: ReturnType<typeof vi.fn> }
  sessionStorage: ChunkReloadStorage | null
}

interface FakeEvent {
  defaultPrevented: boolean
  preventDefault: () => void
}

function fakeEvent(): FakeEvent {
  return {
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
  }
}

/** Новая «загрузка страницы»: свежий экземпляр модуля и свежий window, общее хранилище — как у браузера. */
async function loadPage(storage: ChunkReloadStorage, online = true) {
  vi.resetModules()
  const win: FakeWindow = {
    listeners: {},
    location: { reload: vi.fn() },
    sessionStorage: storage,
  }
  const fakeWindow = {
    location: win.location,
    get sessionStorage(): ChunkReloadStorage | null {
      if (win.sessionStorage === null) throw new Error('SecurityError')
      return win.sessionStorage
    },
    addEventListener: (type: string, fn: (event: FakeEvent) => void) => {
      ;(win.listeners[type] ??= []).push(fn)
    },
  }
  vi.stubGlobal('window', fakeWindow)
  vi.stubGlobal('navigator', { onLine: online })
  const mod = await import('./chunk-reload')
  mod.startChunkReload()
  const dispatch = () => {
    const event = fakeEvent()
    for (const fn of win.listeners[CHUNK_RELOAD_EVENT] ?? []) fn(event)
    return event
  }
  return { win, dispatch, mod }
}

describe('startChunkReload: перехват vite:preloadError в браузере', () => {
  it('слушает cancelable-событие vite:preloadError', async () => {
    expect(CHUNK_RELOAD_EVENT).toBe('vite:preloadError')
    const { win } = await loadPage(memoryStorage())
    expect(win.listeners[CHUNK_RELOAD_EVENT]).toHaveLength(1)
  })

  it('первый сбой: перезагружает страницу и гасит событие (ошибка не идёт в границу)', async () => {
    const storage = memoryStorage()
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const { win, dispatch } = await loadPage(storage)
    const event = dispatch()
    expect(win.location.reload).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(NOW))
  })

  it('несколько сбоев в одном документе до выгрузки: один reload, повторные события гасятся', async () => {
    const storage = memoryStorage()
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const { win, dispatch } = await loadPage(storage)
    const first = dispatch()
    const second = dispatch()
    expect(first.defaultPrevented).toBe(true)
    expect(second.defaultPrevented).toBe(true)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
  })

  it('после перезагрузки повторный сбой в окне 30 с: reload не вызывается, событие не гасится', async () => {
    const storage = memoryStorage()
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const first = await loadPage(storage)
    expect(first.dispatch().defaultPrevented).toBe(true)
    expect(first.win.location.reload).toHaveBeenCalledTimes(1)

    // Страница перезагрузилась: новый документ, новый экземпляр модуля, то же sessionStorage.
    nowSpy.mockReturnValue(NOW + 5_000)
    const second = await loadPage(storage)
    const event = second.dispatch()
    expect(second.win.location.reload).not.toHaveBeenCalled()
    // Событие не погашено — ошибка уходит в ErrorBoundary / LazyBoundary как раньше.
    expect(event.defaultPrevented).toBe(false)
    expect(storage.map.get(CHUNK_RELOAD_KEY)).toBe(String(NOW))
  })

  it('после истечения окна 30 с следующий сбой снова перезагружает страницу', async () => {
    const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW) })
    vi.spyOn(Date, 'now').mockReturnValue(NOW + CHUNK_RELOAD_WINDOW_MS)
    const { win, dispatch } = await loadPage(storage)
    expect(dispatch().defaultPrevented).toBe(true)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
  })

  it('офлайн: событие не гасится и перезагрузки нет', async () => {
    const storage = memoryStorage()
    const { win, dispatch } = await loadPage(storage, false)
    const event = dispatch()
    expect(event.defaultPrevented).toBe(false)
    expect(win.location.reload).not.toHaveBeenCalled()
    expect(storage.map.has(CHUNK_RELOAD_KEY)).toBe(false)
  })

  it('недоступный sessionStorage: исключений нет, перезагрузки нет, событие идёт в границу', async () => {
    vi.resetModules()
    const listeners: Array<(event: FakeEvent) => void> = []
    const reload = vi.fn()
    vi.stubGlobal('window', {
      location: { reload },
      get sessionStorage(): never {
        throw new Error('SecurityError')
      },
      addEventListener: (type: string, fn: (event: FakeEvent) => void) => {
        if (type === CHUNK_RELOAD_EVENT) listeners.push(fn)
      },
    })
    vi.stubGlobal('navigator', { onLine: true })
    const mod = await import('./chunk-reload')
    mod.startChunkReload()
    const event = fakeEvent()
    expect(() => {
      for (const fn of listeners) fn(event)
    }).not.toThrow()
    expect(reload).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('keepPendingOnReload: при автоперезагрузке ленивый чанк остаётся в загрузке', () => {
  const chunkError = () => new TypeError("Cannot read properties of undefined (reading 'default')")

  it('до любого сбоя ошибка чанка уходит в границу как раньше', async () => {
    const { mod } = await loadPage(memoryStorage())
    expect(mod.isChunkReloading()).toBe(false)
    const error = chunkError()
    await expect(mod.keepPendingOnReload(() => Promise.reject(error))).rejects.toBe(error)
  })

  it('после запуска автоперезагрузки промис остаётся в ожидании (Suspense показывает загрузку)', async () => {
    const storage = memoryStorage()
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const { dispatch, mod } = await loadPage(storage)
    expect(dispatch().defaultPrevented).toBe(true)
    expect(mod.isChunkReloading()).toBe(true)

    let settled: 'resolved' | 'rejected' | null = null
    const pending = mod.keepPendingOnReload(() => Promise.reject(chunkError()))
    pending.then(
      () => {
        settled = 'resolved'
      },
      () => {
        settled = 'rejected'
      },
    )
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBeNull()
  })

  it('импорт, резолвленный в undefined после preventDefault, тоже остаётся в ожидании', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const { dispatch, mod } = await loadPage(memoryStorage())
    expect(dispatch().defaultPrevented).toBe(true)
    expect(mod.isChunkReloading()).toBe(true)

    let settled: 'resolved' | 'rejected' | null = null
    const pending = mod.keepPendingOnReload(() => Promise.resolve(undefined))
    pending.then(
      () => {
        settled = 'resolved'
      },
      () => {
        settled = 'rejected'
      },
    )
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBeNull()
  })

  it('успешный чанк при идущей перезагрузке резолвится как обычно', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const { dispatch, mod } = await loadPage(memoryStorage())
    dispatch()
    expect(mod.isChunkReloading()).toBe(true)
    await expect(mod.keepPendingOnReload(() => Promise.resolve(42))).resolves.toBe(42)
  })

  it('офлайн: перезагрузки нет — ошибка чанка идёт в границу как раньше', async () => {
    const { dispatch, mod } = await loadPage(memoryStorage(), false)
    expect(dispatch().defaultPrevented).toBe(false)
    expect(mod.isChunkReloading()).toBe(false)
    const error = chunkError()
    await expect(mod.keepPendingOnReload(() => Promise.reject(error))).rejects.toBe(error)
  })

  it('повторный сбой в окне 30 с: перезагрузки нет — ошибка чанка идёт в границу как раньше', async () => {
    const storage = memoryStorage({ [CHUNK_RELOAD_KEY]: String(NOW) })
    vi.spyOn(Date, 'now').mockReturnValue(NOW + 5_000)
    const { dispatch, mod } = await loadPage(storage)
    expect(dispatch().defaultPrevented).toBe(false)
    expect(mod.isChunkReloading()).toBe(false)
    const error = chunkError()
    await expect(mod.keepPendingOnReload(() => Promise.reject(error))).rejects.toBe(error)
  })

  it('повторные события в одном документе после перезагрузки: флаг reloading гасит их, промис чанка ждёт выгрузки', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
    const { win, dispatch, mod } = await loadPage(memoryStorage())
    expect(dispatch().defaultPrevented).toBe(true)
    expect(dispatch().defaultPrevented).toBe(true)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
    const pending = mod.keepPendingOnReload(() => Promise.reject(chunkError()))
    let settled = false
    pending.then(
      () => {
        settled = true
      },
      () => {
        settled = true
      },
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(settled).toBe(false)
  })
})

describe('startChunkReload: подключение в main.tsx', () => {
  const mainSrc = read('../main.tsx')

  it('main.tsx импортирует и вызывает startChunkReload до первого динамического импорта', () => {
    expect(mainSrc).toContain("import { startChunkReload } from './lib/chunk-reload'")
    const callIndex = mainSrc.indexOf('startChunkReload()')
    expect(callIndex).toBeGreaterThan(-1)
    const preloadIndex = mainSrc.indexOf('preloadDraftModules()')
    expect(preloadIndex).toBeGreaterThan(-1)
    expect(callIndex).toBeLessThan(preloadIndex)
  })
})
