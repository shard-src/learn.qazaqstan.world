import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { SpeakButton } from '@/components/SpeakButton'
import { isGameKey, useFinish, useScore, type GameProps } from '@/components/games/shared'
import { pickWords } from '@/lib/games'
import { shuffle, wordKeys } from '@/lib/tasks'
import type { Word } from '@/lib/types'
import { cn } from '@/lib/utils'

const POOL = 200
/** Сколько держится обратная связь перед следующим вопросом, мс. Таймер на это время не идёт. */
const FEEDBACK_MS = 1200

interface Question {
  word: Word
  options: Word[]
  correct: number
  toKk: boolean
}

function makeQuestion(pool: readonly Word[], rng: () => number = Math.random): Question {
  const word = pool[Math.floor(rng() * pool.length)] as Word
  const keys = new Set(wordKeys(word))
  // Вариант с тем же казахским словом или тем же переводом дал бы второй верный ответ.
  const peers = pool.filter((w) => w.id !== word.id && !wordKeys(w).some((key) => keys.has(key)))
  const options = shuffle([word, ...shuffle(peers).slice(0, 3)])
  return { word, options, correct: options.indexOf(word), toKk: rng() < 0.5 }
}

/** Игра «Скорость»: 60 секунд на выбор верного перевода. */
export function SpeedGame({ words, lang, rounds, onFinish, onScore }: GameProps) {
  const { t, plural } = useI18n()
  const finish = useFinish(onFinish)
  const report = useScore(onScore)
  const pool = useMemo(() => pickWords(words, POOL), [words])
  const [question, setQuestion] = useState(() => makeQuestion(pool))
  const [score, setScore] = useState(0)
  const [streak, setStreak] = useState(0)
  const [left, setLeft] = useState(rounds)
  const [picked, setPicked] = useState<number | null>(null)
  const scoreRef = useRef(0)
  const over = useRef(false)
  const deadline = useRef(0)
  const pausedAt = useRef<number | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef(false)

  useEffect(() => {
    deadline.current = Date.now() + rounds * 1000
    pausedAt.current = null
    const timer = window.setInterval(() => {
      // Пока показана обратная связь, время стоит: ответ не должен отнимать секунды.
      if (pausedAt.current !== null) return
      const rest = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000))
      setLeft(rest)
      if (rest <= 0) {
        window.clearInterval(timer)
        if (!over.current) {
          over.current = true
          finish(scoreRef.current, scoreRef.current * 4, scoreRef.current)
        }
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [finish, rounds])

  const advance = useCallback(() => {
    const stage = stageRef.current
    pendingFocus.current = !!stage && stage.contains(document.activeElement)
    if (pausedAt.current !== null) {
      deadline.current += Date.now() - pausedAt.current
      pausedAt.current = null
    }
    setPicked(null)
    setQuestion(makeQuestion(pool))
  }, [pool])

  // После смены вопроса фокус остаётся в игре: на первом варианте.
  useEffect(() => {
    if (!pendingFocus.current) return
    pendingFocus.current = false
    if (document.querySelector('[role="dialog"]')) return
    stageRef.current?.querySelector<HTMLElement>('[data-option="1"]')?.focus({ preventScroll: true })
  }, [question])

  // Обратная связь держится недолго и сменяется следующим вопросом.
  useEffect(() => {
    if (picked === null) return
    const timer = window.setTimeout(advance, FEEDBACK_MS)
    return () => window.clearTimeout(timer)
  }, [picked, advance])

  // С клавиатуры игра начинается с первого варианта.
  useEffect(() => {
    stageRef.current?.querySelector<HTMLElement>('[data-option="1"]')?.focus({ preventScroll: true })
  }, [])

  const answer = useCallback(
    (i: number) => {
      // Клавиши 1–4 нажимаются и при меньшем числе вариантов: несуществующий вариант не засчитываем.
      if (over.current || left <= 0 || picked !== null || i < 0 || i >= question.options.length) return
      if (Date.now() >= deadline.current) return
      const ok = i === question.correct
      const next = scoreRef.current + (ok ? 1 : 0)
      scoreRef.current = next
      setScore(next)
      report(next)
      setStreak((s) => (ok ? s + 1 : 0))
      pausedAt.current = Date.now()
      setPicked(i)
    },
    [left, picked, question, report],
  )

  // Глобальные клавиши: подписка пересоздаётся при смене answer (новый вопрос/секунда), а не на каждый рендер.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!isGameKey(e)) return
      if (picked !== null) {
        // Enter или пробел на варианте пропускают паузу с обратной связью.
        if (
          (e.key === 'Enter' || e.key === ' ') &&
          e.target instanceof Element &&
          e.target.closest('[data-options]')
        ) {
          e.preventDefault()
          advance()
        }
        return
      }
      if (e.key >= '1' && e.key <= '4') answer(Number(e.key) - 1)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [answer, advance, picked])

  const optionText = (w: Word): string => (question.toKk ? w.kk : w[lang].w)
  const good = picked !== null && picked === question.correct

  return (
    <section ref={stageRef} className="clay flex flex-col gap-5 p-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="num text-caption text-muted-foreground">
          {t('games.speed.time')}: {left} {plural(left, 'games.unit.seconds')}
        </p>
        <p className="num text-caption text-muted-foreground">
          {t('games.speed.streak')}: {streak} · {t('games.speed.score')}: {score}
        </p>
      </div>

      <div
        role="progressbar"
        aria-label={t('games.speed.time')}
        aria-valuemin={0}
        aria-valuemax={rounds}
        aria-valuenow={left}
        className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <i
          className="block h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-linear"
          style={{ transform: `scaleX(${left / rounds})` }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <p
          className={cn('text-display min-w-0 break-words', !question.toKk && 'kk')}
          lang={question.toKk ? undefined : 'kk'}
        >
          {question.toKk ? question.word[lang].w : question.word.kk}
        </p>
        {question.toKk ? null : <SpeakButton text={question.word.kk} wordId={question.word.id} kind="w" className="min-h-11 min-w-11" />}
      </div>

      <div data-options className="grid gap-3 sm:grid-cols-2">
        {question.options.map((option, i) => {
          const state = picked === null ? undefined : i === question.correct ? 'right' : i === picked ? 'wrong' : undefined
          return (
            <div key={option.id} className="flex items-center gap-2">
              <button
                type="button"
                className={cn('option min-w-0 flex-1', question.toKk && 'kk')}
                lang={question.toKk ? 'kk' : undefined}
                data-option={i + 1}
                data-state={state}
                aria-disabled={picked !== null}
                onClick={() => answer(i)}
              >
                <span className="num grid size-6 shrink-0 place-items-center rounded-sm border text-caption" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">{optionText(option)}</span>
              </button>
              {question.toKk ? <SpeakButton text={option.kk} wordId={option.id} kind="w" className="min-h-11 min-w-11" /> : null}
            </div>
          )
        })}
      </div>

      {picked !== null ? (
        <FeedbackPanel tone={good ? 'ok' : 'bad'} title={good ? t('lesson.correct') : t('lesson.wrong')}>
          <p className="mt-1">
            <span className="kk" lang="kk">{question.word.kk}</span> — {question.word[lang].w}
          </p>
        </FeedbackPanel>
      ) : null}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {picked !== null
          ? `${good ? t('lesson.correct') : t('lesson.wrong')}. ${question.word.kk} — ${question.word[lang].w}`
          : ''}
      </div>
    </section>
  )
}
