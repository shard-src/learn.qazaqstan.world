import { dataClient } from '@/app/data'
import { dataKindsFor, dataTopicIdsFor } from '@/lib/data'
import type { CategoryData, Course, Endings, LevelId, Stems } from '@/lib/types'
import type { Spec } from './spec'

/** Данные, нужные занятию: словари объяснений и контент темы или тем. */
export interface SessionData {
  endings: Endings
  stems: Stems
  content: CategoryData | CategoryData[]
}

/**
 * Единственное правило «spec → какие данные запросить»: им пользуются и ранняя загрузка
 * при разрешении маршрута, и загрузчик Session. Вызовы dataClient идут с одинаковыми
 * ключами кэша, поэтому повторный вызов переиспользует уже идущие (или готовые) запросы.
 */
export function loadSessionData(
  course: Course,
  spec: Spec,
  level: LevelId | null | undefined,
  signal: AbortSignal,
): Promise<SessionData> {
  const dicts = dataClient.explainDictionaries(signal)
  // Виды данных и темы — по режиму: словарным режимам morph и quiz не нужны,
  // а «Тренировке дня» хватает тем уровня ученика (см. dataKindsFor, dataTopicIdsFor).
  const kinds = dataKindsFor(spec.mode)
  const topicIds = spec.catId === 'all' ? dataTopicIdsFor(course, spec.mode, level) : null
  const content =
    spec.catId !== 'all'
      ? dataClient.category(spec.catId, signal, kinds)
      : topicIds
        ? dataClient.categories(topicIds, signal, kinds)
        : dataClient.allCategories(signal, kinds)
  return Promise.all([dicts, content]).then(([d, c]) => ({ ...d, content: c }))
}
