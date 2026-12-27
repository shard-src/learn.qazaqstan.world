// Показ напоминания, пока приложение открыто: напрямую через Notification, а если браузер
// не даёт создать его (Chrome для Android показывает уведомления только через service worker) —
// через ServiceWorkerRegistration.showNotification. Ожидание navigator.serviceWorker.ready
// ограничено таймаутом: если sw.js не зарегистрирован (404), ready не резолвится, и без
// таймаута цепочка таймеров напоминаний зависала бы — следующее напоминание не назначалось бы,
// а день не отмечался бы. Без DOM: окружение (Notification, serviceWorker, фокус окна)
// передаётся снаружи.

/** Сколько ждём готовности service worker (мс), прежде чем считать его недоступным. */
export const SW_READY_TIMEOUT_MS = 3000

/** Поля уведомления напоминания: тело, тег (заменяет предыдущее уведомление) и язык. */
export interface ReminderNotificationOptions {
  body: string
  tag: string
  lang: string
}

/** Минимум от Notification, созданного напрямую. */
export interface DirectNotification {
  onclick: unknown
  onclose: unknown
  close(): void
}

/** Минимум от ServiceWorkerRegistration: показ уведомления через активный service worker. */
export interface ReminderRegistration {
  showNotification(title: string, options: ReminderNotificationOptions): Promise<unknown>
}

/** Минимум от navigator.serviceWorker: готовность активной регистрации. */
export interface ReminderServiceWorker {
  ready: Promise<ReminderRegistration>
}

/** Что доступно в браузере для показа напоминания. */
export interface ReminderNotifyEnv {
  /** Конструктор Notification; null — API недоступен, бросает — браузер не даёт создать уведомление. */
  createNotification: ((title: string, options: ReminderNotificationOptions) => DirectNotification) | null
  /** navigator.serviceWorker; null — service worker не поддерживается. */
  serviceWorker: ReminderServiceWorker | null
  /** Фокус окна при клике по уведомлению. */
  focusWindow: () => void
}

/** Что сделать после попытки показа: отметка дня только при успехе, перепланирование — всегда. */
export interface ReminderShowHooks {
  /** Уведомление показано: отметить день и оповестить подписчиков. */
  onShown: () => void
  /** Перепланировать таймер следующего напоминания — вызывается в любом случае. */
  schedule: () => void
}

/**
 * Ждёт промис не дольше timeoutMs; при таймауте возвращает null. Таймер очищается,
 * когда промис ответил раньше. Ошибка исходного промиса пробрасывается.
 */
export function raceTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  return new Promise<T | null>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve(null)
    }, timeoutMs)
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/**
 * Показывает уведомление напоминания: напрямую через Notification, а если браузер не даёт
 * создать его (Chrome для Android) — через service worker. Готовности service worker ждём
 * не дольше timeoutMs: при 404 sw.js ready не резолвится, а с таймаутом попытка заканчивается
 * и таймер напоминаний перепланируется. Возвращает true, только если уведомление показано;
 * исключений не бросает.
 */
export async function showReminderNotification(
  title: string,
  options: ReminderNotificationOptions,
  env: ReminderNotifyEnv,
  onClose: () => void,
  timeoutMs: number = SW_READY_TIMEOUT_MS,
): Promise<boolean> {
  if (env.createNotification) {
    try {
      const notification = env.createNotification(title, options)
      notification.onclick = () => {
        env.focusWindow()
        notification.close()
      }
      notification.onclose = onClose
      return true
    } catch {
      // Конструктор недоступен (Android) или браузер не дал показать — пробуем через service worker.
    }
  }
  if (!env.serviceWorker) return false
  try {
    const registration = await raceTimeout(env.serviceWorker.ready, timeoutMs)
    if (!registration) return false
    await registration.showNotification(title, options)
    return true
  } catch {
    return false
  }
}

/**
 * Завершает показ напоминания: onShown (отметка дня) вызывается только при успешном показе,
 * schedule() — всегда, в том числе при ошибке или таймауте показа. Возвращает, показано ли
 * уведомление; исключений не бросает.
 */
export async function completeReminderShow(show: () => Promise<boolean>, hooks: ReminderShowHooks): Promise<boolean> {
  let shown = false
  try {
    shown = await show()
    if (shown) hooks.onShown()
  } catch {
    shown = false
  } finally {
    hooks.schedule()
  }
  return shown
}
