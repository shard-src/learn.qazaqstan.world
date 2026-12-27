import { Check, X } from 'lucide-react'
import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { spring, useLoop, type SpringState } from '@/lib/living-ui'
import { cn } from '@/lib/utils'

export interface BlockItem {
  /** Что видно в блоке. */
  text: string
  /** Знак препинания, который проявится после проверки. */
  punct?: string
  /** Окончание: в строке ответа примыкает к предыдущему блоку. */
  affix?: boolean
}

export interface BlocksProps {
  bank: BlockItem[]
  /** Индексы блоков в строке ответа, по порядку. */
  answer: number[]
  onChange: (next: number[]) => void
  /** После проверки: блоки нельзя менять, проявляются знаки и отметки. */
  checked?: boolean
  /** Отметка для каждой позиции ответа. */
  marks?: ('right' | 'wrong')[]
  /** Прятать знаки препинания до проверки. */
  hidePunct?: boolean
  labels: {
    answer: string
    bank: string
    empty: string
    keys: string
    right: string
    wrong: string
  }
}

interface Flight {
  el: HTMLElement
  s: SpringState
  dx: number
  dy: number
}

const blockSelector = (id: number) => `[data-block="${id}"]:not([data-used="true"])`

/**
 * Сборка ответа из блоков. Нажатие переносит блок в строку ответа и обратно,
 * стрелки переставляют блок в ответе, Backspace возвращает последний.
 * Перелёт блока — пружина, которая один раз перелетает цель и успокаивается.
 */
export function Blocks({ bank, answer, onChange, checked, marks, hidePunct, labels }: BlocksProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const flights = useRef(new Map<number, Flight>())
  const before = useRef(new Map<number, DOMRect>())
  const pendingFocus = useRef<number | null>(null)

  const { kick } = useLoop((dt, calm) => {
    let moving = false
    for (const [id, f] of flights.current) {
      const still = spring(f.s, 0, dt, 420, 26, calm)
      if (still) {
        f.el.style.transform = `translate(${(f.dx * f.s.x).toFixed(2)}px, ${(f.dy * f.s.x).toFixed(2)}px)`
        moving = true
      } else {
        f.el.style.transform = ''
        flights.current.delete(id)
      }
    }
    return moving
  })

  const capture = (ids: number[]) => {
    const root = rootRef.current
    if (!root) return
    for (const id of ids) {
      const el = root.querySelector<HTMLElement>(blockSelector(id))
      if (el) before.current.set(id, el.getBoundingClientRect())
    }
  }

  const after = (ids: number[], focus: number | null) => {
    const root = rootRef.current
    if (!root) return
    for (const id of ids) {
      const from = before.current.get(id)
      const el = root.querySelector<HTMLElement>(blockSelector(id))
      if (!from || !el) continue
      const to = el.getBoundingClientRect()
      const dx = from.left - to.left
      const dy = from.top - to.top
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
      el.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`
      flights.current.set(id, { el, s: { x: 1, v: 0 }, dx, dy })
    }
    before.current.clear()
    if (flights.current.size) kick()
    if (focus !== null) {
      const el = root.querySelector<HTMLElement>(blockSelector(focus))
      el?.focus({ preventScroll: true })
    }
  }

  // После отрисовки нового расположения — запускаем перелёт и возвращаем фокус.
  useLayoutEffect(() => {
    const ids = Array.from(before.current.keys())
    const focus = pendingFocus.current
    pendingFocus.current = null
    if (ids.length || focus !== null) after(ids, focus)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answer])

  const add = (id: number) => {
    if (checked || answer.includes(id)) return
    capture([id])
    pendingFocus.current = id
    onChange([...answer, id])
  }

  const remove = (id: number) => {
    if (checked || !answer.includes(id)) return
    capture([id])
    pendingFocus.current = id
    onChange(answer.filter((x) => x !== id))
  }

  const shift = (id: number, dir: -1 | 1) => {
    const i = answer.indexOf(id)
    const j = i + dir
    if (checked || i < 0 || j < 0 || j >= answer.length) return
    capture(answer)
    pendingFocus.current = id
    const next = answer.slice()
    const tmp = next[i] as number
    next[i] = next[j] as number
    next[j] = tmp
    onChange(next)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Backspace' || checked) return
    const last = answer[answer.length - 1]
    if (last === undefined) return
    e.preventDefault()
    remove(last)
  }

  const punctClass = hidePunct ? 'punct' : undefined

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="flex flex-col gap-4">
      <div
        role="group"
        aria-label={labels.answer}
        data-checked={checked ? 'true' : undefined}
        className={cn(
          'answer-line flex min-h-16 flex-wrap items-center gap-2 rounded-lg border border-dashed border-input bg-sunken/60 p-3',
          checked && 'border-solid',
        )}
      >
        {answer.length === 0 && !checked && <span className="text-muted-foreground">{labels.empty}</span>}
        {answer.map((id, pos) => {
          const item = bank[id]
          if (!item) return null
          const mark = marks?.[pos]
          const name = mark ? `${item.text} — ${mark === 'right' ? labels.right : labels.wrong}` : item.text
          return (
            <button
              key={id}
              type="button"
              className="word-block min-w-touch"
              data-block={id}
              data-placed="true"
              data-affix={item.affix ? 'true' : undefined}
              data-state={mark}
              aria-label={name}
              disabled={checked}
              onClick={() => remove(id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault()
                  shift(id, -1)
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault()
                  shift(id, 1)
                }
              }}
            >
              <span lang="kk">{item.text}</span>
              {item.punct ? (
                <span className={punctClass} aria-hidden={hidePunct && !checked ? true : undefined}>
                  {item.punct}
                </span>
              ) : null}
              {mark === 'right' ? <Check className="ml-1 size-4 text-success" aria-hidden="true" /> : null}
              {mark === 'wrong' ? <X className="ml-1 size-4 text-destructive" aria-hidden="true" /> : null}
            </button>
          )
        })}
      </div>

      <div role="group" aria-label={labels.bank} className="flex flex-wrap gap-2">
        {bank.map((item, id) => {
          const used = answer.includes(id)
          return (
            <button
              key={id}
              type="button"
              className="word-block min-w-touch"
              data-block={id}
              data-used={used ? 'true' : undefined}
              aria-label={item.text}
              aria-hidden={used ? true : undefined}
              tabIndex={used ? -1 : undefined}
              disabled={used || checked}
              onClick={() => add(id)}
            >
              <span lang="kk">{item.text}</span>
              {item.punct && !hidePunct ? <span>{item.punct}</span> : null}
            </button>
          )
        })}
      </div>

      <p className="hidden text-caption text-muted-foreground sm:block">{labels.keys}</p>
    </div>
  )
}