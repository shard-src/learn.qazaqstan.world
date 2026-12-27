import { useEffect, useMemo, useRef, useState } from 'react'
import { useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { GameEmpty } from '@/components/games/GameEmpty'
import { isGameKey, useFinish, useScore, type GameProps } from '@/components/games/shared'
import { Button } from '@/components/ui/button'
import { sortRound, type SortBucket, type SortMode } from '@/lib/games'
import { cn } from '@/lib/utils'

const MODES: readonly SortMode[] = ['harmony', 'level', 'topic']

/** Игра «Сортировка»: разложить слова по группам. */
export function SortGame({ words, lang, rounds, onFinish, onScore }: GameProps) {
  const { t } = useI18n()
  const course = useCourse()
  const finish = useFinish(onFinish)
  const report = useScore(onScore)
  const [mode, setMode] = useState<SortMode>('harmony')
  const [seed, setSeed] = useState(0)
  const round = useMemo(() => sortRound(mode, words, course.categories, rounds), [mode, words, course, seed, rounds])
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [ok, setOk] = useState(0)
  const stageRef = useRef<HTMLElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef(false)

  const item = round?.items[index]
  const last = !!round && index + 1 >= round.items.length

  const label = (bucket: SortBucket): string =>
    bucket.catId
      ? (course.categories.find((c) => c.id === bucket.catId)?.name[lang] ?? bucket.key)
      : t('games.sort.' + bucket.key)

  const choose = (bucket: number) => {
    // Клавиши 1–3 нажимаются и при двух корзинах: несуществующую корзину не засчитываем.
    if (!item || picked !== null || bucket < 0 || bucket >= (round?.buckets.length ?? 0)) return
    setPicked(bucket)
    const nextOk = ok + (bucket === item.bucket ? 1 : 0)
    setOk(nextOk)
    report(nextOk)
  }

  const next = () => {
    if (picked === null) return
    if (!last) {
      pendingFocus.current = true
      setIndex(index + 1)
      setPicked(null)
      return
    }
    finish(ok, ok * 4, ok)
  }

  // С клавиатуры раунд начинается с первой группы, после ответа фокус — на «Дальше».
  useEffect(() => {
    stageRef.current?.querySelector<HTMLElement>('button[data-option="1"]')?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (picked !== null) nextRef.current?.focus({ preventScroll: true })
  }, [picked])

  useEffect(() => {
    if (!pendingFocus.current) return
    pendingFocus.current = false
    stageRef.current?.querySelector<HTMLElement>('button[data-option="1"]')?.focus({ preventScroll: true })
  }, [index])

  const switchMode = (nextMode: SortMode) => {
    setMode(nextMode)
    setSeed((n) => n + 1)
    setIndex(0)
    setPicked(null)
    setOk(0)
    report(0)
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!isGameKey(e)) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.key === 'Enter' && tag !== 'BUTTON' && picked !== null) {
        e.preventDefault()
        next()
      } else if (e.key >= '1' && e.key <= '3') {
        choose(Number(e.key) - 1)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  if (!round || !item) return <GameEmpty gameId="sort" />

  const good = picked === item.bucket
  const answerLabel = label(round.buckets[item.bucket] as SortBucket)

  return (
    <section ref={stageRef} className="clay flex flex-col gap-6 p-5 sm:p-8">
      <div role="group" aria-label={t('games.sort.mode')} className="flex flex-wrap gap-2">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => switchMode(m)}
            className={cn(
              'min-h-9 rounded-full border px-3 py-1.5 text-caption font-medium',
              mode === m ? 'border-primary bg-accent text-accent-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t('games.sort.mode.' + m)}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption text-muted-foreground">{t('games.sort.keys', { n: round.buckets.length })}</p>
        <span className="num text-caption text-muted-foreground">
          {index + 1} / {round.items.length}
        </span>
      </div>

      <div>
        <p className="kk text-display" lang="kk">{item.word.kk}</p>
        <p className="mt-1 text-muted-foreground">{item.word[lang].w}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {round.buckets.map((bucket, i) => {
          const state = picked === null ? undefined : i === item.bucket ? 'right' : i === picked ? 'wrong' : undefined
          return (
            <button
              key={bucket.key}
              type="button"
              className="option"
              data-option={i + 1}
              data-state={state}
              disabled={picked !== null}
              aria-pressed={picked === i}
              onClick={() => choose(i)}
            >
              <span className="num grid size-6 shrink-0 place-items-center rounded-sm border text-caption" aria-hidden="true">
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">{label(bucket)}</span>
            </button>
          )
        })}
      </div>

      {picked !== null ? (
        <>
          <FeedbackPanel tone={good ? 'ok' : 'bad'} title={good ? t('lesson.correct') : t('lesson.wrong')}>
            <p className="mt-1">
              <span className="kk" lang="kk">{item.word.kk}</span> — {answerLabel}
            </p>
          </FeedbackPanel>
          <div>
            <Button ref={nextRef} onClick={next}>
              {last ? t('common.finish') : t('common.next')}
            </Button>
          </div>
        </>
      ) : null}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {picked !== null ? (good ? t('lesson.correct') : t('lesson.wrong')) + '. ' + answerLabel : ''}
      </div>
    </section>
  )
}
