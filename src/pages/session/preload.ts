import type { Course, LevelId } from '@/lib/types'
import { loadSessionData, type SessionData } from './data'
import type { Spec } from './spec'

/** Держатель ранней загрузки: release() снимает подписку при уходе с маршрута. */
export interface SessionPreload {
  release(): void
}

interface PreloadEntry {
  controller: AbortController
  /** Сколько активных держателей (эффект маршрута; в StrictMode — повторный запуск). */
  holders: number
  cancelled: boolean
  promise: Promise<SessionData | null>
}

const entries = new Map<string, PreloadEntry>()

/** Ключ набора данных: тот же spec и уровень ученика дают один и тот же набор файлов. */
export function sessionPreloadKey(spec: Spec, level: LevelId | null | undefined): string {
  return [spec.kind, spec.catId, spec.lessonIndex, spec.mode ?? '', spec.due === true ? '1' : '', level ?? ''].join('|')
}

/**
 * Ранняя загрузка данных занятия (одновременно с чанком Session). Повторный вызов с тем же
 * ключом (двойной эффект StrictMode, повторный рендер) переиспользует уже идущий запрос.
 * Отмена отложена на микрозадачу: в StrictMode эффект снимается и сразу ставится снова,
 * и повторный запуск успевает забрать запись до прерывания. При уходе с маршрута запрос
 * прерывается, его записи уходят из кэша dataClient (см. cached()), ошибка не всплывает.
 */
export function startSessionPreload(
  course: Course,
  spec: Spec | null,
  level: LevelId | null | undefined,
): SessionPreload {
  if (!spec) return { release: () => {} }
  const key = sessionPreloadKey(spec, level)
  let entry = entries.get(key)
  if (!entry || entry.cancelled) {
    const controller = new AbortController()
    const promise = loadSessionData(course, spec, level, controller.signal)
    const created: PreloadEntry = { controller, holders: 0, cancelled: false, promise }
    // Ошибка или отмена ранней загрузки не должна давать unhandled rejection:
    // загрузчик Session сам запросит данные и покажет экран ошибки с «Повторить».
    promise.catch(() => {
      if (entries.get(key) === created) entries.delete(key)
    })
    entries.set(key, created)
    entry = created
  }
  const current = entry
  current.holders += 1
  let released = false
  return {
    release() {
      if (released) return
      released = true
      current.holders -= 1
      if (current.holders > 0) return
      queueMicrotask(() => {
        if (current.holders > 0 || current.cancelled) return
        current.cancelled = true
        if (entries.get(key) === current) entries.delete(key)
        current.controller.abort()
      })
    },
  }
}
