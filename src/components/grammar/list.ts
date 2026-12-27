// Чистые функции страницы «Грамматика»: фильтр разделов, связи с темами и соседние разделы.
import type { Category, GrammarRef, Lang, LevelId } from '@/lib/types'

/** Соседний раздел вместе с его номером по порядку курса. */
export interface GrammarNeighbour {
  section: GrammarRef
  number: number
}

/**
 * Разделы, у которых название на языке интерфейса или казахский заголовок содержит запрос,
 * и которые относятся к выбранному уровню.
 */
export function filterGrammar(
  sections: readonly GrammarRef[],
  query: string,
  lang: Lang,
  level: LevelId | 'all' = 'all',
): GrammarRef[] {
  const q = query.trim().toLowerCase()
  return sections.filter((s) => {
    if (level !== 'all' && s.level !== level) return false
    if (!q) return true
    return s.title[lang].toLowerCase().includes(q) || s.kk.toLowerCase().includes(q)
  })
}

/** Темы курса, которые опираются на раздел грамматики. */
export function categoriesForGrammar(categories: readonly Category[], grammarId: string): Category[] {
  return categories.filter((c) => c.grammar === grammarId)
}

/** Предыдущий и следующий разделы по порядку курса; у первого и последнего соседа нет. */
export function neighboursOf(
  sections: readonly GrammarRef[],
  id: string,
): { prev: GrammarNeighbour | null; next: GrammarNeighbour | null } {
  const index = sections.findIndex((s) => s.id === id)
  if (index < 0) return { prev: null, next: null }
  const at = (i: number): GrammarNeighbour | null => {
    const section = sections[i]
    return section ? { section, number: i + 1 } : null
  }
  return { prev: at(index - 1), next: at(index + 1) }
}
