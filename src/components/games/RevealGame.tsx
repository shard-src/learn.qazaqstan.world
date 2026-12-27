import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { GameEmpty } from '@/components/games/GameEmpty'
import { KazakhText } from '@/components/grammar/kazakh'
import { isGameKey, useFinish, useScore, type GameProps } from '@/components/games/shared'
import { Button } from '@/components/ui/button'
import { pickWords } from '@/lib/games'
import type { Word } from '@/lib/types'
import { cn } from '@/lib/utils'

const MAX_MISTAKES = 6
const ALPHABET = Array.from('АӘБВГҒДЕЁЖЗИЙКҚЛМНҢОӨПРСТУҰҮФХҺЦЧШЩЪЫІЬЭЮЯ')
const WORD_RE = /^[А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі]{4,9}$/

/** Игра «Открой слово»: отгадать слово по буквам, зная перевод. */
export function RevealGame({ words, lang, rounds, onFinish, onScore }: GameProps) {
  const { t } = useI18n()
  const finish = useFinish(onFinish)
  const report = useScore(onScore)
  const list = useMemo(() => pickWords(words.filter((w) => WORD_RE.test(w.kk)), rounds), [words, rounds])
  const [index, setIndex] = useState(0)
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set())
  const [tried, setTried] = useState<ReadonlySet<string>>(new Set())
  const [mistakes, setMistakes] = useState(0)
  const [state, setState] = useState<'play' | 'won' | 'lost' | 'gaveUp'>('play')
  const [ok, setOk] = useState(0)
  const [message, setMessage] = useState('')
  const stageRef = useRef<HTMLElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef(false)

  const word = list[index] as Word | undefined
  const letters = Array.from((word?.kk ?? '').toUpperCase())
  const last = index + 1 >= list.length

  const guess = (letter: string) => {
    if (state !== 'play' || tried.has(letter)) return
    const nextTried = new Set(tried)
    nextTried.add(letter)
    setTried(nextTried)
    if (letters.includes(letter)) {
      const next = new Set(opened)
      letters.forEach((l, i) => {
        if (l === letter) next.add(i)
      })
      setOpened(next)
      setMessage(t('games.reveal.hit', { l: letter }))
      if (next.size >= letters.length) {
        setState('won')
        const nextOk = ok + 1
        setOk(nextOk)
        report(nextOk)
        setMessage(t('games.reveal.won'))
      }
      return
    }
    const count = mistakes + 1
    setMistakes(count)
    setMessage(t('games.reveal.miss', { l: letter }))
    if (count >= MAX_MISTAKES) {
      setState('lost')
      setMessage(t('games.reveal.lost'))
    }
  }

  const giveUp = () => {
    if (state !== 'play') return
    setState('gaveUp')
    setMessage(t('games.reveal.gaveUp'))
  }

  const next = () => {
    if (state === 'play') return
    if (last) {
      finish(ok, ok * 6, ok)
      return
    }
    pendingFocus.current = true
    setIndex(index + 1)
    setOpened(new Set())
    setTried(new Set())
    setMistakes(0)
    setState('play')
    setMessage('')
  }

  // С клавиатуры раунд начинается с первой буквы, после исхода — на «Дальше».
  useEffect(() => {
    stageRef.current?.querySelector<HTMLElement>('button[data-letter]')?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (state !== 'play') nextRef.current?.focus({ preventScroll: true })
  }, [state])

  useEffect(() => {
    if (!pendingFocus.current) return
    pendingFocus.current = false
    stageRef.current?.querySelector<HTMLElement>('button[data-letter]')?.focus({ preventScroll: true })
  }, [index])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!isGameKey(e)) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.key === 'Enter' && tag !== 'BUTTON' && state !== 'play') {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  if (!word) return <GameEmpty gameId="reveal" />

  return (
    <section ref={stageRef} className="clay flex flex-col gap-6 p-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="num text-caption text-muted-foreground">
          {index + 1} / {list.length}
        </p>
        <p className="num text-caption text-muted-foreground">
          {t('games.reveal.left', { n: MAX_MISTAKES - mistakes })}
        </p>
      </div>

      <div>
        <p className="text-title">{word[lang].w}</p>
        <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden="true">
          {letters.map((letter, i) => {
            const shown = opened.has(i) || state === 'lost' || state === 'gaveUp'
            return (
              <span
                key={i}
                className={cn(
                  'kk grid size-10 place-items-center rounded-md border text-lg',
                  shown ? 'border-primary bg-accent' : 'border-dashed bg-sunken/60',
                )}
                lang="kk"
              >
                {shown ? letter : ''}
              </span>
            )
          })}
        </div>
      </div>

      {/* 5/8/11 колонок: на 360 px каждая кнопка не меньше 44 px, зазор — 8 px. */}
      <div className="grid grid-cols-5 gap-2 sm:grid-cols-8 md:grid-cols-11">
        {ALPHABET.map((letter) => {
          const used = tried.has(letter)
          const hit = used && letters.includes(letter)
          // Не disabled: нажатая буква не отбирает фокус у клавиатуры, повторы отсекает guess.
          return (
            <button
              key={letter}
              type="button"
              className="word-block kk min-h-11 min-w-touch justify-center px-0"
              lang="kk"
              data-letter={letter}
              data-state={used ? (hit ? 'right' : 'wrong') : undefined}
              aria-disabled={used || state !== 'play'}
              aria-label={letter}
              onClick={() => guess(letter)}
            >
              {letter}
            </button>
          )
        })}
      </div>

      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={cn('min-h-5 text-caption text-muted-foreground', state !== 'play' && 'sr-only')}
      >
        <KazakhText text={message} />
      </p>

      {state !== 'play' ? (
        <FeedbackPanel
          tone={state === 'won' ? 'ok' : 'bad'}
          title={state === 'won' ? t('games.reveal.won') : state === 'gaveUp' ? t('games.reveal.gaveUp') : t('games.reveal.lost')}
        >
          <p className="mt-1">
            <span className="kk" lang="kk">{word.kk}</span> — {word[lang].w}
          </p>
          <p className="text-muted-foreground">
            <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
          </p>
        </FeedbackPanel>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button variant="ghost" onClick={giveUp} disabled={state !== 'play'}>
          {t('games.reveal.skip')}
        </Button>
        <Button ref={nextRef} onClick={next} disabled={state === 'play'}>
          {last ? t('common.finish') : t('common.next')}
        </Button>
      </div>
    </section>
  )
}
