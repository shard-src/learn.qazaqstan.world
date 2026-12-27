import { Trophy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { useStore } from '@/app/store'
import { ACHIEVEMENTS, collectNewAchievements, type AchievementId } from '@/lib/achievements'

/** Сколько миллисекунд держится плашка нового достижения. */
const TOAST_MS = 5000
/** Зазор между шапкой и плашкой. */
const GAP = 16

/** Высота видимой шапки страницы: у занятия она выше из-за переноса строк. */
function headerHeight(): number {
  const header = document.querySelector('header')
  return header ? header.getBoundingClientRect().height : 0
}

/**
 * Ненавязчивая плашка о новых достижениях: role="status", автоскрытие через несколько
 * секунд, не перехватывает указатель и не забирает фокус — занятие не прерывается.
 * Объявленные id хранятся в отдельном ключе, старые достижения не показываются.
 */
export function AchievementsToast() {
  const { state } = useStore()
  const { t } = useI18n()
  const [shown, setShown] = useState<AchievementId[]>([])
  const [top, setTop] = useState(80)

  useEffect(() => {
    const fresh = collectNewAchievements(state)
    if (fresh.length > 0) setShown(fresh)
  }, [state])

  useEffect(() => {
    if (shown.length === 0) return
    const timer = window.setTimeout(() => setShown([]), TOAST_MS)
    return () => window.clearTimeout(timer)
  }, [shown])

  // Плашка всегда ниже шапки: её высота меняется от ширины экрана и переноса строк.
  useEffect(() => {
    if (shown.length === 0) return
    const header = document.querySelector('header')
    const sync = () => setTop(Math.round(headerHeight()) + GAP)
    sync()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)
    if (header) observer?.observe(header)
    window.addEventListener('resize', sync)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [shown])

  const items = shown.length > 0 ? ACHIEVEMENTS.filter((item) => shown.includes(item.id)) : []
  const first = items[0]
  if (!first) return null

  return (
    <div
      role="status"
      aria-live="polite"
      style={{ top }}
      className="pointer-events-none fixed right-4 left-4 z-40 flex justify-end motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 sm:left-auto sm:max-w-xs print-hide"
    >
      <div className="clay flex w-full items-start gap-3 rounded-xl p-3 shadow-md">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"
          aria-hidden="true"
        >
          <Trophy className="size-4" />
        </span>
        <div className="min-w-0">
          <p className="text-caption font-medium text-muted-foreground">{t('achievements.toast.title')}</p>
          <p className="text-sm font-semibold">{t(first.titleKey)}</p>
          {items.length > 1 ? (
            <p className="text-caption text-muted-foreground">
              {t('achievements.toast.more', { n: items.length - 1 })}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
