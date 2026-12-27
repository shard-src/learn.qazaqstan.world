import { Component, type ErrorInfo, type ReactNode } from 'react'
import { translate } from '@/app/i18n'
import { downloadText, exportFileName } from '@/components/download'
import { Button } from '@/components/ui/button'
import { exportState, loadState, readRawState } from '@/lib/store'
import type { Lang } from '@/lib/types'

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
    console.error('Ошибка рендера приложения:', error, info)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const lang: Lang = loadState().lang
    const t = (key: string) => translate(lang, key)
    // Скачиваем сохранение как есть: даже нечитаемая строка может пригодиться.
    const handleDownload = () => downloadText(readRawState() ?? exportState(loadState()), exportFileName())
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="flex max-w-md flex-col items-center gap-4 text-center" role="alert">
          <span
            className="grid size-12 place-items-center rounded-xl bg-primary text-2xl font-semibold text-primary-foreground"
            aria-hidden="true"
          >
            Қ
          </span>
          <h1 className="text-title">{t('common.crash.title')}</h1>
          <p className="text-muted-foreground">{t('common.crash.hint')}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => window.location.reload()}>{t('common.crash.reload')}</Button>
            <Button variant="outline" onClick={handleDownload}>
              {t('progress.data.export')}
            </Button>
          </div>
        </div>
      </div>
    )
  }
}
