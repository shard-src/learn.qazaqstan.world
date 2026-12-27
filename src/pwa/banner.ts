import type { Route } from '@/app/router'
import type { PwaState } from './controller'

/** Что из PWA-плашки показывать на текущем маршруте. */
export interface BannerContent {
  /** Уведомление о доступном обновлении service worker. */
  update: boolean
  /** Предложение установить приложение. */
  install: boolean
}

/** Настройки: там уже есть блок «Приложение на устройстве». */
export function isSettingsRoute(route: Pick<Route, 'segments'>): boolean {
  return route.segments[0] === 'settings'
}

/**
 * Видимость PWA-плашки: обновление service worker показываем на всех страницах,
 * предложение установки — везде, кроме настроек, где его дублирует блок
 * «Приложение на устройстве» и баннер в потоке сдвигает первый экран.
 */
export function bannerContent(
  state: Pick<PwaState, 'updateReady' | 'installVisible'>,
  route: Pick<Route, 'segments'>,
): BannerContent {
  return {
    update: state.updateReady,
    install: state.installVisible && !isSettingsRoute(route),
  }
}
