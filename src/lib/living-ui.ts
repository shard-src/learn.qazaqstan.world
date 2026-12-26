// Living UI — небольшие кирпичики движения: один цикл requestAnimationFrame на фигуру,
// который спит, когда всё успокоилось. Адаптировано из living-ui (kirodotdev/KiroCrew), MIT.
// Оригинальные блоки: loop, follow, spring, settle, smooth, burst (см. living-ui/LICENSE-anatomy.md).

import { useCallback, useEffect, useRef, useState } from 'react'

export type Tick = (dt: number, calm: boolean) => boolean

export interface Loop {
  /** Разбудить цикл после ввода или изменения данных. */
  kick: () => void
  /** Остановить навсегда. */
  stop: () => void
  /** true при prefers-reduced-motion: движение заменяется мгновенным переходом к цели. */
  readonly calm: boolean
}

const reduceQuery = (): MediaQueryList | null =>
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

/**
 * Один цикл на фигуру. tick(dt, calm) вызывается каждый кадр и возвращает true, пока что-то движется.
 * dt — в секундах, не больше 1/30; calm — true при prefers-reduced-motion.
 * Цикл спит, когда tick вернул false; kick() будит его после ввода или изменения данных.
 */
export function createLoop(tick: Tick): Loop {
  const reduce = reduceQuery()
  let frame = 0
  let last = -1
  let ended = false
  const step = (now: number) => {
    const dt = last < 0 ? 1 / 60 : Math.min((now - last) / 1000, 1 / 30)
    last = now
    frame = 0
    const moving = tick(dt, !!reduce?.matches)
    if (moving && !ended) frame = requestAnimationFrame(step)
  }
  const kick = () => {
    if (frame || ended) return
    last = -1
    frame = requestAnimationFrame(step)
  }
  const onChange = () => kick()
  reduce?.addEventListener('change', onChange)
  return {
    kick,
    stop() {
      ended = true
      cancelAnimationFrame(frame)
      reduce?.removeEventListener('change', onChange)
    },
    get calm() {
      return !!reduce?.matches
    },
  }
}

/**
 * Экспоненциальное следование: за кадр x проходит 1 - e^(-dt / tau) расстояния до цели,
 * поэтому замедляется у цели и одинаково ведёт себя при любой частоте кадров.
 * Возвращает ровно target при calm или когда расстояние меньше 0.0005.
 */
export function follow(x: number, target: number, dt: number, tau = 0.2, calm = false): number {
  const next = target + (x - target) * Math.exp(-dt / tau)
  return calm || Math.abs(target - next) < 5e-4 ? target : next
}

export interface SpringState {
  x: number
  v: number
}

/**
 * Пружина, тянущая s = { x, v } к цели. По умолчанию один раз перелетает цель примерно на 7%
 * и успокаивается. Кадр режется на подшаги, чтобы жёсткая пружина оставалась устойчивой.
 * При calm сразу ставит x в цель. Возвращает true, пока движется.
 */
export function spring(
  s: SpringState,
  target: number,
  dt: number,
  k = 420,
  c = 26,
  calm = false,
  substeps = 4,
): boolean {
  const h = dt / substeps
  for (let i = 0; i < substeps && !calm; i++) {
    s.v += (k * (target - s.x) - c * s.v) * h
    s.x += s.v * h
  }
  if (calm || (Math.abs(target - s.x) < 5e-4 && Math.abs(s.v) < 5e-4)) {
    s.x = target
    s.v = 0
    return false
  }
  return true
}

/**
 * Критически демпфированная пружина: идёт к цели и никогда её не перелетает — для значений,
 * где перелёт показал бы неправду (счётчик, сумма). Проходит около 90% пути за seconds.
 * Возвращает true, пока движется.
 */
export function settle(s: SpringState, target: number, dt: number, seconds = 0.4, calm = false): boolean {
  const w = 4 / seconds
  const gap = s.x - target
  const push = (s.v + w * gap) * dt
  const fade = Math.exp(-w * dt)
  s.x = target + (gap + push) * fade
  s.v = (s.v - w * push) * fade
  const crossed = (s.x - target) * gap <= 0
  const close = Math.abs(target - s.x) < 5e-4 && Math.abs(s.v) < 5e-4
  if (calm || !(seconds > 0) || crossed || close) {
    s.x = target
    s.v = 0
    return false
  }
  return true
}

/** Smoothstep: 0 при x ≤ a, 1 при x ≥ b, между ними S-кривая. */
export function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Огибающая разового события (например, «верно»): 0 до события, плавный подъём за rise секунд
 * и спад с постоянной времени fall. Значение больше 0 означает, что событие ещё видно.
 */
export function burst(age: number, rise = 0.08, fall = 0.13): number {
  if (!(age > 0)) return 0
  const t = Math.min(1, age / rise)
  const level = t * t * (3 - 2 * t) * Math.exp(Math.min(0, rise - age) / fall)
  return age > rise && level < 1e-3 ? 0 : level
}

/** true, если система просит уменьшить движение; обновляется при смене настройки. */
export function useReducedMotion(): boolean {
  const [calm, setCalm] = useState(() => !!reduceQuery()?.matches)
  useEffect(() => {
    const mq = reduceQuery()
    if (!mq) return
    const on = () => setCalm(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return calm
}

/**
 * Цикл на компонент. tick читается из ref, поэтому перерисовка не пересоздаёт цикл.
 * Возвращает kick — его нужно вызывать после изменения целей.
 */
export function useLoop(tick: Tick): { kick: () => void } {
  const tickRef = useRef(tick)
  const loopRef = useRef<Loop | null>(null)
  useEffect(() => {
    tickRef.current = tick
  })
  useEffect(() => {
    const loop = createLoop((dt, calm) => tickRef.current(dt, calm))
    loopRef.current = loop
    return () => {
      loop.stop()
      loopRef.current = null
    }
  }, [])
  const kick = useCallback(() => loopRef.current?.kick(), [])
  return { kick }
}