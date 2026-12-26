import { useI18n } from '@/app/i18n'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { Markdown } from '@/components/Markdown'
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
  const { data, loading, error } = useAsync(
    () => (grammarId ? dataClient.grammar(grammarId, lang) : Promise.resolve('')),
    [grammarId, lang],
  )
  const section = course.grammar.find((g) => g.id === grammarId)

  return (
    <Sheet open={!!grammarId} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" closeLabel={t('common.close')} className="w-full sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{section ? section.title[lang] : t('lesson.grammarTitle')}</SheetTitle>
          {section ? <SheetDescription className="kk">{section.kk}</SheetDescription> : null}
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1 px-4 pb-6">
          {loading ? <Skeleton className="h-40 w-full" /> : null}
          {error ? <p className="text-muted-foreground">{t('common.error')}</p> : null}
          {data ? <Markdown text={data} /> : null}
        </ScrollArea>
      </SheetContent>
    </Sheet>
  )
}