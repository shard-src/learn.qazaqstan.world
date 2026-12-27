import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from '@/app/router'
import { NamedIcon } from '@/components/Icon'
import type { LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'

export interface TopicTile {
  catId: string
  /** Номер темы в курсе, начиная с нуля. */
  index: number
  icon: string
  level: LevelId
  name: string
  known: number
  total: number
  to: string
  title: string
}

/**
 * Плитки тем: заливка снизу показывает долю выученных слов.
 * После первого рендера заливка вырастает от нуля.
 */
export function TopicTiles({
  items,
  label,
  className,
}: {
  items: TopicTile[]
  /** Подпись списка для вспомогательных технологий. */
  label: string
  className?: string
}) {
  const [shown, setShown] = useState(false)
  useEffect(() => setShown(true), [])

  return (
    <ul
      className={cn('grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6', className)}
      aria-label={label}
    >
      {items.map((item) => {
        const ratio = item.total > 0 ? Math.min(1, item.known / item.total) : 0
        const complete = ratio >= 1
        return (
          <li key={item.catId}>
            <Link
              to={item.to}
              title={item.title}
              className="relative flex h-full min-h-16 flex-col gap-1 overflow-hidden rounded-lg border border-input bg-card p-2.5 transition-colors hover:border-primary"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 origin-bottom bg-primary/12 transition-transform duration-500 ease-out"
                style={{ transform: `scaleY(${shown ? ratio.toFixed(4) : 0})` }}
              />
              <span className="relative flex items-center gap-1.5 text-muted-foreground">
                <span className="num text-micro">{item.index + 1}</span>
                <NamedIcon name={item.icon} className="size-3.5" />
                {complete ? (
                  <Check className="ml-auto size-3.5 text-success" aria-hidden="true" />
                ) : (
                  <span className="num ml-auto text-micro uppercase">{item.level}</span>
                )}
              </span>
              <span className="relative min-w-0 break-words text-caption font-medium leading-snug">
                {item.name}
              </span>
              <span className="relative mt-auto flex items-baseline gap-1 text-caption">
                <span className="num font-semibold">{item.known}</span>
                <span className="num text-muted-foreground">/ {item.total}</span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
