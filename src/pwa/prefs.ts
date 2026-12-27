/** Ключ настроек PWA в localStorage: отдельно от прогресса (kazakh-trainer-v1). */
export const PWA_STORAGE_KEY = 'kazakh-trainer-pwa-v1'

/** Выбор пользователя в предложении установить приложение. */
export type InstallChoice = 'installed' | 'dismissed'

export interface PwaPrefs {
  install?: InstallChoice
}

/** Хранилище в объёме localStorage; в тестах подставляется заглушка. */
export interface PrefsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function isInstallChoice(value: unknown): value is InstallChoice {
  return value === 'installed' || value === 'dismissed'
}

/** Читает настройки PWA; битые данные и недоступное хранилище считаются пустыми. */
export function readPwaPrefs(storage: Pick<PrefsStorage, 'getItem'> | null | undefined): PwaPrefs {
  if (!storage) return {}
  try {
    const raw = storage.getItem(PWA_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const install = (parsed as { install?: unknown }).install
    return isInstallChoice(install) ? { install } : {}
  } catch {
    return {}
  }
}

/** Записывает настройки PWA; ошибки хранилища (приватный режим, переполнение) не ломают приложение. */
export function writePwaPrefs(storage: PrefsStorage | null | undefined, prefs: PwaPrefs): void {
  if (!storage) return
  try {
    const clean: PwaPrefs = {}
    if (isInstallChoice(prefs.install)) clean.install = prefs.install
    storage.setItem(PWA_STORAGE_KEY, JSON.stringify(clean))
  } catch {
    // хранилище недоступно — просто не запоминаем выбор
  }
}

/**
 * Предлагать ли установку: закрытое пользователем предложение больше не показываем.
 * Выбор «installed» не запрещает предложение: если приложение удалили с устройства
 * и браузер снова прислал beforeinstallprompt, установить его можно опять.
 */
export function shouldOfferInstall(prefs: PwaPrefs): boolean {
  return prefs.install !== 'dismissed'
}
