import { Download, RefreshCw } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { useI18n } from '@/app/i18n'
import { Button } from '@/components/ui/button'
import {
  applyUpdate,
  dismissInstall,
  dismissUpdate,
  getPwaState,
  promptInstall,
  subscribePwaState,
} from './controller'

/**
 * Ненавязчивая плашка PWA в потоке над шапкой: предложение установить приложение и
 * уведомление о доступном обновлении. Не фиксирована поверх экрана и не перекрывает
 * управление уроком; страница сама не перезагружается — только по кнопке «Обновить».
 * На узких экранах (< 640 px) сообщение короче и отступы меньше, чтобы плашка
 * занимала не больше 64 px; с 640 px вид прежний.
 */
export function PwaBanner() {
  const { t } = useI18n()
  const state = useSyncExternalStore(subscribePwaState, getPwaState)
  if (!state.updateReady && !state.installVisible) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b bg-accent/70 pt-[env(safe-area-inset-top)] text-sm print-hide"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-1.5 px-4 py-2 sm:gap-2 sm:px-6 sm:py-2.5">
        {state.updateReady ? (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-3 sm:gap-y-2">
            <p className="flex min-w-0 flex-1 items-center gap-1.5 font-medium sm:gap-2">
              <RefreshCw className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="sm:hidden">{t('pwa.update.availableShort')}</span>
              <span className="hidden sm:inline">{t('pwa.update.available')}</span>
            </p>
            <div className="flex gap-1.5 sm:flex-wrap sm:gap-2">
              <Button size="sm" className="px-2.5 sm:px-3" onClick={applyUpdate} disabled={state.updating}>
                {t('pwa.update.action')}
              </Button>
              <Button size="sm" variant="outline" className="px-2.5 sm:px-3" onClick={dismissUpdate} disabled={state.updating}>
                {t('pwa.update.later')}
              </Button>
            </div>
          </div>
        ) : null}
        {state.installVisible ? (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-3 sm:gap-y-2">
            <p className="flex min-w-0 flex-1 items-center gap-1.5 font-medium sm:gap-2">
              <Download className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="sm:hidden">{t('pwa.install.availableShort')}</span>
              <span className="hidden sm:inline">{t('pwa.install.available')}</span>
            </p>
            <div className="flex gap-1.5 sm:flex-wrap sm:gap-2">
              <Button size="sm" className="px-2.5 sm:px-3" onClick={() => void promptInstall()}>
                {t('pwa.install.action')}
              </Button>
              <Button size="sm" variant="outline" className="px-2.5 sm:px-3" onClick={dismissInstall}>
                {t('pwa.install.later')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
