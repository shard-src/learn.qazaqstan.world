import { ArrowRight, Gauge } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { Button } from '@/components/ui/button'
import { GOAL_MAX, GOAL_MIN } from '@/lib/store'
import type { AppState } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Ключ, что онбординг уже показан: отдельно от прогресса и его резервных копий. */
export const ONBOARDING_KEY = 'kazakh-trainer-onboarding-v1'

/** Варианты дневной цели для первого запуска. */
const GOAL_OPTIONS = [10, 20, 30] as const

function hasSeen(): boolean {
  try {
    return typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage.getItem(ONBOARDING_KEY) !== null
  } catch {
    return false
  }
}

function markSeen(): void {
  try {
    if (typeof globalThis.localStorage !== 'undefined') globalThis.localStorage.setItem(ONBOARDING_KEY, '1')
  } catch {
    // Хранилище недоступно: показывать онбординг повторно не критично.
  }
}

/** У пользователя уже есть прогресс — онбординг не нужен. */
export function hasProgress(state: AppState): boolean {
  return (
    state.xp > 0 ||
    Object.keys(state.words).length > 0 ||
    Object.keys(state.lessons).length > 0 ||
    Object.keys(state.tests).length > 0 ||
    Object.keys(state.games).length > 0 ||
    Object.keys(state.days).length > 0
  )
}

/** Первый запуск: короткое объяснение, цель дня и выбор пути. Показывается один раз. */
export function Onboarding() {
  const course = useCourse()
  const { state, update } = useStore()
  const { t, plural } = useI18n()
  const [visible, setVisible] = useState(() => !hasSeen() && !hasProgress(state))
  const groupRef = useRef<HTMLDivElement>(null)

  if (!visible) return null

  const close = () => {
    markSeen()
    setVisible(false)
  }

  const chooseGoal = (n: number) => {
    const goal = Math.min(GOAL_MAX, Math.max(GOAL_MIN, Math.round(n)))
    if (goal === state.goal) return
    update((s) => ({ ...s, goal }))
  }

  const selectedIndex = GOAL_OPTIONS.findIndex((n) => n === state.goal)
  const tabStop = selectedIndex >= 0 ? selectedIndex : 0

  const onGoalKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = selectedIndex >= 0 ? selectedIndex : 0
    let to = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (from + 1) % GOAL_OPTIONS.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (from - 1 + GOAL_OPTIONS.length) % GOAL_OPTIONS.length
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = GOAL_OPTIONS.length - 1
    if (to < 0) return
    e.preventDefault()
    chooseGoal(GOAL_OPTIONS[to])
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[to]?.focus()
  }

  const startA1 = () => {
    markSeen()
    setVisible(false)
    const first = course.categories.find((c) => c.level === 'a1') ?? course.categories[0]
    if (first) navigate('/lesson/' + first.id + '/1')
  }

  const takeTest = () => {
    markSeen()
    setVisible(false)
    navigate('/levels')
  }

  return (
    <section className="clay clay-raised flex flex-col gap-5 p-5 sm:p-8" aria-labelledby="onboarding-title">
      <div className="flex flex-col gap-2">
        <h2 id="onboarding-title" className="text-title">
          {t('onboarding.title')}
        </h2>
        <p className="max-w-[70ch] text-muted-foreground">{t('onboarding.lead')}</p>
      </div>

      <div>
        <h3 id="onboarding-goal" className="text-heading">
          {t('onboarding.goalTitle')}
        </h3>
        <p className="mt-1 text-caption text-muted-foreground">{t('onboarding.goalHint')}</p>
        <div
          ref={groupRef}
          role="radiogroup"
          aria-labelledby="onboarding-goal"
          className="mt-3 flex flex-wrap gap-2"
          onKeyDown={onGoalKeyDown}
        >
          {GOAL_OPTIONS.map((n, i) => {
            const active = state.goal === n
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={i === tabStop ? 0 : -1}
                onClick={() => chooseGoal(n)}
                className={cn(
                  'flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium',
                  active ? 'border-primary bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                )}
              >
                <span className="num">{plural(n, 'common.answers')}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button size="lg" onClick={startA1}>
          {t('onboarding.startA1')}
          <ArrowRight className="size-4" aria-hidden="true" />
        </Button>
        <Button variant="outline" size="lg" onClick={takeTest}>
          <Gauge className="size-4" aria-hidden="true" />
          {t('onboarding.takeTest')}
        </Button>
        <Button variant="ghost" onClick={close}>
          {t('onboarding.skip')}
        </Button>
      </div>
    </section>
  )
}
