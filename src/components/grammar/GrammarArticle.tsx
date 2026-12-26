import { ArrowLeft } from 'lucide-react'
import { dataClient, useAsync } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Markdown } from '@/components/Markdown'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Category, GrammarRef } from '@/lib/types'
import { TopicLinks } from './TopicLinks'

interface GrammarArticleProps {
  section: GrammarRef
  categories: readonly Category[]
  onBack: () => void
}

/** Текст раздела грамматики: шапка со связями на темы и Markdown из dataClient. */
export function GrammarArticle({ section, categories, onBack }: GrammarArticleProps) {
  const { lang, t } = useI18n()
  const { data, loading, error, retry } = useAsync(
    () => dataClient.grammar(section.id, lang),
    [section.id, lang],
  )

  return (
    <article className="clay flex flex-col gap-6 p-5 sm:p-8">
      <Button variant="outline" size="sm" className="self-start md:hidden" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('grammar.backToList')}
      </Button>

      <header className="flex flex-col gap-2">
        <h2 className="text-title">{section.title[lang]}</h2>
        <p className="kk text-muted-foreground">{section.kk}</p>
        {categories.length > 0 ? (
          <div className="mt-2 flex flex-col gap-2">
            <h3 className="text-caption font-medium text-muted-foreground">{t('grammar.topics')}</h3>
            <TopicLinks categories={categories} />
          </div>
        ) : (
          <p className="mt-2 text-caption text-muted-foreground">{t('grammar.noTopics')}</p>
        )}
      </header>

      {loading ? (
        <div role="status" className="flex flex-col gap-3">
          <span className="sr-only">{t('common.loading')}</span>
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-3">
          <p className="font-medium">{t('common.error')}</p>
          <p className="text-muted-foreground">{t('common.errorHint')}</p>
          <Button onClick={retry}>{t('common.retry')}</Button>
        </div>
      ) : data ? (
        <Markdown text={data} />
      ) : null}
    </article>
  )
}
