import { Download, RefreshCw } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { useI18n } from '@/app/i18n'
import { useRoute } from '@/app/router'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { bannerContent, type BannerContent } from './banner'
import {
  applyUpdate,
  dismissInstall,
  dismissUpdate,
  getPwaState,
  promptInstall,
  subscribePwaState,
} from './controller'

export interface PwaBannerViewProps {
  /** Что показывать: обновление и/или предложение установки. */
  content: BannerContent
  /** Идёт обновление: кнопки плашки обновления недоступны. */
  updating?: boolean
  t: (key: string) => string
  onUpdate: () => void
  onDismissUpdate: () => void
  onInstall: () => void
  onDismissInstall: () => void
}

/**
 * Вид ненавязчивой плашки PWA в потоке над шапкой: предложение установить приложение и
 * уведомление о доступном обновлении. Не фиксирована поверх экрана и не перекрывает
 * управление уроком; страница сама не перезагружается — только по кнопке «Обновить».
 * Кнопки плашки вторичные: главное действие остаётся у страницы (одна `.clay-primary`).
 * На узких экранах (< 640 px) сообщение короче; у плашки обновления ещё и
 * компактные вертикальные отступы (py-1), чтобы на 360×800 она не уводила
 * содержимое настроек под нижнюю панель; с 640 px вид прежний.
 */
export function PwaBannerView({
  content,
  updating = false,
  t,
  onUpdate,
  onDismissUpdate,
  onInstall,
  onDismissInstall,
}: PwaBannerViewProps) {
  if (!content.update && !content.install) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b bg-accent/70 pt-[env(safe-area-inset-top)] text-sm print-hide"
    >
      <div
        className={cn(
          'mx-auto flex max-w-6xl flex-col gap-1.5 px-4 sm:gap-2 sm:px-6 sm:py-2.5',
          content.update ? 'py-1' : 'py-2',
        )}
      >
        {content.update ? (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-3 sm:gap-y-2">
            <p className="flex min-w-0 flex-1 items-center gap-1.5 font-medium sm:gap-2">
              <RefreshCw className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="sm:hidden">{t('pwa.update.availableShort')}</span>
              <span className="hidden sm:inline">{t('pwa.update.available')}</span>
            </p>
            <div className="flex gap-1.5 sm:flex-wrap sm:gap-2">
              <Button
                size="sm"
                variant="outline"
                className="px-2.5 sm:px-3"
                onClick={onUpdate}
                disabled={updating}
              >
                {t('pwa.update.action')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="px-2.5 sm:px-3"
                onClick={onDismissUpdate}
                disabled={updating}
              >
                {t('pwa.update.later')}
              </Button>
            </div>
          </div>
        ) : null}
        {content.install ? (
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-3 sm:gap-y-2">
            <p className="flex min-w-0 flex-1 items-center gap-1.5 font-medium sm:gap-2">
              <Download className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="sm:hidden">{t('pwa.install.availableShort')}</span>
              <span className="hidden sm:inline">{t('pwa.install.available')}</span>
            </p>
            <div className="flex gap-1.5 sm:flex-wrap sm:gap-2">
              <Button size="sm" variant="outline" className="px-2.5 sm:px-3" onClick={onInstall}>
                {t('pwa.install.action')}
              </Button>
              <Button size="sm" variant="ghost" className="px-2.5 sm:px-3" onClick={onDismissInstall}>
                {t('pwa.install.later')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Глобальная плашка PWA: что показывать, решает чистая функция bannerContent. */
export function PwaBanner() {
  const { t } = useI18n()
  const route = useRoute()
  const state = useSyncExternalStore(subscribePwaState, getPwaState, getPwaState)
  const content = bannerContent(state, route)
  return (
    <PwaBannerView
      content={content}
      updating={state.updating}
      t={t}
      onUpdate={applyUpdate}
      onDismissUpdate={dismissUpdate}
      onInstall={() => void promptInstall()}
      onDismissInstall={dismissInstall}
    />
  )
}
