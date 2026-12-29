import '@/i18n/test'
import '@/i18n/lesson'
import '@/i18n/levels'
import '@/i18n/share'
import { ArrowLeft, Check, Clock, Flame, Layers, ListChecks, Target, Trophy, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { navigate, useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { SUMMARY_OPEN_EVENT } from '@/components/AchievementsToast'
import { AnswerHint, FeedbackPanel } from '@/components/ExplainPanel'
import { KazakhKeyboard } from '@/components/KazakhKeyboard'
import { Ring } from '@/components/Ring'
import { ShareButton } from '@/components/share/ShareButton'
import { StatTile } from '@/components/StatTile'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  preloadDialog,
} from '@/components/ui/lazy-dialog'
import { intentWarm } from '@/components/ui/intent-warm'
import { Skeleton } from '@/components/ui/skeleton'
import {
  TEST_DRAFT_VERSION,
  clearTestDraft,
  readTestDraft,
  saveTestDraft,
} from '@/lib/draft'
import { ACHIEVEMENTS, collectNewAchievements, unlockedAchievements, type AchievementId } from '@/lib/achievements'
import { explainAnswer } from '@/lib/answer-check'
import { answerHintText } from '@/lib/answer-reason'
import { isLevelId, nextLevel } from '@/lib/levels'
import {
  buildLevelTest,
  isTypedQuestion,
  questionOptions,
  scoreByTopic,
  testPercent,
  typedTask,
  type ChoiceQuestion,
  type TestQuestion,
  type TypedQuestion as TypedQuestionModel,
} from '@/lib/leveltest'
import { follow, useLoop } from '@/lib/living-ui'
import { scrollToTop } from '@/lib/scroll'
import { levelTestShare, siteUrl } from '@/lib/share'
import { completeLevelTest, currentStreak, gradeWord, TEST_PASS, todayCount } from '@/lib/store'
import type { LevelId } from '@/lib/types'
import { cn } from '@/lib/utils'

interface Result {
  ok: number
  total: number
  pct: number
  seconds: number
  xp0: number
  questions: TestQuestion[]
  answers: boolean[]
}

type Phase = 'intro' | 'run' | 'done'

/** Тест уровня: 20 вопросов, порог 70 %, вопросы и варианты перемешиваются. */
export function LevelTestPage() {
  const route = useRoute()
  const course = useCourse()
  const { state, update } = useStore()
  const { t } = useI18n()
  /** Достижения, открытые к началу попытки теста: итог показывает только открытые за неё. */
  const attemptStartRef = useRef<Set<AchievementId>>(unlockedAchievements(state))

  const raw = route.segments[1] ?? ''
  const level: LevelId | null = isLevelId(raw) ? raw : null
  const ids = useMemo(
    () => (level ? course.categories.filter((c) => c.level === level).map((c) => c.id) : []),
    [course, level],
  )

  const { data, loading, error, retry } = useAsync(async (signal) => {
    if (!level) return null
    const [bank, words] = await Promise.all([dataClient.levelTest(level, signal), dataClient.words(ids, signal)])
    return { bank, words }
  }, [level, ids])

  const [phase, setPhase] = useState<Phase>('intro')
  const [questions, setQuestions] = useState<TestQuestion[]>([])
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<boolean[]>([])
  const [picked, setPicked] = useState<number | null>(null)
  /** Введённое слово текущего вопроса с вводом; у вопроса с выбором всегда null. */
  const [typed, setTyped] = useState<string | null>(null)
  /** Ответ на текущий вопрос дан: выбран вариант или введено слово. */
  const answered = picked !== null || typed !== null
  const [result, setResult] = useState<Result | null>(null)
  const [confirmExit, setConfirmExit] = useState(false)
  const [cheer, setCheer] = useState(false)
  const exitOpenerRef = useRef<HTMLElement | null>(null)
  const started = useRef({ at: 0, xp: 0 })
  const restored = useRef(false)

  const today = todayCount(state)
  const goal = state.goal
  const streak = currentStreak(state)
  const met = today >= goal
  const prevMetRef = useRef(met)
  useEffect(() => {
    const was = prevMetRef.current
    prevMetRef.current = met
    if (was || !met) return
    setCheer(true)
    const timer = window.setTimeout(() => setCheer(false), 4500)
    return () => window.clearTimeout(timer)
  }, [met])

  // Незавершённый тест возвращается на тот же вопрос с сохранёнными ответами:
  // вопросы хранятся в черновике, потому что при каждой сборке они перемешиваются заново.
  useEffect(() => {
    if (restored.current || !level || !data) return
    restored.current = true
    const saved = readTestDraft(level)
    if (!saved) return
    setQuestions(saved.questions)
    setIndex(saved.index)
    setAnswers(saved.answers)
    setPicked(saved.picked)
    setTyped(saved.typed)
    // Время закрытой вкладки в длительность теста не входит.
    const elapsed = Math.max(0, saved.savedAt - saved.startedAt)
    started.current = { at: Date.now() - elapsed, xp: saved.xp0 }
    setPhase('run')
  }, [level, data])

  // Черновик пишется при каждом ответе и переходе: перезагрузка не теряет ответы.
  useEffect(() => {
    if (phase !== 'run' || !level || questions.length === 0) return
    saveTestDraft({
      v: TEST_DRAFT_VERSION,
      level,
      savedAt: Date.now(),
      startedAt: started.current.at,
      xp0: started.current.xp,
      questions,
      index,
      answers,
      picked,
      typed,
    })
  }, [phase, level, questions, index, answers, picked, typed])

  const start = useCallback(() => {
    if (!data || !level) return
    const seen = state.tests[level]?.seen ?? []
    // Новая попытка теста (в том числе «Пройти ещё раз»): снимок — состояние на её старте.
    attemptStartRef.current = unlockedAchievements(state)
    setQuestions(buildLevelTest(data.bank, data.words, seen))
    setIndex(0)
    setAnswers([])
    setPicked(null)
    setTyped(null)
    setResult(null)
    started.current = { at: Date.now(), xp: state.xp }
    setPhase('run')
  }, [data, level, state.tests, state.xp])

  const answer = (i: number) => {
    const q = questions[index]
    if (!q || isTypedQuestion(q) || picked !== null) return
    const ok = i === q.correct
    setPicked(i)
    setAnswers((list) => [...list, ok])
    // Словарный вопрос обновляет карточку слова: тест работает и на повторение.
    if (q.wordId) update((s) => gradeWord(s, q.wordId as string, ok))
  }

  /** Ответ на вопрос с вводом: верен, если введено слово в том виде, как оно стоит в предложении. */
  const answerTyped = (value: string) => {
    const q = questions[index]
    if (!q || !isTypedQuestion(q) || typed !== null) return
    const ok = explainAnswer(typedTask(q), value).ok
    setTyped(value)
    setAnswers((list) => [...list, ok])
    // Словарный вопрос обновляет карточку слова: тест работает и на повторение.
    update((s) => gradeWord(s, q.wordId, ok))
  }

  const next = () => {
    if (!answered || !level) return
    // Прокрутка к «Дальше» могла оставить страницу внизу: следующий вопрос и итог открываем с начала.
    scrollToTop()
    if (index + 1 < questions.length) {
      setIndex(index + 1)
      setPicked(null)
      setTyped(null)
      return
    }
    const ok = answers.filter(Boolean).length
    const pct = testPercent(ok, questions.length)
    const keys = questions.map((q) => q.key)
    update((s) => completeLevelTest(s, level, pct, keys))
    // Тест завершён — черновик больше не нужен.
    clearTestDraft(level)
    setResult({
      ok,
      total: questions.length,
      pct,
      seconds: Math.max(0, Math.round((Date.now() - started.current.at) / 1000)),
      xp0: started.current.xp,
      questions,
      answers,
    })
    setPhase('done')
  }

  const exit = () => navigate('/levels')
  const requestExit = () => {
    if (phase === 'run') {
      const active = document.activeElement
      exitOpenerRef.current = active instanceof HTMLElement ? active : null
      setConfirmExit(true)
      return
    }
    exit()
  }

  // Актуальные обработчики для глобальных клавиш: подписка одна на фазу теста, а не на рендер.
  const keyState = useRef({ answer, next, requestExit, answered })
  keyState.current = { answer, next, requestExit, answered }

  // Клавиши: 1–4 — вариант, Enter — дальше, Esc — запрос выхода; открытый диалог Esc закрывает сам.
  useEffect(() => {
    if (phase !== 'run') return
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('[role="dialog"]')) return
      const keys = keyState.current
      if (e.key === 'Escape') {
        keys.requestExit()
        return
      }
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'Enter' && tag !== 'BUTTON' && keys.answered) {
        e.preventDefault()
        keys.next()
        return
      }
      if (e.key >= '1' && e.key <= '4') keys.answer(Number(e.key) - 1)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [phase])

  if (!level) {
    return (
      <main id="main" className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <div className="clay flex flex-col items-start gap-4 p-6">
          <h1 className="text-title">{t('test.notFound')}</h1>
          <Button onClick={exit}>{t('test.result.levels')}</Button>
        </div>
      </main>
    )
  }

  const done = phase === 'run' ? index + (answered ? 1 : 0) : phase === 'done' ? questions.length : 0

  return (
    <div className="flex min-h-dvh flex-col">
      <TestHeader
        title={t('test.title') + ' ' + level.toUpperCase()}
        done={done}
        total={phase === 'intro' ? 0 : questions.length}
        today={today}
        goal={goal}
        streak={streak}
        onExit={requestExit}
        exitConfirms={phase === 'run'}
        heading={!error && phase !== 'intro' && !(phase === 'done' && result)}
      />

      {/* Постоянный слот под тост цели дня: тост живёт в потоке под шапкой и не перекрывает
          варианты, «Дальше» и текст задания. Слот зарезервирован всегда (h-12), поэтому
          появление и исчезновение тоста не меняет высоту страницы и не сдвигает содержимое. */}
      <div className="pointer-events-none mx-auto flex h-12 w-full max-w-3xl shrink-0 items-center justify-center px-4 sm:px-6">
        {cheer ? (
          <div role="status" aria-live="polite" className="flex justify-center">
            <p className="clay flex items-center gap-2 rounded-full px-4 py-2 text-sm motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2">
              <Flame className="size-4 text-gold" aria-hidden="true" />
              {t('lesson.daily.cheer')}
            </p>
          </div>
        ) : null}
      </div>

      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-6 sm:px-6">
        {error ? (
          <div className="clay flex flex-col items-start gap-4 p-6">
            <h1 className="text-title">{t('test.loadError')}</h1>
            <Button onClick={retry}>{t('common.retry')}</Button>
          </div>
        ) : loading || !data ? (
          <div role="status">
            <span className="sr-only">{t('common.loading')}</span>
            <Skeleton className="h-72 w-full rounded-xl" aria-hidden="true" />
          </div>
        ) : phase === 'intro' ? (
          <Intro level={level} size={data.bank.size} pass={data.bank.pass} onStart={start} onExit={exit} />
        ) : phase === 'done' && result ? (
          <ResultView level={level} result={result} baseline={attemptStartRef.current} onAgain={start} onExit={exit} />
        ) : (
          <Question
            key={index}
            question={questions[index] as TestQuestion}
            index={index}
            total={questions.length}
            picked={picked}
            typed={typed}
            onPick={answer}
            onType={answerTyped}
            onNext={next}
          />
        )}
      </main>

      <Dialog open={confirmExit} onOpenChange={(open) => { if (!open) setConfirmExit(false) }}>
        <DialogContent
          showCloseButton={false}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            exitOpenerRef.current?.focus({ preventScroll: true })
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('lesson.exitConfirm.testTitle')}</DialogTitle>
            <DialogDescription>{t('lesson.exitConfirm.testText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmExit(false)}>
              {t('lesson.exitConfirm.stay')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                exitOpenerRef.current = null
                setConfirmExit(false)
                exit()
              }}
            >
              {t('lesson.exitConfirm.leave')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TestHeader({
  title,
  done,
  total,
  today,
  goal,
  streak,
  onExit,
  exitConfirms,
  heading,
}: {
  title: string
  done: number
  total: number
  today: number
  goal: number
  streak: number
  onExit: () => void
  /** Клик по выходу откроет диалог подтверждения (идёт тест): греем чанк по намерению. */
  exitConfirms: boolean
  /**
   * Заголовок активного теста (фаза run) — h1. В интро, ошибке и на итоге h1 рисует тело
   * экрана, а во время загрузки (Skeleton) заголовков h1 на экране нет вовсе.
   */
  heading?: boolean
}) {
  const { t, plural } = useI18n()
  const over = today > goal
  const fillRef = useRef<HTMLElement>(null)
  const model = useRef({ v: 0, target: 0 })

  const { kick } = useLoop((dt, calm) => {
    const m = model.current
    if (m.v === m.target) return false
    m.v = follow(m.v, m.target, dt, 0.25, calm)
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${m.v.toFixed(4)})`
    return m.v !== m.target
  })

  useEffect(() => {
    model.current.target = total > 0 ? Math.min(1, done / total) : 0
    kick()
  }, [done, total, kick])

  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-md">
      {/* Компактная шапка одной строкой: высота h-14 + полоса хода = 63 px на любом экране. */}
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          onClick={onExit}
          aria-label={t('test.exit')}
          title={t('test.exit')}
          {...intentWarm(exitConfirms, preloadDialog)}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Button>
        {heading ? (
          <h1 className="min-w-0 flex-1 truncate text-label font-medium" title={title}>{title}</h1>
        ) : (
          <span className="min-w-0 flex-1 truncate text-label font-medium" title={title}>{title}</span>
        )}
        <span
          className="flex shrink-0 items-center gap-1 rounded-full border bg-card px-1.5 py-1 text-caption"
          title={over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goal', { today, goal })}
        >
          <Ring
            value={Math.min(today, goal)}
            max={goal}
            size={20}
            stroke={4}
            label={over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goalLabel')}
            showValue={false}
          />
          <span className="num font-medium">
            {over ? today : `${today}/${goal}`}
          </span>
        </span>
        <span
          className="flex shrink-0 items-center gap-1 rounded-full border bg-card px-1.5 py-1 text-caption"
          title={t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}
          role="img"
          aria-label={t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}
        >
          <Flame className="size-4 text-gold" aria-hidden="true" />
          <span className="num font-medium">{streak}</span>
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={t('test.progress')}
        aria-valuemin={0}
        aria-valuemax={Math.max(1, total)}
        aria-valuenow={done}
        className="h-1.5 w-full overflow-hidden bg-muted"
      >
        <i ref={fillRef} className="block h-full origin-left bg-primary" style={{ transform: 'scaleX(0)' }} />
      </div>
    </header>
  )
}

function Intro({
  level,
  size,
  pass,
  onStart,
  onExit,
}: {
  level: LevelId
  size: number
  pass: number
  onStart: () => void
  onExit: () => void
}) {
  const { t } = useI18n()
  const { state } = useStore()
  const prev = state.tests[level]
  const rules = [
    { icon: ListChecks, text: t('test.ruleSize', { n: size }) },
    { icon: Target, text: t('test.rulePass', { pct: pass }) },
    { icon: Layers, text: t('test.ruleMix') },
    { icon: Clock, text: t('test.ruleTime') },
  ]

  return (
    <section className="clay clay-raised flex flex-col items-start gap-6 p-6 sm:p-8">
      <div>
        <h1 className="text-title">
          {t('test.title')} {level.toUpperCase()}
        </h1>
        <p className="mt-2 max-w-[65ch] text-muted-foreground">{t('test.intro', { level: level.toUpperCase() })}</p>
      </div>

      <ul className="flex flex-col gap-2">
        {rules.map((rule, i) => {
          const Icon = rule.icon
          return (
            <li key={i} className="flex items-center gap-2">
              <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
              <span>{rule.text}</span>
            </li>
          )
        })}
      </ul>

      {prev ? (
        <p className="num text-caption text-muted-foreground">
          {t('test.previous', { pct: prev.last })} · {t('levels.testBest')}: {prev.best}%
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={onStart}>
          {t('test.start')}
        </Button>
        <Button variant="ghost" size="lg" onClick={onExit}>
          {t('test.result.levels')}
        </Button>
      </div>
    </section>
  )
}

/**
 * После ответа фокус встаёт на «Дальше». Прокручиваем, только если кнопка вне окна:
 * после длинного вопроса она иначе уходит под сгиб, и её приходится искать прокруткой.
 */
function useNextFocus(answered: boolean) {
  const nextRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!answered) return
    const button = nextRef.current
    if (!button) return
    // Фокус остаётся на «Дальше» для клавиатуры.
    button.focus({ preventScroll: true })
    // Если кнопка уже целиком в окне (например, на 360×800 после слота тоста), страницу
    // не двигаем: иначе слот цели дня уезжает под липкую шапку.
    const rect = button.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > window.innerHeight) {
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [answered])

  return nextRef
}

/** Вопрос теста: с выбором варианта или с вводом слова. */
function Question({
  question,
  index,
  total,
  picked,
  typed,
  onPick,
  onType,
  onNext,
}: {
  question: TestQuestion
  index: number
  total: number
  picked: number | null
  typed: string | null
  onPick: (i: number) => void
  onType: (value: string) => void
  onNext: () => void
}) {
  return isTypedQuestion(question) ? (
    <TypedQuestion question={question} index={index} total={total} typed={typed} onType={onType} onNext={onNext} />
  ) : (
    <ChoiceQuestion question={question} index={index} total={total} picked={picked} onPick={onPick} onNext={onNext} />
  )
}

/** Вопрос с выбором варианта: варианты пронумерованы, после ответа отмечается верный. */
function ChoiceQuestion({
  question,
  index,
  total,
  picked,
  onPick,
  onNext,
}: {
  question: ChoiceQuestion
  index: number
  total: number
  picked: number | null
  onPick: (i: number) => void
  onNext: () => void
}) {
  const { lang, t } = useI18n()
  const answered = picked !== null
  const nextRef = useNextFocus(answered)
  const ok = picked === question.correct
  const options = questionOptions(question, lang)
  const kk = 'kk' in question.options

  return (
    <div role="group" aria-label={t('test.stage')} className="clay flex flex-col gap-6 p-5 sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <Badge variant="secondary">{t('test.kind.' + question.kind)}</Badge>
        <span className="num text-caption text-muted-foreground">
          {index + 1} / {total}
        </span>
      </div>

      <p className="break-words text-title">{question.q[lang]}</p>

      <div className="grid gap-3 sm:grid-cols-2">
        {options.map((option, i) => {
          const state = !answered ? undefined : i === question.correct ? 'right' : i === picked ? 'wrong' : undefined
          return (
            <button
              key={i}
              type="button"
              className={cn('option', kk && 'kk')}
              lang={kk ? 'kk' : undefined}
              data-option={i + 1}
              data-state={state}
              disabled={answered}
              aria-pressed={picked === i}
              onClick={() => onPick(i)}
            >
              <span className="num grid size-6 shrink-0 place-items-center rounded-sm border text-caption" aria-hidden="true">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">{option}</span>
              {state === 'right' ? <Check className="size-4 shrink-0 text-success" aria-hidden="true" /> : null}
              {state === 'wrong' ? <X className="size-4 shrink-0 text-destructive" aria-hidden="true" /> : null}
            </button>
          )
        })}
      </div>

      {answered ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('test.correct') : t('test.wrong')}>
            <p className="mt-1">
              <strong className="font-medium">{t('test.why')}:</strong> {question.why[lang]}
            </p>
          </FeedbackPanel>
          <div>
            {/* Поля прокрутки: кнопка не прячется под липкой шапкой и нижней панелью вкладок. */}
            <Button ref={nextRef} onClick={onNext} className="scroll-mt-32 scroll-mb-20 md:scroll-mb-6">
              {index + 1 >= total ? t('test.finish') : t('test.next')}
            </Button>
          </div>
        </>
      ) : null}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {answered ? (ok ? t('test.correct') : t('test.wrong')) + '. ' + question.why[lang] : ''}
      </div>
    </div>
  )
}

/**
 * Словарный вопрос с вводом слова: казахское предложение с пропуском и его перевод.
 * Ученик вписывает пропущенное слово; верный ответ — слово в том виде, в каком оно стоит
 * в предложении. После ответа показываются причина ошибки и пропущенное слово.
 */
export function TypedQuestion({
  question,
  index,
  total,
  typed,
  onType,
  onNext,
}: {
  question: TypedQuestionModel
  index: number
  total: number
  typed: string | null
  onType: (value: string) => void
  onNext: () => void
}) {
  const { lang, t } = useI18n()
  const [value, setValue] = useState(typed ?? '')
  const inputRef = useRef<HTMLInputElement>(null)
  const answered = typed !== null
  const nextRef = useNextFocus(answered)
  const gap = question.typed
  const result = typed === null ? null : explainAnswer(typedTask(question), typed, { lang })
  const ok = result?.ok === true

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (answered || !value.trim()) return
    onType(value)
  }

  return (
    <div role="group" aria-label={t('test.stage')} className="clay flex flex-col gap-6 p-5 sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <Badge variant="secondary">{t('test.kind.' + question.kind)}</Badge>
        <span className="num text-caption text-muted-foreground">
          {index + 1} / {total}
        </span>
      </div>

      <label htmlFor="test-answer" className="break-words text-title">
        {question.q[lang]}
      </label>

      <div>
        <p className="kk break-words text-title" lang="kk">
          {gap.before ? gap.before + ' ' : ''}
          <span
            className={cn(
              'inline-block min-w-20 border-b-2 border-dashed px-2 text-center',
              !answered && 'border-primary',
              answered && (ok ? 'border-success text-success' : 'border-destructive text-destructive'),
            )}
          >
            {answered ? gap.form : '\u00A0'}
          </span>
          {gap.after ? ' ' + gap.after : ''}
        </p>
        <p className="mt-1 text-muted-foreground">{gap[lang]}</p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Input
            id="test-answer"
            ref={inputRef}
            className="kk h-12 text-heading"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={answered}
            lang="kk"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            enterKeyHint="done"
            placeholder={t('lesson.type.placeholder')}
          />
          {answered ? null : <KazakhKeyboard inputRef={inputRef} onInsert={setValue} label={t('lesson.keyboard.label')} />}
        </div>
        {answered ? null : (
          <div>
            <Button type="submit" disabled={!value.trim()}>
              {t('lesson.check')}
            </Button>
          </div>
        )}
      </form>

      {answered ? (
        <>
          <FeedbackPanel tone={ok ? 'ok' : 'bad'} title={ok ? t('test.correct') : t('test.wrong')}>
            {result && !result.ok ? <AnswerHint result={result} /> : null}
            <p className="mt-1">
              <strong className="font-medium">{t('test.why')}:</strong> {question.why[lang]}
            </p>
          </FeedbackPanel>
          <div>
            {/* Поля прокрутки: кнопка не прячется под липкой шапкой и нижней панелью вкладок. */}
            <Button ref={nextRef} onClick={onNext} className="scroll-mt-32 scroll-mb-20 md:scroll-mb-6">
              {index + 1 >= total ? t('test.finish') : t('test.next')}
            </Button>
          </div>
        </>
      ) : null}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {answered
          ? [ok ? t('test.correct') : t('test.wrong'), result && !result.ok ? answerHintText(result, t) : '', question.why[lang]]
              .filter(Boolean)
              .map((part) => part.replace(/[.!?…]$/, ''))
              .join('. ')
          : ''}
      </div>
    </div>
  )
}

/** Сколько тем показывать в итоге до раскрытия списка. */
const TOPICS_PREVIEW = 3
/** Сколько названий новых достижений показывать в итоге; остальные — «и ещё N». */
const SUMMARY_ACHIEVEMENTS_LIMIT = 3

export function ResultView({
  level,
  result,
  baseline,
  onAgain,
  onExit,
}: {
  level: LevelId
  result: Result
  /** Достижения, открытые к началу попытки: в итог попадает только разница с этим снимком. */
  baseline: ReadonlySet<AchievementId>
  onAgain: () => void
  onExit: () => void
}) {
  const { lang, t, plural } = useI18n()
  const course = useCourse()
  const { state } = useStore()
  const today = todayCount(state)
  const goal = state.goal
  const streak = currentStreak(state)
  const left = Math.max(0, goal - today)
  const met = today >= goal
  const over = today > goal
  const passed = result.pct >= TEST_PASS
  const next = nextLevel(level)
  const time = Math.floor(result.seconds / 60) + ':' + String(result.seconds % 60).padStart(2, '0')
  const name = (topic: string): string =>
    course.grammar.find((g) => g.id === topic)?.title[lang] ??
    course.categories.find((c) => c.id === topic)?.name[lang] ??
    t('test.topic.text')
  // Раздел грамматики и тема курса могут называться одинаково: строки с одним названием складываются.
  const topics = (() => {
    const map = new Map<string, { title: string; ok: number; total: number }>()
    for (const item of scoreByTopic(result.questions, result.answers)) {
      const title = name(item.topic)
      const row = map.get(title) ?? { title, ok: 0, total: 0 }
      row.ok += item.ok
      row.total += item.total
      map.set(title, row)
    }
    return Array.from(map.values()).sort((a, b) => a.ok / a.total - b.ok / b.total || b.total - a.total)
  })()
  const [allTopics, setAllTopics] = useState(false)
  const [freshAchievements, setFreshAchievements] = useState<AchievementId[]>([])
  const headingRef = useRef<HTMLHeadingElement>(null)
  const shownTopics = allTopics ? topics : topics.slice(0, TOPICS_PREVIEW)

  // Итог теста, как и итог занятия, показывает новые достижения сам: плашку поверх кнопок
  // гасим, а достижения забираем из журнала объявленных, чтобы они не всплыли на другом экране.
  useEffect(() => {
    window.dispatchEvent(new Event(SUMMARY_OPEN_EVENT))
    // collectNewAchievements помечает новые id объявленными, чтобы плашка не повторила их позже.
    // Достижение, открытое последним ответом, плашка могла уже объявить в фазе вопроса —
    // тогда collect вернёт [], поэтому добавляем всё, что открылось в состоянии за попытку.
    const fresh = collectNewAchievements(state)
    const merged = new Set<AchievementId>(fresh)
    for (const id of unlockedAchievements(state)) if (!baseline.has(id)) merged.add(id)
    const order = (id: AchievementId): number => ACHIEVEMENTS.findIndex((item) => item.id === id)
    const nextIds = Array.from(merged).sort((a, b) => order(a) - order(b))
    if (nextIds.length > 0) setFreshAchievements(nextIds)
  }, [state, baseline])

  // Итог теста объявляется клавиатуре и скринридеру: фокус встаёт на заголовок результата.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  const freshItems = freshAchievements.flatMap((id) => ACHIEVEMENTS.filter((item) => item.id === id))
  const shownAchievements = freshItems.slice(0, SUMMARY_ACHIEVEMENTS_LIMIT)
  const hasAchievements = shownAchievements.length > 0

  return (
    <section
      data-lesson-summary=""
      className={cn(
        'clay clay-raised my-auto flex w-full flex-col items-center text-center',
        // С блоком достижений карточка плотнее: главная кнопка и блок целиком остаются на первом экране.
        hasAchievements ? 'gap-2 p-4 sm:gap-3 sm:p-6' : 'gap-4 p-6 sm:gap-6 sm:p-10',
      )}
    >
      <Ring
        value={result.pct}
        max={100}
        size={hasAchievements ? 88 : 132}
        stroke={hasAchievements ? 9 : 12}
        label={t('test.result.accuracy')}
        valueClassName="text-title"
      />

      <div>
        <h1 ref={headingRef} tabIndex={-1} className="text-title outline-none">
          {t(passed ? 'test.result.passed' : 'test.result.failed', { level: level.toUpperCase() })}
        </h1>
        <p className="mt-1 max-w-[60ch] text-muted-foreground">
          {passed
            ? t('test.result.passedHint', { level: level.toUpperCase() })
            : t('test.result.failedHint', { gap: TEST_PASS - result.pct, pass: TEST_PASS })}
        </p>
      </div>

      <div className="grid w-full max-w-md grid-cols-3 gap-3">
        <StatTile className={cn('items-center text-center', hasAchievements && 'py-2')} value={result.ok + ' / ' + result.total} label={t('test.result.correct')} />
        <StatTile className={cn('items-center text-center', hasAchievements && 'py-2')} value={'+' + (state.xp - result.xp0)} label={t('test.result.xp')} />
        <StatTile className={cn('items-center text-center', hasAchievements && 'py-2')} value={time} label={t('test.result.time')} />
      </div>

      <div className={cn('flex w-full max-w-md flex-col gap-2 rounded-md border bg-card text-sm', hasAchievements ? 'px-3 py-2' : 'p-4')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Ring
              value={Math.min(today, goal)}
              max={goal}
              size={28}
              stroke={5}
              label={over ? t('lesson.daily.goalAriaOver', { today }) : t('lesson.daily.goalLabel')}
              showValue={false}
            />
            <span className="num">
              {over ? t('lesson.daily.progressOver', { today }) : t('lesson.daily.progress', { today, goal })}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Flame className="size-4 text-gold" aria-hidden="true" />
            <span className="num">{t('lesson.daily.streak', { value: plural(streak, 'stats.days') })}</span>
          </span>
        </div>
        <p className="text-caption text-muted-foreground">
          {met ? t('lesson.daily.met') : t('lesson.daily.left', { answers: plural(left, 'common.answers') })}
        </p>
      </div>

      <div data-result-actions="" className="flex w-full max-w-md flex-col items-stretch gap-2 sm:gap-3">
        {passed && next ? (
          <Button size="lg" className="w-full" onClick={() => navigate('/test/' + next)}>
            {t('test.result.next', { level: next.toUpperCase() })}
          </Button>
        ) : (
          <Button size="lg" className="w-full" onClick={onAgain}>
            {t('test.result.again')}
          </Button>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {passed && next ? (
            <Button variant="outline" onClick={onAgain}>
              {t('test.result.again')}
            </Button>
          ) : null}
          <ShareButton
            share={levelTestShare(lang, {
              level: level.toUpperCase(),
              pct: result.pct,
              passed,
              url: siteUrl(window.location.href),
            })}
          />
          <Button variant="ghost" onClick={onExit}>
            {t('test.result.levels')}
          </Button>
        </div>
      </div>

      {hasAchievements ? <SummaryAchievements items={shownAchievements} total={freshItems.length} /> : null}

      <div className="w-full max-w-md text-left">
        <h2 className="text-heading">{t('test.result.topics')}</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {shownTopics.map((topic) => (
            <li key={topic.title} className="flex items-center gap-3">
              <span className="min-w-0 flex-1 break-words text-sm">{topic.title}</span>
              <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <i
                  className="block h-full origin-left rounded-full bg-primary"
                  style={{ transform: `scaleX(${topic.ok / topic.total})` }}
                />
              </span>
              <span className="num w-10 shrink-0 text-right text-caption text-muted-foreground">
                {topic.ok}/{topic.total}
              </span>
            </li>
          ))}
        </ul>
        {topics.length > TOPICS_PREVIEW ? (
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 min-h-11"
            aria-expanded={allTopics}
            onClick={() => setAllTopics((v) => !v)}
          >
            {allTopics ? t('test.result.topicsLess') : t('test.result.topicsAll', { n: topics.length })}
          </Button>
        ) : null}
      </div>
    </section>
  )
}

/**
 * Новые достижения на итоге теста уровня: одно — компактной строкой «Достижение открыто:
 * Название», несколько — списком до трёх названий и «и ещё N», как в карточке итога занятия.
 * Токены те же: bg-gold-soft, text-gold, иконка Trophy.
 */
export function SummaryAchievements({
  items,
  total,
}: {
  items: readonly { id: string; titleKey: string }[]
  total: number
}) {
  const { t } = useI18n()
  if (items.length === 0) return null
  const first = items[0]

  if (items.length === 1 && total === 1) {
    return (
      <div
        data-summary-achievements=""
        role="status"
        className="flex w-full max-w-md items-center justify-center gap-2 rounded-md bg-gold-soft px-3 py-2"
      >
        <Trophy className="size-4 shrink-0 text-gold" aria-hidden="true" />
        <p className="min-w-0 break-words text-caption font-medium text-gold">
          {t('achievements.toast.title')}: <span className="font-semibold">{t(first.titleKey)}</span>
        </p>
      </div>
    )
  }

  return (
    <div
      data-summary-achievements=""
      role="status"
      className="flex w-full max-w-md flex-col items-center gap-0.5 rounded-md bg-gold-soft px-3 py-2"
    >
      <p className="flex items-center gap-1.5 text-caption font-medium text-gold">
        <Trophy className="size-4" aria-hidden="true" />
        {t('lesson.summary.achievements')}
      </p>
      <ul className="flex min-w-0 flex-col gap-0.5">
        {items.map((item) => (
          <li key={item.id} className="break-words text-label font-semibold">
            {t(item.titleKey)}
          </li>
        ))}
      </ul>
      {total > items.length ? (
        <p className="text-caption text-gold">
          {t('achievements.toast.more', { n: total - items.length })}
        </p>
      ) : null}
    </div>
  )
}
