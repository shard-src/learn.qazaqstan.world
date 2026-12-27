import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Плитка с числом и подписью. */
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
  return (
    <div className={cn('clay flex h-full min-w-0 flex-col gap-1 px-2.5 py-3 sm:px-4', className)}>
      <span className="num flex min-w-0 items-center gap-2 whitespace-nowrap text-heading sm:text-title">
        {icon}
        {value}
      </span>
      <span className="text-caption text-muted-foreground">{label}</span>
    </div>
  )
}