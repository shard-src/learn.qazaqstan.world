/**
 * Сбой загрузки ленивого чанка (например, страница открыта на старой сборке из кэша
 * после деплоя, а старые чанки уже удалены с сервера): одна автоматическая перезагрузка
 * страницы, чтобы браузер взял новую сборку. Повторная перезагрузка в пределах окна
 * запрещена меткой времени в sessionStorage — сбой не превращается в цикл перезагрузок.
 *
 * Vite 8 перед пробросом ошибки предзагрузки/динамического импорта диспатчит на window
 * cancelable-событие «vite:preloadError». Если вызвать preventDefault(), ошибка не уходит
 * в React.lazy и штатная граница (ErrorBoundary / LazyBoundary) не срабатывает — страница
 * перезагружается. Если перезагрузка не разрешена (офлайн, окно 30 с, недоступный
 * sessionStorage), событие не гасим: работает прежнее поведение.
 *
 * После preventDefault() динамический импорт резолвится undefined; ленивые страницы
 * (App.tsx) обёрнуты в keepPendingOnReload, поэтому на время перезагрузки Suspense
 * показывает скелетон загрузки, а не экран ошибки.
 */

/** Ключ метки последней авто-перезагрузки в sessionStorage. */
export const CHUNK_RELOAD_KEY = 'kazakh-trainer-chunk-reload-v1'

/** Событие Vite о сбое предзагрузки или загрузки ленивого чанка. */
export const CHUNK_RELOAD_EVENT = 'vite:preloadError'

/** Не чаще одной автоматической перезагрузки за это окно (мс). */
export const CHUNK_RELOAD_WINDOW_MS = 30_000

/** Минимальный интерфейс хранилища: в тестах подставляется заглушка. */
export interface ChunkReloadStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Окружение принятия решения: в браузере — реальные значения, в тестах — заглушки. */
export interface ChunkReloadEnv {
  /** sessionStorage или null, если хранилище недоступно (запрет, приватный режим). */
  storage: ChunkReloadStorage | null
  /** navigator.onLine: офлайн-сбой не связан с деплоем, лишняя перезагрузка только мешает. */
  online: boolean
  /** Текущее время (мс). */
  now: number
  reload: () => void
}

/** sessionStorage или null, если обращение к нему запрещено (SecurityError и т. п.). */
export function chunkReloadStorage(): ChunkReloadStorage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** Метка последней авто-перезагрузки (мс); метки нет или она битая — null. */
export function readChunkReloadAt(storage: Pick<ChunkReloadStorage, 'getItem'>): number | null {
  const raw = storage.getItem(CHUNK_RELOAD_KEY)
  if (!raw) return null
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Решает, можно ли перезагрузить страницу из-за сбоя ленивого чанка, и если да —
 * записывает метку времени (до перезагрузки) и перезагружает страницу. Возвращает true,
 * если перезагрузка запущена и событие vite:preloadError нужно погасить.
 *
 * Не перезагружаем:
 * - офлайн (navigator.onLine === false): сбой не связан со сменой сборки;
 * - если метка в sessionStorage моложе CHUNK_RELOAD_WINDOW_MS (защита от цикла);
 * - если sessionStorage недоступен или не дал записать метку: без переживающей
 *   перезагрузку метки авто-перезагрузка стала бы бесконечным циклом.
 * Ошибки хранилища и reload() наружу не выбрасываются: сбой должен дойти до штатной
 * границы ошибок, а не уронить обработчик.
 */
export function handleChunkLoadError(env: ChunkReloadEnv): boolean {
  if (!env.online) return false
  const storage = env.storage
  if (!storage) return false
  try {
    const last = readChunkReloadAt(storage)
    // Метка в будущем (часы переведены назад) тоже попадает в окно: пропуск перезагрузки
    // безопаснее потенциального цикла.
    if (last !== null && env.now - last < CHUNK_RELOAD_WINDOW_MS) return false
  } catch {
    return false
  }
  try {
    storage.setItem(CHUNK_RELOAD_KEY, String(env.now))
  } catch {
    return false
  }
  try {
    env.reload()
  } catch {
    return false
  }
  return true
}

/** Перезагрузка уже запущена в этом документе (страница ждёт выгрузки). */
let reloading = false

function browserEnv(): ChunkReloadEnv {
  return {
    storage: chunkReloadStorage(),
    online: typeof navigator === 'undefined' || navigator.onLine !== false,
    now: Date.now(),
    reload: () => window.location.reload(),
  }
}

/** Идёт ли автоперезагрузка из-за сбоя ленивого чанка в этом документе. */
export function isChunkReloading(): boolean {
  return reloading
}

/**
 * Оборачивает загрузку ленивого чанка для React.lazy: если сбой уже запустил
 * автоперезагрузку страницы, промис остаётся в ожидании — Suspense продолжает
 * показывать загрузку, пока документ не выгрузится, и экран ошибки не мелькает.
 * Когда перезагрузки нет (офлайн, окно 30 с, недоступный sessionStorage), ошибка
 * пробрасывается в ErrorBoundary/LazyBoundary как раньше.
 */
export function keepPendingOnReload<T>(load: () => Promise<T>): Promise<T> {
  return load().then(
    (value) => {
      // После preventDefault() Vite резолвит динамический импорт в undefined: пока идёт
      // перезагрузка, не отдаём undefined в React.lazy (он упал бы на чтении .default),
      // а держим Suspense в загрузке до выгрузки документа.
      if (reloading && (value === undefined || value === null)) return new Promise<T>(() => {})
      return value
    },
    (error: unknown) => {
      if (reloading) return new Promise<T>(() => {})
      throw error
    },
  )
}

/**
 * Подключает перехват сбоя загрузки ленивого чанка. Вызывается в main.tsx до первого
 * динамического импорта. Пока перезагрузка запущена, последующие события в этом же
 * документе тоже гасятся, чтобы до выгрузки страницы не мелькнул экран ошибки; после
 * перезагрузки модуль стартует заново, а метка в sessionStorage не даёт цикла.
 */
export function startChunkReload(): void {
  if (typeof window === 'undefined') return
  window.addEventListener(CHUNK_RELOAD_EVENT, (event) => {
    try {
      if (reloading || handleChunkLoadError(browserEnv())) {
        reloading = true
        event.preventDefault()
      }
    } catch {
      // ошибка обработчика не должна мешать штатной границе ошибок
    }
  })
}
