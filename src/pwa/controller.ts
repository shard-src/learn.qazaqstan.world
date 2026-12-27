import { readPwaPrefs, shouldOfferInstall, writePwaPrefs } from './prefs'
import { resolveServiceWorkerUrl } from './url'

export interface PwaState {
  /** Новая версия service worker установлена и ждёт согласия пользователя. */
  updateReady: boolean
  /** Пользователь нажал «Обновить»: ждём controllerchange для единственной перезагрузки. */
  updating: boolean
  /** Браузер предложил установить приложение, и пользователь ещё не ответил. */
  installVisible: boolean
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const INITIAL: PwaState = { updateReady: false, updating: false, installVisible: false }
let state: PwaState = INITIAL
const listeners = new Set<() => void>()

function setState(patch: Partial<PwaState>): void {
  const next = { ...state, ...patch }
  if (
    next.updateReady === state.updateReady &&
    next.updating === state.updating &&
    next.installVisible === state.installVisible
  ) {
    return
  }
  state = next
  for (const listener of listeners) listener()
}

export function subscribePwaState(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getPwaState(): PwaState {
  return state
}

let started = false
let deferredPrompt: BeforeInstallPromptEvent | null = null
let registration: ServiceWorkerRegistration | null = null
let updateRequested = false

function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * Подключает перехват установки и регистрацию service worker.
 * Регистрация — только в продакшен-сборке: в vite dev ничего не регистрируется и не показывается.
 */
export function startPwa(): void {
  if (started || typeof window === 'undefined') return
  started = true
  if (!import.meta.env.PROD) return

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    if (!shouldOfferInstall(readPwaPrefs(storage()))) return
    deferredPrompt = event as BeforeInstallPromptEvent
    setState({ installVisible: true })
  })

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    writePwaPrefs(storage(), { install: 'installed' })
    setState({ installVisible: false })
  })

  registerServiceWorker()
}

/**
 * Проверка обновления service worker при возврате на вкладку: только когда вкладка
 * стала видимой и регистрация уже есть. Возвращает промис update() или null, если
 * проверка не нужна; ошибки update() (сеть, запрет) не всплывают наружу.
 */
export function checkUpdateOnVisible(
  visibilityState: DocumentVisibilityState,
  reg: Pick<ServiceWorkerRegistration, 'update'> | null,
): Promise<void> | null {
  if (visibilityState !== 'visible' || !reg) return null
  try {
    return Promise.resolve(reg.update()).then(
      () => undefined,
      () => undefined,
    )
  } catch {
    return null
  }
}

function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return
  const swUrl = resolveServiceWorkerUrl(import.meta.url, document.baseURI)
  if (!swUrl) return

  // Установленное приложение подолгу живёт открытым: при возврате на вкладку
  // проверяем новую версию один раз (без таймеров и агрессивного опроса).
  document.addEventListener('visibilitychange', () => {
    checkUpdateOnVisible(document.visibilityState, registration)
  })

  // Страница не перезагружается сама: только один раз по controllerchange после «Обновить».
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateRequested) return
    clearUpdateTimer()
    updateRequested = false
    window.location.reload()
  })

  const register = () => {
    navigator.serviceWorker
      .register(swUrl, { updateViaCache: 'none' })
      .then((reg) => {
        registration = reg
        if (reg.waiting && navigator.serviceWorker.controller) setState({ updateReady: true })
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing
          if (!worker) return
          worker.addEventListener('statechange', () => {
            // Новая версия установлена: обновлением считаем только случай, когда страницей
            // уже управляет прошлая версия. Первая установка плашку не показывает.
            if (worker.state === 'installed' && navigator.serviceWorker.controller) setState({ updateReady: true })
          })
        })
      })
      .catch(() => {
        // ошибки регистрации (404, запрет браузера, отсутствие sw.js) не ломают приложение
      })
  }

  if (document.readyState === 'complete') register()
  else window.addEventListener('load', register, { once: true })
}

/** Сколько ждём controllerchange после «Обновить», прежде чем вернуть кнопки плашки. */
const UPDATE_TIMEOUT_MS = 10_000
let updateTimer: number | null = null

function clearUpdateTimer(): void {
  if (updateTimer !== null) {
    window.clearTimeout(updateTimer)
    updateTimer = null
  }
}

/** Снять ожидание обновления и вернуть кнопки плашки: controllerchange так и не пришёл. */
function cancelUpdating(): void {
  clearUpdateTimer()
  updateRequested = false
  setState({ updating: false })
}

function requestSkipWaiting(): void {
  if (registration?.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' })
    return
  }
  navigator.serviceWorker
    .getRegistration()
    .then((reg) => {
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' })
        return
      }
      // waiting-воркер уже исчез: если активация ещё идёт, придёт controllerchange; иначе откатываем кнопки.
      if (!reg?.installing) cancelUpdating()
    })
    .catch(() => cancelUpdating())
}

/** «Обновить»: просим новую версию активироваться; страница перезагрузится один раз по controllerchange. */
export function applyUpdate(): void {
  if (state.updating) return
  updateRequested = true
  setState({ updating: true })
  clearUpdateTimer()
  // Страховка: если waiting-воркер пропал и controllerchange не придёт, кнопки снова станут активны.
  updateTimer = window.setTimeout(() => {
    if (updateRequested) cancelUpdating()
  }, UPDATE_TIMEOUT_MS)
  requestSkipWaiting()
}

/** «Позже»: скрываем плашку обновления до следующей загрузки страницы. */
export function dismissUpdate(): void {
  setState({ updateReady: false })
}

/** «Установить»: показываем системное предложение установки и запоминаем выбор в отдельном ключе. */
export async function promptInstall(): Promise<void> {
  const event = deferredPrompt
  deferredPrompt = null
  setState({ installVisible: false })
  if (!event) return
  try {
    await event.prompt()
    const choice = await event.userChoice
    writePwaPrefs(storage(), { install: choice.outcome === 'accepted' ? 'installed' : 'dismissed' })
  } catch {
    writePwaPrefs(storage(), { install: 'dismissed' })
  }
}

/** «Не сейчас»: больше не предлагаем установку на этом устройстве. */
export function dismissInstall(): void {
  deferredPrompt = null
  writePwaPrefs(storage(), { install: 'dismissed' })
  setState({ installVisible: false })
}
