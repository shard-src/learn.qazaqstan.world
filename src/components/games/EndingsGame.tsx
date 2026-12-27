import { useEffect, useMemo, useRef, useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { GameEmpty } from '@/components/games/GameEmpty'
import { isGameKey, useFinish, useScore, type GameProps } from '@/components/games/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { shuffle } from '@/lib/tasks'
import type { EndingItem } from '@/lib/types'

/** Какая буква основы меняется в готовом слове: кітап + -ым → кітабым (п → б). */
function stemShift(item: EndingItem): { from: string; to: string } | null {
  const stem = Array.from(item.stem)
  const word = Array.from(item.word)
  const i = stem.findIndex((ch, k) => ch !== word[k])
  if (i < 0) return null
  const from = stem[i] ?? ''
  const to = word[i] ?? ''
  return from && to ? { from, to } : null
}

/** Игра «Окончания»: подобрать окончание к основе слова. */
export function EndingsGame({ rounds, onFinish, onScore }: GameProps) {
  const { lang, t } = useI18n()
  const course = useCourse()
  const finish = useFinish(onFinish)
  const report = useScore(onScore)
  const { data, loading, error, retry } = useAsync((signal) => dataClient.endingsDrill(signal), [])
  const items = useMemo(() => shuffle(data?.items ?? []).slice(0, rounds), [data, rounds])
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [ok, setOk] = useState(0)
  const stageRef = useRef<HTMLElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef(false)
  const started = useRef(false)

  const item = items[index]
  const options = useMemo(() => shuffle(item ? [item.ending, ...item.wrong] : []), [item])
  const last = index + 1 >= items.length

  const answer = (i: number) => {
    if (!item || picked !== null || i < 0 || i >= options.length) return
    setPicked(i)
    const nextOk = ok + (options[i] === item.ending ? 1 : 0)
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
    finish(ok, ok * 5, ok)
  }

  // С клавиатуры раунд начинается с первого варианта (после загрузки данных), после ответа фокус — на «Дальше».
  useEffect(() => {
    if (!item || started.current) return
    started.current = true
    stageRef.current?.querySelector<HTMLElement>('button[data-option="1"]')?.focus({ preventScroll: true })
  }, [item])

  useEffect(() => {
    if (picked !== null) nextRef.current?.focus({ preventScroll: true })
  }, [picked])

  useEffect(() => {
    if (!pendingFocus.current) return
    pendingFocus.current = false
    stageRef.current?.querySelector<HTMLElement>('button[data-option="1"]')?.focus({ preventScroll: true })
  }, [index])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!isGameKey(e)) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.key === 'Enter' && tag !== 'BUTTON' && picked !== null) {
        e.preventDefault()
        next()
      } else if (e.key >= '1' && e.key <= '4') {
        answer(Number(e.key) - 1)
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  if (loading) {
    return (
      <div role="status">
        <span className="sr-only">{t('common.loading')}</span>
        <Skeleton className="h-72 w-full rounded-xl" aria-hidden="true" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="clay flex flex-col items-start gap-4 p-6">
        {/* h2, а не h1: заголовок игры в шапке GamePlay уже h1, на экране должен быть один h1. */}
        <h2 className="text-title">{t('games.loadError')}</h2>
        <Button onClick={retry}>{t('common.retry')}</Button>
      </div>
    )
  }

  if (!item) return <GameEmpty gameId="endings" />

  const good = picked !== null && options[picked] === item.ending
  const verdict = good ? t('lesson.correct') : t('lesson.wrong')
  // «Верно!» уже с восклицательным знаком — не добавляем вторую точку.
  const verdictEnd = /[.!?…]$/.test(verdict) ? ' ' : '. '
  const rule = course.grammar.find((g) => g.id === item.rule)?.title[lang] ?? item.rule
  const shift = stemShift(item)

  return (
    <section ref={stageRef} className="clay flex flex-col gap-6 p-5 sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <Badge variant="secondary">{t('games.name.endings')}</Badge>
        <span className="num text-caption text-muted-foreground">
          {index + 1} / {items.length}
        </span>
      </div>

      <div>
        <p className="kk text-display" lang="kk">
          {item.stem}
          <span className="text-primary">___</span>
        </p>
        <p className="mt-1 text-muted-foreground">{item[lang]}</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {options.map((option, i) => {
          const state = picked === null ? undefined : option === item.ending ? 'right' : i === picked ? 'wrong' : undefined
          return (
            <button
              key={option}
              type="button"
              className="option kk justify-center"
              lang="kk"
              data-option={i + 1}
              data-state={state}
              disabled={picked !== null}
              aria-pressed={picked === i}
              onClick={() => answer(i)}
            >
              {option}
            </button>
          )
        })}
      </div>

      {picked !== null ? (
        <>
          <FeedbackPanel tone={good ? 'ok' : 'bad'} title={good ? t('lesson.correct') : t('lesson.wrong')}>
            <p className="mt-1">
              <span className="kk" lang="kk">{item.word}</span> — {item[lang]}
            </p>
            <p className="kk mt-1" lang="kk">
              {item.stem} + {item.ending} → {item.word}
            </p>
            {shift ? (
              <p className="mt-1 text-caption text-muted-foreground">
                {t('games.endings.stemChange')}{' '}
                <span lang="kk">{shift.from}</span> → <span lang="kk">{shift.to}</span>
              </p>
            ) : null}
            <p className="mt-1 text-caption text-muted-foreground">
              {t('games.endings.rule')}: {rule}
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
        {picked !== null ? (
          <>
            {verdict}
            {verdictEnd}
            <span lang="kk">{item.word}</span>
            {shift ? (
              <>
                {'. '}
                {t('games.endings.stemChange')}{' '}
                <span lang="kk">{shift.from}</span> → <span lang="kk">{shift.to}</span>
              </>
            ) : (
              '.'
            )}
          </>
        ) : null}
      </div>
    </section>
  )
}
