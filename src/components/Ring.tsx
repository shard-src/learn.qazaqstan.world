import { useEffect, useRef } from 'react'
import { follow, useLoop } from '@/lib/living-ui'
import { cn } from '@/lib/utils'

interface RingProps {
  value: number
  max: number
  size?: number
  stroke?: number
  /** Подпись для вспомогательных технологий. */
  label: string
  className?: string
  /** Класс числа в центре. */
  valueClassName?: string
  /** Показывать число в центре. */
  showValue?: boolean
  /** Сжиматься по ширине родителя (для узких сеток), сохраняя пропорции. */
  fit?: boolean
}

/**
 * Кольцо прогресса. Число и дуга идут к цели через follow и засыпают,
 * когда достигают её; при уменьшении движения — сразу показывают цель.
 */
export function Ring({
  value,
  max,
  size = 148,
  stroke = 14,
  label,
  className,
  valueClassName,
  showValue = true,
  fit = false,
}: RingProps) {
  const arcRef = useRef<SVGCircleElement>(null)
  const numRef = useRef<HTMLSpanElement>(null)
  const model = useRef({ v: 0, target: 0 })
  const safeMax = Math.max(1, max)
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(safeMax, value))

  const draw = () => {
    const m = model.current
    if (arcRef.current) arcRef.current.style.strokeDashoffset = (circumference * (1 - m.v)).toFixed(2)
    if (numRef.current) numRef.current.textContent = String(Math.round(m.v * safeMax))
  }

  const { kick } = useLoop((dt, calm) => {
    const m = model.current
    if (m.v === m.target) return false
    m.v = follow(m.v, m.target, dt, 0.25, calm)
    draw()
    return m.v !== m.target
  })

  useEffect(() => {
    model.current.target = clamped / safeMax
    // Рисуем сразу: при нулевом значении цикл не запустится, а число в центре должно быть видно.
    draw()
    kick()
  }, [clamped, safeMax, kick])

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      aria-label={label}
      className={cn('relative grid shrink-0 place-items-center', className)}
      style={fit ? { width: `min(100%, ${size}px)`, aspectRatio: '1 / 1' } : { width: size, height: size }}
    >
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className="stroke-muted"
        />
        <circle
          ref={arcRef}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference.toFixed(2)}
          strokeDashoffset={circumference.toFixed(2)}
          className="stroke-primary"
        />
      </svg>
      {showValue && <span ref={numRef} className={cn('num relative', valueClassName)} aria-hidden="true" />}
    </div>
  )
}