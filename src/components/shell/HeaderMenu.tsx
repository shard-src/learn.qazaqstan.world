import { Ellipsis, type LucideIcon } from 'lucide-react'
import { Suspense, lazy, useCallback, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useI18n } from '@/app/i18n'
import { cn } from '@/lib/utils'

export interface HeaderMenuItem {
  to: string
  key: string
  icon: LucideIcon
  active: boolean
  /** Скрыть пункт на части ширин: например, «Уровни» на lg+ уже есть в самой навигации. */
  className?: string
}

// Содержимое меню (пункты со ссылками) грузится отдельным чанком при первом открытии:
// в главном чанке остаётся только кнопка-триггер. Radix DropdownMenu + floating-ui (~128 kB)
// главному чанку не нужны.
const loadMenuContent = () => import('./HeaderMenuContent')
const HeaderMenuContent = lazy(async () => ({ default: (await loadMenuContent()).HeaderMenuContent }))

/**
 * Меню «Ещё» в шапке: остальные разделы. Кнопка-триггер остаётся в главном чанке и несёт
 * aria-haspopup="menu" / aria-expanded; содержимое открывается ленивым чанком и реализует
 * WAI-ARIA menu button: фокус на первом (ArrowUp — на последнем) пункте после открытия,
 * стрелки/Home/End, Escape
 * закрывает меню и возвращает фокус на кнопку, клик мимо закрывает меню.
 */
export function HeaderMenu({ items }: { items: readonly HeaderMenuItem[] }) {
  const { t } = useI18n()
  const anyActive = items.some((item) => item.active)
  const triggerId = useId()
  const menuId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const prefetched = useRef(false)
  const [open, setOpen] = useState(false)
  /** Открытие с ArrowUp ставит фокус на последний пункт, с ArrowDown/клика — на первый. */
  const [focusLast, setFocusLast] = useState(false)

  /** Начинает загрузку чанка заранее — по наведению, фокусу или нажатию. */
  const prefetch = useCallback(() => {
    if (prefetched.current) return
    prefetched.current = true
    void loadMenuContent()
  }, [])

  const close = useCallback((restoreFocus = true) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }, [])

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    // WAI-ARIA menu button: ArrowDown открывает меню с фокусом на первом пункте,
    // ArrowUp — с фокусом на последнем.
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    prefetch()
    setFocusLast(e.key === 'ArrowUp')
    setOpen(true)
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onPointerEnter={prefetch}
        onPointerDown={prefetch}
        onFocus={prefetch}
        onKeyDown={onTriggerKeyDown}
        onClick={() => {
          prefetch()
          setFocusLast(false)
          setOpen((value) => !value)
        }}
        className={cn(
          'flex h-9 items-center gap-1 rounded-md px-2 text-label font-medium whitespace-nowrap hover:bg-accent/60 hover:text-foreground',
          anyActive || open ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
        )}
      >
        <Ellipsis className="size-4" aria-hidden="true" />
        <span>{t('nav.more')}</span>
      </button>
      {open ? (
        <Suspense fallback={null}>
          <HeaderMenuContent
            menuId={menuId}
            labelledBy={triggerId}
            items={items}
            triggerRef={triggerRef}
            initialFocus={focusLast ? 'last' : 'first'}
            onClose={close}
          />
        </Suspense>
      ) : null}
    </>
  )
}
