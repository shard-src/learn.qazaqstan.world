// Чистые функции словаря: разбор адреса решётки и фильтрация списка слов.
import { isLevelId } from '@/lib/levels'
import { wordStatus, type WordStatus } from '@/lib/store'
import { searchWords } from '@/lib/tasks'
import type { AppState, Lang, LevelId, Word } from '@/lib/types'

export type StatusFilter = 'all' | WordStatus

/** Порядок вариантов статуса в фильтре. */
export const STATUS_FILTERS: readonly StatusFilter[] = ['all', 'new', 'learning', 'learned', 'due']

export interface DictFilters {
  /** Поисковая строка как есть (без обрезки). */
  query: string
  /** id темы или 'all'. */
  catId: string
  status: StatusFilter
  /** Уровень тем или 'all'. */
  level: LevelId | 'all'
}

export function isStatusFilter(value: string): value is StatusFilter {
  return (STATUS_FILTERS as readonly string[]).includes(value)
}

/**
 * Разбирает сегменты адреса #/dict/<уровень>/<тема>/<статус>/<поиск>.
 * Уровень может отсутствовать (старый адрес). Неизвестные тема и статус заменяются на «все»;
 * сегменты уже раскодированы роутером.
 */
export function parseDictRoute(segments: readonly string[], categoryIds: readonly string[]): DictFilters {
  const rawLevel = segments[1] ?? ''
  const withLevel = isLevelId(rawLevel)
  const rest = withLevel ? segments.slice(2) : segments.slice(1)
  const rawCat = rest[0] ?? ''
  const rawStatus = rest[1] ?? ''
  return {
    level: withLevel ? rawLevel : 'all',
    catId: categoryIds.includes(rawCat) ? rawCat : 'all',
    status: isStatusFilter(rawStatus) ? rawStatus : 'all',
    query: rest[2] ?? '',
  }
}

/** Собирает адрес решётки для фильтров; значения по умолчанию опускаются. */
export function buildDictPath(filters: DictFilters): string {
  const parts = ['dict']
  const tail = filters.status !== 'all' || filters.query !== ''
  if (filters.level !== 'all') {
    parts.push(filters.level)
    if (filters.catId !== 'all' || tail) parts.push(filters.catId)
  } else if (filters.catId !== 'all' || tail) {
    parts.push(filters.catId)
  }
  if (tail) parts.push(filters.status)
  if (filters.query !== '') parts.push(encodeURIComponent(filters.query))
  return '/' + parts.join('/')
}

/**
 * Словарь по фильтрам: уровень, тема, поиск (казахский, перевод, пример) и статус изучения.
 * levels — уровни тем по id; без карты фильтр уровня не применяется.
 */
export function filterWords(
  words: readonly Word[],
  filters: DictFilters,
  state: AppState,
  lang: Lang,
  now: number = Date.now(),
  levels?: ReadonlyMap<string, LevelId>,
): Word[] {
  const byLevel =
    filters.level === 'all' || !levels ? words.slice() : words.filter((w) => levels.get(w.catId) === filters.level)
  const byTopic = filters.catId === 'all' ? byLevel : byLevel.filter((w) => w.catId === filters.catId)
  const found = searchWords(byTopic, filters.query, lang)
  if (filters.status === 'all') return found
  return found.filter((w) => wordStatus(state, w.id, now) === filters.status)
}
