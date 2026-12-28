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
  const IPAD_DESKTOP_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'

  /**
   * Таблица реальных UA: подсказка «Поделиться → На экран „Домой“» показывается только
   * в настоящем Safari на iOS/iPadOS. Сторонние браузеры, Opera Touch, in-app webview и
   * generic webview не считаются iOS Safari, даже если содержат токен Safari/.
   */
  const UA_CASES: Array<{ label: string; ua: string; touch?: number; expected: boolean }> = [
    {
      label: 'iPhone Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      expected: true,
    },
    {
      label: 'iPad Safari (мобильный UA)',
      ua: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      expected: true,
    },
    {
      label: 'iPod touch Safari',
      ua: 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
      expected: true,
    },
    {
      label: 'iPadOS 13+ с десктопным UA и касаниями',
      ua: IPAD_DESKTOP_UA,
      touch: 5,
      expected: true,
    },
    {
      label: 'обычный Mac Safari без касаний',
      ua: IPAD_DESKTOP_UA,
      touch: 0,
      expected: false,
    },
    {
      label: 'Android Chrome',
      ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
      expected: false,
    },
    {
      label: 'Android WebView (wv)',
      ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36',
      expected: false,
    },
    {
      label: 'Chrome на iOS (CriOS)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'Firefox на iOS (FxiOS)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/130.0 Mobile/15E148 Safari/605.1.15',
      expected: false,
    },
    {
      label: 'Edge на iOS (EdgiOS)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/130.0.2849.62 Mobile/15E148 Safari/605.1.15',
      expected: false,
    },
    {
      label: 'Opera на iOS (OPiOS)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1 OPIOS/4.0.0',
      expected: false,
    },
    {
      label: 'Opera Touch (OPT/)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1 OPT/4.2.1',
      expected: false,
    },
    {
      label: 'Яндекс Браузер на iOS (YaBrowser)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 YaBrowser/24.4.0.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'Google App на iOS (GSA/)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/350.0.710346494 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'DuckDuckGo на iOS',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 DuckDuckGo/7',
      expected: false,
    },
    {
      label: 'Vivaldi на iOS',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 Vivaldi/6.7',
      expected: false,
    },
    {
      label: 'Facebook in-app webview (FBAN/FBAV)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1 [FBAN/FBIOS;FBAV/460.0.0.49.109;FBBV/123456;FBDV/iPhone14,5]',
      expected: false,
    },
    {
      label: 'Instagram in-app webview',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1 Instagram 321.0.0.31.113',
      expected: false,
    },
    {
      label: 'Telegram in-app webview с токеном Telegram',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1 Telegram/10.14',
      expected: false,
    },
    {
      label: 'Telegram WKWebView (без Safari/Version)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
      expected: false,
    },
    {
      label: 'WeChat in-app webview (MicroMessenger)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1 MicroMessenger/8.0.47',
      expected: false,
    },
    {
      label: 'LINE in-app webview',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1 Line/14.6.0',
      expected: false,
    },
    {
      label: 'TikTok in-app webview (BytedanceWebview)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 BytedanceWebview/d8a21c6',
      expected: false,
    },
    {
      label: 'TikTok in-app webview (musical_ly)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1 musical_ly_34.5.0',
      expected: false,
    },
    {
      label: 'Chrome на iOS с дополнительным Version/ (токен CriOS всё равно исключает)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 CriOS/130.0.0.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'generic WKWebView без Version/ (только Safari/)',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'webview с неизвестным хвостом после Safari/',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 CustomApp/1.0',
      expected: false,
    },
    {
      label: 'generic webview с токеном wv',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 wv',
      expected: false,
    },
    {
      label: 'пустая строка',
      ua: '',
      expected: false,
    },
    // Контрактные (синтетические) UA: Version/… и Safari/… в конце на месте, а сторонний
    // браузер или webview исключает только его собственный токен в середине строки.
    // Удаление любого токена из IOS_NON_SAFARI_RE обязано ронять эти кейсы.
    {
      label: 'контрактный UA: токен CriOS — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 CriOS/130.0.0.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен FxiOS — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 FxiOS/130.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен EdgiOS — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/130.0.2849.62 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен OPiOS — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 OPiOS/4.0.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен OPT/ — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 OPT/4.2.1 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен YaBrowser — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 YaBrowser/24.4.0.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен GSA/ — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 GSA/350.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен DuckDuckGo — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 DuckDuckGo/7 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Vivaldi — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Vivaldi/6.7 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Brave — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Brave/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен AlohaBrowser — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 AlohaBrowser/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Puffin — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Puffin/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен UCBrowser — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 UCBrowser/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен MQQBrowser — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 MQQBrowser/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен FBAN — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 FBAN/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен FBAV — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 FBAV/460.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен FBIOS — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 FBIOS/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Instagram — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Instagram/321.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен MicroMessenger — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 MicroMessenger/8.0.47 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Telegram — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Telegram/10.14 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Line/ — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Line/14.6.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Twitter — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Twitter/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен LinkedInApp — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 LinkedInApp/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен Snapchat — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Snapchat/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен TikTok — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 TikTok/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен musical_ly — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 musical_ly_34.5.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен WebView — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 WebView/1.0 Mobile/15E148 Safari/604.1',
      expected: false,
    },
    {
      label: 'контрактный UA: токен wv — единственное, что исключает Safari',
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 wv Mobile/15E148 Safari/604.1',
      expected: false,
    },
  ]

  it('iPhone/iPad/iPod Safari и iPadOS с десктопным UA и касаниями — iOS Safari', () => {
    for (const item of UA_CASES.filter((c) => c.expected)) {
      expect(isIosSafari(item.ua, item.touch ?? 0), item.label).toBe(true)
    }
  })

  it('сторонние браузеры, Opera Touch, in-app и generic webview — не iOS Safari', () => {
    for (const item of UA_CASES.filter((c) => !c.expected)) {
      expect(isIosSafari(item.ua, item.touch ?? 0), item.label).toBe(false)
    }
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
