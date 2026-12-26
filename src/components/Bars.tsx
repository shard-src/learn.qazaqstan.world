import { useEffect, useRef } from 'react'
import { settle, useLoop, type SpringState } from '@/lib/living-ui'
import { cn } from '@/lib/utils'

export interface BarItem {
  key: string
  label: string
  value: number
  max: number
}

interface BarsProps {
  items: BarItem[]
  className?: string
  /** Подпись для вспомогательных технологий. */
  label: string
}

/** Горизонтальные полосы: заполнение растёт через settle, без перелёта. */
export function Bars({ items, className, label }: BarsProps) {
  const fills = useRef<(HTMLElement | null)[]>([])
  const model = useRef<{ s: SpringState; delay: number }[]>([])
  const targets = useRef<number[]>([])

  if (model.current.length !== items.length) {
    model.current = items.map((_, i) => ({ s: { x: 0, v: 0 }, delay: i * 0.035 }))
  }
  targets.current = items.map((it) => (it.max > 0 ? Math.min(1, it.value / it.max) : 0))
  const signature = items.map((it) => `${it.key}:${it.value}/${it.max}`).join('|')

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
      if (el) el.style.transform = `scaleX(${m.s.x.toFixed(4)})`
      if (still) moving = true
    })
    return moving
  })

  useEffect(() => {
    model.current.forEach((m, i) => {
      m.delay = i * 0.035
    })
    kick()
  }, [signature, kick])

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <ul className="sr-only" aria-label={label}>
        {items.map((it) => (
          <li key={it.key}>
            {it.label}: {it.value} / {it.max}
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-2" aria-hidden="true">
        {items.map((it, i) => (
          <div key={it.key} className="grid grid-cols-[minmax(5rem,9rem)_1fr_auto] items-center gap-3">
            <span className="text-caption leading-snug text-muted-foreground">{it.label}</span>
            <div className="h-2.5 overflow-hidden rounded-full bg-muted">
              <i
                ref={(el) => {
                  fills.current[i] = el
                }}
                className="block h-full origin-left rounded-full bg-primary"
                style={{ transform: 'scaleX(0)' }}
              />
            </div>
            <span className="num whitespace-nowrap text-right text-caption font-medium">
              {it.value} / {it.max}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export interface DayPoint {
  key: string
  label: string
  value: number
  /** Полное описание дня для подсказки и вспомогательных технологий. */
  title: string
}

/** Столбцы активности по дням. */
export function DayChart({ days, label }: { days: DayPoint[]; label: string }) {
  const fills = useRef<(HTMLElement | null)[]>([])
  const model = useRef<{ s: SpringState; delay: number }[]>([])
  const targets = useRef<number[]>([])

  if (model.current.length !== days.length) {
    model.current = days.map((_, i) => ({ s: { x: 0, v: 0 }, delay: i * 0.03 }))
  }
  const top = Math.max(1, ...days.map((d) => d.value))
  targets.current = days.map((d) => d.value / top)
  const signature = days.map((d) => `${d.key}:${d.value}`).join('|')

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
    <div>
      <ul className="sr-only" aria-label={label}>
        {days.map((d) => (
          <li key={d.key}>{d.title}</li>
        ))}
      </ul>
      <div className="flex h-32 items-end gap-1.5" aria-hidden="true">
        {days.map((d, i) => (
          <div key={d.key} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1" title={d.title}>
            <div className="relative w-full flex-1 overflow-hidden rounded-sm bg-muted/60">
              <i
                ref={(el) => {
                  fills.current[i] = el
                }}
                className="absolute inset-0 origin-bottom rounded-sm bg-primary"
                style={{ transform: 'scaleY(0)' }}
              />
            </div>
            <span className="num text-[0.6875rem] text-muted-foreground">{d.label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}