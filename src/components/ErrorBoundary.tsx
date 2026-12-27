import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import { translate } from '@/app/i18n'
import { downloadText, exportFileName } from '@/components/download'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { removeBootSplash } from '@/lib/boot-splash'
import { exportState, loadState, readRawState, resetStoredProgress } from '@/lib/store'
import type { Lang } from '@/lib/types'

/** Запасной экран при ошибке рендера: перезагрузка, скачивание прогресса и сброс с подтверждением. */
function ErrorFallback() {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [resetFailed, setResetFailed] = useState(false)
  const lang: Lang = loadState().lang
  const t = (key: string) => translate(lang, key)

  // Скачиваем сохранение как есть: даже нечитаемая строка может пригодиться.
  const handleDownload = () => downloadText(readRawState() ?? exportState(loadState()), exportFileName())

  function handleReset() {
    setConfirmOpen(false)
    // Сброс кладёт валидное состояние в бэкап, а сырьё нераспознанного сохраняет отдельно.
    if (resetStoredProgress()) window.location.reload()
    else setResetFailed(true)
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
          <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <DialogTrigger asChild>
              <Button variant="destructive">{t('progress.data.reset')}</Button>
            </DialogTrigger>
            <DialogContent closeLabel={t('common.close')}>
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
        </div>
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
    console.error('Ошибка рендера приложения:', error, info)
  }

  render(): ReactNode {
    return this.state.failed ? <ErrorFallback /> : this.props.children
  }
}
