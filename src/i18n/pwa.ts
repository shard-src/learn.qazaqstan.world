import type { Lang } from '@/lib/types'

/** Строки PWA: предложение установить приложение и доступное обновление. */
export const pwa = {
  'pwa.update.available': { ru: 'Доступно обновление', en: 'An update is available' },
  'pwa.update.availableShort': { ru: 'Есть обновление', en: 'Update ready' },
  'pwa.update.action': { ru: 'Обновить', en: 'Update' },
  'pwa.update.later': { ru: 'Позже', en: 'Later' },
  'pwa.install.available': { ru: 'Установить приложение на устройство', en: 'Install the app on your device' },
  'pwa.install.availableShort': { ru: 'Установить приложение?', en: 'Install the app?' },
  'pwa.install.action': { ru: 'Установить', en: 'Install' },
  'pwa.install.later': { ru: 'Не сейчас', en: 'Not now' },
} satisfies Record<string, Record<Lang, string>>
