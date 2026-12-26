import { useCallback, useEffect, useRef } from 'react'
import type { Lang, Word } from '@/lib/types'

/**
 * Нажатие относится к игре, если фокус не в поле ввода и не в открытом списке выбора уровня.
 */
export function isGameKey(e: KeyboardEvent): boolean {
  const el = e.target instanceof Element ? e.target : null
  if (!el) return true
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false
  return !el.closest('[role="listbox"], [role="option"], [role="combobox"]')
}

export interface GameProps {
  /** Слова выбранного уровня (для игры «Окончания» не нужны). */
  words: readonly Word[]
  lang: Lang
  /** Завершить игру: счёт и опыт. Вызывается один раз. */
  onFinish: (score: number, xp: number) => void
}

/** Стабильная функция завершения игры: всегда вызывает актуальный onFinish. */
export function useFinish(onFinish: GameProps['onFinish']): GameProps['onFinish'] {
  const ref = useRef(onFinish)
  useEffect(() => {
    ref.current = onFinish
  })
  return useCallback((score: number, xp: number) => ref.current(score, xp), [])
}
