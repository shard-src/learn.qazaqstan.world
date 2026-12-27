import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import type { LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { ScoreBand } from './model'

export interface LessonCellItem {
  key: string
  /** Номер урока в теме, начиная с нуля. */
  index: number
  band: ScoreBand
  /** Лучший результат в процентах; null — урока ещё не было. */
  best: number | null
  to: string
  title: string
}

export interface LessonRow {
  catId: string
  /** Номер темы в курсе, начиная с нуля. */
  index: number
  name: string
  level: LevelId
  cells: LessonCellItem[]
}

const BAND_TONE: Record<ScoreBand, string> = {
  excellent: 'bg-success text-primary-foreground',
  good: 'bg-success/40 text-foreground',
  fair: 'bg-warning/50 text-foreground',
  poor: 'bg-destructive/70 text-primary-foreground',
  none: 'border border-dashed border-input text-muted-foreground hover:bg-accent/60',
}
/** Урок открывали, но не завершили: результат есть, зачёт нет. */
const TRIED_TONE = 'border border-dashed border-warning bg-warning-soft text-foreground'

function Row({ row }: { row: LessonRow }) {
  return (
    <li className="flex flex-col gap-1 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-3">
      <span className="min-w-0 break-words text-caption" title={row.name}>
        <span className="num text-muted-foreground">{row.index + 1}.</span> {row.name}
      </span>
      <div
        className="grid gap-2 sm:gap-3"
        style={{ gridTemplateColumns: `repeat(${row.cells.length}, minmax(2.75rem, 1fr))` }}
      >
        {row.cells.map((cell) => (
          <Link
            key={cell.key}
            to={cell.to}
            title={cell.title}
            aria-label={cell.title}
            className={cn(
              'num flex min-h-touch items-center justify-center rounded-md text-caption transition-opacity hover:opacity-80',
              cell.band === 'none' ? (cell.best === null ? BAND_TONE.none : TRIED_TONE) : BAND_TONE[cell.band],
            )}
          >
            {cell.best === null ? cell.index + 1 : `${cell.best}%`}
          </Link>
        ))}
      </div>
    </li>
  )
}

/**
 * Карта уроков: строка на тему, клетка на урок. Темы сгруппированы по уровням;
 * на широком экране группы раскладываются в две колонки.
 */
export function LessonMatrix({ rows, label, className }: { rows: LessonRow[]; label: string; className?: string }) {
  const { t } = useI18n()
  const groups: { level: LevelId; rows: LessonRow[] }[] = []
  for (const row of rows) {
    const last = groups[groups.length - 1]
    if (last && last.level === row.level) last.rows.push(row)
    else groups.push({ level: row.level, rows: [row] })
  }

  return (
    <div className={className}>
      <div className="columns-1 gap-8 xl:columns-2">
        {groups.map((group) => (
          <section key={group.level} className="mb-4 break-inside-avoid last:mb-0">
            <h4 className="text-caption font-semibold text-muted-foreground">
              <span className="num">{group.level.toUpperCase()}</span> · {t('level.name.' + group.level)}
            </h4>
            <ul className="mt-1.5 space-y-1" aria-label={`${label}: ${group.level.toUpperCase()}`}>
              {group.rows.map((row) => (
                <Row key={row.catId} row={row} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 text-caption text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <i className="size-3 rounded-sm bg-success" />
          {t('progress.lessons.bandExcellent')}
        </li>
        <li className="flex items-center gap-1.5">
          <i className="size-3 rounded-sm bg-success/40" />
          {t('progress.lessons.bandGood')}
        </li>
        <li className="flex items-center gap-1.5">
          <i className="size-3 rounded-sm bg-warning/50" />
          {t('progress.lessons.bandFair')}
        </li>
        <li className="flex items-center gap-1.5">
          <i className="size-3 rounded-sm bg-destructive/70" />
          {t('progress.lessons.bandPoor')}
        </li>
        <li className="flex items-center gap-1.5">
          <i className="size-3 rounded-sm border border-dashed" />
          {t('progress.lessons.bandNone')}
        </li>
      </ul>
    </div>
  )
}
