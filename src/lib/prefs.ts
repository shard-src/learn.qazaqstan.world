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

/**
 * Сохранённый выбор «не показывать вступление» или null, если пользователь его ещё не делал.
 * Отличает новый профиль от явного выбора: онбординг по умолчанию показывает вступление.
 */
export function readSkipIntroChoice(storage?: PrefStorage | null): boolean | null {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return null
  try {
    const raw = store.getItem(SKIP_INTRO_KEY)
    if (raw === '1') return true
    if (raw === '0') return false
    return null
  } catch {
    return null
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

/** Озвучка слов и примеров: «1» — включена, «0» — выключена. */
export const SOUND_KEY = 'kazakh-trainer-sound-v1'

/** Скорость озвучки: «0.8» — медленная, «1» — обычная. */
export const SOUND_RATE_KEY = 'kazakh-trainer-sound-rate-v1'

/** Событие смены настроек звука в этой вкладке; другие вкладки приходят через storage. */
export const SOUND_CHANGED_EVENT = 'kazakh-trainer-sound-changed'

/** Доступные скорости озвучки: 0,8× и 1×. */
export type SoundRate = 0.8 | 1

/** Включена ли озвучка. По умолчанию да; «0» — пользователь выключил. */
export function readSoundEnabled(storage?: PrefStorage | null): boolean {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return true
  try {
    return store.getItem(SOUND_KEY) !== '0'
  } catch {
    return true
  }
}

/** Запоминает, включена ли озвучка. */
export function saveSoundEnabled(value: boolean, storage?: PrefStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return
  try {
    store.setItem(SOUND_KEY, value ? '1' : '0')
  } catch {
    // Хранилище недоступно: выбор не запомнится, но интерфейс продолжит работать.
  }
}

/** Скорость озвучки. По умолчанию 1×; «0.8» — выбранная медленная, неверные значения — 1×. */
export function readSoundRate(storage?: PrefStorage | null): SoundRate {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return 1
  try {
    return store.getItem(SOUND_RATE_KEY) === '0.8' ? 0.8 : 1
  } catch {
    return 1
  }
}

/** Запоминает скорость озвучки: сохраняются только 0,8× и 1×. */
export function saveSoundRate(rate: SoundRate, storage?: PrefStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage
  if (!store) return
  try {
    store.setItem(SOUND_RATE_KEY, rate === 0.8 ? '0.8' : '1')
  } catch {
    // Хранилище недоступно: выбор не запомнится, но интерфейс продолжит работать.
  }
}
