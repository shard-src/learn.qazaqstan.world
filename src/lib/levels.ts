// Уровни владения казахским: порядок, сравнение, соседние уровни.

import type { LevelId } from './types'

export const LEVEL_IDS: readonly LevelId[] = ['a1', 'a2', 'b1', 'b2', 'c1']

export function isLevelId(value: unknown): value is LevelId {
  return typeof value === 'string' && (LEVEL_IDS as readonly string[]).includes(value)
}

export function levelIndex(id: LevelId): number {
  return LEVEL_IDS.indexOf(id)
}

/** Следующий уровень или null, если это уже последний. */
export function nextLevel(id: LevelId): LevelId | null {
  const i = levelIndex(id)
  return i >= 0 && i < LEVEL_IDS.length - 1 ? LEVEL_IDS[i + 1] : null
}

/** Уровень не ниже указанного. */
export function levelAtLeast(id: LevelId, min: LevelId): boolean {
  return levelIndex(id) >= levelIndex(min)
}
