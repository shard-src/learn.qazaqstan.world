// Настройки первого запуска и интерфейса, не входящие в прогресс и его резервные копии.
// Чистые функции: хранилище передаётся параметром, по умолчанию — localStorage.

/** Выбор «не показывать вступление перед уроками»: «1» — пропускать, «0» — показывать. */
export const SKIP_INTRO_KEY = 'kazakh-trainer-skip-intro-v1'

/** Варианты цели дня в онбординге. */
export const GOAL_OPTIONS: readonly number[] = [10, 20, 30]

/**
 * Варианты цели дня для онбординга. Сохранённая цель вне набора (например, 40 или 80 из старых
 * настроек) показывается дополнительным вариантом, чтобы выбор не терялся.
 */
export function goalOptions(current: number): number[] {
  const base = GOAL_OPTIONS.slice()
  if (!Number.isFinite(current) || base.includes(current)) return base
  return [...base, current].sort((a, b) => a - b)
}

type PrefStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): PrefStorage | null {
  try {
    const store = typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
    if (!store || typeof store.getItem !== 'function' || typeof store.setItem !== 'function') return null
    return store
  } catch {
    return null
  }
}

/**
 * Пропускать ли вступление к уроку и открывать сразу первое задание. По умолчанию да:
 * путь до первого результата короче, а вступление остаётся доступным по кнопке.
 * false — пользователь выбрал показывать вступление перед уроками.
 */
export function readSkipIntro(storage?: PrefStorage | null): boolean {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return true
  try {
    return store.getItem(SKIP_INTRO_KEY) !== '0'
  } catch {
    return true
  }
}

/** Запоминает выбор «не показывать вступление перед уроками». */
export function saveSkipIntro(value: boolean, storage?: PrefStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return
  try {
    store.setItem(SKIP_INTRO_KEY, value ? '1' : '0')
  } catch {
    // Хранилище недоступно: выбор не запомнится, но интерфейс продолжит работать.
  }
}
