import { Trophy, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { useStore } from '@/app/store'
import { Button } from '@/components/ui/button'
import { ACHIEVEMENTS, collectNewAchievements, type AchievementId } from '@/lib/achievements'

/** Сколько миллисекунд держится плашка нового достижения. */
const TOAST_MS = 5000
/**
 * Событие окна: открылся экран итога занятия. Он показывает новые достижения в своей карточке
 * (там, где они не перекрывают результат и кнопки), поэтому плашка на итоге гаснет и молчит.
 */
export const SUMMARY_OPEN_EVENT = 'achievements:summary-open'
/** Маркер экрана итога в DOM: пока он есть, плашка не объявляет и не показывает достижения. */
const SUMMARY_MARKER = '[data-lesson-summary]'
/** Отступ плашки от нижнего края экрана. */
const EDGE = 16
/** На десктопе плашка живёт в широком правом поле, не задевая колонку содержимого. */
const DESKTOP_EDGE = 24

/**
 * Нижний отступ плашки: на мобильном она поднимается над нижней панелью вкладок,
 * чтобы не перекрывать навигацию; без панели (занятие, тест) стоит у нижнего края.
 */
function bottomOffset(outer?: HTMLElement | null): number {
  if (window.matchMedia('(min-width: 640px)').matches) return DESKTOP_EDGE
  let base = EDGE
  const nav = document.querySelector<HTMLElement>('nav.fixed.bottom-0')
  if (nav) {
    const rect = nav.getBoundingClientRect()
    if (rect.height > 0 && rect.bottom >= window.innerHeight - 2) base = Math.round(rect.height) + 12
  }
  // Основная кнопка экрана (например, итог занятия) не должна оказаться под плашкой:
  // если плашка её задевает, поднимаем плашку над кнопкой, но не выше заголовка и шапки.
  const cta = document.querySelector<HTMLElement>('main .clay-primary')
  const card = outer?.firstElementChild instanceof HTMLElement ? outer.firstElementChild : null
  if (cta && card) {
    const ctaRect = cta.getBoundingClientRect()
    const height = card.getBoundingClientRect().height
    const top = window.innerHeight - base - height
    const covered = top < ctaRect.bottom && window.innerHeight - base > ctaRect.top
    if (ctaRect.height > 0 && height > 0 && covered) {
      const lifted = Math.round(window.innerHeight - ctaRect.top + 12)
      const liftedTop = window.innerHeight - lifted - height
      const header = document.querySelector<HTMLElement>('header')
      const headerBottom = header ? header.getBoundingClientRect().bottom : 0
      const h1 = document.querySelector<HTMLElement>('main h1')
      const h1Bottom = h1 ? h1.getBoundingClientRect().bottom : 0
      if (liftedTop > Math.max(headerBottom, h1Bottom) + 8) return lifted
    }
  }
  return base
}

/**
 * Ненавязчивая плашка о новых достижениях: role="status", автоскрытие через несколько
 * секунд, не забирает фокус и закрывается кнопкой. Стоит внизу экрана — не перекрывает
 * заголовок страницы и основную кнопку; на экране итога занятия молчит, потому что там
 * достижения показывает сама карточка итога. Объявленные id хранятся в отдельном ключе,
 * старые достижения не показываются; на экране всегда одна плашка.
 */
export function AchievementsToast() {
  const { state } = useStore()
  const { t } = useI18n()
  const [shown, setShown] = useState<AchievementId[]>([])
  const [bottom, setBottom] = useState(EDGE)
  const outerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // На экране итога достижения показывает и объявляет сама карточка итога, а не плашка.
    if (document.querySelector(SUMMARY_MARKER)) return
    const fresh = collectNewAchievements(state)
    if (fresh.length > 0) setShown(fresh)
  }, [state])

  // Достижение могло открыться на последнем ответе, и плашка уже видна: на итоге гасим её,
  // чтобы она не легла поверх данных и кнопок.
  useEffect(() => {
    const hide = () => setShown([])
    window.addEventListener(SUMMARY_OPEN_EVENT, hide)
    return () => window.removeEventListener(SUMMARY_OPEN_EVENT, hide)
  }, [])

  useEffect(() => {
    if (shown.length === 0) return
    const timer = window.setTimeout(() => setShown([]), TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [shown])

  // Позиция зависит от высоты нижней панели вкладок, ширины экрана и основной кнопки экрана.
  useEffect(() => {
    if (shown.length === 0) return
    const sync = () => setBottom(bottomOffset(outerRef.current))
    sync()
    window.addEventListener('resize', sync)
    window.addEventListener('scroll', sync, { passive: true })
    return () => {
      window.removeEventListener('resize', sync)
      window.removeEventListener('scroll', sync)
    }
  }, [shown])

  const items = shown.length > 0 ? ACHIEVEMENTS.filter((item) => shown.includes(item.id)) : []
  const first = items[0]
  if (!first) return null

  return (
    <div
      role="status"
      aria-live="polite"
      ref={outerRef}
      style={{ bottom }}
      className="pointer-events-none fixed right-4 left-4 z-40 flex justify-end print-hide sm:left-auto sm:w-64"
    >
      <div className="clay pointer-events-auto flex w-full items-start gap-3 rounded-xl p-3 shadow-md">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
          aria-hidden="true"
        >
          <Trophy className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium text-muted-foreground">{t('achievements.toast.title')}</p>
          <p className="text-label font-semibold">{t(first.titleKey)}</p>
          {items.length > 1 ? (
            <p className="text-caption text-muted-foreground">
              {t('achievements.toast.more', { n: items.length - 1 })}
            </p>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="-my-1 -mr-1 shrink-0"
          aria-label={t('common.close')}
          title={t('common.close')}
          onClick={() => setShown([])}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}
