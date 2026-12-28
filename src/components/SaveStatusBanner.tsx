import { Download, RotateCcw, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { useStore } from '@/app/store'
import { backupFileName, downloadText, exportFileName } from '@/components/download'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  preloadDialog,
} from '@/components/ui/lazy-dialog'
import { exportState } from '@/lib/store'

/**
 * Постоянный баннер о проблемах с сохранением: нераспознанное сохранение
 * (STORE_KEY не перезаписан), провал резервной копии или ошибка записи.
 */
export function SaveStatusBanner() {
  const { t } = useI18n()
  const { state, unrecognized, backupText, rawSaved, saveFailed, backupFailed, startOver } = useStore()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const startOverRef = useRef<HTMLButtonElement>(null)

  if (!unrecognized && !saveFailed && !backupFailed) return null

  function handleStartOver() {
    startOver()
    setConfirmOpen(false)
  }

  function handleDownloadProgress() {
    downloadText(exportState(state), exportFileName(), 'application/json')
  }

  return (
    <div className="sticky top-0 z-40 border-b border-destructive/30 bg-danger-soft px-4 py-2.5 text-sm print-hide" role="alert">
      <div className="mx-auto flex max-w-6xl flex-col gap-2">
        {unrecognized ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex min-w-0 flex-1 items-start gap-2 font-medium">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <span>
                {t('progress.save.unrecognizedTitle')}
                <span className="block text-caption font-normal text-muted-foreground">
                  {rawSaved ? t('progress.save.unrecognizedSavedHint') : t('progress.save.unrecognizedNotSavedHint')}
                </span>
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              {backupText !== null ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadText(backupText, backupFileName(), 'application/json')}
                >
                  <Download className="size-4" aria-hidden="true" />
                  {t('progress.save.downloadBackup')}
                </Button>
              ) : null}
              <Button
                ref={startOverRef}
                size="sm"
                variant="destructive"
                aria-haspopup="dialog"
                aria-expanded={confirmOpen}
                onClick={() => setConfirmOpen(true)}
                onPointerEnter={preloadDialog}
                onFocus={preloadDialog}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                {t('progress.save.startOver')}
              </Button>
              <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <DialogContent
                  closeLabel={t('common.close')}
                  onCloseAutoFocus={(event) => {
                    event.preventDefault()
                    startOverRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <DialogHeader>
                    <DialogTitle>{t('progress.save.startOverTitle')}</DialogTitle>
                    <DialogDescription>{t('progress.save.startOverDescription')}</DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <DialogClose asChild>
                      <Button variant="outline">{t('progress.save.startOverCancel')}</Button>
                    </DialogClose>
                    <Button variant="destructive" onClick={handleStartOver}>
                      {t('progress.save.startOver')}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        ) : null}
        {backupFailed ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex min-w-0 flex-1 items-start gap-2 font-medium">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <span>
                {t('progress.save.backupFailedTitle')}
                <span className="block text-caption font-normal text-muted-foreground">
                  {t('progress.save.backupFailedHint')}
                </span>
              </span>
            </p>
            <Button size="sm" variant="outline" onClick={handleDownloadProgress}>
              <Download className="size-4" aria-hidden="true" />
              {t('progress.data.export')}
            </Button>
          </div>
        ) : null}
        {saveFailed ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="flex min-w-0 flex-1 items-start gap-2 font-medium">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <span>
                {t('progress.save.failedTitle')}
                <span className="block text-caption font-normal text-muted-foreground">
                  {t('progress.save.failedHint')}
                </span>
              </span>
            </p>
            <Button size="sm" variant="outline" onClick={handleDownloadProgress}>
              <Download className="size-4" aria-hidden="true" />
              {t('progress.data.export')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
