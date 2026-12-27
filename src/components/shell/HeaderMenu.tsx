import { Ellipsis, type LucideIcon } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { cn } from '@/lib/utils'

export interface HeaderMenuItem {
  to: string
  key: string
  icon: LucideIcon
  active: boolean
  /** Скрыть пункт на части ширин: например, «Уровни» на lg+ уже есть в самой навигации. */
  className?: string
}

/**
 * Меню «Ещё» в шапке: остальные разделы. Семантика меню — от Radix DropdownMenu:
 * кнопка с aria-haspopup и aria-expanded, пункты role="menuitem", Escape закрывает
 * меню и возвращает фокус на кнопку.
 */
export function HeaderMenu({ items }: { items: readonly HeaderMenuItem[] }) {
  const { t } = useI18n()
  const anyActive = items.some((item) => item.active)
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={cn(
            'flex h-9 items-center gap-1 rounded-md px-2 text-label font-medium whitespace-nowrap hover:bg-accent/60 hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground',
            anyActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
          )}
        >
          <Ellipsis className="size-4" aria-hidden="true" />
          <span>{t('nav.more')}</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 min-w-52 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {items.map((item) => {
            const Icon = item.icon
            return (
              <DropdownMenu.Item
                key={item.to}
                asChild
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 text-label outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground',
                  item.className,
                )}
              >
                <Link to={item.to} aria-current={item.active ? 'page' : undefined}>
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  <span>{t(item.key)}</span>
                </Link>
              </DropdownMenu.Item>
            )
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
