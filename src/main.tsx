import '@fontsource-variable/onest'
import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { DataProvider } from './app/data'
import { I18nProvider, useI18n } from './app/i18n'
import { RouterProvider } from './app/router'
import { StoreProvider, useStore } from './app/store'
import { ErrorBoundary } from './components/ErrorBoundary'
import { SaveStatusBanner } from './components/SaveStatusBanner'
import { Button } from './components/ui/button'
import { PwaBanner } from './pwa/PwaBanner'
import { startPwa } from './pwa/controller'

function BootScreen({ status, onRetry }: { status: 'loading' | 'ready' | 'error'; onRetry: () => void }) {
  const { t } = useI18n()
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

function Boot({ children }: { children: React.ReactNode }) {
  const { state } = useStore()
  return (
    <I18nProvider lang={state.lang}>
      <SaveStatusBanner />
      <PwaBanner />
      <DataProvider fallback={(status, retry) => <BootScreen status={status} onRetry={retry} />}>
        {children}
      </DataProvider>
    </I18nProvider>
  )
}

// Только продакшен-сборка: в dev service worker не регистрируется и плашка не появляется.
startPwa()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <StoreProvider>
        <Boot>
          <RouterProvider>
            <App />
          </RouterProvider>
        </Boot>
      </StoreProvider>
    </ErrorBoundary>
  </StrictMode>,
)