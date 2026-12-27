import { Fragment, useMemo } from 'react'
import { useI18n } from '@/app/i18n'
import type { Lang } from '@/lib/types'
import { cn } from '@/lib/utils'
import type { CalendarWeek } from './model'

/** Окраска дня: от пустого до двойной цели. */
const LEVEL_TONE: readonly string[] = ['bg-muted', 'bg-primary/25', 'bg-primary/45', 'bg-primary/70', 'bg-primary']
const ROWS: readonly number[] = [0, 1, 2, 3, 4, 5, 6]

/** Короткое название дня недели для строки календаря. */
function weekday(lang: Lang, row: number): string {
  // 1 января 2024 года — понедельник: от него отсчитываем день недели строки.
  const date = new Date(2024, 0, 1 + row, 12)
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-US', { weekday: 'short' }).format(date)
}

interface HeatmapProps {
  weeks: CalendarWeek[]
  /** Подпись для вспомогательных технологий. */
  label: string
  className?: string
}

/** Календарь активности: недели в столбцах, дни недели в строках, подпись месяца над столбцом. */
export function Heatmap({ weeks, label, className }: HeatmapProps) {
  const { lang, t } = useI18n()
  // Подписываем только понедельник, среду и пятницу: остальные строки читаются по положению.
  const weekdays = useMemo(() => ROWS.map((row) => (row % 2 === 0 ? weekday(lang, row) : '')), [lang])

  return (
    <div className={cn('min-w-0', className)}>
      <ul className="sr-only" aria-label={label}>
        {weeks.flatMap((week) => week.days).filter((day) => !day.future).map((day) => (
          <li key={day.key}>{day.title}</li>
        ))}
      </ul>
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: `auto repeat(${weeks.length}, minmax(0, 1fr))` }}
        aria-hidden="true"
      >
        <span />
        {weeks.map((week) => (
          <span key={week.key} className="h-3.5 whitespace-nowrap text-[0.6875rem] leading-none text-muted-foreground">
            {week.month}
          </span>
        ))}
        {ROWS.map((row) => (
          <Fragment key={row}>
            <span className="flex items-center pr-1 text-[0.6875rem] leading-none text-muted-foreground">
              {weekdays[row]}
            </span>
            {weeks.map((week, wi) => {
              const day = week.days[row]
              return (
                <span
                  key={day.key}
                  title={day.future ? undefined : day.title}
                  className={cn('aspect-square rounded-[3px]', !day.future && cn('rise', LEVEL_TONE[day.level]))}
                  style={day.future ? undefined : { animationDelay: `${(wi * 7 + row) * 5}ms` }}
                />
              )
            })}
          </Fragment>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-caption text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span>{t('progress.activity.legendLess')}</span>
          {LEVEL_TONE.map((tone) => (
            <i key={tone} className={cn('size-3 rounded-[3px]', tone)} />
          ))}
          <span>{t('progress.activity.legendMore')}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <i className="size-3 rounded-[3px] bg-primary/70" />
          <span>{t('progress.activity.legendGoal')}</span>
        </span>
      </div>
    </div>
  )
}
