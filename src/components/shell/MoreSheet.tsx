import { useEffect, useRef, type RefObject } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useI18n } from '@/app/i18n'
import { Link, useRoute } from '@/app/router'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

export interface MoreSheetItem {
  to: string
  key: string
  icon: LucideIcon
}

function isActive(path: string, to: string): boolean {
  return to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`)
}

/**
 * Нижняя шторка «Ещё» мобильной навигации. Вынесена из AppShell в отдельный ленивый чанк:
 * грузится при первом открытии, Radix Sheet/Dialog не нужен первому экрану.
 */
export function MoreSheet({
  open,
  onOpenChange,
  items,
  returnFocusRef,
  onShown,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: readonly MoreSheetItem[]
  /** Куда вернуть фокус после закрытия: Radix Dialog без SheetTrigger сам его не возвращает. */
  returnFocusRef?: RefObject<HTMLElement | null>
  /** Шторка смонтирована: триггер может сообщать aria-expanded=true. */
  onShown?: () => void
}) {
  const { t } = useI18n()
  const route = useRoute()
  const shownOnce = useRef(false)
  useEffect(() => {
    if (shownOnce.current) return
    shownOnce.current = true
    onShown?.()
  }, [onShown])
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={t('common.close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef?.current?.focus()
        }}
        className="max-h-[80dvh] gap-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]"
      >
        <SheetHeader className="pb-2">
          <SheetTitle>{t('nav.moreTitle')}</SheetTitle>
          <SheetDescription className="sr-only">{t('nav.moreLead')}</SheetDescription>
        </SheetHeader>
        {/* pt-5 (20 px): кнопка закрытия (top-3 + 44 px на сенсорных = 56 px) заканчивается ниже
            шапки (16 + 23,4 + 8 = 47,4 px), поэтому первая строка начинается на 67,4 px — с зазором
            11,4 px от кнопки на сенсорных и 15,4 px при мыши. */}
        <ul className="grid gap-1 px-4 pt-5 pb-6">
          {items.map((item) => {
            const Icon = item.icon
            const active = isActive(route.path, item.to)
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onOpenChange(false)}
                  className={cn(
                    // Строка шторки — 48 px (--size-row) на всех ширинах: на сенсорных глобальное
                    // правило 44 px читает --size-touch, поэтому локально поднимаем переменную.
                    'flex min-h-row items-center gap-3 rounded-lg px-3 text-base font-medium [--size-touch:var(--size-row)]',
                    active ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  {t(item.key)}
                </Link>
              </li>
            )
          })}
        </ul>
      </SheetContent>
    </Sheet>
  )
}
