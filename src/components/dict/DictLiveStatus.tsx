import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { ANNOUNCE_DELAY, createDebouncer, type Debouncer } from '@/components/dict/announce'

/** Текст для live-области: меняется только после паузы тишины, чтобы серия изменений слилась в одно объявление. */
function useDebouncedText(text: string, delay: number = ANNOUNCE_DELAY): string {
  const [announced, setAnnounced] = useState(text)
  const announcedRef = useRef(text)
  const debouncerRef = useRef<Debouncer | null>(null)
  if (!debouncerRef.current) {
    debouncerRef.current = createDebouncer((next) => {
      announcedRef.current = next
      setAnnounced(next)
    }, delay)
  }
  useEffect(() => {
    if (text === announcedRef.current) {
      debouncerRef.current?.cancel()
      return
    }
    debouncerRef.current?.schedule(text)
  }, [text])
  useEffect(() => () => debouncerRef.current?.cancel(), [])
  return announced
}

/**
 * Скрытая live-область счётчика словаря. Видимый счётчик обновляется мгновенно и не объявляется;
 * сюда итог приходит после паузы тишины: одна автоподгрузка или одно изменение фильтра — одно объявление.
 */
export function DictLiveStatus({ shown, total }: { shown: number; total: number }) {
  const { t } = useI18n()
  const text = total === 0 ? t('dict.empty') : t('dict.shown', { shown, total })
  const announced = useDebouncedText(text)
  return (
    <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {announced}
    </p>
  )
}
