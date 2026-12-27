// Имя файла экспорта прогресса: маленький модуль без зависимостей от страниц,
// чтобы главный чанк (download.ts → ErrorBoundary/SaveStatusBanner) не тянул progress/model.ts.
import { todayKey } from './store'

/** Имя файла экспорта с локальной датой. */
export function exportFileName(now: number = Date.now()): string {
  return `kazakh-progress-${todayKey(now)}.json`
}
