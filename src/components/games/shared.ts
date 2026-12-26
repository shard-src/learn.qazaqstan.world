import { useCallback, useEffect, useRef } from 'react'
import type { Lang, Word } from '@/lib/types'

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
