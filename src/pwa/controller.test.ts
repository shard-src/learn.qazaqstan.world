import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkUpdateOnOnline, checkUpdateOnVisible, isIosSafari, isStandaloneApp } from './controller'
import { PWA_STORAGE_KEY } from './prefs'

describe('checkUpdateOnVisible: проверка обновления service worker при возврате на вкладку', () => {
  it('вызывает registration.update() только когда вкладка видима и регистрация есть', async () => {
    const update: Pick<ServiceWorkerRegistration, 'update'>['update'] = vi.fn(
      async () => ({}) as ServiceWorkerRegistration,
    )
    const reg = { update }
    expect(checkUpdateOnVisible('hidden', reg)).toBeNull()
    expect(update).not.toHaveBeenCalled()
    expect(checkUpdateOnVisible('visible', null)).toBeNull()
    const pending = checkUpdateOnVisible('visible', reg)
    expect(pending).toBeInstanceOf(Promise)
    await pending
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('ошибка update() не всплывает наружу', async () => {
    const rejecting: Pick<ServiceWorkerRegistration, 'update'> = {
      update: async () => {
        throw new Error('offline')
      },
    }
    await expect(checkUpdateOnVisible('visible', rejecting)).resolves.toBeUndefined()
    const throwing: Pick<ServiceWorkerRegistration, 'update'> = {
      update: () => {
        throw new Error('denied')
      },
    }
    expect(checkUpdateOnVisible('visible', throwing)).toBeNull()
  })
})

describe('checkUpdateOnOnline: проверка обновления service worker при возврате сети', () => {
  it('вызывает registration.update() один раз, если регистрация уже есть', async () => {
    const update: Pick<ServiceWorkerRegistration, 'update'>['update'] = vi.fn(
      async () => ({}) as ServiceWorkerRegistration,
    )
    const pending = checkUpdateOnOnline({ update })
    expect(pending).toBeInstanceOf(Promise)
    await pending
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('без регистрации ничего не делает', () => {
    expect(checkUpdateOnOnline(null)).toBeNull()
  })

  it('ошибка update() не всплывает наружу', async () => {
    const rejecting: Pick<ServiceWorkerRegistration, 'update'> = {
      update: async () => {
        throw new Error('offline')
      },
    }
    await expect(checkUpdateOnOnline(rejecting)).resolves.toBeUndefined()
    const throwing: Pick<ServiceWorkerRegistration, 'update'> = {
      update: () => {
        throw new Error('denied')
      },
    }
    expect(checkUpdateOnOnline(throwing)).toBeNull()
  })
})

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

function fakeInstallEvent(outcome: 'accepted' | 'dismissed' = 'accepted', fail = false) {
  const prompt = vi.fn(async () => {
    if (fail) throw new Error('prompt failed')
  })
  const event = {
    preventDefault: vi.fn(),
    prompt,
    userChoice: Promise.resolve({ outcome }),
  }
  return event
}

/** Свежий модуль controller: состояние установки живёт в модуле, поэтому каждый тест импортирует его заново. */
async function loadController(initial: Record<string, string> = {}) {
  vi.resetModules()
  const storage = memoryStorage(initial)
  vi.stubGlobal('window', { localStorage: storage })
  const controller = await import('./controller')
  return { controller, storage }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('startPwa: событие online проверяет обновление service worker', () => {
  it('после регистрации событие online один раз вызывает update()', async () => {
    vi.resetModules()
    vi.stubEnv('PROD', true)
    const update = vi.fn(async () => ({}) as ServiceWorkerRegistration)
    const windowListeners: Record<string, () => void> = {}
    const register = vi.fn(async () => ({
      update,
      waiting: null,
      installing: null,
      addEventListener: vi.fn(),
    }))
    vi.stubGlobal('window', {
      localStorage: memoryStorage(),
      addEventListener: vi.fn((type: string, fn: () => void) => {
        windowListeners[type] = fn
      }),
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      location: { reload: vi.fn() },
    })
    vi.stubGlobal('document', {
      readyState: 'complete',
      baseURI: 'https://learn.example/',
      visibilityState: 'visible',
      addEventListener: vi.fn(),
    })
    vi.stubGlobal('navigator', {
      serviceWorker: {
        register,
        addEventListener: vi.fn(),
        controller: {},
      },
    })
    const controller = await import('./controller')
    controller.startPwa()
    expect(register).toHaveBeenCalledTimes(1)
    // registration присваивается в .then() после register() — даём микрозадачам выполниться.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(windowListeners.online).toBeTypeOf('function')
    windowListeners.online()
    expect(update).toHaveBeenCalledTimes(1)
    await Promise.resolve()
  })
})

describe('установка приложения: отложенное предложение и доступность из настроек', () => {
  it('beforeinstallprompt включает баннер и доступность установки', async () => {
    const { controller } = await loadController()
    const event = fakeInstallEvent()
    controller.handleBeforeInstallPrompt(event as unknown as Event)
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(controller.getPwaState()).toMatchObject({ installVisible: true, installAvailable: true })
  })

  it('после отказа от баннера событие сохранено: баннер скрыт, установка из настроек доступна', async () => {
    const { controller, storage } = await loadController()
    const event = fakeInstallEvent()
    controller.handleBeforeInstallPrompt(event as unknown as Event)
    controller.dismissInstall()
    expect(controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: true })
    expect(storage.getItem(PWA_STORAGE_KEY)).toBe('{"install":"dismissed"}')
    await controller.promptInstall()
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: false })
  })

  it('баннер уже отклоняли раньше, пришло новое предложение: баннер скрыт, установка доступна', async () => {
    const { controller } = await loadController({ [PWA_STORAGE_KEY]: '{"install":"dismissed"}' })
    const event = fakeInstallEvent()
    controller.handleBeforeInstallPrompt(event as unknown as Event)
    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: true })
  })

  it('promptInstall показывает системное предложение, запоминает выбор и тратит событие один раз', async () => {
    const { controller, storage } = await loadController()
    const event = fakeInstallEvent('accepted')
    controller.handleBeforeInstallPrompt(event as unknown as Event)
    await controller.promptInstall()
    expect(event.prompt).toHaveBeenCalledTimes(1)
    expect(storage.getItem(PWA_STORAGE_KEY)).toBe('{"install":"installed"}')
    expect(controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: false })
    // Отложенное предложение одноразовое: повторный вызов не трогает prompt().
    await controller.promptInstall()
    expect(event.prompt).toHaveBeenCalledTimes(1)
  })

  it('promptInstall без предложения ничего не делает', async () => {
    const { controller } = await loadController()
    await expect(controller.promptInstall()).resolves.toBeUndefined()
    expect(controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: false })
  })

  it('отказ в системном предложении и ошибка prompt() записываются как dismissed', async () => {
    const dismissed = fakeInstallEvent('dismissed')
    const first = await loadController()
    first.controller.handleBeforeInstallPrompt(dismissed as unknown as Event)
    await first.controller.promptInstall()
    expect(first.storage.getItem(PWA_STORAGE_KEY)).toBe('{"install":"dismissed"}')

    const failing = fakeInstallEvent('accepted', true)
    const second = await loadController()
    second.controller.handleBeforeInstallPrompt(failing as unknown as Event)
    await expect(second.controller.promptInstall()).resolves.toBeUndefined()
    expect(second.storage.getItem(PWA_STORAGE_KEY)).toBe('{"install":"dismissed"}')
    expect(second.controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: false })
  })

  it('appinstalled скрывает баннер, снимает доступность и записывает установку', async () => {
    const { controller, storage } = await loadController()
    controller.handleBeforeInstallPrompt(fakeInstallEvent() as unknown as Event)
    controller.handleAppInstalled()
    expect(storage.getItem(PWA_STORAGE_KEY)).toBe('{"install":"installed"}')
    expect(controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: false })
    await controller.promptInstall()
    expect(controller.getPwaState()).toMatchObject({ installVisible: false, installAvailable: false })
  })

  it('подписчики получают обновление состояния и отписываются', async () => {
    const { controller } = await loadController()
    const listener = vi.fn()
    const unsubscribe = controller.subscribePwaState(listener)
    controller.handleBeforeInstallPrompt(fakeInstallEvent() as unknown as Event)
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    controller.handleAppInstalled()
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('определение iOS Safari и standalone', () => {
  const IPHONE_SAFARI =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const IPAD_DESKTOP_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
  const CHROME_IOS =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1'
  const FIREFOX_IOS =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/130.0 Mobile/15E148 Safari/605.1.15'
  const ANDROID_CHROME =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'

  it('iPhone Safari и iPadOS с десктопным UA и касаниями — iOS Safari', () => {
    expect(isIosSafari(IPHONE_SAFARI)).toBe(true)
    expect(isIosSafari(IPAD_DESKTOP_UA, 5)).toBe(true)
  })

  it('обычный Mac, Android и другие браузеры на iOS — не iOS Safari', () => {
    expect(isIosSafari(IPAD_DESKTOP_UA, 0)).toBe(false)
    expect(isIosSafari(ANDROID_CHROME)).toBe(false)
    expect(isIosSafari(CHROME_IOS)).toBe(false)
    expect(isIosSafari(FIREFOX_IOS)).toBe(false)
    expect(isIosSafari('')).toBe(false)
  })

  it('standalone: display-mode, navigator.standalone или ложь', () => {
    const mq = (matches: boolean) => (query: string) => ({ matches: query === '(display-mode: standalone)' && matches })
    expect(isStandaloneApp({ matchMedia: mq(true) })).toBe(true)
    expect(isStandaloneApp({ matchMedia: mq(false), standalone: true })).toBe(true)
    expect(isStandaloneApp({ matchMedia: mq(false), standalone: false })).toBe(false)
    expect(isStandaloneApp({})).toBe(false)
    expect(
      isStandaloneApp({
        matchMedia: () => {
          throw new Error('no matchMedia')
        },
        standalone: false,
      }),
    ).toBe(false)
  })
})
