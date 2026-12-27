import { useRef, type KeyboardEvent } from 'react'
import { useI18n } from '@/app/i18n'
import { LEVEL_IDS } from '@/lib/levels'
import { DEFAULT_LEVEL } from '@/lib/tasks'
import type { LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Вкладка уровней на главной: уровень курса или осознанный выбор «Все уровни». */
export type LevelTab = LevelId | 'all'

/** Порядок переключателя: уровни курса, в конце — «Все уровни» (не дефолт). */
export const LEVEL_TABS: readonly LevelTab[] = [...LEVEL_IDS, 'all']

/** Уровень по умолчанию для главной: выбранный в профиле, а у новичка — A1. */
export function defaultLevelTab(level: LevelId | null): LevelTab {
  return level ?? DEFAULT_LEVEL
}

/**
 * Переключатель уровней на главной: радиогруппа из чипов высотой 44 px.
 * Стрелки, Home и End переводят выбор и фокус; в порядке табуляции только выбранный чип.
 */
export function LevelSwitch({ value, onChange }: { value: LevelTab; onChange: (next: LevelTab) => void }) {
  const { t } = useI18n()
  const groupRef = useRef<HTMLDivElement>(null)
  const selected = LEVEL_TABS.indexOf(value)
  const tabStop = selected >= 0 ? selected : 0

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let to = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (tabStop + 1) % LEVEL_TABS.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (tabStop - 1 + LEVEL_TABS.length) % LEVEL_TABS.length
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = LEVEL_TABS.length - 1
    if (to < 0) return
    e.preventDefault()
    onChange(LEVEL_TABS[to])
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[to]?.focus()
  }

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={t('course.levels.title')}
      className="flex flex-wrap items-center gap-1.5"
      onKeyDown={onKeyDown}
    >
      {LEVEL_TABS.map((tab, i) => {
        const active = tab === value
        const name = tab === 'all' ? t('course.levels.all') : t('level.name.' + tab)
        return (
          <button
            key={tab}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={tab === 'all' ? undefined : tab.toUpperCase() + ' · ' + name}
            tabIndex={i === tabStop ? 0 : -1}
            onClick={() => onChange(tab)}
            className={cn(
              'flex min-h-11 min-w-11 items-center justify-center rounded-full border px-2.5 text-label font-medium',
              active
                ? 'border-primary bg-accent text-accent-foreground'
                : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
            )}
          >
            {tab === 'all' ? name : <span className="num font-semibold">{tab.toUpperCase()}</span>}
          </button>
        )
      })}
    </div>
  )
}
