import { Check, Share2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { isShareCancel, pickShareMethod, type ShareNavigatorLike, type ShareText } from '@/lib/share'
import { cn } from '@/lib/utils'

/** Сколько держать подтверждение «Скопировано» перед возвратом подписи, мс. */
const COPIED_MS = 2500

/**
 * Кнопка «Поделиться»: системное окно шаринга, затем буфер обмена,
 * затем поле с выделенным текстом и execCommand('copy').
 */
export function ShareButton({ share, className }: { share: ShareText; className?: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const [failed, setFailed] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<number | undefined>(undefined)
  const inputId = useId()

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current)
    },
    [],
  )

  const confirmCopied = () => {
    setCopied(true)
    setFailed(false)
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setCopied(false), COPIED_MS)
  }

  // Ручное копирование: выделяем текст в поле и пробуем скопировать его через execCommand.
  // Повторный клик по кнопке при открытом ручном режиме запускает ту же попытку заново.
  const copyManual = () => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.select()
    input.setSelectionRange(0, input.value.length)
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    if (ok) {
      confirmCopied()
    } else {
      setCopied(false)
      setFailed(true)
      window.clearTimeout(timerRef.current)
    }
  }

  // Первый вход в ручной режим: поле отрисовано — выделяем текст и пробуем скопировать его.
  useEffect(() => {
    if (!manual) return
    copyManual()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manual])

  const copyToClipboard = async (nav: ShareNavigatorLike): Promise<boolean> => {
    const clipboard = nav.clipboard
    const write = clipboard?.writeText
    if (!clipboard || typeof write !== 'function') return false
    try {
      await write.call(clipboard, share.fullText)
      return true
    } catch {
      return false
    }
  }

  const onClick = async () => {
    if (typeof navigator === 'undefined') return
    const nav: ShareNavigatorLike = navigator
    setFailed(false)
    const method = pickShareMethod(nav, { title: share.title, text: share.text, url: share.url })
    if (method === 'share' && typeof nav.share === 'function') {
      try {
        await nav.share({ title: share.title, text: share.text, url: share.url })
        return
      } catch (error) {
        // Пользователь закрыл системное окно — это не ошибка и не повод идти в буфер.
        if (isShareCancel(error)) return
      }
    }
    if (method !== 'manual' && (await copyToClipboard(nav))) {
      confirmCopied()
      return
    }
    // Буфер недоступен или отказал: показываем поле, выделяем текст и копируем через execCommand.
    // Если ручной режим уже открыт, повторяем выделение и копирование по новой попытке.
    if (manual) {
      copyManual()
      return
    }
    setManual(true)
  }

  return (
    <div className={cn('flex flex-col items-center gap-2', className)}>
      <Button
        type="button"
        variant="outline"
        className="min-w-11 border-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
        onClick={onClick}
      >
        {copied ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Share2 className="size-4" aria-hidden="true" />
        )}
        {copied ? t('share.copied') : t('share.button')}
      </Button>
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? t('share.copied') : ''}
      </span>
      {manual ? (
        <div className="flex w-full max-w-md flex-col items-center gap-1">
          <label htmlFor={inputId} className="self-start text-caption text-muted-foreground">
            {t('share.manualLabel')}
          </label>
          <Input
            ref={inputRef}
            id={inputId}
            readOnly
            value={share.fullText}
            className="min-h-11 text-body"
            onFocus={(e) => e.currentTarget.select()}
          />
          {failed ? <p className="text-caption text-muted-foreground">{t('share.copyFailed')}</p> : null}
        </div>
      ) : null}
    </div>
  )
}
