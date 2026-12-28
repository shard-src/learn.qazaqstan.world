import type { PracticeMode } from '@/lib/tasks'
import type { Course } from '@/lib/types'

const MODE_IDS: PracticeMode[] = ['quick', 'cards', 'choice', 'type', 'sentence', 'morph', 'quiz', 'context', 'mix', 'weak']

export interface Spec {
  kind: 'lesson' | 'practice'
  catId: string
  lessonIndex: number
  number: number
  mode: PracticeMode | null
  /** «Повторить» с главной: «Карточки» только из слов к повторению, без добора новых. */
  due?: boolean
}

/** Строка параметров адреса занятия (всё после ? в хеше). */
export function hashQuery(): string {
  return window.location.hash.split('?')[1] ?? ''
}

/**
 * Описание занятия по маршруту и строке параметров адреса.
 * Признак «Повторить» с главной (?due=1) учитывается только у «Карточек»:
 * у урока и остальных режимов он игнорируется, старые адреса работают как раньше.
 * Вынесено из Session.tsx, чтобы маршрут мог начать загрузку данных до чанка Session.
 */
export function specFromRoute(
  kind: 'lesson' | 'practice',
  segments: readonly string[],
  course: Pick<Course, 'categories' | 'lessonsPerCategory'>,
  query = '',
): Spec | null {
  if (kind === 'lesson') {
    const catId = segments[1] ?? ''
    const number = Number(segments[2])
    const exists = course.categories.some((c) => c.id === catId)
    if (!exists || !Number.isInteger(number) || number < 1 || number > course.lessonsPerCategory) return null
    return { kind, catId, lessonIndex: number - 1, number, mode: null }
  }
  const mode = segments[1] as PracticeMode | undefined
  const catId = segments[2] ?? 'all'
  if (!mode || !MODE_IDS.includes(mode)) return null
  if (catId !== 'all' && !course.categories.some((c) => c.id === catId)) return null
  const review = mode === 'cards' && new URLSearchParams(query).get('due') === '1'
  return { kind, catId, lessonIndex: -1, number: 0, mode, ...(review ? { due: true } : {}) }
}
