import { useRef } from 'react'
import { useI18n } from '@/app/i18n'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { Markdown } from '@/components/Markdown'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'

interface GrammarSheetProps {
  /** id раздела или null, если панель закрыта. */
  grammarId: string | null
  onClose: () => void
}

/** Раздел грамматики сбоку: открывается из объяснения ошибки, не прерывая занятие. */
export function GrammarSheet({ grammarId, onClose }: GrammarSheetProps) {
  const { lang, t } = useI18n()
  const course = useCourse()
  const { data, loading, error, retry } = useAsync(
    (signal) => (grammarId ? dataClient.grammar(grammarId, lang, signal) : Promise.resolve('')),
    [grammarId, lang],
  )
  const section = course.grammar.find((g) => g.id === grammarId)
  // Шторку открывают кнопки из разных мест (шапка, объяснение ошибки): возвращаем фокус на нажавшую.
  // Запоминаем её при каждом открытии: пока идёт анимация закрытия, шторка не размонтируется, и
  // повторное открытие с другой кнопки должно вернуть фокус на неё, а не на прежнюю.
  const isOpen = !!grammarId
  const wasOpenRef = useRef(false)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  if (isOpen && !wasOpenRef.current && typeof document !== 'undefined') {
    const active = document.activeElement
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null
  }
  wasOpenRef.current = isOpen
  // Имя прокручиваемой области шторки: раздел грамматики на языке страницы.
  const scrollLabel = section?.title[lang]?.trim() || t('lesson.grammarTitle')

  return (
    <Sheet open={!!grammarId} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        closeLabel={t('common.close')}
        className="w-full sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          const target = returnFocusRef.current
          if (target && target.isConnected) {
            event.preventDefault()
            target.focus({ preventScroll: true })
          }
        }}
      >
        <SheetHeader>
          <SheetTitle>{section ? section.title[lang] : t('lesson.grammarTitle')}</SheetTitle>
          {section ? <SheetDescription className="kk" lang="kk">{section.kk}</SheetDescription> : null}
        </SheetHeader>
        {/* Viewport Radix ScrollArea не фокусируется штатно (ui/* — зона владельца), поэтому
            внутри прокручиваемой области — фокусируемая обёртка: Tab попадает в неё, а стрелки
            и PageDown прокручивают ближайший прокручиваемый предок. Отступы Root уменьшены на
            4 px и компенсированы отступами обёртки: контент и зазор для кольца фокуса на месте. */}
        <ScrollArea className="min-h-0 flex-1 px-3 pb-5">
          <div
            role="region"
            tabIndex={0}
            aria-label={scrollLabel}
            className="mx-1 my-1 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {loading ? (
              <div role="status">
                <span className="sr-only">{t('common.loading')}</span>
                <Skeleton className="h-40 w-full" aria-hidden="true" />
              </div>
            ) : error ? (
              <div className="flex flex-col items-start gap-3">
                <p className="text-muted-foreground">{t('common.error')}</p>
                <Button onClick={retry}>{t('common.retry')}</Button>
              </div>
            ) : data ? (
              <Markdown text={data} />
            ) : null}
          </div>
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}