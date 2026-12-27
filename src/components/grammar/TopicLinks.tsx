import { BookOpen, Library } from 'lucide-react'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import type { Category } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Ссылки на урок и словарь темы, которая опирается на раздел грамматики. */
export function TopicLinks({ categories, className }: { categories: readonly Category[]; className?: string }) {
  const { lang, t } = useI18n()
  return (
    <ul className={cn('flex flex-wrap gap-2', className)}>
      {categories.map((cat) => (
        <li key={cat.id} className="inline-flex flex-wrap items-center gap-2">
          <Link
            to={'/lesson/' + cat.id + '/1'}
            className="inline-flex min-h-touch items-center gap-2 rounded-md border bg-background px-3 py-1 text-caption font-medium hover:bg-accent hover:text-accent-foreground"
          >
            <BookOpen className="size-4 text-muted-foreground" aria-hidden="true" />
            {t('grammar.toLesson', { cat: cat.name[lang] })}
          </Link>
          <Link
            to={'/dict/' + cat.id}
            aria-label={t('grammar.dictLinkAria', { cat: cat.name[lang] })}
            title={t('grammar.dictLinkAria', { cat: cat.name[lang] })}
            className="inline-flex min-h-touch items-center gap-2 rounded-md border bg-background px-3 py-1 text-caption font-medium hover:bg-accent hover:text-accent-foreground"
          >
            <Library className="size-4 text-muted-foreground" aria-hidden="true" />
            {t('grammar.dictLink')}
          </Link>
        </li>
      ))}
    </ul>
  )
}
