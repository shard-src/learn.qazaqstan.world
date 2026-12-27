import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { useStore } from '@/app/store'
import { Blocks } from '@/components/Blocks'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { GameEmpty } from '@/components/games/GameEmpty'
import { isGameKey, useFinish, useScore, type GameProps } from '@/components/games/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { isAssemblable, pickWords, scramble } from '@/lib/games'
import { gradeWord } from '@/lib/store'
import type { Word } from '@/lib/types'

/** Игра «Собери слово»: собрать казахское слово из букв по переводу. */
export function AssembleGame({ words, lang, rounds, onFinish, onScore }: GameProps) {
  const { t } = useI18n()
  const { update } = useStore()
  const finish = useFinish(onFinish)
  const report = useScore(onScore)
  const list = useMemo(() => pickWords(words.filter((w) => isAssemblable(w.kk)), rounds), [words, rounds])
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState<number[]>([])
  const [checked, setChecked] = useState<boolean | null>(null)
  const [ok, setOk] = useState(0)
  // Слово оценивается один раз: второй клик до перерисовки не должен дать второй ответ.
  const answered = useRef(false)
  const stageRef = useRef<HTMLElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef(false)

  const word = list[index] as Word | undefined
  const bank = useMemo(() => scramble(word?.kk ?? '').map((text) => ({ text })), [word])
  const last = index + 1 >= list.length

  const change = (next: number[]) => {
    if (!word || checked !== null || answered.current) return
    setAnswer(next)
    if (next.length < bank.length) return
    answered.current = true
    const good = next.map((i) => bank[i]?.text ?? '').join('') === word.kk
    setChecked(good)
    if (good) {
      const nextOk = ok + 1
      setOk(nextOk)
      report(nextOk)
    }
    update((s) => gradeWord(s, word.id, good))
  }

  const skip = () => {
    if (!word || checked !== null || answered.current) return
    answered.current = true
    setChecked(false)
    update((s) => gradeWord(s, word.id, false))
  }

  const next = () => {
    if (checked === null) return
    if (!last) {
      pendingFocus.current = true
      setIndex(index + 1)
      setAnswer([])
      setChecked(null)
      answered.current = false
      return
    }
    finish(ok, ok * 5, ok)
  }

  // С клавиатуры игра начинается с первого блока.
  useEffect(() => {
    stageRef.current?.querySelector<HTMLButtonElement>('button.word-block:not(:disabled)')?.focus({ preventScroll: true })
  }, [])

  // После ответа фокус — на главной кнопке «Дальше», после смены раунда — на первом блоке.
  useEffect(() => {
    if (checked !== null) nextRef.current?.focus({ preventScroll: true })
  }, [checked])

  useEffect(() => {
    if (!pendingFocus.current) return
    pendingFocus.current = false
    stageRef.current?.querySelector<HTMLButtonElement>('button.word-block:not(:disabled)')?.focus({ preventScroll: true })
  }, [index])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!isGameKey(e)) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (e.key === 'Enter' && tag !== 'BUTTON' && checked !== null) {
        e.preventDefault()
        next()
      }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })

  const marks = checked === null ? undefined : answer.map(() => (checked ? ('right' as const) : ('wrong' as const)))

  if (!word) return <GameEmpty gameId="assemble" />

  return (
    <section ref={stageRef} className="clay flex flex-col gap-5 p-5 sm:p-8">
      <div className="flex items-center justify-between gap-3">
        <Badge variant="secondary">{t('games.name.assemble')}</Badge>
        <span className="num text-caption text-muted-foreground">
          {index + 1} / {list.length}
        </span>
      </div>

      <div>
        <p className="text-caption text-muted-foreground">{t('lesson.type.prompt')}</p>
        <p className="text-title">{word[lang].w}</p>
      </div>

      <div className="[&_.word-block]:min-w-11">
        <Blocks
          bank={bank}
          answer={answer}
          onChange={change}
          checked={checked !== null}
          marks={marks}
          labels={{
            answer: t('lesson.blocks.answer'),
            bank: t('lesson.blocks.bank'),
            empty: t('lesson.blocks.empty'),
            keys: t('games.assemble.hint'),
            right: t('lesson.right'),
            wrong: t('lesson.wrong'),
          }}
        />
      </div>

      {checked !== null ? (
        <FeedbackPanel tone={checked ? 'ok' : 'bad'} title={checked ? t('lesson.correct') : t('lesson.wrong')}>
          <p className="mt-1">
            <span className="kk" lang="kk">{word.kk}</span> — {word[lang].w}
          </p>
          <p className="text-muted-foreground">
            <span className="kk" lang="kk">{word.ex}</span> — {word[lang].ex}
          </p>
        </FeedbackPanel>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button variant="ghost" onClick={skip} disabled={checked !== null}>
          {t('games.assemble.skip')}
        </Button>
        <Button ref={nextRef} onClick={next} disabled={checked === null}>
          {last ? t('common.finish') : t('common.next')}
        </Button>
      </div>
    </section>
  )
}
