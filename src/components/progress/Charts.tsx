import { useEffect, useRef } from 'react'
import { follow, settle, useLoop, type SpringState } from '@/lib/living-ui'
import { cn } from '@/lib/utils'

/** Доля числа от целого в процентах; для малых долей показывает «<1%». */
export function share(value: number, total: number): string {
  if (total <= 0 || value <= 0) return '0%'
  const pct = Math.round((value / total) * 100)
  return pct === 0 ? '<1%' : `${pct}%`
}

export interface DonutSlice {
  key: string
  label: string
  value: number
  /** Цвет: классы stroke-… и bg-… одного тона (сегмент и точка в легенде). */
  tone: string
}

interface DonutProps {
  slices: DonutSlice[]
  centerValue: string
  centerLabel: string
  className?: string
}

const SIZE = 164
const STROKE = 22
const GAP = 2.5

/** Кольцо с долями и легендой: сегменты растут от нуля через follow. */
export function Donut({ slices, centerValue, centerLabel, className }: DonutProps) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const radius = (SIZE - STROKE) / 2
  const circumference = 2 * Math.PI * radius
  const arcs = useRef<(SVGCircleElement | null)[]>([])
  const model = useRef({ p: 0 })
  const fractions = slices.map((slice) => (total > 0 ? slice.value / total : 0))
  const visible = fractions.filter((fraction) => fraction > 0).length
  const signature = slices.map((slice) => `${slice.key}:${slice.value}`).join('|')

  const draw = () => {
    let start = 0
    fractions.forEach((fraction, i) => {
      const el = arcs.current[i]
      const length = Math.max(0, fraction * circumference * model.current.p - (visible > 1 ? GAP : 0))
      if (el) {
        el.style.strokeDasharray = `${length.toFixed(2)} ${(circumference - length).toFixed(2)}`
        el.style.strokeDashoffset = (-start).toFixed(2)
      }
      start += fraction * circumference
    })
  }

  const { kick } = useLoop((dt, calm) => {
    const m = model.current
    if (m.p === 1) return false
    m.p = follow(m.p, 1, dt, 0.3, calm)
    draw()
    return m.p !== 1
  })

  useEffect(() => {
    model.current.p = 0
    draw()
    kick()
  }, [signature, kick])

  return (
    <div className={cn('flex flex-col items-center gap-5 sm:flex-row sm:gap-6', className)}>
      <div className="relative grid shrink-0 place-items-center" style={{ width: SIZE, height: SIZE }}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 -rotate-90" aria-hidden="true">
          {slices.map((slice, i) => (
            <circle
              key={slice.key}
              ref={(el) => {
                arcs.current[i] = el
              }}
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={radius}
              fill="none"
              strokeWidth={STROKE}
              className={slice.tone}
            />
          ))}
        </svg>
        <div className="relative flex flex-col items-center text-center">
          <span className="num text-title leading-none">{centerValue}</span>
          <span className="mt-1 max-w-24 text-caption leading-tight text-muted-foreground">{centerLabel}</span>
        </div>
      </div>
      <ul className="flex w-full min-w-0 flex-1 flex-col gap-2">
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-center gap-2.5 text-caption">
            <span className={cn('size-2.5 shrink-0 rounded-sm', slice.tone)} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{slice.label}</span>
            <span className="num shrink-0 font-medium">{slice.value}</span>
            <span className="num w-11 shrink-0 text-right text-muted-foreground">{share(slice.value, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export interface ColumnItem {
  key: string
  /** Число над единицей измерения; для нулевого интервала — слово. */
  n: string
  /** Единица измерения под числом; может быть пустой. */
  unit: string
  value: number
  /** Полное описание столбца для подсказки и вспомогательных технологий. */
  title: string
  /** Класс цвета столбца. */
  tone: string
}

interface ColumnsProps {
  items: ColumnItem[]
  label: string
  className?: string
}

/** Вертикальные столбцы с числом над каждым и подписью в две строки под ним. */
export function Columns({ items, label, className }: ColumnsProps) {
  const fills = useRef<(HTMLElement | null)[]>([])
  const model = useRef<{ s: SpringState; delay: number }[]>([])
  const targets = useRef<number[]>([])

  if (model.current.length !== items.length) {
    model.current = items.map((_, i) => ({ s: { x: 0, v: 0 }, delay: i * 0.05 }))
  }
  // Запас сверху: над самым высоким столбцом остаётся место для числа.
  const top = Math.max(1, ...items.map((it) => it.value)) * 1.2
  targets.current = items.map((it) => it.value / top)
  const signature = items.map((it) => `${it.key}:${it.value}`).join('|')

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
      m.delay = i * 0.05
    })
    kick()
  }, [signature, kick])

  return (
    <div className={className}>
      <ul className="sr-only" aria-label={label}>
        {items.map((it) => (
          <li key={it.key}>{it.title}</li>
        ))}
      </ul>
      <div className="flex h-40 items-end gap-1.5 border-b sm:gap-2" aria-hidden="true">
        {items.map((it, i) => (
          <div key={it.key} className="relative h-full min-w-0 flex-1" title={it.title}>
            <i
              ref={(el) => {
                fills.current[i] = el
              }}
              className={cn('absolute inset-0 origin-bottom rounded-t-sm', it.tone)}
              style={{ transform: 'scaleY(0)' }}
            />
            {it.value > 0 ? (
              <span
                className="num absolute inset-x-0 text-center text-[0.6875rem] leading-none text-muted-foreground"
                style={{ bottom: `calc(${((it.value / top) * 100).toFixed(2)}% + 3px)` }}
              >
                {it.value}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 sm:gap-2" aria-hidden="true">
        {items.map((it) => (
          <span key={it.key} className="min-w-0 flex-1 text-center leading-tight">
            <span className="num block text-caption font-medium">{it.n}</span>
            <span className="block text-[0.6875rem] text-muted-foreground">{it.unit}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

export interface AccuracyItem {
  key: string
  label: string
  /** Точность в процентах. */
  value: number
  /** Сколько ответов дано в теме. */
  hint: string
  title: string
  /** Класс цвета полосы. */
  tone: string
}

interface AccuracyListProps {
  items: AccuracyItem[]
  label: string
  className?: string
}

/** Точность по темам: название, процент с числом ответов и полоса от нуля до ста. */
export function AccuracyList({ items, label, className }: AccuracyListProps) {
  return (
    <ul className={cn('flex flex-col gap-2.5', className)} aria-label={label}>
      {items.map((item) => (
        <li key={item.key} title={item.title}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-caption">{item.label}</span>
            <span className="num shrink-0 text-caption">
              <span className="font-medium">{item.value}%</span>
              <span className="text-muted-foreground"> · {item.hint}</span>
            </span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <i
              className={cn('block h-full origin-left rounded-full', item.tone)}
              style={{ transform: `scaleX(${Math.min(1, Math.max(0, item.value / 100)).toFixed(4)})` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}

interface BulletProps {
  /** Лучший результат, 0–100. */
  best: number
  /** Последний результат, 0–100. */
  last: number
  /** Порог сдачи, 0–100. */
  threshold: number
  passed: boolean
  /** Подпись для вспомогательных технологий. */
  label: string
  className?: string
}

const clampPct = (n: number): number => Math.min(100, Math.max(0, n))

/** Шкала результата: полоса лучшего результата, засечка последнего и пунктир порога сдачи. */
export function Bullet({ best, last, threshold, passed, label, className }: BulletProps) {
  return (
    <div className={cn('relative h-2.5 w-full rounded-full bg-muted', className)} role="img" aria-label={label}>
      <i
        className={cn('absolute inset-y-0 left-0 rounded-full', passed ? 'bg-success' : 'bg-warning')}
        style={{ width: `${clampPct(best)}%` }}
        aria-hidden="true"
      />
      <span
        className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
        style={{ left: `${clampPct(last)}%` }}
        aria-hidden="true"
      />
      <span
        className="absolute -inset-y-1 w-0 border-l-2 border-dashed border-foreground/70"
        style={{ left: `${clampPct(threshold)}%` }}
        aria-hidden="true"
      />
    </div>
  )
}
