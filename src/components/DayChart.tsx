import { useEffect, useRef } from 'react'
import { useI18n } from '@/app/i18n'
import { settle, useLoop, type SpringState } from '@/lib/living-ui'
import { cn } from '@/lib/utils'

export interface DayPoint {
  key: string
  label: string
  value: number
  /** Полное описание дня для подсказки и вспомогательных технологий. */
  title: string
}

interface DayChartProps {
  days: DayPoint[]
  label: string
  /** Цель дня: на графике рисуется линия, а столбцы ниже цели приглушаются. */
  goal?: number
  /** Высокий график: для карточек, где столбцы — главное содержимое. */
  tall?: boolean
  className?: string
}

/** Столбцы по дням с числами над ними и линией цели. */
export function DayChart({ days, label, goal, tall = false, className }: DayChartProps) {
  const { t } = useI18n()
  const fills = useRef<(HTMLElement | null)[]>([])
  const model = useRef<{ s: SpringState; delay: number }[]>([])
  const targets = useRef<number[]>([])

  if (model.current.length !== days.length) {
    model.current = days.map((_, i) => ({ s: { x: 0, v: 0 }, delay: i * 0.03 }))
  }
  const goalValue = goal !== undefined && goal > 0 ? goal : 0
  // Запас сверху: над самым высоким столбцом остаётся место для числа.
  const top = Math.max(1, goalValue, ...days.map((d) => d.value)) * 1.18
  targets.current = days.map((d) => d.value / top)
  const signature = days.map((d) => `${d.key}:${d.value}`).join('|') + '|' + goalValue
  // Плотный 14-дневный график: на узком экране числа над столбцами не помещаются
  // в колонку, поэтому там показываем каждое второе значение (на sm и шире — все).
  const dense = days.length > 9

  const { kick } = useLoop((dt, calm) => {
    let moving = false
    model.current.forEach((m, i) => {
      const target = targets.current[i] ?? 0
      if (m.s.x === target) return
      if (m.delay > 0 && !calm) {
        m.delay -= dt
        moving = true
        return
      }
      const still = settle(m.s, target, dt, 0.5, calm)
      const el = fills.current[i]
      if (el) el.style.transform = `scaleY(${m.s.x.toFixed(4)})`
      if (still) moving = true
    })
    return moving
  })

  useEffect(() => {
    model.current.forEach((m, i) => {
      m.delay = i * 0.03
    })
    kick()
  }, [signature, kick])

  return (
    <div className={className}>
      <ul className="sr-only" aria-label={label}>
        {days.map((d) => (
          <li key={d.key}>
            {d.title}
            {goalValue > 0
              ? ` — ${d.value >= goalValue ? t('progress.activity.goalMet') : t('progress.activity.goalMissed')}`
              : ''}
          </li>
        ))}
      </ul>
      <div className={cn('relative border-b', tall ? 'h-48' : 'h-32')} aria-hidden="true">
        {goalValue > 0 ? (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-primary/70"
            style={{ bottom: `${((goalValue / top) * 100).toFixed(2)}%` }}
          />
        ) : null}
        <div className="flex h-full items-end gap-0.5 sm:gap-1.5">
          {days.map((d, i) => {
            const met = goalValue > 0 && d.value >= goalValue
            return (
              <div key={d.key} className="relative h-full min-w-0 flex-1" title={d.title}>
                <i
                  ref={(el) => {
                    fills.current[i] = el
                  }}
                  className={cn('absolute inset-0 origin-bottom rounded-t-sm', met || goalValue === 0 ? 'bg-primary' : 'bg-primary/35')}
                  style={{ transform: 'scaleY(0)' }}
                />
                {d.value > 0 ? (
                  // Число стоит над столбцом; фон карточки закрывает линию цели, если она проходит рядом.
                  <span
                    className={cn(
                      'num absolute inset-x-0 bg-card text-center text-micro text-muted-foreground',
                      dense && i % 2 === 1 && 'hidden sm:block',
                    )}
                    style={{ bottom: `calc(${((d.value / top) * 100).toFixed(2)}% + 2px)` }}
                  >
                    {d.value}
                  </span>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
      <div className="mt-1 flex gap-0.5 sm:gap-1.5" aria-hidden="true">
        {days.map((d) => (
          <span key={d.key} className="num min-w-0 flex-1 text-center text-micro text-muted-foreground">
            {d.label}
          </span>
        ))}
      </div>
    </div>
  )
}
