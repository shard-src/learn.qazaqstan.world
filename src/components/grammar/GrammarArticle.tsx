import { ArrowLeft, ArrowRight } from 'lucide-react'
import { dataClient, useAsync } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { Markdown } from '@/components/Markdown'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Category, GrammarRef } from '@/lib/types'
import { cn } from '@/lib/utils'
import { GrammarHead } from './GrammarHead'
import type { GrammarNeighbour } from './list'

interface GrammarArticleProps {
  section: GrammarRef
  /** Номер раздела по порядку курса. */
  number: number
  categories: readonly Category[]
  prev: GrammarNeighbour | null
  next: GrammarNeighbour | null
  onBack: () => void
}

/** Раздел грамматики: карточка раздела, текст и переходы к соседним разделам. */
export function GrammarArticle({ section, number, categories, prev, next, onBack }: GrammarArticleProps) {
  const { lang, t } = useI18n()
  const { data, loading, error, retry } = useAsync(
    (signal) => dataClient.grammar(section.id, lang, signal),
    [section.id, lang],
  )

  // Один сосед (первый или последний раздел) занимает всю строку, два — делят её по 48%.
  const single = !prev || !next

  return (
    <div className="flex flex-col gap-4">
      <Button variant="outline" size="sm" className="self-start" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('grammar.backToList')}
      </Button>

      {/* Карточка на всю ширину контейнера; текст, таблицы и заметки — на всю ширину карточки: max-w-none снимает .prose 72ch. */}
      <article className="clay flex w-full flex-col gap-6 p-5 sm:p-8">
        <GrammarHead section={section} number={number} categories={categories} heading />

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
          <Markdown text={data} className="max-w-none" />
        ) : null}
      </article>

      {prev || next ? (
        <nav
          aria-label={t('grammar.pagerLabel')}
          className="flex w-full flex-col gap-3 sm:flex-row sm:items-stretch sm:justify-between"
        >
          {prev ? (
            <Link
              to={'/grammar/' + prev.section.id}
              className={cn(
                'clay flex min-h-touch min-w-0 items-center gap-3 p-4 transition-colors hover:border-primary/40',
                single ? 'w-full' : 'sm:max-w-[48%]',
              )}
            >
              <ArrowLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-caption text-muted-foreground">{t('grammar.prevLabel')}</span>
                <span className="block font-medium">
                  {prev.number}. {prev.section.title[lang]}
                </span>
              </span>
            </Link>
          ) : null}
          {next ? (
            <Link
              to={'/grammar/' + next.section.id}
              className={cn(
                'clay flex min-h-touch min-w-0 items-center gap-3 p-4 transition-colors hover:border-primary/40',
                single ? 'w-full sm:text-right' : 'sm:ml-auto sm:max-w-[48%] sm:text-right',
              )}
            >
              <span className="min-w-0 sm:ml-auto">
                <span className="block text-caption text-muted-foreground">{t('grammar.nextLabel')}</span>
                <span className="block font-medium">
                  {next.number}. {next.section.title[lang]}
                </span>
              </span>
              <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  )
}
