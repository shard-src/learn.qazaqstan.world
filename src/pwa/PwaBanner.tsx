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
 */
export function PwaBanner() {
  const { t } = useI18n()
  const state = useSyncExternalStore(subscribePwaState, getPwaState)
  if (!state.updateReady && !state.installVisible) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b bg-accent/70 pt-[env(safe-area-inset-top)] text-sm"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-2.5 sm:px-6">
        {state.updateReady ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex min-w-0 flex-1 items-center gap-2 font-medium">
              <RefreshCw className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{t('pwa.update.available')}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={applyUpdate} disabled={state.updating}>
                {t('pwa.update.action')}
              </Button>
              <Button size="sm" variant="outline" onClick={dismissUpdate} disabled={state.updating}>
                {t('pwa.update.later')}
              </Button>
            </div>
          </div>
        ) : null}
        {state.installVisible ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex min-w-0 flex-1 items-center gap-2 font-medium">
              <Download className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{t('pwa.install.available')}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void promptInstall()}>
                {t('pwa.install.action')}
              </Button>
              <Button size="sm" variant="outline" onClick={dismissInstall}>
                {t('pwa.install.later')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
