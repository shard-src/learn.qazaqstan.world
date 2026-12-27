import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { isGameKey, useFinish, useScore, type GameProps } from '@/components/games/shared'
import { pickWords } from '@/lib/games'
import { shuffle, wordKeys } from '@/lib/tasks'
import type { Word } from '@/lib/types'
import { cn } from '@/lib/utils'

const POOL = 200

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
  const scoreRef = useRef(0)
  const over = useRef(false)

  useEffect(() => {
    const end = Date.now() + rounds * 1000
    const timer = window.setInterval(() => {
      const rest = Math.max(0, Math.ceil((end - Date.now()) / 1000))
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

  const answer = useCallback(
    (i: number) => {
      // Клавиши 1–4 нажимаются и при меньшем числе вариантов: несуществующий вариант не засчитываем.
      if (over.current || left <= 0 || i < 0 || i >= question.options.length) return
      const ok = i === question.correct
      const next = scoreRef.current + (ok ? 1 : 0)
      scoreRef.current = next
      setScore(next)
      report(next)
      setStreak((s) => (ok ? s + 1 : 0))
      setQuestion(makeQuestion(pool))
    },
    [left, pool, question, report],
  )

  // Глобальные клавиши: подписка пересоздаётся при смене answer (новый вопрос/секунда), а не на каждый рендер.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!isGameKey(e)) return
      if (e.key >= '1' && e.key <= '4') answer(Number(e.key) - 1)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [answer])

  const optionText = (w: Word): string => (question.toKk ? w.kk : w[lang].w)

  return (
    <section className="clay flex flex-col gap-5 p-5 sm:p-8">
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

      <p className={cn('text-display', !question.toKk && 'kk')} lang={question.toKk ? undefined : 'kk'}>
        {question.toKk ? question.word[lang].w : question.word.kk}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        {question.options.map((option, i) => (
          <button
            key={option.id}
            type="button"
            className={cn('option', question.toKk && 'kk')}
            lang={question.toKk ? 'kk' : undefined}
            data-option={i + 1}
            onClick={() => answer(i)}
          >
            <span className="num grid size-6 shrink-0 place-items-center rounded-sm border text-caption" aria-hidden="true">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1">{optionText(option)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
