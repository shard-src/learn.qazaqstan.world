import { useEffect, useMemo } from 'react'
import { useCourse } from '@/app/data'
import { useRoute } from '@/app/router'
import { useStore } from '@/app/store'
import { startSessionPreload } from './preload'
import { hashQuery, specFromRoute } from './spec'

/**
 * Ранняя загрузка данных занятия: стартует, как только маршрут занятия разрешён, —
 * одновременно с запросом чанка Session, не дожидаясь его выполнения. Загрузчик Session
 * подключается к тем же запросам dataClient по ключу кэша, повторных запросов нет.
 */
export function SessionPrefetch({ kind }: { kind: 'lesson' | 'practice' }) {
  const route = useRoute()
  const course = useCourse()
  const { state } = useStore()
  const spec = useMemo(
    () => specFromRoute(kind, route.segments, course, kind === 'practice' ? hashQuery() : ''),
    [kind, route.segments, course],
  )
  const level = state.level
  // Уровень намеренно не в зависимостях эффекта: загрузчик Session тоже не перезапускается
  // при смене уровня, поэтому занятие, открытое в этой вкладке, продолжает работать с тем
  // уровнем, с которым началось, а смена уровня в другой вкладке не запускает фоновую
  // подгрузку слов нового уровня. При смене маршрута эффект пересоздаётся с текущим уровнем.
  useEffect(() => {
    const preload = startSessionPreload(course, spec, level)
    return () => preload.release()
  }, [course, spec])
  return null
}
