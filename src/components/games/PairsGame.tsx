import { Check } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '@/app/i18n'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { useFinish, useScore, type GameProps } from '@/components/games/shared'
import { pickWords } from '@/lib/games'
import { shuffle } from '@/lib/tasks'
import { cn } from '@/lib/utils'

interface Card {
  id: number
  wordId: string
  text: string
  kk: boolean
}

/** Игра «Пары»: соединить казахские слова с переводом за меньшее число ходов. */
export function PairsGame({ words, lang, rounds, onFinish, onScore }: GameProps) {
  const { t } = useI18n()
  const finish = useFinish(onFinish)
  const report = useScore(onScore)
  const cards = useMemo<Card[]>(() => {
    const list: Card[] = []
    pickWords(words, rounds).forEach((w, i) => {
      list.push({ id: i * 2, wordId: w.id, text: w.kk, kk: true })
      list.push({ id: i * 2 + 1, wordId: w.id, text: w[lang].w, kk: false })
    })
    return shuffle(list)
  }, [words, lang, rounds])
  const total = cards.length / 2

  const [open, setOpen] = useState<number[]>([])
  const [matched, setMatched] = useState<ReadonlySet<string>>(new Set())
  const [moves, setMoves] = useState(0)
  const [wrong, setWrong] = useState<number[] | null>(null)
  // Верная пара для последней ошибки: остаётся на экране, пока игрок не выберет карточку снова.
  const [hint, setHint] = useState<{ kk: Card; tr: Card } | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  // Неверная пара показывается полсекунды и снова закрывается.
  useEffect(() => {
    if (!wrong) return
    const timer = window.setTimeout(() => {
      setWrong(null)
      setOpen([])
    }, 600)
    return () => window.clearTimeout(timer)
  }, [wrong])

  // Найденная пара карточек блокируется: если фокус был на ней, он переходит к следующей карточке.
  useEffect(() => {
    const grid = gridRef.current
    if (!grid || matched.size === 0 || matched.size >= total) return
    // Фокус на активной карточке сохраняем; заблокированная карточка теряет фокус.
    const active = document.activeElement
    if (active instanceof HTMLButtonElement && !active.disabled && grid.contains(active)) return
    grid.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [matched, total])

  // С клавиатуры игра начинается с первой карточки.
  useEffect(() => {
    gridRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [])

  const pick = (card: Card) => {
    if (wrong || matched.has(card.wordId) || open.includes(card.id)) return
    const first = cards.find((c) => c.id === open[0])
    // Выбор слова на той же стороне заменяет прежний выбор.
    if (!first || first.kk === card.kk) {
      setHint(null)
      setOpen([card.id])
      return
    }
    const nextMoves = moves + 1
    setMoves(nextMoves)
    if (first.wordId === card.wordId) {
      const next = new Set(matched)
      next.add(card.wordId)
      setMatched(next)
      setOpen([])
      setHint(null)
      report(next.size)
      if (next.size >= total) finish(nextMoves, Math.max(10, 60 - (nextMoves - total) * 5), next.size)
      return
    }
    // При ошибке показываем верную пару: казахское слово и его настоящий перевод.
    const kkCard = first.kk ? first : card
    const trCard = cards.find((c) => c.wordId === kkCard.wordId && !c.kk)
    setHint(trCard ? { kk: kkCard, tr: trCard } : null)
    setWrong([first.id, card.id])
  }

  return (
    <section className="clay flex flex-col gap-5 p-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption text-muted-foreground">{t('games.pairs.hint')}</p>
        <p className="num text-caption text-muted-foreground">
          {t('games.pairs.left', { n: Math.max(0, total - matched.size) })} · {t('games.pairs.moves')}: {moves}
        </p>
      </div>

      <div ref={gridRef} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cards.map((card) => {
          const isMatched = matched.has(card.wordId)
          const isWrong = wrong?.includes(card.id) ?? false
          const isOpen = open.includes(card.id) || isWrong
          return (
            <button
              key={card.id}
              type="button"
              className={cn(
                'word-block min-h-16 justify-center whitespace-normal px-3 py-2 text-center',
                card.kk && 'kk',
                isOpen && !isMatched && !isWrong && 'border-primary bg-accent',
              )}
              lang={card.kk ? 'kk' : undefined}
              data-state={isMatched ? 'right' : isWrong ? 'wrong' : undefined}
              aria-pressed={isOpen}
              disabled={isMatched}
              onClick={() => pick(card)}
            >
              {card.text}
              {isMatched ? <Check className="ml-1 size-4 text-success" aria-hidden="true" /> : null}
            </button>
          )
        })}
      </div>

      {hint ? (
        <FeedbackPanel tone="bad" title={t('lesson.wrong')}>
          <p className="mt-1">
            <span className="kk" lang="kk">{hint.kk.text}</span> — {hint.tr.text}
          </p>
        </FeedbackPanel>
      ) : null}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {hint ? `${t('lesson.wrong')}. ${hint.kk.text} — ${hint.tr.text}` : ''}
      </div>
    </section>
  )
}
