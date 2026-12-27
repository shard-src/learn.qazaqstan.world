import { ArrowRight, Gauge, X } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate } from '@/app/router'
import { useStore } from '@/app/store'
import { DemoCard } from '@/components/onboarding/DemoCard'
import { Button } from '@/components/ui/button'
import { LEVEL_IDS } from '@/lib/levels'
import { goalOptions, readSkipIntroChoice, saveSkipIntro } from '@/lib/prefs'
import { GOAL_MAX, GOAL_MIN, setLevel } from '@/lib/store'
import type { AppState } from '@/lib/types'
import { cn } from '@/lib/utils'

/** Ключ, что онбординг уже показан: отдельно от прогресса и его резервных копий. */
export const ONBOARDING_KEY = 'kazakh-trainer-onboarding-v1'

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

/** Онбординг нужен на первом запуске: его ещё не показывали и прогресса нет. */
export function needsOnboarding(state: AppState): boolean {
  return !hasSeen() && !hasProgress(state)
}

/** Первый запуск: живой пример карточки, цель дня и старт первого урока. Показывается один раз. */
export function Onboarding({ onDone }: { onDone?: () => void } = {}) {
  const course = useCourse()
  const { state, update } = useStore()
  const { t, plural } = useI18n()
  const [visible, setVisible] = useState(() => needsOnboarding(state))
  // Вступление показываем новому пользователю; сохранённый выбор (в том числе из вступления урока) важнее умолчания.
  const [skipIntro, setSkipIntro] = useState(() => readSkipIntroChoice() ?? false)
  const [testOpen, setTestOpen] = useState(false)
  const groupRef = useRef<HTMLDivElement>(null)

  if (!visible) return null

  const choices = goalOptions(state.goal)

  const close = () => {
    markSeen()
    setVisible(false)
    onDone?.()
  }

  const chooseGoal = (n: number) => {
    const goal = Math.min(GOAL_MAX, Math.max(GOAL_MIN, Math.round(n)))
    if (goal === state.goal) return
    update((s) => ({ ...s, goal }))
  }

  const selectedIndex = choices.findIndex((n) => n === state.goal)
  const tabStop = selectedIndex >= 0 ? selectedIndex : 0

  const onGoalKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = selectedIndex >= 0 ? selectedIndex : 0
    let to = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') to = (from + 1) % choices.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') to = (from - 1 + choices.length) % choices.length
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = choices.length - 1
    if (to < 0) return
    e.preventDefault()
    chooseGoal(choices[to])
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[to]?.focus()
  }

  /** Первый урок первого уровня A1: к нему ведёт главная кнопка старта. */
  const firstLessonPath = (): string | null => {
    const first = course.categories.find((c) => c.level === 'a1') ?? course.categories[0]
    return first ? '/lesson/' + first.id + '/1' : null
  }

  // Главная кнопка: выбор запоминается; новому пользователю открываем вступление, остальным — сразу первое задание.
  const startA1 = () => {
    markSeen()
    setVisible(false)
    onDone?.()
    saveSkipIntro(skipIntro)
    // «Начать с A1» — первый шаг курса: уровень A1 выставляем, только если он ещё не выбран.
    update((s) => (s.level ? s : setLevel(s, 'a1')))
    if (skipIntro) {
      const to = firstLessonPath()
      if (to) navigate(to + '?start=1')
    } else {
      openIntro()
    }
  }

  // Вступление первого урока (план, слова, теория): открывается по умолчанию для нового пользователя.
  const openIntro = () => {
    const to = firstLessonPath()
    if (to) navigate(to + '?intro=1')
  }

  const startTest = (level: string) => {
    markSeen()
    setVisible(false)
    onDone?.()
    navigate('/test/' + level)
  }

  return (
    <section
      className="clay clay-raised relative p-4 sm:p-8"
      aria-labelledby="onboarding-title"
      data-onboarding="card"
    >
      {/* Закрыть онбординг без старта — тихая иконка в правом верхнем углу, а не в ряду действий. */}
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-2 right-2 size-11 sm:top-4 sm:right-4"
        aria-label={t('onboarding.skipAria')}
        onClick={close}
      >
        <X className="size-5" aria-hidden="true" />
      </Button>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2 lg:gap-x-8 lg:gap-y-6">
        <header className="flex min-w-0 flex-col gap-2 pr-12 lg:col-start-1 lg:row-start-1 lg:pr-0" data-onboarding="header">
          <h1 id="onboarding-title" className="text-title">
            {t('onboarding.title')}
          </h1>
          <p className="max-w-[70ch] text-muted-foreground">{t('onboarding.lead')}</p>
        </header>

        {/* Живой пример: на мобильном — компактной строкой над целью дня, на десктопе — в правой колонке. */}
        <DemoCard />

        <div className="flex min-w-0 flex-col gap-4 sm:gap-5 lg:col-start-1 lg:row-start-2" data-onboarding="form">
          <div>
            <h2 id="onboarding-goal" className="text-heading">
              {t('onboarding.goalTitle')}
            </h2>
            <p className="mt-1 hidden text-caption text-muted-foreground sm:block">{t('onboarding.goalHint')}</p>
            <div
              ref={groupRef}
              role="radiogroup"
              aria-labelledby="onboarding-goal"
              className="mt-2 flex flex-wrap gap-2"
              onKeyDown={onGoalKeyDown}
            >
              {choices.map((n, i) => {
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
                      'flex min-h-11 min-w-11 items-center justify-center rounded-md border px-2.5 text-caption font-medium',
                      active ? 'border-primary bg-accent text-accent-foreground' : 'hover:bg-accent/60',
                    )}
                  >
                    <span className="num">{plural(n, 'common.answers')}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2 self-start text-label text-muted-foreground">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-primary"
              checked={skipIntro}
              onChange={(e) => {
                setSkipIntro(e.target.checked)
                saveSkipIntro(e.target.checked)
              }}
            />
            <span>{t('lesson.intro.skip')}</span>
          </label>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            {/* Один главный CTA на экран онбординга: остальные действия — вторичные. */}
            <Button size="lg" className="w-full sm:w-auto" onClick={startA1}>
              {t('onboarding.startA1')}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
            <Button variant="outline" size="lg" aria-expanded={testOpen} onClick={() => setTestOpen((v) => !v)}>
              <Gauge className="size-4" aria-hidden="true" />
              {t('onboarding.takeTest')}
            </Button>
          </div>

          {/* Тест уровня открывается сразу с выбора уровня, без захода на страницу «Уровни». */}
          {testOpen ? (
            <div className="flex flex-col gap-2 rounded-md border bg-card p-3">
              <p id="onboarding-test-level" className="text-caption text-muted-foreground">
                {t('onboarding.pickTestLevel')}
              </p>
              <div role="group" aria-labelledby="onboarding-test-level" className="flex flex-wrap gap-2">
                {LEVEL_IDS.map((id) => (
                  <Button key={id} variant="outline" onClick={() => startTest(id)}>
                    <span className="num">{id.toUpperCase()}</span>
                    <span className="text-caption text-muted-foreground">{t('level.name.' + id)}</span>
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
