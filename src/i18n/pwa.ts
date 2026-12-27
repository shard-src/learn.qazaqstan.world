import type { Lang } from '@/lib/types'

/** Строки PWA: предложение установить приложение и доступное обновление. */
export const pwa = {
  'pwa.update.available': { ru: 'Доступно обновление', en: 'An update is available' },
  'pwa.update.action': { ru: 'Обновить', en: 'Update' },
  'pwa.update.later': { ru: 'Позже', en: 'Later' },
  'pwa.install.available': { ru: 'Установить приложение на устройство', en: 'Install the app on your device' },
  'pwa.install.action': { ru: 'Установить', en: 'Install' },
  'pwa.install.later': { ru: 'Не сейчас', en: 'Not now' },
} satisfies Record<string, Record<Lang, string>>
