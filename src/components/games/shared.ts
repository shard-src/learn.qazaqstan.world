import { useCallback, useEffect, useRef } from 'react'
import type { Lang, Word } from '@/lib/types'

/**
 * Нажатие относится к игре, если фокус не в поле ввода, не в открытом списке выбора
 * и не в диалоге: пока открыт диалог, клавиши принадлежат ему.
 */
export function isGameKey(e: KeyboardEvent): boolean {
  const el = e.target instanceof Element ? e.target : null
  if (!el) return true
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false
  if (el.closest('[role="listbox"], [role="option"], [role="combobox"]')) return false
  return !document.querySelector('[role="dialog"]')
}

export interface GameProps {
  /** Слова выбранного уровня (для игры «Окончания» не нужны). */
  words: readonly Word[]
  lang: Lang
  /** Сколько раундов в одной партии. */
  rounds: number
  /**
   * Партия закончена: счёт в единицах игры, опыт и объём — сколько единиц пройдено
   * (пар, найденных слов, верных ответов). Объём идёт в рекорд бесконечного режима.
   */
  onFinish: (score: number, xp: number, volume: number) => void
  /** Объём текущей партии: нужен, чтобы сохранить рекорд при выходе из бесконечного режима. */
  onScore: (volume: number) => void
}

/** Завершение партии: всегда вызывает актуальный onFinish и только один раз. */
export function useFinish(onFinish: GameProps['onFinish']): GameProps['onFinish'] {
  const ref = useRef(onFinish)
  const done = useRef(false)
  useEffect(() => {
    ref.current = onFinish
  })
  return useCallback(
    (score: number, xp: number, volume: number) => {
      if (done.current) return
      done.current = true
      ref.current(score, xp, volume)
    },
    [],
  )
}

/** Текущий объём партии: всегда вызывает актуальный onScore. */
export function useScore(onScore: GameProps['onScore']): GameProps['onScore'] {
  const ref = useRef(onScore)
  useEffect(() => {
    ref.current = onScore
  })
  return useCallback((volume: number) => ref.current(volume), [])
}
