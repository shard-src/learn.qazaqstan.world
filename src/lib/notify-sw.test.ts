import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SW_READY_TIMEOUT_MS,
  completeReminderShow,
  raceTimeout,
  showReminderNotification,
  type DirectNotification,
  type ReminderNotificationOptions,
  type ReminderNotifyEnv,
  type ReminderRegistration,
} from './notify-sw'

const OPTIONS: ReminderNotificationOptions = {
  body: 'Пора немного позаниматься казахским',
  tag: 'kazakh-trainer-reminder',
  lang: 'ru',
}

interface FakeNotification extends DirectNotification {
  closed: boolean
}

function fakeNotification(): FakeNotification {
  return {
    onclick: null,
    onclose: null,
    closed: false,
    close() {
      this.closed = true
    },
  }
}

function env(over: Partial<ReminderNotifyEnv> = {}): ReminderNotifyEnv {
  return {
    createNotification: () => fakeNotification(),
    serviceWorker: null,
    focusWindow: () => undefined,
    ...over,
  }
}

/** Конструктор Notification, который бросает как в Chrome для Android. */
function throwingNotification(): never {
  throw new TypeError('Illegal constructor')
}

function readyWith(registration: ReminderRegistration): { ready: Promise<ReminderRegistration> } {
  return { ready: Promise.resolve(registration) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('showReminderNotification: уведомление напрямую или через service worker', () => {
  it('Notification доступен — показываем напрямую, клик фокусирует окно и закрывает уведомление', async () => {
    const notification = fakeNotification()
    const focusWindow = vi.fn()
    const onClose = vi.fn()
    const shown = await showReminderNotification(
      'Напоминание',
      OPTIONS,
      env({ createNotification: () => notification, focusWindow }),
      onClose,
    )
    expect(shown).toBe(true)
    expect(typeof notification.onclick).toBe('function')
    ;(notification.onclick as () => void)()
    expect(focusWindow).toHaveBeenCalledTimes(1)
    expect(notification.closed).toBe(true)
    ;(notification.onclose as () => void)()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('конструктор Notification бросает, service worker недоступен → уведомления нет, исключения нет', async () => {
    const shown = await showReminderNotification(
      'Напоминание',
      OPTIONS,
      env({ createNotification: throwingNotification, serviceWorker: null }),
      () => undefined,
    )
    expect(shown).toBe(false)
  })

  it('конструктор Notification бросает, ready не резолвится → таймаут, уведомления нет, исключения нет', async () => {
    vi.useFakeTimers()
    const showNotification = vi.fn(async () => undefined)
    const hangingReady = new Promise<ReminderRegistration>(() => undefined)
    const result = showReminderNotification(
      'Напоминание',
      OPTIONS,
      env({ createNotification: throwingNotification, serviceWorker: { ready: hangingReady } }),
      () => undefined,
    )
    let settled = false
    void result.then(() => {
      settled = true
    })
    await vi.advanceTimersByTimeAsync(SW_READY_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toBe(false)
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('service worker отвечает дольше таймаута → показ не выполняется, false', async () => {
    vi.useFakeTimers()
    const showNotification = vi.fn(async () => undefined)
    const slowReady = new Promise<ReminderRegistration>((resolve) => {
      setTimeout(() => resolve({ showNotification }), SW_READY_TIMEOUT_MS + 1)
    })
    const result = showReminderNotification(
      'Напоминание',
      OPTIONS,
      env({ createNotification: throwingNotification, serviceWorker: { ready: slowReady } }),
      () => undefined,
    )
    await vi.advanceTimersByTimeAsync(SW_READY_TIMEOUT_MS)
    await expect(result).resolves.toBe(false)
    expect(showNotification).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(showNotification).not.toHaveBeenCalled()
  })

  it('service worker готов и показал уведомление → true, таймер ожидания очищен', async () => {
    vi.useFakeTimers()
    const showNotification = vi.fn(async () => undefined)
    const shown = await showReminderNotification(
      'Напоминание',
      OPTIONS,
      env({ createNotification: throwingNotification, serviceWorker: readyWith({ showNotification }) }),
      () => undefined,
    )
    expect(shown).toBe(true)
    expect(showNotification).toHaveBeenCalledWith('Напоминание', OPTIONS)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ready отклонён → false без исключений', async () => {
    const shown = await showReminderNotification(
      'Напоминание',
      OPTIONS,
      env({
        createNotification: throwingNotification,
        serviceWorker: { ready: Promise.reject(new Error('sw.js 404')) },
      }),
      () => undefined,
    )
    expect(shown).toBe(false)
  })

  it('showNotification отклонён → false без исключений', async () => {
    const shown = await showReminderNotification(
      'Напоминание',
      OPTIONS,
      env({
        createNotification: throwingNotification,
        serviceWorker: readyWith({
          showNotification: async () => {
            throw new Error('permission denied')
          },
        }),
      }),
      () => undefined,
    )
    expect(shown).toBe(false)
  })
})

describe('raceTimeout: ожидание с таймаутом', () => {
  it('возвращает значение, если промис ответил раньше таймаута, и очищает таймер', async () => {
    vi.useFakeTimers()
    const result = raceTimeout(Promise.resolve('ok'), 1000)
    await expect(result).resolves.toBe('ok')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('возвращает null по таймауту и пробрасывает ошибку промиса', async () => {
    vi.useFakeTimers()
    const pending = raceTimeout(new Promise<string>(() => undefined), 500)
    await vi.advanceTimersByTimeAsync(500)
    await expect(pending).resolves.toBeNull()
    await expect(raceTimeout(Promise.reject(new Error('fail')), 500)).rejects.toThrow('fail')
  })
})

describe('completeReminderShow: отметка дня только при показе, перепланирование всегда', () => {
  it('уведомление показано → onShown и schedule вызваны', async () => {
    const onShown = vi.fn()
    const schedule = vi.fn()
    const shown = await completeReminderShow(async () => true, { onShown, schedule })
    expect(shown).toBe(true)
    expect(onShown).toHaveBeenCalledTimes(1)
    expect(schedule).toHaveBeenCalledTimes(1)
  })

  it('уведомление не показано → день не отмечен, таймер перепланирован', async () => {
    const onShown = vi.fn()
    const schedule = vi.fn()
    const shown = await completeReminderShow(async () => false, { onShown, schedule })
    expect(shown).toBe(false)
    expect(onShown).not.toHaveBeenCalled()
    expect(schedule).toHaveBeenCalledTimes(1)
  })

  it('ошибка показа → исключения нет, день не отмечен, таймер перепланирован', async () => {
    const onShown = vi.fn()
    const schedule = vi.fn()
    const shown = await completeReminderShow(
      async () => {
        throw new Error('неожиданная ошибка')
      },
      { onShown, schedule },
    )
    expect(shown).toBe(false)
    expect(onShown).not.toHaveBeenCalled()
    expect(schedule).toHaveBeenCalledTimes(1)
  })

  it('сценарий «конструктор бросает, ready висит»: уведомления нет, день не отмечен, таймер перепланирован', async () => {
    vi.useFakeTimers()
    const onShown = vi.fn()
    const schedule = vi.fn()
    const hangingReady = new Promise<ReminderRegistration>(() => undefined)
    const pending = completeReminderShow(
      () =>
        showReminderNotification(
          'Напоминание',
          OPTIONS,
          env({ createNotification: throwingNotification, serviceWorker: { ready: hangingReady } }),
          () => undefined,
        ),
      { onShown, schedule },
    )
    await vi.advanceTimersByTimeAsync(SW_READY_TIMEOUT_MS)
    await expect(pending).resolves.toBe(false)
    expect(onShown).not.toHaveBeenCalled()
    expect(schedule).toHaveBeenCalledTimes(1)
  })

  it('сценарий «service worker отвечает дольше таймаута»: уведомления нет, день не отмечен, таймер перепланирован', async () => {
    vi.useFakeTimers()
    const onShown = vi.fn()
    const schedule = vi.fn()
    const showNotification = vi.fn(async () => undefined)
    const slowReady = new Promise<ReminderRegistration>((resolve) => {
      setTimeout(() => resolve({ showNotification }), SW_READY_TIMEOUT_MS + 500)
    })
    const pending = completeReminderShow(
      () =>
        showReminderNotification(
          'Напоминание',
          OPTIONS,
          env({ createNotification: throwingNotification, serviceWorker: { ready: slowReady } }),
          () => undefined,
        ),
      { onShown, schedule },
    )
    await vi.advanceTimersByTimeAsync(SW_READY_TIMEOUT_MS)
    await expect(pending).resolves.toBe(false)
    expect(onShown).not.toHaveBeenCalled()
    expect(schedule).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(showNotification).not.toHaveBeenCalled()
  })
})
