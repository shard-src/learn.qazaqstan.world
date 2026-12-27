// «Микс»: слова отбираются по уровню в practiceTasks (byLevelPool), а морфемы и вопросы
// берутся из тем всех уровней — здесь тот же отбор по уровню для них.

import { levelIndex } from '@/lib/levels'
import { CATEGORY_LEVELS, DEFAULT_LEVEL, type PracticeMode } from '@/lib/tasks'
import type { CategoryData, LevelId, MorphItem, QuizItem } from '@/lib/types'

export interface MixPool {
  morph: MorphItem[]
  quiz: QuizItem[]
}

/**
 * Морфемы и вопросы «Микса» по нескольким темам: только темы с уровнем не выше выбранного
 * (state.level ?? DEFAULT_LEVEL). Одна тема, другой режим или тема без известного уровня —
 * пул как есть, как у слов в byLevelPool. Если после отбора пусто — возвращаются пустые
 * списки: такие задания просто не добавляются.
 */
export function levelMixPool(
  mode: PracticeMode | null,
  categories: readonly CategoryData[],
  level: LevelId | null | undefined,
): MixPool {
  const collect = (list: readonly CategoryData[]): MixPool => ({
    morph: list.flatMap((c) => c.morph),
    quiz: list.flatMap((c) => c.quiz),
  })
  if (mode !== 'mix' || categories.length <= 1) return collect(categories)
  const target = levelIndex(level ?? DEFAULT_LEVEL)
  if (target < 0) return collect(categories)
  for (const c of categories) if (!(c.id in CATEGORY_LEVELS)) return collect(categories)
  return collect(categories.filter((c) => levelIndex(CATEGORY_LEVELS[c.id]) <= target))
}
