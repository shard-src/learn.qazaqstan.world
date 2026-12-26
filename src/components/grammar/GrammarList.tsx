import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LEVEL_IDS } from '@/lib/levels'
import type { Category, GrammarRef, LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'
import { categoriesForGrammar } from './list'
import { TopicLinks } from './TopicLinks'

const FILTERS: readonly ('all' | LevelId)[] = ['all', ...LEVEL_IDS]

interface GrammarListProps {
  /** Отфильтрованные разделы в порядке курса. */
  sections: readonly GrammarRef[]
  /** Все разделы курса — для сквозной нумерации. */
  all: readonly GrammarRef[]
  categories: readonly Category[]
  selectedId: string | null
  query: string
  onQueryChange: (value: string) => void
  level: LevelId | 'all'
  onLevelChange: (level: LevelId | 'all') => void
  onReset: () => void
}

/** Левая колонка грамматики: быстрый фильтр, уровни и список разделов со связями на темы. */
export function GrammarList({
  sections,
  all,
  categories,
  selectedId,
  query,
  onQueryChange,
  level,
  onLevelChange,
  onReset,
}: GrammarListProps) {
  const { lang, t } = useI18n()
  return (
    <div className="clay flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="grammar-filter">{t('grammar.filterLabel')}</Label>
        <Input
          id="grammar-filter"
          type="search"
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
              'min-h-8 rounded-full border px-2.5 py-1 text-caption font-medium',
              level === id ? 'border-primary bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {id === 'all' ? t('common.all') : id.toUpperCase()}
          </button>
        ))}
      </div>

      {sections.length === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-md border border-dashed p-4">
          <p className="text-muted-foreground">{t('grammar.empty')}</p>
          <Button variant="outline" size="sm" onClick={onReset}>
            {t('grammar.resetFilter')}
          </Button>
        </div>
      ) : (
        <nav aria-label={t('grammar.listLabel')}>
          <ol className="flex flex-col gap-2">
            {sections.map((section) => {
              const active = section.id === selectedId
              const number = all.findIndex((g) => g.id === section.id) + 1
              const cats = categoriesForGrammar(categories, section.id)
              return (
                <li
                  key={section.id}
                  className={cn('rounded-md border', active ? 'border-primary bg-accent' : 'border-transparent')}
                >
                  <div className="flex flex-col gap-2 p-3">
                    <Link
                      to={'/grammar/' + section.id}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-start gap-3 rounded-md',
                        active ? 'text-accent-foreground' : 'hover:bg-accent/60',
                      )}
                    >
                      <span
                        className={cn(
                          'num mt-1 grid size-6 shrink-0 place-items-center rounded-sm border text-caption',
                          active ? 'border-primary text-primary' : 'text-muted-foreground',
                        )}
                        aria-hidden="true"
                      >
                        {number}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{section.title[lang]}</span>
                        <span
                          className={cn(
                            'kk mt-1 block text-caption',
                            active ? 'text-accent-foreground/80' : 'text-muted-foreground',
                          )}
                        >
                          {section.kk}
                        </span>
                      </span>
                      <Badge variant="secondary" className="mt-0.5">
                        {section.level.toUpperCase()}
                      </Badge>
                    </Link>
                    {cats.length > 0 ? (
                      <TopicLinks categories={cats} className="pl-9" />
                    ) : (
                      <p className="pl-9 text-caption text-muted-foreground">{t('grammar.noTopics')}</p>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </nav>
      )}
    </div>
  )
}
