import { Ellipsis, type LucideIcon } from 'lucide-react'
import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useI18n } from '@/app/i18n'
import { LazyBoundary } from '@/components/LazyBoundary'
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
 * стрелки/Home/End, Escape возвращает фокус на кнопку, Tab/Shift+Tab закрывают меню и переводят
 * фокус к следующему/предыдущему элементу, клик мимо закрывает меню.
 *
 * Пока содержимое не смонтировано, триггер не сообщает aria-expanded=true и не ставит
 * aria-controls; уход фокуса с кнопки (Tab) или клик мимо отменяют отложенное открытие, чтобы
 * загрузившийся позже чанк не «украл» фокус. Сбой загрузки чанка ловит локальная граница ошибок:
 * меню не открывается, кнопка остаётся рабочей, фокус возвращается на неё.
 */
export function HeaderMenu({ items }: { items: readonly HeaderMenuItem[] }) {
  const { t } = useI18n()
  const anyActive = items.some((item) => item.active)
  const triggerId = useId()
  const menuId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const prefetched = useRef(false)
  const [open, setOpen] = useState(false)
  /** Содержимое смонтировано и позиционировано: только тогда триггер сообщает aria-expanded. */
  const readyRef = useRef(false)
  const [contentReady, setContentReady] = useState(false)
  /** Открытие с ArrowUp ставит фокус на последний пункт, с ArrowDown/клика — на первый. */
  const [focusLast, setFocusLast] = useState(false)

  /** Начинает загрузку чанка заранее — по наведению, фокусу или нажатию. */
  const prefetch = useCallback(() => {
    if (prefetched.current) return
    prefetched.current = true
    // Отказ чанка не должен всплывать unhandled rejection: ошибку поймает локальная граница.
    void loadMenuContent().catch(() => null)
  }, [])

  const close = useCallback((restoreFocus = true) => {
    readyRef.current = false
    setContentReady(false)
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }, [])

  const openWith = useCallback(
    (last: boolean) => {
      prefetch()
      readyRef.current = false
      setContentReady(false)
      setFocusLast(last)
      setOpen(true)
    },
    [prefetch],
  )

  const handleReady = useCallback(() => {
    readyRef.current = true
    setContentReady(true)
  }, [])

  /** Сбой чанка или рендера меню: тихо закрываемся, фокус — обратно на кнопку. */
  const handleError = useCallback(() => {
    close(true)
  }, [close])

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    // WAI-ARIA menu button: ArrowDown открывает меню с фокусом на первом пункте,
    // ArrowUp — с фокусом на последнем.
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    openWith(e.key === 'ArrowUp')
  }

  // Пока содержимое не загрузилось, клик мимо кнопки отменяет отложенное открытие.
  useEffect(() => {
    if (!open || contentReady) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null
      if (target && triggerRef.current?.contains(target)) return
      close(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open, contentReady, close])

  const shown = open && contentReady

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open && contentReady}
        aria-controls={shown ? menuId : undefined}
        onPointerEnter={prefetch}
        onPointerDown={prefetch}
        onFocus={prefetch}
        onBlur={() => {
          // Уход фокуса с кнопки, пока меню ещё грузится, отменяет отложенное открытие:
          // загрузившийся позже чанк не должен перехватывать фокус с нового места.
          if (open && !readyRef.current) close(false)
        }}
        onKeyDown={onTriggerKeyDown}
        onClick={() => {
          if (open) close(false)
          else openWith(false)
        }}
        className={cn(
          'flex h-9 items-center gap-1 rounded-md px-2 text-label font-medium whitespace-nowrap hover:bg-accent/60 hover:text-foreground',
          anyActive || shown ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
        )}
      >
        <Ellipsis className="size-4" aria-hidden="true" />
        <span>{t('nav.more')}</span>
      </button>
      {open ? (
        <LazyBoundary onError={handleError} fallback={null}>
          <Suspense fallback={null}>
            <HeaderMenuContent
              menuId={menuId}
              labelledBy={triggerId}
              items={items}
              triggerRef={triggerRef}
              initialFocus={focusLast ? 'last' : 'first'}
              onReady={handleReady}
              onClose={close}
            />
          </Suspense>
        </LazyBoundary>
      ) : null}
    </>
  )
}
