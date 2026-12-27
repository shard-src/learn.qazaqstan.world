import { ArrowRight, Gauge } from 'lucide-react'
import { useState } from 'react'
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
        <h1 id="onboarding-title" className="text-title">
          {t('onboarding.title')}
        </h1>
        <p className="max-w-[70ch] text-muted-foreground">{t('onboarding.lead')}</p>
      </div>

      <div>
        <h2 id="onboarding-goal" className="text-heading">
          {t('onboarding.goalTitle')}
        </h2>
        <p className="mt-1 text-caption text-muted-foreground">{t('onboarding.goalHint')}</p>
        <div role="radiogroup" aria-labelledby="onboarding-goal" className="mt-3 flex flex-wrap gap-2">
          {GOAL_OPTIONS.map((n) => {
            const active = state.goal === n
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={active}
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
