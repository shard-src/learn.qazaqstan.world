// Чистые функции страницы «Грамматика»: фильтр разделов и связи с темами курса.
import type { Category, GrammarRef, Lang, LevelId } from '@/lib/types'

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
