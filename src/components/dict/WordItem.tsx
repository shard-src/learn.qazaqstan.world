import { BookOpen, Check, Clock, Sparkles, type LucideIcon } from 'lucide-react'
import { useI18n } from '@/app/i18n'
import { SpeakButton } from '@/components/SpeakButton'
import { Badge } from '@/components/ui/badge'
import type { WordStatus } from '@/lib/store'
import type { Lang, Word, WordState } from '@/lib/types'

/** Статус слова: значок, подпись и семантические цвета — не только цвет. */
const STATUS_META: Record<WordStatus, { icon: LucideIcon; key: string; className: string }> = {
  new: { icon: Sparkles, key: 'dict.status.new', className: 'bg-secondary text-secondary-foreground' },
  learning: { icon: BookOpen, key: 'dict.status.learning', className: 'bg-accent text-accent-foreground' },
  learned: { icon: Check, key: 'dict.status.learned', className: 'bg-success-soft text-success' },
  due: { icon: Clock, key: 'dict.status.due', className: 'bg-danger-soft text-destructive' },
}

/** Дата и время следующего повторения слова на языке интерфейса. */
function formatDue(due: number, lang: Lang): string {
  const date = new Date(due)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/** Строка словаря: слово, перевод, пример, озвучка, статус и история повторений. */
export function WordItem({
  word,
  status,
  wordState,
  lang,
}: {
  word: Word
  status: WordStatus
  wordState: WordState | undefined
  lang: Lang
}) {
  const { t, plural } = useI18n()
  const tr = word[lang]
  const meta = STATUS_META[status]
  const Icon = meta.icon
  const due = wordState && wordState.n > 0 ? formatDue(wordState.due, lang) : ''

  return (
    <li className="clay flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 items-start gap-1">
            <span className="kk text-heading break-words" lang="kk">{word.kk}</span>
            <SpeakButton text={word.kk} wordId={word.id} kind="w" />
          </div>
          <p className="text-muted-foreground">{tr.w}</p>
        </div>
        <Badge className={meta.className}>
          <Icon aria-hidden="true" />
          {t(meta.key)}
        </Badge>
      </div>

      <div className="flex flex-col gap-1 border-t pt-3">
        <div className="flex min-w-0 items-start gap-1">
          <span className="kk break-words" lang="kk">{word.ex}</span>
          <SpeakButton text={word.ex} wordId={word.id} kind="e" />
        </div>
        <p className="text-caption text-muted-foreground">{tr.ex}</p>
      </div>

      {wordState && wordState.n > 0 ? (
        <div className="num flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-muted-foreground">
          <span>{plural(wordState.n, 'dict.seen')}</span>
          {due ? <span>{t('dict.reviewAt', { when: due })}</span> : null}
        </div>
      ) : null}
    </li>
  )
}
