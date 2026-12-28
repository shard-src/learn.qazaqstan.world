import { useEffect, type ReactNode } from 'react'
import { DataProvider } from '@/app/data'
import { I18nProvider, useI18n } from '@/app/i18n'
import { RouterProvider } from '@/app/router'
import { useStore } from '@/app/store'
import { SaveStatusBanner } from '@/components/SaveStatusBanner'
import { Button } from '@/components/ui/button'
import { removeBootSplash } from '@/lib/boot-splash'
import { PwaBanner } from '@/pwa/PwaBanner'

function BootScreen({ status, onRetry }: { status: 'loading' | 'ready' | 'error'; onRetry: () => void }) {
  const { t } = useI18n()
  // Данные не загрузились: показываем экран ошибки приложения, а не заставку до 12-секундного таймаута.
  useEffect(() => {
    if (status === 'error') removeBootSplash()
  }, [status])
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="flex max-w-sm flex-col items-center gap-4 text-center">
        <span
          className="grid size-12 place-items-center rounded-xl bg-primary text-2xl font-semibold text-primary-foreground"
          aria-hidden="true"
        >
          Қ
        </span>
        {status === 'error' ? (
          <>
            <h1 className="text-title">{t('common.error')}</h1>
            <p className="text-muted-foreground">{t('common.errorHint')}</p>
            <Button onClick={onRetry}>{t('common.retry')}</Button>
          </>
        ) : (
          <p className="text-muted-foreground" role="status">
            {t('common.loading')}
          </p>
        )}
      </div>
    </div>
  )
}

export function Boot({ children }: { children: ReactNode }) {
  const { state } = useStore()
  return (
    <I18nProvider lang={state.lang}>
      <SaveStatusBanner />
      <RouterProvider>
        {/* PwaBanner должен быть внутри RouterProvider: он скрывает установку на #/settings. */}
        <PwaBanner />
        <DataProvider fallback={(status, retry) => <BootScreen status={status} onRetry={retry} />}>
          {children}
        </DataProvider>
      </RouterProvider>
    </I18nProvider>
  )
}
