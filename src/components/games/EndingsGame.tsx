import { useEffect, useMemo, useState } from 'react'
import { dataClient, useAsync, useCourse } from '@/app/data'
import { useI18n } from '@/app/i18n'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { useFinish, type GameProps } from '@/components/games/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { shuffle } from '@/lib/tasks'

const ROUND = 10

/** Игра «Окончания»: подобрать окончание к основе слова. */
export function EndingsGame({ onFinish }: GameProps) {
  const { lang, t } = useI18n()
  const course = useCourse()
  const finish = useFinish(onFinish)
  const { data, loading, error, retry } = useAsync(() => dataClient.endingsDrill(), [])
  const items = useMemo(() => shuffle(data?.items ?? []).slice(0, ROUND), [data])
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [ok, setOk] = useState(0)

  const item = items[index]
  const options = useMemo(() => shuffle(item ? [item.ending, ...item.wrong] : []), [item])
  const last = index + 1 >= items.length

  const answer = (i: number) => {
    if (!item || picked !== null) return
    setPicked(i)
    if (options[i] === item.ending) setOk((n) => n + 1)
  }

  const next = () => {
    if (picked === null) return
    if (!last) {
      setIndex(index + 1)
      setPicked(null)
      return
    }
    finish(ok, ok * 5)
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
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

  if (loading) return <Skeleton className="h-72 w-full rounded-xl" />

  if (error || !item) {
    return (
      <div className="clay flex flex-col items-start gap-4 p-6">
        <h1 className="text-title">{t('games.loadError')}</h1>
        <Button onClick={retry}>{t('common.retry')}</Button>
      </div>
    )
  }

  const good = picked !== null && options[picked] === item.ending
  const rule = course.grammar.find((g) => g.id === item.rule)?.title[lang] ?? item.rule

  return (
    <section className="clay flex flex-col gap-6 p-5 sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <Badge variant="secondary">{t('games.name.endings')}</Badge>
        <span className="num text-caption text-muted-foreground">
          {index + 1} / {items.length}
        </span>
      </div>

      <div>
        <p className="kk text-display">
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
          <FeedbackPanel ok={good} title={good ? t('lesson.correct') : t('lesson.wrong')}>
            <p className="mt-1">
              <span className="kk">{item.word}</span> — {item[lang]}
            </p>
            <p className="mt-1 text-caption text-muted-foreground">
              {t('games.endings.rule')}: {rule}
            </p>
          </FeedbackPanel>
          <div>
            <Button onClick={next}>{last ? t('common.finish') : t('common.next')}</Button>
          </div>
        </>
      ) : null}

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {picked !== null ? (good ? t('lesson.correct') : t('lesson.wrong')) + '. ' + item.word : ''}
      </div>
    </section>
  )
}
