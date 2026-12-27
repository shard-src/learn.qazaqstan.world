import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useI18n } from '@/app/i18n'
import { Link } from '@/app/router'
import { cn } from '@/lib/utils'
import type { HeaderMenuItem } from './HeaderMenu'
import { isTypeaheadChar, typeaheadIndex } from './menu-typeahead'

/** Фокусируемые элементы для перехода по Tab/Shift+Tab от кнопки-триггера. */
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface HeaderMenuContentProps {
  menuId: string
  labelledBy: string
  items: readonly HeaderMenuItem[]
  triggerRef: RefObject<HTMLButtonElement | null>
  /** Куда поставить фокус при открытии: ArrowDown — первый пункт, ArrowUp — последний. */
  initialFocus?: 'first' | 'last'
  /** Меню смонтировано и позиционировано: триггер может сообщать aria-expanded=true. */
  onReady?: () => void
  /** Закрыть меню; restoreFocus — вернуть фокус на кнопку-триггер. */
  onClose: (restoreFocus?: boolean) => void
}

/**
 * Содержимое меню «Ещё» в отдельном ленивом чанке: список разделов под кнопкой-триггером.
 * role="menu" + role="menuitem", roving focus по стрелкам/Home/End, Escape закрывает меню и
 * возвращает фокус на кнопку, Tab/Shift+Tab закрывают меню и переводят фокус к следующему/
 * предыдущему элементу после кнопки, клик мимо меню закрывает его без возврата фокуса.
 */
export function HeaderMenuContent({
  menuId,
  labelledBy,
  items,
  triggerRef,
  initialFocus = 'first',
  onReady,
  onClose,
}: HeaderMenuContentProps) {
  const { t } = useI18n()
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null)
  const [highlighted, setHighlighted] = useState(initialFocus === 'last' ? items.length - 1 : 0)
  /** Последний символ typeahead: повторное нажатие того же символа идёт к следующему совпадению. */
  const lastCharRef = useRef('')

  // Позиция у правого края триггера; если снизу не помещается — над ним.
  useLayoutEffect(() => {
    const place = () => {
      const trigger = triggerRef.current
      if (!trigger) return
      const rect = trigger.getBoundingClientRect()
      const gap = 8
      const height = menuRef.current?.offsetHeight ?? 0
      let top = rect.bottom + gap
      if (height > 0 && top + height > window.innerHeight - gap) {
        const above = rect.top - gap - height
        top = above >= gap ? above : Math.max(gap, window.innerHeight - gap - height)
      }
      const right = Math.max(gap, window.innerWidth - rect.right)
      setPos({ top, right })
    }
    place()
    // После первой отрисовки меню уже знает свою высоту: пересчитываем переворот вверх.
    const frame = window.requestAnimationFrame(place)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [triggerRef])

  // Видимые пункты меню: на lg+ «Уровни» скрыты классом lg:hidden, и focus() на них не срабатывает.
  const visibleItems = useCallback(() => {
    const list = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')
    return list ? Array.from(list).filter((el) => el.getClientRects().length > 0) : []
  }, [])

  // Фокус на первом (ArrowDown) или последнем (ArrowUp) видимом пункте после открытия.
  // Ждём, пока меню получит координаты: до этого контейнер скрыт через visibility: hidden,
  // и focus() по пункту не срабатывает. onReady — до focus(), чтобы onBlur кнопки уже знал,
  // что меню открылось (иначе уход фокуса на пункт закрыл бы его).
  const focusedOnce = useRef(false)
  useEffect(() => {
    if (!pos || focusedOnce.current) return
    focusedOnce.current = true
    onReady?.()
    const list = visibleItems()
    if (list.length === 0) return
    ;(initialFocus === 'last' ? list[list.length - 1] : list[0])?.focus()
  }, [pos, visibleItems, initialFocus, onReady])

  // Клик мимо меню и триггера закрывает меню.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null
      if (!target) return
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      onClose(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [onClose, triggerRef])

  // Escape закрывает меню и возвращает фокус на кнопку (даже если фокус внутри меню потерян).
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onClose(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const focusItem = useCallback(
    (index: number) => {
      const list = visibleItems()
      if (list.length === 0) return
      const next = ((index % list.length) + list.length) % list.length
      list[next]?.focus()
    },
    [visibleItems],
  )

  /**
   * WAI-ARIA menu button: Tab закрывает меню и переводит фокус к следующему фокусируемому
   * элементу после кнопки-триггера, Shift+Tab — к предыдущему. Пункты меню в обход не входят.
   */
  const focusAdjacentToTrigger = (backward: boolean) => {
    const trigger = triggerRef.current
    if (!trigger) return
    const menu = menuRef.current
    const list = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) =>
        el.getClientRects().length > 0 &&
        el.getAttribute('aria-hidden') !== 'true' &&
        !(menu && (el === menu || menu.contains(el))),
    )
    const index = list.indexOf(trigger)
    const target = backward ? list[index - 1] : list[index + 1]
    ;(target ?? trigger).focus()
  }

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = visibleItems()
    if (list.length === 0) return
    const current = list.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'ArrowDown') {
      lastCharRef.current = ''
      event.preventDefault()
      focusItem(current < 0 ? 0 : current + 1)
    } else if (event.key === 'ArrowUp') {
      lastCharRef.current = ''
      event.preventDefault()
      focusItem(current < 0 ? list.length - 1 : current - 1)
    } else if (event.key === 'Home') {
      lastCharRef.current = ''
      event.preventDefault()
      focusItem(0)
    } else if (event.key === 'End') {
      lastCharRef.current = ''
      event.preventDefault()
      focusItem(list.length - 1)
    } else if (event.key === 'Tab') {
      lastCharRef.current = ''
      event.preventDefault()
      focusAdjacentToTrigger(event.shiftKey)
      onClose(false)
    } else if (event.ctrlKey || event.altKey || event.metaKey) {
      // Сочетания с модификаторами — не typeahead (Ctrl+G и т. п. работают как обычно).
      lastCharRef.current = ''
    } else if (event.key.length === 1) {
      // Печатный символ переводит фокус к пункту, название которого начинается с него.
      // Пробел не перехватываем — он активирует текущий пункт.
      if (!isTypeaheadChar(event.key)) {
        lastCharRef.current = ''
        return
      }
      const char = event.key.toLowerCase()
      const next = typeaheadIndex(
        list.map((el) => el.textContent?.trim() ?? ''),
        current,
        char,
        lastCharRef.current === char,
      )
      lastCharRef.current = char
      if (next < 0) return
      event.preventDefault()
      focusItem(next)
    }
  }

  return (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-labelledby={labelledBy}
      tabIndex={-1}
      onKeyDown={onMenuKeyDown}
      style={{ top: pos?.top ?? 0, right: pos?.right ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className="fixed z-50 min-w-52 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md"
    >
      {items.map((item, index) => {
        const Icon = item.icon
        return (
          <Link
            key={item.to}
            to={item.to}
            role="menuitem"
            tabIndex={-1}
            aria-current={item.active ? 'page' : undefined}
            data-highlighted={highlighted === index ? '' : undefined}
            onPointerEnter={(event) => {
              // Фокус — на сам наведённый пункт: индекс в items не совпадает с индексом в
              // visibleItems, когда часть пунктов скрыта (например, «Уровни» на lg+).
              setHighlighted(index)
              event.currentTarget.focus()
            }}
            onFocus={() => setHighlighted(index)}
            onClick={() => onClose(true)}
            className={cn(
              // Пункт меню — 48 px (--size-row) на всех ширинах: на сенсорных глобальное
              // правило 44 px читает --size-touch, поэтому локально поднимаем переменную.
              'flex min-h-row cursor-pointer items-center gap-3 rounded-md px-3 text-label outline-hidden select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground [--size-touch:var(--size-row)]',
              item.className,
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{t(item.key)}</span>
          </Link>
        )
      })}
    </div>
  )
}
