import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Плитка с числом и подписью.
 *
 * Значение переносится (`wrap-anywhere`), чтобы при корневом кегле 200 % длинное
 * число оставалось внутри плитки. В плитках с центрированным содержимым
 * (`items-center`) значение дополнительно получает симметричное отрицательное поле
 * `-mx-1`: перенос срабатывает на 8 px позже, поэтому в обычном масштабе строка
 * остаётся одной строкой, а текст — ровно по центру, как было с `whitespace-nowrap`.
 * В плитках с выравниванием по краю отрицательное поле не нужно: значения
 * помещаются в контентную ширину и в обычном масштабе, и при 200 %.
 */
export function StatTile({
  value,
  label,
  icon,
  className,
}: {
  value: ReactNode
  label: string
  icon?: ReactNode
  className?: string
}) {
  const centered = className?.split(/\s+/).includes('items-center') ?? false
  return (
    <div className={cn('clay flex h-full min-w-0 flex-col gap-1 px-2.5 py-3 sm:px-4', className)}>
      <span
        className={cn(
          'num flex min-w-0 items-center gap-2 wrap-anywhere text-heading sm:text-title',
          centered && '-mx-1',
        )}
      >
        {icon}
        {value}
      </span>
      <span className="text-caption text-muted-foreground">{label}</span>
    </div>
  )
}
