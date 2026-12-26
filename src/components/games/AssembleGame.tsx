import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { useStore } from '@/app/store'
import { Blocks } from '@/components/Blocks'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { useFinish, type GameProps } from '@/components/games/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { isAssemblable, pickWords, scramble } from '@/lib/games'
import { gradeWord } from '@/lib/store'
import type { Word } from '@/lib/types'

const ROUND = 8

/** Игра «Собери слово»: собрать казахское слово из букв по переводу. */
export function AssembleGame({ words, lang, onFinish }: GameProps) {
  const { t } = useI18n()
  const { update } = useStore()
  const finish = useFinish(onFinish)
  const list = useMemo(() => pickWords(words.filter((w) => isAssemblable(w.kk)), ROUND), [words])
  const [index, setIndex] = useState(0)
  const [answer, setAnswer] = useState<number[]>([])
  const [checked, setChecked] = useState<boolean | null>(null)
  const [ok, setOk] = useState(0)

  const word = list[index] as Word
  const bank = useMemo(() => scramble(word.kk).map((text) => ({ text })), [word])
  const last = index + 1 >= list.length

  const change = (next: number[]) => {
    if (checked !== null) return
    setAnswer(next)
    if (next.length < bank.length) return
    const good = next.map((i) => bank[i]?.text ?? '').join('') === word.kk
    setChecked(good)
    if (good) setOk((n) => n + 1)
    update((s) => gradeWord(s, word.id, good))
  }

  const skip = () => {
    if (checked !== null) return
    setChecked(false)
    update((s) => gradeWord(s, word.id, false))
  }

  const next = () => {
    if (checked === null) return
    if (!last) {
      setIndex(index + 1)
      setAnswer([])
      setChecked(null)
      return
    }
    finish(ok, ok * 5)
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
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

  return (
    <section className="clay flex flex-col gap-5 p-5 sm:p-8">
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

      <div className="flex flex-wrap gap-3">
        {checked === null ? (
          <Button variant="ghost" onClick={skip}>
            {t('games.assemble.skip')}
          </Button>
        ) : (
          <Button onClick={next}>{last ? t('common.finish') : t('common.next')}</Button>
        )}
      </div>

      {checked !== null ? (
        <FeedbackPanel ok={checked} title={checked ? t('lesson.correct') : t('lesson.wrong')}>
          <p className="mt-1">
            <span className="kk">{word.kk}</span> — {word[lang].w}
          </p>
          <p className="text-muted-foreground">
            <span className="kk">{word.ex}</span> — {word[lang].ex}
          </p>
        </FeedbackPanel>
      ) : null}
    </section>
  )
}
