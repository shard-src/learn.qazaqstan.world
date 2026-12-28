import { Component, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { translate } from '@/app/i18n'
import { downloadText, exportFileName } from '@/components/download'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/lazy-dialog'
import { removeBootSplash } from '@/lib/boot-splash'
import { isChunkReloading } from '@/lib/chunk-reload'
import { exportState, loadState, readRawState, resetStoredProgress } from '@/lib/store'
import type { Lang } from '@/lib/types'

/**
 * Встроенное подтверждение сброса без Radix: показывается, если чанк диалога не загрузился.
 * Действие остаётся доступным, даже когда ленивый чанк недоступен.
 */
export function ResetInlineConfirm({
  title,
  description,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title: string
  description: string
  cancelLabel: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div
      role="alertdialog"
      aria-labelledby="error-reset-title"
      aria-describedby="error-reset-description"
      className="flex w-full max-w-sm flex-col gap-3 rounded-lg border bg-card p-4 text-left shadow-lg"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onCancel()
        }
      }}
    >
      <h2 id="error-reset-title" className="text-heading">
        {title}
      </h2>
      <p id="error-reset-description" className="text-body text-muted-foreground">
        {description}
      </p>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" autoFocus onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant="destructive" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </div>
  )
}

/**
 * Экран на время автоперезагрузки после сбоя ленивого чанка: та же марка и скелетон,
 * что при обычной загрузке страницы, без текста ошибки и кнопок.
 */
function ReloadingFallback() {
  const lang: Lang = loadState().lang
  return (
    <div role="status" aria-busy="true" className="grid min-h-dvh place-items-center px-4">
      <span className="sr-only">{translate(lang, 'common.loading')}</span>
      <div className="flex max-w-md flex-col items-center gap-4" aria-hidden="true">
        <span
          className="grid size-12 place-items-center rounded-xl bg-primary text-2xl font-semibold text-primary-foreground"
          lang="kk"
        >
          Қ
        </span>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  )
}

/** Запасной экран при ошибке рендера: перезагрузка, скачивание прогресса и сброс с подтверждением. */
function ErrorFallback() {
  const [confirmOpen, setConfirmOpen] = useState(false)
  // Чанк диалога не загрузился: подтверждение сброса остаётся доступным без Radix.
  const [inlineConfirm, setInlineConfirm] = useState(false)
  const [resetFailed, setResetFailed] = useState(false)
  const resetButtonRef = useRef<HTMLButtonElement>(null)
  const lang: Lang = loadState().lang
  const t = (key: string) => translate(lang, key)

  // Скачиваем сохранение как есть: даже нечитаемая строка может пригодиться.
  const handleDownload = () => downloadText(readRawState() ?? exportState(loadState()), exportFileName())

  function handleReset() {
    setConfirmOpen(false)
    setInlineConfirm(false)
    // Сброс кладёт валидное состояние в бэкап, а сырьё нераспознанного сохраняет отдельно.
    if (resetStoredProgress()) window.location.reload()
    else setResetFailed(true)
  }

  function cancelInline() {
    setInlineConfirm(false)
    resetButtonRef.current?.focus()
  }

  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="flex max-w-md flex-col items-center gap-4 text-center" role="alert">
        <span
          className="grid size-12 place-items-center rounded-xl bg-primary text-2xl font-semibold text-primary-foreground"
          lang="kk"
          aria-hidden="true"
        >
          Қ
        </span>
        <h1 className="text-title">{t('common.crash.title')}</h1>
        <p className="text-muted-foreground">{t('common.crash.hint')}</p>
        {resetFailed ? <p className="text-caption text-destructive">{t('common.crash.resetFailed')}</p> : null}
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => window.location.reload()}>{t('common.crash.reload')}</Button>
          <Button variant="outline" onClick={handleDownload}>
            {t('progress.data.export')}
          </Button>
          <Button
            ref={resetButtonRef}
            variant="destructive"
            aria-haspopup="dialog"
            aria-expanded={confirmOpen}
            onClick={() => {
              setInlineConfirm(false)
              setConfirmOpen(true)
            }}
          >
            {t('progress.data.reset')}
          </Button>
        </div>
        <Dialog
          open={confirmOpen}
          onOpenChange={setConfirmOpen}
          onLoadError={() => {
            setConfirmOpen(false)
            setInlineConfirm(true)
          }}
        >
          <DialogContent
            closeLabel={t('common.close')}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              resetButtonRef.current?.focus({ preventScroll: true })
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('progress.reset.title')}</DialogTitle>
              <DialogDescription>{t('progress.reset.description')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline">{t('progress.reset.cancel')}</Button>
              </DialogClose>
              <Button variant="destructive" onClick={handleReset}>
                {t('progress.data.reset')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {inlineConfirm ? (
          <ResetInlineConfirm
            title={t('progress.reset.title')}
            description={t('progress.reset.description')}
            cancelLabel={t('progress.reset.cancel')}
            confirmLabel={t('progress.data.reset')}
            onCancel={cancelInline}
            onConfirm={handleReset}
          />
        ) : null}
      </div>
    </div>
  )
}

interface Props {
  children: ReactNode
}

interface State {
  failed: boolean
}

/**
 * Ловит ошибки рендера и показывает сообщение с кнопками вместо белого экрана.
 * Не зависит от контекстов приложения: язык и прогресс читает из хранилища напрямую.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Ошибка рендера могла случиться до layout-эффекта App: без этого статичная заставка
    // (z-index: 100) навсегда перекрыла бы ErrorFallback, а 12-секундный таймер после старта
    // бандла молчит — пользователь не увидел бы кнопки восстановления.
    removeBootSplash()
    // Идёт автоперезагрузка из-за сбоя ленивого чанка: это ожидание новой сборки,
    // а не ошибка приложения — не пишем её в консоль.
    if (isChunkReloading()) return
    console.error('Ошибка рендера приложения:', error, info)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return isChunkReloading() ? <ReloadingFallback /> : <ErrorFallback />
  }
}
