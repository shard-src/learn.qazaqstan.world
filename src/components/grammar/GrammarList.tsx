import { RotateCcw } from 'lucide-react'
import { useI18n } from '@/app/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LEVEL_IDS } from '@/lib/levels'
import type { Category, GrammarRef, LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'
import { GrammarHead } from './GrammarHead'
import { categoriesForGrammar } from './list'

const FILTERS: readonly ('all' | LevelId)[] = ['all', ...LEVEL_IDS]

interface GrammarListProps {
  /** Отфильтрованные разделы в порядке курса. */
  sections: readonly GrammarRef[]
  /** Все разделы курса — для сквозной нумерации. */
  all: readonly GrammarRef[]
  categories: readonly Category[]
  query: string
  onQueryChange: (value: string) => void
  level: LevelId | 'all'
  onLevelChange: (level: LevelId | 'all') => void
  onReset: () => void
}

/** Список разделов грамматики: фильтр по названию и уровню, карточки разделов в сетке. */
export function GrammarList({
  sections,
  all,
  categories,
  query,
  onQueryChange,
  level,
  onLevelChange,
  onReset,
}: GrammarListProps) {
  const { t, plural } = useI18n()
  const filtered = query !== '' || level !== 'all'
  return (
    <div className="flex flex-col gap-6">
      <section aria-label={t('grammar.filters')} className="clay flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Label htmlFor="grammar-filter">{t('grammar.filterLabel')}</Label>
            <Input
              id="grammar-filter"
              type="search"
              className="h-10"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t('grammar.filterPlaceholder')}
              autoComplete="off"
            />
          </div>
          <div role="group" aria-label={t('grammar.level')} className="flex flex-wrap gap-1.5">
            {FILTERS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={level === id}
                onClick={() => onLevelChange(id)}
                className={cn(
                  'inline-flex min-h-8 min-w-touch items-center justify-center rounded-full border px-2.5 py-1 text-caption font-medium',
                  level === id ? 'border-primary bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {id === 'all' ? t('common.all') : id.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p aria-live="polite" className="num text-caption text-muted-foreground">
            {plural(sections.length, 'grammar.found')}
          </p>
          <Button variant="ghost" size="sm" onClick={onReset} disabled={!filtered}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('grammar.resetFilter')}
          </Button>
        </div>
      </section>

      {sections.length === 0 ? (
        <div className="clay flex flex-col items-start gap-4 p-6">
          <div>
            <h2 className="text-heading">{t('grammar.empty')}</h2>
            <p className="mt-1 text-muted-foreground">{t('grammar.emptyHint')}</p>
          </div>
          <Button onClick={onReset}>
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('grammar.resetFilter')}
          </Button>
        </div>
      ) : (
        <nav aria-label={t('grammar.listLabel')}>
          <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {sections.map((section) => (
              <li
                key={section.id}
                id={'grammar-' + section.id}
                className="clay relative flex flex-col gap-3 p-4 transition-colors hover:border-primary/40"
              >
                <GrammarHead
                  section={section}
                  number={all.findIndex((g) => g.id === section.id) + 1}
                  categories={categoriesForGrammar(categories, section.id)}
                  to={'/grammar/' + section.id}
                />
              </li>
            ))}
          </ol>
        </nav>
      )}
    </div>
  )
}
