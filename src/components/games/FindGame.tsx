import { Check } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useI18n } from '@/app/i18n'
import { FeedbackPanel } from '@/components/ExplainPanel'
import { GameEmpty } from '@/components/games/GameEmpty'
import { useFinish, useScore, type GameProps } from '@/components/games/shared'
import { buildGrid, lineCells, pickWords, placementAt, type Cell, type Grid } from '@/lib/games'
import type { Word } from '@/lib/types'
import { cn } from '@/lib/utils'

const WORD_RE = /^[А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі]{3,7}$/

/** Сторона сетки: чем больше слов в партии, тем больше поле. */
function gridSize(rounds: number): number {
  return rounds >= 6 ? 9 : 8
}

/** Подбирает слова и сетку; если слова не помещаются, берёт меньше. */
function makeRound(words: readonly Word[], rounds: number): { grid: Grid | null; list: Word[] } {
  const pool = words.filter((w) => WORD_RE.test(w.kk))
  const size = gridSize(rounds)
  for (let count = rounds; count >= 3; count--) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const list = pickWords(pool, count)
      const grid = list.length >= 3 ? buildGrid(list.map((w) => w.kk), size) : null
      if (grid) return { grid, list }
    }
  }
  return { grid: null, list: [] }
}

/** Игра «Найди слова»: найти казахские слова в сетке букв. */
export function FindGame({ words, lang, rounds, onFinish, onScore }: GameProps) {
  const { t, plural } = useI18n()
  const finish = useFinish(onFinish)
  const report = useScore(onScore)
  const { grid, list } = useMemo(() => makeRound(words, rounds), [words, rounds])
  const size = grid?.size ?? gridSize(rounds)
  const [found, setFound] = useState<ReadonlySet<string>>(new Set())
  const [start, setStart] = useState<Cell | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [focus, setFocus] = useState(0)
  const [miss, setMiss] = useState(false)
  const startedAt = useRef(Date.now())
  const over = useRef(false)
  const gridRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!over.current) setSeconds(Math.floor((Date.now() - startedAt.current) / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  // С клавиатуры сетка начинается с первой клетки.
  useEffect(() => {
    gridRef.current?.querySelector<HTMLElement>('[data-cell="0"]')?.focus({ preventScroll: true })
  }, [])

  const foundCells = useMemo(() => {
    const set = new Set<string>()
    if (!grid) return set
    for (const p of grid.placements) {
      if (!found.has(p.word)) continue
      for (const cell of p.cells) set.add(cell.r + ':' + cell.c)
    }
    return set
  }, [grid, found])

  const pick = (cell: Cell) => {
    if (over.current || !grid) return
    if (!start) {
      setMiss(false)
      setStart(cell)
      return
    }
    if (start.r === cell.r && start.c === cell.c) {
      setStart(null)
      return
    }
    const line = lineCells(start, cell)
    setStart(null)
    if (!line) {
      setMiss(true)
      return
    }
    const hit = placementAt(grid, line, found)
    if (!hit) {
      setMiss(true)
      return
    }
    setMiss(false)
    const next = new Set(found)
    next.add(hit.word)
    setFound(next)
    report(next.size)
    if (next.size >= grid.placements.length) {
      over.current = true
      const sec = Math.max(1, Math.floor((Date.now() - startedAt.current) / 1000))
      setSeconds(sec)
      finish(sec, Math.max(10, 70 - Math.floor(sec / 2)), next.size)
    }
  }

  // Стрелки двигают фокус по сетке, Enter и пробел выбирают клетку.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const r = Math.floor(focus / size)
    const c = focus % size
    let next = -1
    if (e.key === 'ArrowRight') next = r * size + Math.min(size - 1, c + 1)
    else if (e.key === 'ArrowLeft') next = r * size + Math.max(0, c - 1)
    else if (e.key === 'ArrowDown') next = Math.min(size - 1, r + 1) * size + c
    else if (e.key === 'ArrowUp') next = Math.max(0, r - 1) * size + c
    if (next < 0) return
    e.preventDefault()
    setFocus(next)
    gridRef.current?.querySelector<HTMLElement>('[data-cell="' + next + '"]')?.focus()
  }

  if (!grid) return <GameEmpty gameId="find" />

  return (
    <section className="clay flex flex-col gap-5 p-5 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption text-muted-foreground">{t('games.find.hint')}</p>
        <p className="num text-caption text-muted-foreground">
          {t('games.find.left', { n: grid.placements.length - found.size })} · {seconds} {plural(seconds, 'games.unit.seconds')}
        </p>
      </div>

      <div className="grid gap-6 sm:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] sm:items-start">
        <div
          ref={gridRef}
          onKeyDown={onKeyDown}
          role="group"
          aria-label={t('games.name.find')}
          className="mx-auto grid w-full gap-1"
          style={{
            gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
            maxWidth: `${size * 3.2}rem`,
          }}
        >
          {Array.from({ length: size * size }, (_, i) => {
            const r = Math.floor(i / size)
            const c = i % size
            const letter = grid.cells[r]?.[c] ?? ''
            const isStart = start?.r === r && start?.c === c
            const isFound = foundCells.has(r + ':' + c)
            return (
              <button
                key={i}
                type="button"
                data-cell={i}
                data-touch="exempt"
                tabIndex={focus === i ? 0 : -1}
                onFocus={() => setFocus(i)}
                aria-pressed={isStart}
                onClick={() => pick({ r, c })}
                className={cn(
                  'kk aspect-square rounded-md border text-sm font-medium sm:text-base',
                  isFound
                    ? 'border-success bg-success-soft'
                    : isStart
                      ? 'border-primary bg-accent'
                      : 'bg-card hover:bg-accent/60',
                )}
              >
                <span className="sr-only">{t('games.find.cell', { r: r + 1, c: c + 1 })}{' '}</span>
                <span lang="kk">{letter}</span>
              </button>
            )
          })}
        </div>

        <div>
          <h2 className="text-heading">{t('games.find.words')}</h2>
          <ul className="mt-2 flex flex-col gap-1">
            {list.map((w) => {
              const hit = found.has(w.kk.toUpperCase())
              return (
                <li key={w.id} className={cn('flex items-center gap-2 text-sm', hit && 'text-muted-foreground line-through')}>
                  <span className="kk" lang="kk">{w.kk}</span>
                  <span className="text-muted-foreground">— {w[lang].w}</span>
                  {hit ? <Check className="size-4 text-success" aria-hidden="true" /> : null}
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      {miss ? (
        <FeedbackPanel tone="bad" title={t('lesson.wrong')}>
          <p className="mt-1">{t('games.find.miss')}</p>
        </FeedbackPanel>
      ) : null}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {miss
          ? `${t('lesson.wrong')}. ${t('games.find.miss')}`
          : t('games.find.left', { n: grid.placements.length - found.size })}
      </div>
    </section>
  )
}
