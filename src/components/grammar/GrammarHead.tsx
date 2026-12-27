import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { Badge } from '@/components/ui/badge'
import type { Category, GrammarRef } from '@/lib/types'
import { cn } from '@/lib/utils'
import { TopicLinks } from './TopicLinks'

interface GrammarHeadProps {
  section: GrammarRef
  /** Номер раздела по порядку курса. */
  number: number
  /** Темы курса, которые опираются на раздел. */
  categories: readonly Category[]
  /** Адрес раздела: в списке шапка ведёт в статью, в статье остаётся обычным заголовком. */
  to?: string
  /** В статье название раздела — заголовок, в списке — подпись внутри ссылки. */
  heading?: boolean
}

/**
 * Шапка раздела грамматики: номер, название, казахский заголовок, уровень и связи с темами.
 * Один формат для карточки в списке и для карточки открытого раздела.
 */
export function GrammarHead({ section, number, categories, to, heading = false }: GrammarHeadProps) {
  const { lang, t } = useI18n()
  const Title = heading ? 'h2' : 'span'
  const body = (
    <>
      <span
        className="num mt-1 grid size-6 shrink-0 place-items-center rounded-sm border text-caption text-muted-foreground"
        aria-hidden="true"
      >
        {number}
      </span>
      <span className="min-w-0 flex-1">
        <Title className={cn('block', heading ? 'text-title' : 'font-medium')}>{section.title[lang]}</Title>
        <span className="kk mt-1 block text-caption text-muted-foreground" lang="kk">{section.kk}</span>
      </span>
      <Badge variant="secondary" className="mt-0.5">
        {section.level.toUpperCase()}
      </Badge>
    </>
  )

  return (
    <div className="flex flex-col gap-3">
      {to ? (
        // Ссылка растянута на всю карточку: в раздел можно попасть кликом в любое её место.
        <Link
          to={to}
          className="flex min-h-touch items-start gap-3 rounded-md after:absolute after:inset-0 after:content-['']"
        >
          {body}
        </Link>
      ) : (
        <div className="flex items-start gap-3">{body}</div>
      )}
      {categories.length > 0 ? (
        <TopicLinks categories={categories} className="relative z-10 pl-9" />
      ) : (
        <p className="pl-9 text-caption text-muted-foreground">{t('grammar.noTopics')}</p>
      )}
    </div>
  )
}
