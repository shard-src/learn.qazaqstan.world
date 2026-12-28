import { Check, ImageDown } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { Button } from '@/components/ui/button'
import { isShareCancel, pickCardDelivery, saveImageLabels, type ShareCardData } from '@/lib/share'
import { cn } from '@/lib/utils'
import { drawShareCard, ensureCardFont, isCardFontLoaded, readCardPalette, shareCardBlob } from './share-card'

/** Сколько держать подтверждение «Сохранено» перед возвратом подписи, мс. */
const SAVED_MS = 2500

type CardState = 'idle' | 'saved' | 'failed'

/** Скачивание файла через <a download>: событие скачивания получает исходный PNG. */
function downloadFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Кнопка «Сохранить картинку»: по клику рисует карточку 1080×1350 на Canvas и отдаёт файл.
 * Есть системное окно шаринга с файлом — открывает его; иначе скачивает PNG.
 * Отмена системного окна — не ошибка; недоступный Canvas или toBlob === null — сообщение.
 */
export function SaveImageButton({ card, className }: { card: ShareCardData; className?: string }) {
  const { lang, t } = useI18n()
  const [state, setState] = useState<CardState>('idle')
  const busyRef = useRef(false)
  const timerRef = useRef<number | undefined>(undefined)

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current)
    },
    [],
  )

  const markSaved = () => {
    setState('saved')
    window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setState('idle'), SAVED_MS)
  }

  const onClick = async () => {
    if (busyRef.current) return
    busyRef.current = true
    window.clearTimeout(timerRef.current)
    setState('idle')
    try {
      const canvas = document.createElement('canvas')
      const palette = readCardPalette()
      // Шрифт карточки обычно уже загружен страницей: тогда не ждём вовсе (путь до navigator.share
      // без лишних await). Если подмножеств ещё нет — ждём их ограниченное время, чтобы PNG
      // первого клика совпал с последующими; не дождались — рисуем запасным стеком.
      if (!isCardFontLoaded(palette, card)) await ensureCardFont(palette, card)
      // Рисуем по клику, а не при рендере итога: карточка не тормозит экран.
      const ctx = drawShareCard(canvas, card, palette)
      if (!ctx) {
        setState('failed')
        return
      }
      const blob = await shareCardBlob(canvas)
      if (!blob) {
        setState('failed')
        return
      }
      const fileName = card.fileName
      const nav = typeof navigator === 'undefined' ? undefined : navigator
      const file = new File([blob], fileName, { type: 'image/png' })
      if (pickCardDelivery(nav, file) === 'share' && nav && typeof nav.share === 'function') {
        try {
          await nav.share({ files: [file] })
          markSaved()
          return
        } catch (error) {
          // Пользователь закрыл системное окно — тишина; прочий отказ — запасное скачивание.
          if (isShareCancel(error)) return
        }
      }
      downloadFile(blob, fileName)
      markSaved()
    } catch {
      setState('failed')
    } finally {
      busyRef.current = false
    }
  }

  const labels = saveImageLabels(lang, state)

  return (
    <div className={cn('flex flex-col items-center gap-2', className)}>
      {/* Доступное имя собирается из содержимого кнопки: видимая подпись всегда входит в имя (WCAG 2.5.3). */}
      <Button
        type="button"
        variant="outline"
        className="min-w-11 border-input focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
        onClick={onClick}
      >
        {state === 'saved' ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <ImageDown className="size-4" aria-hidden="true" />
        )}
        {state === 'saved' ? (
          <span>{labels.short}</span>
        ) : (
          <>
            <span className="sm:hidden">
              {labels.short}
              {labels.hint ? <span className="sr-only">{labels.hint}</span> : null}
            </span>
            <span className="hidden sm:inline">{labels.long}</span>
          </>
        )}
      </Button>
      <span
        role="status"
        aria-live="polite"
        className={state === 'failed' ? 'max-w-md text-caption text-destructive' : 'sr-only'}
      >
        {state === 'saved' ? t('share.card.saved') : state === 'failed' ? t('share.card.failed') : ''}
      </span>
    </div>
  )
}
